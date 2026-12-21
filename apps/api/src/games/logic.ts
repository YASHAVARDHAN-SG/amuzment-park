import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const actionSchema = z.object({
  sequence: z.number().int().positive(),
  elapsedMs: z.number().int().nonnegative(),
  challengeId: z.string().min(1).max(64),
  action: z.string().min(1).max(32)
}).strict();

export const finishRequestSchema = z.object({
  actions: z.array(actionSchema).max(1_000),
  clientFinishedAt: z.string().datetime({ offset: true })
}).strict();

const successActions: Record<string, ReadonlySet<string>> = {
  "target-hit-v1": new Set(["hit"]),
  "balloon-pop-v1": new Set(["pop"]),
  "ring-toss-v1": new Set(["land"]),
  "target-shoot-v1": new Set(["hit"]),
  "basketball-shot-v1": new Set(["made"]),
  "memory-match-v1": new Set(["match"]),
  "kart-control-v1": new Set(["collect"]),
  "trivia-answer-v1": new Set(["correct"])
};

const allowedActions: Record<string, ReadonlySet<string>> = {
  "target-hit-v1": new Set(["hit", "miss"]),
  "balloon-pop-v1": new Set(["pop", "miss", "hazard"]),
  "ring-toss-v1": new Set(["land", "miss"]),
  "target-shoot-v1": new Set(["hit", "miss", "decoy"]),
  "basketball-shot-v1": new Set(["made", "missed"]),
  "memory-match-v1": new Set(["match", "mismatch", "flip"]),
  "kart-control-v1": new Set(["collect", "collision", "steer"]),
  "trivia-answer-v1": new Set(["correct", "incorrect"]),
  "server-luck-v1": new Set(["spin", "reveal", "drop"])
};

export interface GameAction {
  sequence: number;
  elapsedMs: number;
  challengeId: string;
  action: string;
}

export function getInputSchema(gameConfig: unknown): string {
  if (!gameConfig || typeof gameConfig !== "object" || Array.isArray(gameConfig)) return "";
  const config = gameConfig as Record<string, unknown>;
  return config.mode === "luck" ? "server-luck-v1" :
    typeof config.input_schema === "string" ? config.input_schema : "";
}

export function expectedChallengeId(serverSeed: string, sequence: number): string {
  return createHmac("sha256", serverSeed).update(`challenge:${sequence}`).digest("hex").slice(0, 24);
}

export function verifyServerSeed(serverSeed: string, storedHash: string): boolean {
  const actualHash = createHmac("sha256", "wonderpark-game-seed-v1").update(serverSeed).digest();
  let expectedHash: Buffer;
  try {
    expectedHash = Buffer.from(storedHash, "hex");
  } catch {
    return false;
  }
  return expectedHash.length === actualHash.length && timingSafeEqual(actualHash, expectedHash);
}

export function hashServerSeed(serverSeed: string): string {
  return createHmac("sha256", "wonderpark-game-seed-v1").update(serverSeed).digest("hex");
}

export function validateActions(
  actions: readonly GameAction[],
  inputSchema: string,
  serverSeed: string,
  durationSeconds: number
): {
  valid: boolean;
  score: number;
  maxScoreInSecond: number;
  reason?: "schema" | "sequence";
} {
  const allowed = allowedActions[inputSchema];
  if (!allowed) return { valid: false, score: 0, maxScoreInSecond: 0, reason: "schema" };

  let score = 0;
  const scoreBySecond = new Map<number, number>();
  let previousElapsed = -1;
  for (let index = 0; index < actions.length; index += 1) {
    const action = actions[index];
    if (
      !action ||
      action.sequence !== index + 1 ||
      action.elapsedMs < previousElapsed ||
      action.elapsedMs > durationSeconds * 1_000 ||
      action.challengeId !== expectedChallengeId(serverSeed, action.sequence)
    ) {
      return { valid: false, score: 0, maxScoreInSecond: 0, reason: "sequence" };
    }
    if (!allowed.has(action.action)) {
      return { valid: false, score: 0, maxScoreInSecond: 0, reason: "schema" };
    }
    previousElapsed = action.elapsedMs;
    if (successActions[inputSchema]?.has(action.action)) {
      score += 1;
      const second = Math.floor(action.elapsedMs / 1_000);
      scoreBySecond.set(second, (scoreBySecond.get(second) ?? 0) + 1);
    }
  }
  return {
    valid: true,
    score,
    maxScoreInSecond: Math.max(0, ...scoreBySecond.values())
  };
}

export function isValidFinishWindow(
  startedAt: Date,
  expiresAt: Date,
  serverNow: Date,
  clientFinishedAt: Date,
  durationSeconds: number
): boolean {
  const minimumDurationMs = durationSeconds * 900;
  const latestFinishMs = durationSeconds * 1_000 + 15_000;
  const elapsedOnServer = serverNow.getTime() - startedAt.getTime();
  const elapsedOnClient = clientFinishedAt.getTime() - startedAt.getTime();
  return elapsedOnServer >= minimumDurationMs &&
    elapsedOnServer <= latestFinishMs &&
    elapsedOnClient >= minimumDurationMs &&
    elapsedOnClient <= latestFinishMs &&
    clientFinishedAt.getTime() <= serverNow.getTime() + 5_000 &&
    serverNow <= expiresAt;
}

export function getParkDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getPeriodStart(date: Date, timeZone: string, period: "daily" | "weekly"): string {
  const parkDate = getParkDate(date, timeZone);
  if (period === "daily") return parkDate;

  const [year, month, day] = parkDate.split("-").map(Number);
  const utcDate = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  const daysSinceMonday = (utcDate.getUTCDay() + 6) % 7;
  utcDate.setUTCDate(utcDate.getUTCDate() - daysSinceMonday);
  return `${utcDate.getUTCFullYear()}-${String(utcDate.getUTCMonth() + 1).padStart(2, "0")}-${String(utcDate.getUTCDate()).padStart(2, "0")}`;
}

export function getLuckOutcome(serverSeed: string, gameId: string): string {
  const digest = createHmac("sha256", serverSeed).update(`luck:${gameId}`).digest();
  const outcomes = ["no-prize", "small-prize", "bonus-points"];
  return outcomes[digest.readUInt32BE(0) % outcomes.length] ?? "no-prize";
}

export const maximumScorePerSecond = 20;
