import { test } from "node:test";
import assert from "node:assert/strict";
import { everyAtMost } from "../src/lib/throttle.ts";
import { resetSecondsFrom } from "../src/lib/connection.ts";

test("foreground work runs at most once per gap and shares a run in flight", async () => {
  let runs = 0;
  const run = everyAtMost(60_000, async () => {
    runs += 1;
  });
  await run(true);
  await run();
  await run();
  assert.equal(runs, 1);
  await run(true);
  assert.equal(runs, 2);
});

test("a 429 waits for the server's reset, between 5 and 60 seconds", () => {
  assert.equal(resetSecondsFrom("limit=600, remaining=0, reset=37", undefined), 37);
  assert.equal(resetSecondsFrom(undefined, "12"), 12);
  assert.equal(resetSecondsFrom(undefined, undefined), 30);
  assert.equal(resetSecondsFrom("reset=900", undefined), 60);
  assert.equal(resetSecondsFrom("reset=1", undefined), 5);
});
