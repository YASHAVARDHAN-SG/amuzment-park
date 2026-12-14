import { randomBytes, randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { Router, type Request } from "express";
import type { PoolClient } from "pg";
import { requireAuth, requireRole } from "../auth.js";
import { inTransaction, pool } from "../db.js";
import {
  finishRequestSchema,
  getInputSchema,
  getLuckOutcome,
  getParkDate,
  getPeriodStart,
  hashServerSeed,
  isValidFinishWindow,
  maximumScorePerSecond,
  validateActions,
  verifyServerSeed,
  type GameAction
} from "./logic.js";

const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";
const maximumDailyPrizePoints = 20;
const dailyChallengePoints = 10;

const gameRateLimit = rateLimit({
  windowMs: 15 * 60 * 1_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.sub ?? "unauthenticated",
  message: { error: "Too many game requests. Please wait before playing again." }
});

export const gamesRouter = registerGameRoutes();

export function registerGameRoutes(router: Router = Router()): Router {
  router.get("/games", async (_req, res, next) => {
    try {
      const result = await pool.query<{
        id: string;
        slug: string;
        title: string;
        category: string;
        controls: string;
        instructions: string;
        duration_seconds: number;
        practice_available: boolean;
      }>(
        `SELECT id, slug, title, category, controls, instructions,
                duration_seconds, practice_available
         FROM games WHERE active = TRUE ORDER BY category, title`
      );
      res.json({
        games: result.rows.map((game) => ({
          id: game.slug,
          title: game.title,
          category: game.category,
          controls: game.controls,
          instructions: game.instructions,
          durationSeconds: game.duration_seconds,
          practiceAvailable: game.practice_available
        }))
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/games/:id/sessions",
    requireAuth,
    requireRole("visitor"),
    gameRateLimit,
    async (req, res, next) => {
      const input = startRequest(req);
      if (!input) {
        res.status(400).json({ error: "Choose practice or ranked mode to start a game." });
        return;
      }
      if (!req.auth) {
        res.status(401).json({ error: "Sign in to continue." });
        return;
      }
      const userId = req.auth.sub;

      try {
        const started = await inTransaction(async (client) => {
          const found = await client.query<{
            id: string;
            title: string;
            category: string;
            controls: string;
            instructions: string;
            duration_seconds: number;
            practice_available: boolean;
            config: unknown;
          }>(
            `SELECT id, title, category, controls, instructions,
                    duration_seconds, practice_available, config
             FROM games WHERE slug = $1 AND active = TRUE`,
            [req.params.id]
          );
          const game = found.rows[0];
          if (!game) return { kind: "not_found" as const };
          if (input.mode === "practice" && !game.practice_available) {
            return { kind: "practice_unavailable" as const };
          }

          await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [
            userId,
            game.id
          ]);
          await client.query(
            `UPDATE game_sessions
             SET status = 'expired', finished_at = NOW()
             WHERE user_id = $1 AND game_id = $2 AND status = 'active' AND expires_at <= NOW()`,
            [userId, game.id]
          );
          const active = await client.query(
            `SELECT id FROM game_sessions
             WHERE user_id = $1 AND game_id = $2 AND status = 'active'
             LIMIT 1`,
            [userId, game.id]
          );
          if (active.rowCount) return { kind: "active_session" as const };

          const sessionId = randomUUID();
          const serverSeed = randomBytes(32).toString("hex");
          const saved = await client.query<{ started_at: Date; expires_at: Date }>(
            `INSERT INTO game_sessions
               (id, game_id, user_id, mode, server_seed_hash, expires_at, result)
             VALUES
               ($1, $2, $3, $4, $5, NOW() + ($6 * INTERVAL '1 second'), $7::JSONB)
             RETURNING started_at, expires_at`,
            [
              sessionId,
              game.id,
              userId,
              input.mode,
              hashServerSeed(serverSeed),
              game.duration_seconds + 15,
              JSON.stringify({ serverSeed })
            ]
          );
          const session = saved.rows[0];
          if (!session) throw new Error("Game session creation returned no session");

          const configured = game.config && typeof game.config === "object" && !Array.isArray(game.config)
            ? game.config as Record<string, unknown>
            : {};
          return {
            kind: "started" as const,
            sessionId,
            serverSeed,
            startedAt: session.started_at,
            expiresAt: session.expires_at,
            gameConfig: {
              ...configured,
              durationSeconds: game.duration_seconds,
              actionProtocol: "seeded-actions-v1"
            }
          };
        });

        if (started.kind === "not_found") {
          res.status(404).json({ error: "That game could not be found." });
        } else if (started.kind === "practice_unavailable") {
          res.status(409).json({ error: "Practice mode is not available for this game." });
        } else if (started.kind === "active_session") {
          res.status(409).json({ error: "Finish your current session before starting another." });
        } else {
          res.status(201).json({
            sessionId: started.sessionId,
            serverSeed: started.serverSeed,
            startedAt: started.startedAt.toISOString(),
            expiresAt: started.expiresAt.toISOString(),
            gameConfig: started.gameConfig
          });
        }
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/games/sessions/:sessionId/finish",
    requireAuth,
    requireRole("visitor"),
    gameRateLimit,
    async (req, res, next) => {
      if (!req.auth) {
        res.status(401).json({ error: "Sign in to continue." });
        return;
      }
      const input = finishRequestSchema.safeParse(req.body);
      if (!input.success) {
        res.status(400).json({ error: "Submit a valid action history and finish time." });
        return;
      }
      if (!isUuid(req.params.sessionId)) {
        res.status(404).json({ error: "That game session could not be found." });
        return;
      }
      const userId = req.auth.sub;

      try {
        const finished = await inTransaction(async (client) => {
          const loaded = await client.query<{
            id: string;
            game_id: string;
            user_id: string;
            mode: "practice" | "ranked";
            status: "active" | "completed" | "expired" | "rejected";
            server_seed_hash: string;
            started_at: Date;
            expires_at: Date;
            result: unknown;
            slug: string;
            duration_seconds: number;
            config: unknown;
          }>(
            `SELECT gs.id, gs.game_id, gs.user_id, gs.mode, gs.status,
                    gs.server_seed_hash, gs.started_at, gs.expires_at, gs.result,
                    g.slug, g.duration_seconds, g.config
             FROM game_sessions gs
             JOIN games g ON g.id = gs.game_id
             WHERE gs.id = $1
             FOR UPDATE OF gs`,
            [req.params.sessionId]
          );
          const session = loaded.rows[0];
          if (!session || session.user_id !== userId) return { kind: "not_found" as const };
          if (session.status !== "active") return { kind: "conflict" as const, reason: "replayed" };

          const serverNowResult = await client.query<{ server_now: Date }>("SELECT NOW() AS server_now");
          const serverNow = serverNowResult.rows[0]?.server_now ?? new Date();
          if (serverNow > session.expires_at) {
            await client.query(
              "UPDATE game_sessions SET status = 'expired', finished_at = $2 WHERE id = $1",
              [session.id, serverNow]
            );
            return { kind: "conflict" as const, reason: "expired" };
          }

          const sessionResult = readJsonObject(session.result);
          const serverSeed = typeof sessionResult.serverSeed === "string" ? sessionResult.serverSeed : "";
          const clientFinishedAt = new Date(input.data.clientFinishedAt);
          const inputSchema = getInputSchema(session.config);
          const validated = validateActions(
            input.data.actions as GameAction[],
            inputSchema,
            serverSeed,
            session.duration_seconds
          );
          if (validated.reason === "schema") return { kind: "malformed" as const };
          const scoreIsPossible = validated.maxScoreInSecond <= maximumScorePerSecond;
          const timeIsPossible = isValidFinishWindow(
            session.started_at,
            session.expires_at,
            serverNow,
            clientFinishedAt,
            session.duration_seconds
          );

          if (
            !serverSeed ||
            !verifyServerSeed(serverSeed, session.server_seed_hash) ||
            !validated.valid ||
            !scoreIsPossible ||
            !timeIsPossible
          ) {
            await client.query(
              `UPDATE game_sessions
               SET status = 'rejected', finished_at = $2, result = $3::JSONB
               WHERE id = $1`,
              [session.id, serverNow, JSON.stringify({ rejection: "invalid_session_result" })]
            );
            return { kind: "conflict" as const, reason: "invalid" };
          }

          for (const action of input.data.actions) {
            await client.query(
              `INSERT INTO game_session_actions
                 (session_id, action_number, action_data, client_action_at)
               VALUES ($1, $2, $3::JSONB, $4 + ($5 * INTERVAL '1 millisecond'))`,
              [
                session.id,
                action.sequence,
                JSON.stringify(action),
                session.started_at,
                action.elapsedMs
              ]
            );
          }

          const eligible = session.mode === "ranked";
          let pointsAwarded = 0;
          if (eligible) {
            pointsAwarded = await awardRankedGamePoints(
              client,
              userId,
              getParkDate(serverNow, parkTimeZone)
            );
          }

          const scoreId = randomUUID();
          const parkDate = getParkDate(serverNow, parkTimeZone);
          const luckOutcome = inputSchema === "server-luck-v1"
            ? getLuckOutcome(serverSeed, session.game_id)
            : undefined;
          await client.query(
            `INSERT INTO game_scores
               (id, session_id, game_id, user_id, score, points_awarded,
                leaderboard_eligible, achieved_at, park_date, validation_details)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::JSONB)`,
            [
              scoreId,
              session.id,
              session.game_id,
              userId,
              validated.score,
              pointsAwarded,
              eligible,
              serverNow,
              parkDate,
              JSON.stringify({
                actionCount: input.data.actions.length,
                inputSchema,
                ...(luckOutcome ? { luckOutcome } : {})
              })
            ]
          );

          const best = await client.query<{ best_score: number | null }>(
            `SELECT MAX(score) AS best_score FROM game_scores
             WHERE user_id = $1 AND game_id = $2 AND leaderboard_eligible = TRUE`,
            [userId, session.game_id]
          );
          const bestScore = best.rows[0]?.best_score ?? validated.score;
          const response = {
            score: validated.score,
            pointsAwarded,
            bestScore,
            leaderboardEligible: eligible
          };
          await client.query(
            `UPDATE game_sessions
             SET status = 'completed', finished_at = $2, result = $3::JSONB
             WHERE id = $1`,
            [
              session.id,
              serverNow,
              JSON.stringify({ ...response, ...(luckOutcome ? { luckOutcome } : {}) })
            ]
          );
          return { kind: "completed" as const, response };
        });

        if (finished.kind === "not_found") {
          res.status(404).json({ error: "That game session could not be found." });
        } else if (finished.kind === "malformed") {
          res.status(400).json({ error: "The action history does not match this game's action schema." });
        } else if (finished.kind === "conflict") {
          const message = finished.reason === "expired"
            ? "That game session has expired."
            : finished.reason === "replayed"
              ? "That game session has already been finished."
              : "The game result could not be verified.";
          res.status(409).json({ error: message });
        } else {
          res.json(finished.response);
        }
      } catch (error) {
        next(error);
      }
    }
  );

  router.get("/games/:id/leaderboard", async (req, res, next) => {
    const period = req.query.period;
    if (period !== "daily" && period !== "weekly" && period !== "all-time") {
      res.status(400).json({ error: "Choose daily, weekly, or all-time for the leaderboard period." });
      return;
    }

    try {
      const game = await pool.query<{ id: string; slug: string }>(
        "SELECT id, slug FROM games WHERE slug = $1 AND active = TRUE",
        [req.params.id]
      );
      const gameRow = game.rows[0];
      if (!gameRow) {
        res.status(404).json({ error: "That game could not be found." });
        return;
      }

      const values: unknown[] = [gameRow.id];
      let periodFilter = "";
      if (period === "daily" || period === "weekly") {
        const startDate = getPeriodStart(new Date(), parkTimeZone, period);
        values.push(startDate);
        periodFilter = period === "daily" ? "AND park_date = $2::DATE" : "AND park_date >= $2::DATE";
      }
      const entries = await pool.query<{
        rank: string;
        display_name: string;
        score: number;
        achieved_at: Date;
      }>(
        `WITH best_per_user AS (
           SELECT DISTINCT ON (gs.user_id)
                  gs.user_id, users.name AS display_name, gs.score, gs.achieved_at
           FROM game_scores gs
           JOIN users ON users.id = gs.user_id
           WHERE gs.game_id = $1 AND gs.leaderboard_eligible = TRUE ${periodFilter}
           ORDER BY gs.user_id, gs.score DESC, gs.achieved_at ASC
         )
         SELECT ROW_NUMBER() OVER (ORDER BY score DESC, achieved_at ASC) AS rank,
                display_name, score, achieved_at
         FROM best_per_user
         ORDER BY score DESC, achieved_at ASC
         LIMIT 100`,
        values
      );
      res.json({
        gameId: gameRow.slug,
        period,
        entries: entries.rows.map((entry) => ({
          rank: Number(entry.rank),
          displayName: entry.display_name,
          score: entry.score,
          achievedAt: entry.achieved_at.toISOString()
        }))
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function startRequest(req: Request): { mode: "practice" | "ranked" } | null {
  const parsed = req.body && typeof req.body === "object"
    ? req.body as Record<string, unknown>
    : {};
  if (Object.keys(parsed).length !== 1 || (parsed.mode !== "practice" && parsed.mode !== "ranked")) {
    return null;
  }
  return { mode: parsed.mode };
}

async function awardRankedGamePoints(
  client: PoolClient,
  userId: string,
  parkDate: string
): Promise<number> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [userId, parkDate]);
  const awarded = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(points_awarded), 0)::TEXT AS total
     FROM game_scores WHERE user_id = $1 AND park_date = $2::DATE`,
    [userId, parkDate]
  );
  let remaining = Math.max(0, maximumDailyPrizePoints - Number(awarded.rows[0]?.total ?? 0));
  const basePoints = Math.min(1, remaining);
  remaining -= basePoints;
  let challengePoints = 0;

  const challenge = await client.query<{ id: string }>(
    `SELECT id FROM reward_challenges
     WHERE slug = 'daily-ranked-game' AND active = TRUE
       AND (starts_on IS NULL OR starts_on <= $1::DATE)
       AND (ends_on IS NULL OR ends_on >= $1::DATE)
     FOR UPDATE`,
    [parkDate]
  );
  const challengeId = challenge.rows[0]?.id;
  if (challengeId) {
    const progress = await client.query<{ completed_at: Date | null }>(
      `SELECT completed_at FROM user_challenge_progress
       WHERE user_id = $1 AND challenge_id = $2 AND challenge_date = $3::DATE
       FOR UPDATE`,
      [userId, challengeId, parkDate]
    );
    if (!progress.rows[0]) {
      challengePoints = Math.min(dailyChallengePoints, remaining);
      await client.query(
        `INSERT INTO user_challenge_progress
           (user_id, challenge_id, challenge_date, progress, completed_at, points_awarded)
         VALUES ($1, $2, $3::DATE, 1, NOW(), $4)`,
        [userId, challengeId, parkDate, challengePoints]
      );
    } else if (!progress.rows[0].completed_at) {
      challengePoints = Math.min(dailyChallengePoints, remaining);
      await client.query(
        `UPDATE user_challenge_progress
         SET progress = GREATEST(progress, 1), completed_at = NOW(),
             points_awarded = $4, updated_at = NOW()
         WHERE user_id = $1 AND challenge_id = $2 AND challenge_date = $3::DATE`,
        [userId, challengeId, parkDate, challengePoints]
      );
    }
  }

  const totalPoints = basePoints + challengePoints;
  if (totalPoints > 0) {
    await client.query(
      `INSERT INTO rewards (user_id, points)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE
       SET points = rewards.points + EXCLUDED.points, updated_at = NOW()`,
      [userId, totalPoints]
    );
  }
  return totalPoints;
}

function readJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function isUuid(value: string | undefined): value is string {
  return value !== undefined &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
