// Everything the launch commands ask of the owner's Cloudflare account, in
// the owner's own words: put a version online, and go back to the one before.
// Wrangler does the work, signed in as the owner; nothing here holds a token.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { contentSql, editedSql } from "./content-sql.ts";
import { prepareSite } from "./site.ts";
import { buildRoot, nameFor, type LaunchEnv } from "./worker-config.ts";
import { writeConfig, type RunWrangler } from "./wrangler.ts";

export type OnlineEnv = Exclude<LaunchEnv, "local">;

export interface Tools {
  wrangler: RunWrangler;
  say(line: string): void;
  /** Ask the owner a yes-or-no question. */
  confirm(question: string): Promise<boolean>;
  /** Export the site for this environment and return its directory. */
  buildSite(env: OnlineEnv): string;
  /** Look at the site as a visitor would; throws with what is wrong. */
  checkSite(
    origin: string,
    expected: { commit: string; content: CheckedContent },
  ): Promise<void>;
  now(): Date;
  /** Where generated files go. */
  root?: string;
}

/** The owner said no, or something needs the owner first. */
export class Stopped extends Error {}

interface Deployment {
  created_on: string;
  versions: { version_id: string }[];
}
interface Version {
  id: string;
  metadata: { created_on: string };
  annotations?: Record<string, string>;
}

const DATA_MARK = /data-before:([0-9a-f-]+)/;

async function json<T>(tools: Tools, args: string[]): Promise<T> {
  return JSON.parse(await tools.wrangler([...args, "--json"])) as T;
}

/** The signed-in account, or a plain instruction on how to sign in. */
async function account(tools: Tools): Promise<string> {
  let who: { loggedIn: boolean; accounts?: { name: string; id: string }[] };
  try {
    who = await json(tools, ["whoami"]);
  } catch {
    who = { loggedIn: false };
  }
  if (!who.loggedIn) {
    throw new Stopped(
      "You're not signed in to Cloudflare. Run: pnpm launch:login",
    );
  }
  const accounts = who.accounts ?? [];
  const chosen = process.env.CLOUDFLARE_ACCOUNT_ID;
  const [first] = accounts;
  if (chosen === undefined && accounts.length > 1) {
    throw new Stopped(
      "Your sign-in reaches more than one Cloudflare account. Pick one and run the command again with its id:\n" +
        accounts
          .map((a) => `  CLOUDFLARE_ACCOUNT_ID=${a.id}   (${a.name})`)
          .join("\n"),
    );
  }
  const found = accounts.find((a) => a.id === chosen) ?? first;
  if (found === undefined) {
    throw new Stopped("Your sign-in reaches no Cloudflare account.");
  }
  return found.name;
}

/** The ids of the named databases, creating the missing ones. */
async function databases(
  tools: Tools,
  names: string[],
): Promise<Map<string, string>> {
  const list = async () =>
    new Map(
      (await json<{ name: string; uuid: string }[]>(tools, ["d1", "list"])).map(
        (db) => [db.name, db.uuid],
      ),
    );
  let found = await list();
  const missing = names.filter((name) => !found.has(name));
  for (const name of missing) {
    // enam: the region closest to Belém that D1 offers.
    await tools.wrangler(["d1", "create", name, "--location", "enam"]);
    tools.say(`Created the database ${name}.`);
  }
  if (missing.length > 0) found = await list();
  for (const name of names) {
    if (!found.has(name)) throw new Error(`the database ${name} is missing`);
  }
  return found;
}

/** Put a database back to where it stood at a Time Travel bookmark. */
const restore = (tools: Tools, name: string, bookmark: string) =>
  json(tools, ["d1", "time-travel", "restore", name, "--bookmark", bookmark]);

export interface Launch {
  env: OnlineEnv;
  content: CheckedContent;
  commit: string;
  domain?: string;
}

/** Put the site and the API online with this content. Returns the address. */
export async function putOnline(tools: Tools, launch: Launch): Promise<string> {
  const { env, content, commit, domain } = launch;
  const name = nameFor(env);
  // Refuses made-up content for the live site, before anything else happens.
  const rows = contentSql(content, env);
  const accountName = await account(tools);
  const phones = content.services.filter((s) => s.phone !== undefined).length;
  tools.say(
    [
      `This puts the ${env} site online in the Cloudflare account "${accountName}".`,
      `  Version:  ${commit}`,
      `  Content:  ${content.sample ? "made-up samples" : "checked"}: ${content.places.length} places, ${content.boats.length} boat timetables, ${content.services.length} moto-taxi stands, ${phones} phone numbers`,
      `  Replaces: every place, boat timetable and moto-taxi stand in the database ${name}`,
      ...(domain === undefined
        ? []
        : [
            `  Domain:   ${domain}, instead of what answers there now. Cloudflare replaces that address's DNS record.`,
          ]),
      "It stays on the free plan.",
    ].join("\n"),
  );
  if (!(await tools.confirm("Go on?"))) {
    throw new Stopped("Stopped. Nothing changed on Cloudflare.");
  }

  // Everything that can fail on this computer comes first.
  const root = join(tools.root ?? buildRoot, env);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const siteDir = join(root, "site");
  prepareSite(tools.buildSite(env), siteDir, env);
  const sql = join(root, "content.sql");
  // D1 recognizes a file it has loaded before and may skip it, so the same
  // content loaded again, as after going back, needs a file of its own.
  writeFileSync(sql, `-- Loaded ${tools.now().toISOString()}\n` + rows);

  // Both databases from the start, so the live one is ready to be loaded.
  const ids = await databases(tools, [nameFor("test"), nameFor("live")]);
  const config = writeConfig(
    {
      env,
      siteDir,
      databaseId: ids.get(name) ?? "",
      build: { commit, builtAt: tools.now().toISOString() },
      domain,
    },
    root,
  );
  const db = ["DB", "-c", config, "--remote"];

  // Where the data stands before this version, for going back to it.
  const { bookmark } = await json<{ bookmark: string }>(tools, [
    "d1",
    "time-travel",
    "info",
    name,
  ]);
  await tools.wrangler(["d1", "migrations", "apply", ...db]);
  const [result] = await json<{ results: { edited: number }[] }[]>(tools, [
    "d1",
    "execute",
    ...db,
    "--command",
    editedSql(content.destination),
  ]);
  if (result?.results[0]?.edited !== 0) {
    throw new Stopped(
      `Editors have worked in the database ${name}, and loading the content file would undo their changes. Nothing was loaded.`,
    );
  }
  const report = join(root, "deploy.ndjson");
  try {
    await tools.wrangler(["d1", "execute", ...db, "--yes", "--file", sql]);
    tools.say("Loaded the content.");
    await tools.wrangler(
      [
        "deploy",
        "-c",
        config,
        "--autoconfig",
        "false",
        "--message",
        `data-before:${bookmark} code:${commit.slice(0, 7)}`,
      ],
      { WRANGLER_OUTPUT_FILE_PATH: report },
    );
  } catch (error) {
    // The version online before still answers: give it back its data.
    await restore(tools, name, bookmark);
    tools.say(
      `The new version didn't go online. The ${env} site is as it was.`,
    );
    throw error;
  }
  const deployed = readFileSync(report, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { type: string; targets?: string[] })
    .find((entry) => entry.type === "deploy");
  const target =
    domain ?? deployed?.targets?.find((t) => t.includes(".workers.dev"));
  if (target === undefined) {
    throw new Error("Cloudflare gave no address for the site");
  }
  const origin = target.startsWith("https://") ? target : `https://${target}`;
  tools.say("Checking the site…");
  await tools.checkSite(origin, { commit, content });
  return origin;
}

/** Bring back the version, and the data, that were online before this one. */
export async function goBack(tools: Tools, env: OnlineEnv): Promise<void> {
  const name = nameFor(env);
  const accountName = await account(tools);
  const of = ["--name", name];
  const deployments = await json<Deployment[]>(tools, [
    "deployments",
    "list",
    ...of,
  ]);
  const versions = await json<Version[]>(tools, ["versions", "list", ...of]);
  const online = deployments.map((d) => d.versions[0]?.version_id);
  const current = online.at(-1);
  // What was online just before the current version first went online.
  const previous = online[online.indexOf(current) - 1];
  if (current === undefined || previous === undefined) {
    throw new Stopped(
      `There is no earlier version of the ${env} site to go back to. docs/runbooks/launch.md says how to bring back the old cotiju.app.`,
    );
  }
  const about = (id: string) => versions.find((v) => v.id === id);
  // Wrangler lists the latest ten of each. After many launches and returns
  // the list can start too late to say what came before.
  const since = (id: string) => about(id)?.metadata.created_on ?? "";
  if (!(since(previous) !== "" && since(previous) < since(current))) {
    throw new Stopped(
      `Cloudflare's list no longer shows what was online before this version of the ${env} site. Launch the version you want instead.`,
    );
  }
  const when = (id: string) =>
    about(id)?.metadata.created_on.slice(0, 16).replace("T", " ") ?? id;
  const bookmark = DATA_MARK.exec(
    about(current)?.annotations?.["workers/message"] ?? "",
  )?.[1];
  tools.say(
    [
      `This takes the ${env} site back in the Cloudflare account "${accountName}".`,
      `Online now:  the version of ${when(current)} UTC`,
      `Going back:  to the version of ${when(previous)} UTC`,
      bookmark === undefined
        ? "The data stays as it is: this version doesn't say what it replaced."
        : `The places, boats and moto-taxi stands in the database ${name} go back to what they were too.`,
    ].join("\n"),
  );
  if (!(await tools.confirm("Go back?"))) {
    throw new Stopped("Stopped. Nothing changed on Cloudflare.");
  }
  // The data goes first, because this step can be repeated: if either half
  // fails, the version online stays the one that says what to bring back.
  let dataIsBack = false;
  if (bookmark !== undefined) {
    try {
      await restore(tools, name, bookmark);
      dataIsBack = true;
    } catch (error) {
      tools.say(
        `The data didn't go back: ${error instanceof Error ? error.message : String(error)}\nCloudflare keeps it for 7 days on the free plan. If this version is newer than that, say no and run the same command again.`,
      );
      if (!(await tools.confirm("Bring back only the version?"))) {
        throw new Stopped("Stopped. Nothing changed on Cloudflare.");
      }
    }
  }
  try {
    await tools.wrangler([
      "rollback",
      previous,
      ...of,
      "--yes",
      "--message",
      "launch:back",
    ]);
  } catch (error) {
    if (dataIsBack) {
      tools.say(
        "The data is back, but the version isn't. Run the same command again.",
      );
    }
    throw error;
  }
  tools.say(
    bookmark === undefined || dataIsBack
      ? "The earlier version is back online."
      : "The earlier version is back online, with today's data. Launch again to load the content you want.",
  );
}
