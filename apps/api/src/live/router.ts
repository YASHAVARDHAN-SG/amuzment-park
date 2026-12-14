import type { Request, Response } from "express";
import { Router } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";
import { encodeEventCursor, encodeLiveEvent, parseEventCursor } from "./protocol.js";
import type { StoredLiveEvent } from "./types.js";

const maximumConnections = 500;
const maximumConnectionsPerAddress = 10;
const pollIntervalMs = 1000;
const heartbeatIntervalMs = 15_000;
const replayBatchSize = 250;
const activeAddresses = new Map<string, number>();
let activeConnections = 0;

export const liveRouter = Router();

liveRouter.get("/live/stream", async (request, response) => {
  const ownerUserId = getOptionalVisitorId(request, response);
  if (ownerUserId === undefined && response.headersSent) return;

  const cursorHeader = request.header("last-event-id");
  const requestedCursor = parseEventCursor(cursorHeader);
  if (cursorHeader !== undefined && requestedCursor === null) {
    response.status(400).json({ error: "The live event cursor is invalid." });
    return;
  }

  const address = request.ip || request.socket.remoteAddress || "unknown";
  if (
    activeConnections >= maximumConnections ||
    (activeAddresses.get(address) ?? 0) >= maximumConnectionsPerAddress
  ) {
    response.status(503).json({ error: "The live stream is at capacity. Reconnect shortly." });
    return;
  }

  activeConnections += 1;
  activeAddresses.set(address, (activeAddresses.get(address) ?? 0) + 1);
  let released = false;
  const releaseConnection = () => {
    if (released) return;
    released = true;
    activeConnections -= 1;
    const remaining = (activeAddresses.get(address) ?? 1) - 1;
    if (remaining === 0) activeAddresses.delete(address);
    else activeAddresses.set(address, remaining);
  };

  let latestId: string;
  let earliestId: string;
  try {
    const result = await pool.query<{ latest_id: string; earliest_id: string }>(
      `SELECT COALESCE(MAX(id), 0)::text AS latest_id,
              COALESCE(MIN(id), 0)::text AS earliest_id
       FROM live_event_replay`
    );
    latestId = result.rows[0]!.latest_id;
    earliestId = result.rows[0]!.earliest_id;
  } catch {
    releaseConnection();
    response.status(503).json({ error: "The live stream is temporarily unavailable." });
    return;
  }

  let cursor = requestedCursor ?? BigInt(latestId);
  const replayUnavailable = requestedCursor !== null &&
    BigInt(earliestId) > 0n &&
    requestedCursor < BigInt(earliestId) - 1n;
  if (replayUnavailable) cursor = BigInt(latestId);

  response.status(200);
  response.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "X-Live-Replay-Available": replayUnavailable ? "false" : "true"
  });
  response.flushHeaders();
  if (replayUnavailable) response.write(encodeEventCursor(cursor.toString()));

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed && !response.destroyed && !response.writableNeedDrain) response.write(": heartbeat\n\n");
  }, heartbeatIntervalMs);

  request.on("aborted", () => {
    closed = true;
    clearInterval(heartbeat);
    releaseConnection();
  });
  response.on("close", () => {
    closed = true;
    clearInterval(heartbeat);
    releaseConnection();
  });

  try {
    while (!closed && !response.destroyed) {
      const result = await pool.query<StoredLiveEvent>(
        `SELECT id::text AS id, event_name, data, owner_user_id
         FROM live_event_replay
         WHERE id > $1
         ORDER BY id ASC
         LIMIT $2`,
        [cursor.toString(), replayBatchSize]
      );
      for (const event of result.rows) {
        cursor = BigInt(event.id);
        if (event.event_name === "hold.expiring" && event.owner_user_id !== ownerUserId) {
          response.write(encodeEventCursor(event.id));
          continue;
        }
        response.write(encodeLiveEvent(event.id, event.event_name, event.data));
      }
      if (result.rows.length === replayBatchSize) continue;
      await delay(pollIntervalMs);
    }
  } catch {
    if (!response.destroyed) response.end();
  } finally {
    clearInterval(heartbeat);
    releaseConnection();
  }
});

function getOptionalVisitorId(request: Request, response: Response): string | null | undefined {
  const authorization = request.header("authorization");
  if (authorization === undefined) return null;
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  const secret = process.env.JWT_SECRET;
  if (!match || !secret || secret.length < 32) {
    response.status(401).json({ error: "The bearer token is invalid." });
    return undefined;
  }
  try {
    const payload = jwt.verify(match[1]!, secret);
    if (
      typeof payload === "string" ||
      typeof payload.sub !== "string" ||
      payload.role !== "visitor" ||
      payload.tokenUse !== undefined ||
      payload.authMethod !== undefined
    ) {
      response.status(401).json({ error: "The bearer token is invalid." });
      return undefined;
    }
    return payload.sub;
  } catch {
    response.status(401).json({ error: "The bearer token is invalid." });
    return undefined;
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
