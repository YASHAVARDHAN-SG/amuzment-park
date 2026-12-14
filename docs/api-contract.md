# WonderPark API contract

This is the source of truth for browser-to-API routes, request and response
shapes, errors, and live events. The base path is `/api`. Requests and responses
use JSON unless a route says otherwise. Currency is USD; money is integer cents.
Dates are `YYYY-MM-DD` in `PARK_TIME_ZONE`, never the server's local zone.

## Common rules

Bearer tokens use `Authorization: Bearer <token>`. Roles are `visitor`,
`operator`, and `admin`; endpoints are public only where marked. JSON errors
are `{ "error": "Human-readable message" }`.

| Status | Meaning |
| --- | --- |
| `400` | Malformed request or invalid field; no state is changed. |
| `401` | Missing, invalid, expired, or insufficient-stage token. |
| `403` | Authenticated role is not permitted. |
| `404` | Resource does not exist or is not owned by the caller. |
| `409` | State conflict, expired resource, capacity conflict, replay, or rejected business rule. |
| `429` | Per-IP or per-user request limit exceeded. |
| `500` | Unexpected server failure; response does not contain internal details. |
| `503` | Required integration is not configured or ready. |

Unexpected errors are logged as structured JSON with request IDs. Secrets,
credentials, payment-card data, and internal SQL are never returned.

Registration and visitor login share a per-IP limit of 20 attempts per
15-minute window. A visitor can have at most three active unpaid holds. Game
session creation and finish requests are rate-limited per visitor and game.

## Health and operations

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /health/live` | Public | None | `200 { "status": "ok" }` if the process is alive. | `500` if the process cannot serve requests. |
| `GET /health/ready` | Public | None | `200 { "status": "ok" }` when PostgreSQL is reachable and migrations are current. | `503 { "error": "Service is not ready." }` otherwise. |
| `GET /health` | Public, legacy alias | None | Same as `/health/ready`. | Same as `/health/ready`. |
| `GET /metrics` | Internal | None | `200` Prometheus text format; request, booking, game-score, and live-connection metrics. | `500` on collection failure. |

## Authentication and staff identity

`User` is `{ id, name, email, role }`; password hashes and MFA secrets are
never returned.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /auth/register` | Public | `{ name, email, password }`; name 2–100 chars, valid email, password 10–72 chars. | `201 { token, user: User }`. | `400`, `409` duplicate email, `429`. |
| `POST /auth/login` | Public | `{ email, password }`. | `200 { token, user: User }`. | `400`, `401` invalid credentials, `403` admin must use MFA, `429`. |
| `POST /auth/admin/google` | Public | `{ credential }`. | `200 { challengeToken, stage: "enroll" | "verify" }`. | `400`, `401`, `403`, `429`, `503` if Google/MFA is not configured. |
| `POST /auth/admin/mfa/setup` | Enroll challenge | Empty body; challenge bearer token. | `200 { secret, qrCodeDataUrl }`. | `401`, `403`, `409`, `429`, `503`. |
| `POST /auth/admin/mfa/confirm` | Enroll challenge | `{ code }`, six digits. | `200 { token, user: User }`. | `400`, `401`, `403`, `409`, `429`, `503`. |
| `POST /auth/admin/mfa/verify` | Verify challenge | `{ code }`, six digits. | `200 { token, user: User }`. | `400`, `401`, `403`, `409`, `429`, `503`. |
| `POST /staff/operators/invitations` | Admin | `{ name, email }`. | `201 { invitationId, inviteToken, expiresAt }`; token is one-time and expires in 24 hours. | `400`, `401`, `403`, `409` duplicate/account exists, `429`. |
| `POST /auth/operator/invitations/accept` | Public | `{ inviteToken, password }`. | `201 { token, user: User }` with `role: "operator"`. | `400`, `401`, `409` used/expired invitation, `429`. |
| `DELETE /staff/operators/invitations/:id` | Admin | Invitation UUID in path; empty body. | `204` invitation revoked. | `401`, `403`, `404` unknown/already accepted invitation. |

Visitor tokens are valid for eight hours. Admin tokens require Google identity
and authenticator MFA. Operator invitation tokens are single-use.

## Catalog, rides, and availability

`TicketType` is
`{ id, slug, name, description, price_cents, daily_capacity, admissions_per_pass }`.
`Ride` is
`{ id, slug, name, category, minimum_height_cm, status, estimated_wait_mins, updated_at }`.
`AddOn` is `{ id, slug, name, description, price_cents, per_admission }`.
The seeded demo add-ons are `fast-pass`, `parking`, and `meal-combo`.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /ticket-types` | Public | None | `200 { ticketTypes: TicketType[] }`, active products only. | `500`. |
| `GET /add-ons` | Public | None | `200 { addOns: AddOn[] }`, active products only. | `500`. |
| `GET /rides` | Public | None | `200 { rides: Ride[] }`. | `500`. |
| `GET /availability?date=YYYY-MM-DD` | Public | One park-local date. | `200 { date, ticketTypes: [{ id, remainingAdmissions, available }] }`. | `400` invalid/past date, `500`. |

Availability subtracts confirmed admissions and unexpired holds, counts
`quantity * admissions_per_pass`, and never reports negative capacity. Expired
holds are marked expired while availability and booking lists are read, as well
as during booking creation. Capacity is rechecked and locked transactionally
when a hold is created; browsing availability is not a reservation.

## Booking and payment

`BookingSummary` is
`{ id, visit_date, quantity, guest_count, total_cents, status, expires_at, ticket_name }`.
Status is `pending`, `confirmed`, `expired`, or `cancelled`. A ticket is
`{ id, token, usedAt }`.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /bookings` | Visitor | `{ ticketTypeId, visitDate, quantity, guests, addOns?, promoCode? }`. Each guest is `{ name, email }`; guest count must equal admissions. Each add-on is `{ addOnId, quantity }`. | `201 { booking: { id, status: "pending", totalCents, currency: "usd", expiresAt } }`. Hold remains temporary until Checkout starts. | `400` invalid fields/date, `401`, `409` unavailable product/promo/capacity, `429` active-hold limit, `503` Stripe not configured. |
| `POST /bookings/:id/checkout` | Booking owner | Empty body. | `200 { checkoutUrl, expiresAt }`; Stripe test-mode session expiry and booking hold deadline are identical, 30 minutes from session creation. | `401`, `404`, `409` expired/too-late hold, `429`, `503`. |
| `GET /me/bookings` | Visitor | None. | `200 { bookings: BookingSummary[] }`; `visit_date` and `expires_at` are serialized consistently; includes `tickets: Ticket[]`. | `401`, `500`. |
| `GET /bookings/:id` | Booking owner | None. | `200 { booking: BookingSummary, guests, addOns, promo, tickets }`. | `401`, `404`, `500`. |
| `POST /bookings/:id/cancel` | Booking owner | `{ reason? }`. | `200 { booking, refund: { status, amountCents } }`. A pending hold is released; a confirmed unused booking cancelled at least 24 hours before `visit_date` at 00:00 in `PARK_TIME_ZONE` is fully refunded. | `400`, `401`, `404`, `409` used ticket/inside cutoff, `503` Stripe unavailable. |
| `POST /bookings/:id/reschedule` | Booking owner | `{ visitDate }`. | `200 { booking }`; one reschedule to the same ticket type and quantity is allowed at least 24 hours before the original `visit_date` at 00:00 in `PARK_TIME_ZONE`, subject to availability. | `400`, `401`, `404`, `409` cutoff/capacity/already rescheduled. |
| `POST /promotions/validate` | Visitor | `{ code, ticketTypeId, visitDate, quantity }`. | `200 { code, discountCents, eligible }`; server computes discount. | `400`, `401`, `404` unknown code, `409` inactive/expired/ineligible, `429`. |
| `POST /webhooks/stripe` | Stripe signature | Raw Stripe event body and `Stripe-Signature` header. | `200 { received: true }`; duplicate events are idempotent. | `400` invalid signature, `500` retryable processing failure, `503` webhook is not configured. |

All prices, add-ons, promotions, and reward discounts are recalculated by the
server. Promotions apply to ticket subtotal only, are not stackable, and cannot
reduce a booking below zero. Demo codes use a 10% ticket discount. Unused
confirmed bookings cancelled before the cutoff receive a Stripe test refund;
pending Checkout sessions are expired before releasing their hold. Payments
arriving after hold expiry are refunded and never issue tickets.

Stripe's minimum Checkout lifetime is 30 minutes. Checkout creation happens
immediately after the hold is established; its `expires_at` is the authoritative
hold deadline returned to the browser. The service refuses to create a Checkout
session if it cannot align the 30-minute Stripe minimum with the booking hold.
Webhook processing is idempotent by Stripe event ID and booking state. QR
tickets are created only after verified paid completion, one per admission.

## Ticket admission

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /entries/validate` | Operator, admin | `{ token }`, UUID from ticket QR. | `200 { message, entryId, enteredAt }`; each token is admitted once. | `400` malformed QR, `401`, `403`, `404` unknown ticket, `409` unpaid/wrong-day/used/early Twilight Pass, `500`. |

Admission is valid only on the ticket's visit date in `PARK_TIME_ZONE`.
Twilight Pass entry starts at 16:00 local time. Each operator action is audited.

## Games, scores, and leaderboards

`GameDefinition` is
`{ id, title, category, controls, instructions, durationSeconds, practiceAvailable }`;
`id` is the stable slug used in route paths.
Games are Whack-a-Mole, Balloon Pop, Ring Toss, Target Shoot, Basketball
Shootout, Memory Match, Prize Wheel, Scratch Card, Claw Machine, Mini Kart
Racer, and Park Trivia. Skill rounds last 60 seconds with rising difficulty,
practice mode, pause, and mouse/touch/keyboard controls. Luck outcomes are
generated and validated by the server, not trusted from browser input.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /games` | Public | None. | `200 { games: GameDefinition[] }`. | `500`. |
| `POST /games/:id/sessions` | Visitor | `{ mode: "practice" | "ranked" }`. | `201 { sessionId, serverSeed, startedAt, expiresAt, gameConfig }`; seed is bound to the visitor/session. | `400`, `401`, `404` unknown game, `409` concurrent/rate-limited session, `429`. |
| `POST /games/sessions/:sessionId/finish` | Session owner | `{ actions, clientFinishedAt }`; action schema is game-specific; no client-supplied score or prize is accepted. | `200 { score, pointsAwarded, bestScore, leaderboardEligible }`. | `400` malformed actions, `401`, `404` unowned session, `409` expired/replayed/invalid/impossible score, `429`. |
| `GET /games/:id/leaderboard?period=daily\|weekly\|all-time` | Public | Game ID and period. | `200 { gameId, period, entries: [{ rank, displayName, score, achievedAt }] }`. | `400`, `404`, `500`. |

Ranked sessions are single-use and bounded by server start/expiry times.
Server-side replay validation enforces maximum score per second, minimum round
duration, challenge/action sequence, daily prize caps, and deterministic
server-controlled luck results. Practice scores do not appear on leaderboards
and award no redeemable points. Daily and weekly boundaries use
`PARK_TIME_ZONE`; public names never expose email.

## Rewards

`GET /me/rewards` returns
`{ points, streak, badges, challenges, redemptions }`. Dates and streak days
use `PARK_TIME_ZONE`. Points are awarded only from verified bookings, admissions
and ranked game results.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /me/rewards` | Visitor | None. | `200 { points, streak, badges, challenges, redemptions }`. | `401`, `500`. |
| `POST /rewards/redeem` | Visitor | `{ rewardId }`. | `201 { redemption: { id, promoCode, discountCents, expiresAt } }`; issued code is single-use at checkout. | `400`, `401`, `404`, `409` insufficient points/ineligible, `429`. |

The demo earns one point per completed ranked game and one point per paid
admission; daily challenge completion awards a 10-point bonus, capped at 20
prize points per park-local day. A 100-point redemption issues a server-side
10% ticket promo code. Badges and streaks are awarded once and have no cash
value.

## Staff and live updates

`GET /admin/summary` returns
`{ ticketsSold, revenueCents, visitorsToday, gamePlaysToday, gamePointsToday, rides }`.
`GET /staff/operations` (operator/admin) returns
`{ capacity: [{ date, soldAdmissions, remainingAdmissions }], entriesToday, rides }`.
`PATCH /admin/rides/:id` (operator/admin) accepts
`{ status: "open" | "maintenance" | "closed", estimatedWaitMins: 0..240 }`
and returns `{ ride }`. All these routes return `401` for no/invalid token,
`403` for an insufficient role, `404` for an unknown ride, and `500` on
unexpected database errors.

| Method and path | Access | Request | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /live/stream` | Public ride/capacity events; optional visitor bearer for owner-only events | `Accept: text/event-stream`; optional `Last-Event-ID`; authenticated clients send a bearer token in the request header. | `200 text/event-stream`, heartbeat every 15 seconds, replay after last event when retained; otherwise client refreshes snapshots. | `401` invalid bearer, `503` stream unavailable, connection closes and client reconnects with backoff. |

Each SSE event has a monotonically increasing `id`, an `event` name, and a JSON
`data` body. Clients use a fetch-based SSE reader so an optional bearer token
can be sent without placing credentials in a URL. The only event names are:

| Event | JSON data |
| --- | --- |
| `ride.updated` | `{ ride: Ride }`. |
| `capacity.updated` | `{ date, ticketTypes: [{ id, remainingAdmissions, available }] }`. |
| `hold.expiring` | `{ bookingId, expiresAt }`, sent only to that booking owner's authenticated stream; never exposes another visitor's booking. |
| `leaderboard.updated` | `{ gameId, period, entries }`. |

The event store is PostgreSQL-backed so API instances can publish consistently.
Clients reconnect with backoff, use a polling fallback, and refresh a snapshot
after a missed event. Operator changes must reach connected browsers within
two seconds. Live streams are rate-limited per connection and emit no personal
data.
