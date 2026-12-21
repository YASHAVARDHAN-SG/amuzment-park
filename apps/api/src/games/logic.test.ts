import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expectedChallengeId,
  finishRequestSchema,
  getLuckOutcome,
  getParkDate,
  getPeriodStart,
  hashServerSeed,
  isValidFinishWindow,
  validateActions,
  verifyServerSeed
} from "./logic.js";

test("finish requests accept action histories but reject client scores and prizes", () => {
  const request = {
    actions: [{
      sequence: 1,
      elapsedMs: 1_000,
      challengeId: "challenge-1",
      action: "hit"
    }],
    clientFinishedAt: "2026-12-14T12:01:00.000Z"
  };
  assert.equal(finishRequestSchema.safeParse(request).success, true);
  assert.equal(finishRequestSchema.safeParse({ ...request, score: 100 }).success, false);
  assert.equal(
    finishRequestSchema.safeParse({
      ...request,
      actions: [{ ...request.actions[0], prize: "bonus-points" }]
    }).success,
    false
  );
});

test("action replay checks ordering, seeded challenges, action type, and derives score", () => {
  const seed = "test-server-seed";
  const actions = [
    { sequence: 1, elapsedMs: 1_000, challengeId: expectedChallengeId(seed, 1), action: "hit" },
    { sequence: 2, elapsedMs: 2_000, challengeId: expectedChallengeId(seed, 2), action: "miss" }
  ];

  assert.deepEqual(validateActions(actions, "target-hit-v1", seed, 60), {
    valid: true,
    score: 1,
    maxScoreInSecond: 1
  });
  assert.equal(validateActions([actions[1]!], "target-hit-v1", seed, 60).valid, false);
  assert.equal(
    validateActions([{ ...actions[0]!, challengeId: "forged" }], "target-hit-v1", seed, 60).valid,
    false
  );
  assert.equal(
    validateActions([{ ...actions[0]!, action: "award-prize" }], "target-hit-v1", seed, 60).valid,
    false
  );
  assert.equal(
    validateActions([{ ...actions[0]!, elapsedMs: 60_001 }], "target-hit-v1", seed, 60).valid,
    false
  );
  const burst = Array.from({ length: 21 }, (_, index) => ({
    sequence: index + 1,
    elapsedMs: 500,
    challengeId: expectedChallengeId(seed, index + 1),
    action: "hit"
  }));
  assert.equal(validateActions(burst, "target-hit-v1", seed, 60).maxScoreInSecond, 21);
});

test("server seed hashes bind sessions and luck outcomes are deterministic", () => {
  const seed = "server-generated-seed";
  assert.equal(verifyServerSeed(seed, hashServerSeed(seed)), true);
  assert.equal(verifyServerSeed("other-seed", hashServerSeed(seed)), false);
  assert.equal(getLuckOutcome(seed, "game-1"), getLuckOutcome(seed, "game-1"));
  assert.notEqual(getLuckOutcome(seed, "game-1"), getLuckOutcome(seed, "game-2"));
});

test("finish window requires the minimum round duration and rejects late results", () => {
  const start = new Date("2026-12-14T12:00:00.000Z");
  const expiry = new Date("2026-12-14T12:01:15.000Z");
  assert.equal(
    isValidFinishWindow(
      start,
      expiry,
      new Date("2026-12-14T12:00:54.000Z"),
      new Date("2026-12-14T12:00:54.000Z"),
      60
    ),
    true
  );
  assert.equal(
    isValidFinishWindow(
      start,
      expiry,
      new Date("2026-12-14T12:00:53.999Z"),
      new Date("2026-12-14T12:01:00.000Z"),
      60
    ),
    false
  );
  assert.equal(
    isValidFinishWindow(
      start,
      expiry,
      new Date("2026-12-14T12:01:16.000Z"),
      new Date("2026-12-14T12:01:15.000Z"),
      60
    ),
    false
  );
});

test("daily and weekly leaderboard boundaries use the configured park timezone", () => {
  const beforeParkMidnight = new Date("2026-12-14T07:59:00.000Z");
  const afterParkMidnight = new Date("2026-12-14T08:00:00.000Z");
  assert.equal(getParkDate(beforeParkMidnight, "America/Los_Angeles"), "2026-12-13");
  assert.equal(getParkDate(afterParkMidnight, "America/Los_Angeles"), "2026-12-14");
  assert.equal(getPeriodStart(beforeParkMidnight, "America/Los_Angeles", "weekly"), "2026-12-07");
  assert.equal(getPeriodStart(afterParkMidnight, "America/Los_Angeles", "weekly"), "2026-12-14");
});
