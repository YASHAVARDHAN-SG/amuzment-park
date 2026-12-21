# Live API integration

The API host must apply `apps/api/db/migrations/006_live_event_replay.sql` before mounting the live router. Mount `liveRouter` on the existing `/api` router (for example, `apiRouter.use(liveRouter)`) before the API error handler. It defines `GET /api/live/stream`; its polling reads PostgreSQL as the replay source of truth, so all API instances can serve the same persisted events.

After committing each corresponding state change, call and await the publisher:

- ride status/wait update: `publishRideUpdated({ ride })`
- capacity change: `publishCapacityUpdated({ date, ticketTypes })`
- ranked leaderboard change: `publishLeaderboardUpdated({ gameId, period, entries })`
- an owner-visible hold warning: `publishHoldExpiring(ownerUserId, { bookingId, expiresAt })`

Schedule `publishUpcomingHoldExpiries()` at least once per minute to announce pending bookings expiring within five minutes. Its database insert is idempotent per booking. Publishers must run after the business transaction commits; publishing failure should be logged/retried without changing the already-committed business result. Avoid forwarding other visitors' private payloads.

The stream accepts an optional visitor JWT only in the `Authorization` header and uses `Last-Event-ID` for replay. It polls once per second, sends 15-second heartbeats, and caps each process at 500 connections and 10 per remote address. If replay has been pruned, the response sets `X-Live-Replay-Available: false`; refresh snapshots before relying on subsequent events. The migration defines no retention policy, so do not prune replay rows without coordinating snapshot refreshes and replay cursors.
