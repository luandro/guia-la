// One made-up request while the Worker starts (issue #305). The first use of
// the router, the app and the query builder costs several milliseconds of
// processing. Start-up time is not charged to a request or a run, and the free
// plan allows each 10 ms, so that first use happens here, as the time zones'
// does in boats.ts.
//
// A Worker that is starting may not ask the network, set a timer, make a
// random number or build an answer, and its clock stands at zero. So the
// request brings its own id and time, and it ends inside its second database
// read: the stand-in database gives the first one an id, and never answers
// the next.
import { createCostLedger, createRepositoryContext } from "@guia-la/db";

import { createApp } from "./app";

/**
 * Resolves once the made-up request waits for its second read. If it ends
 * before that, this ends with it, so a Worker never waits here for ever.
 */
export async function rehearse(): Promise<"read" | "ended early"> {
  let reached = () => {};
  const waiting = new Promise<"read">((resolve) => {
    reached = () => resolve("read");
  });
  const never = () => {
    reached();
    return new Promise<never>(() => {});
  };
  const statement = {
    bind: () => statement,
    // Without a meter (the destination's id) a read is raw; with one it isn't.
    raw: async () => [["start"]],
    all: never,
    run: never,
  };
  // Its counts would go to a ledger of its own, never into the cost report.
  const repo = createRepositoryContext(
    { DB: { prepare: () => statement, batch: never } },
    { ledger: createCostLedger() },
  );
  const at = new Date("2027-01-01T00:00:00Z");
  const answer = createApp({ repo, now: () => at }).fetch(
    new Request("https://start.invalid/v1/destinations/start/weather", {
      headers: { "x-request-id": "start" },
    }),
  );
  return Promise.race([
    waiting,
    Promise.resolve(answer).then(() => "ended early" as const),
  ]);
}
