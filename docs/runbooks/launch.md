# Putting cotiju.app online

Only the owner runs these commands: they change the owner's Cloudflare account (approval list items 1, 6 and 11). Each command says what it will change and does nothing until you type `yes`. Everything stays on Cloudflare's free plan.

## Before the first time

You need Node 24 and pnpm (see the [README](../../README.md)) and a clone of `main`:

    pnpm install --frozen-lockfile
    pnpm launch:login

The second command opens Cloudflare's sign-in in your browser.

## 1. The test site

    pnpm launch:test

It creates two empty databases, `guia-la-test` and `guia-la-live`, fills the first with made-up places, boats and moto-taxis, puts the test site online and checks it. It ends with the address, which looks like `https://guia-la-test.<your name>.workers.dev`. Search engines are told not to list it, but anyone with the address can open it.

Run it again any time. It replaces the test site with the version in your clone.

Open the address on your phone. Then look at **Workers & Pages > guia-la-test > Metrics** in Cloudflare: the free plan allows 10 ms of CPU time per request, and errors named "exceeded CPU" mean that it isn't enough.

## Going back

    pnpm launch:back test
    pnpm launch:back live

It brings back the version that was online before, with the places, boats and moto-taxi stands that it had. To go forward again, launch again. Cloudflare keeps the earlier data for 7 days on the free plan. After that, the command says that the data didn't go back and asks whether to bring back only the version; launch again with the content file you want. If going back stops for any other reason, run the same command again: it carries on from where it stopped.

## If something fails

| What you see | What to do |
|---|---|
| "You're not signed in to Cloudflare" | `pnpm launch:login` |
| "more than one Cloudflare account" | Run the line it prints for the right account in front of the command |
| "is online, but:" and a list | The site is up with those problems. `pnpm launch:back` brings back the version before |
| "doesn't show version … yet" | Wait a minute and open the address. If it still shows the old version, run the command again |
| "The new version didn't go online" | The site is as it was. Read the error under it, then run the command again |
| "Editors have worked in the database" | The content file no longer holds everything, so the command loads nothing |

## Rehearsed without an account

`tools/launch/cloudflare.test.ts` runs the same commands with the real Wrangler against a stand-in for Cloudflare. `tools/launch/launch.test.ts` runs the site and the API together under `wrangler dev`. Neither shows that Cloudflare itself accepts them: the first `pnpm launch:test` does.
