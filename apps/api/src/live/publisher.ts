import { inTransaction, pool } from "../db.js";
import type { LiveEventData, LiveEventName } from "./types.js";

async function publish<K extends Exclude<LiveEventName, "hold.expiring">>(
  eventName: K,
  data: LiveEventData[K]
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO live_event_replay (event_name, data)
     VALUES ($1, $2::jsonb)
     RETURNING id::text AS id`,
    [eventName, JSON.stringify(data)]
  );
  return result.rows[0]!.id;
}

export function publishRideUpdated(data: LiveEventData["ride.updated"]): Promise<string> {
  return publish("ride.updated", data);
}

export function publishCapacityUpdated(data: LiveEventData["capacity.updated"]): Promise<string> {
  return publish("capacity.updated", data);
}

export function publishLeaderboardUpdated(
  data: LiveEventData["leaderboard.updated"]
): Promise<string> {
  return publish("leaderboard.updated", data);
}

export async function publishHoldExpiring(
  ownerUserId: string,
  data: LiveEventData["hold.expiring"]
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO live_event_replay (event_name, data, owner_user_id)
     VALUES ('hold.expiring', $1::jsonb, $2)
     RETURNING id::text AS id`,
    [JSON.stringify(data), ownerUserId]
  );
  return result.rows[0]!.id;
}

export async function publishUpcomingHoldExpiries(withinSeconds = 300): Promise<number> {
  if (!Number.isInteger(withinSeconds) || withinSeconds < 1 || withinSeconds > 3600) {
    throw new RangeError("withinSeconds must be an integer from 1 to 3600");
  }

  return inTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('wonderpark-hold-expiry-publisher'))");
    const result = await client.query(
      `INSERT INTO live_event_replay (event_name, data, owner_user_id)
       SELECT 'hold.expiring',
              jsonb_build_object('bookingId', b.id::text, 'expiresAt', b.expires_at),
              b.user_id
       FROM bookings b
       WHERE b.status = 'pending'
         AND b.expires_at > NOW()
         AND b.expires_at <= NOW() + ($1 * INTERVAL '1 second')
         AND NOT EXISTS (
           SELECT 1
           FROM live_event_replay e
           WHERE e.event_name = 'hold.expiring'
             AND e.owner_user_id = b.user_id
             AND e.data->>'bookingId' = b.id::text
         )`,
      [withinSeconds]
    );
    return result.rowCount ?? 0;
  });
}
