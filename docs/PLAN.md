# WonderPark implementation plan

## Merge order

This plan follows the ownership boundaries in the project brief. Changes to a
different owner's path require Lead approval. The API contract is the gate:
frontend feature work begins only after `docs/api-contract.md` is agreed.

| Wave | Owners | Deliverables | Depends on |
| --- | --- | --- | --- |
| 0. Shared contracts | Lead, Product/UX, Art Director, Booking API, Payments, Games API | API contract, user journeys/acceptance criteria, design tokens/theme, game IDs/input rules | Existing source audit |
| 1. Data and API foundations | Database Architect, Security/Auth, DevOps Readiness | Additive ordered migrations, migration runner, input/auth hardening, health/readiness, metrics/logging and environment validation | Wave 0 |
| 2. Transactional APIs | Booking API, Payments/Ticketing | Availability, holds, add-ons/promos/guests, cancellation/reschedule, Stripe idempotency/refunds, QR issuance | Wave 1 |
| 3. Shared live and game APIs | Real-time, Games Backend | PostgreSQL-backed event stream, replay/reconnect contract, server-seeded sessions, score validation/leaderboards/reward events | Wave 1 |
| 4. Frontend foundations | Frontend Architect, Art Director | Route shell, lazy loading, data cache/error boundaries, reusable tokenized components, day/night theme | Waves 0 and 1 |
| 5. Visitor features | Booking Experience, Live Park, Games A/B, Rewards, Motion/FX | Four-step mobile booking, live park/map, eleven games, rewards profile/challenges, reduced-motion effects | Waves 2–4 |
| 6. Staff and quality | Security/Auth, QA, Accessibility, Performance/Reliability, DevOps Docs | Operator/admin tools and audit log, automated API/E2E/accessibility/load tests, performance checks, setup/changelog/docs | Waves 2–5 |

## Integration gates

1. Contract review must settle every route, request, response, error, timezone
   rule, event shape, game result rule, and money unit before frontend feature
   implementation.
2. Migrations must run on both an empty PostgreSQL database and a copy of the
   current schema without dropping or rewriting existing data.
3. Booking and payment APIs must pass capacity-concurrency, duplicate-webhook,
   delayed-payment, refund, and one-time-admission tests before booking UI
   integration.
4. Game sessions and score validation must reject replayed and impossible
   results before leaderboard UI integration.
5. Live events must persist/replay across API instances and pass the two-second
   operator-update test before live UI integration.
6. Final merge requires `npm ci`, typecheck, build, PostgreSQL-backed tests,
   Playwright booking/game/staff flows, axe checks, and mobile performance
   evidence.

## Current status

- Wave 0: the API contract, five UX acceptance documents, and day/night design
  tokens are drafted and have passed Lead review. Booking, Payments, and Games
  API contract reviews are still pending; visitor feature UI remains gated
  until the contract is accepted.
- Wave 1: additive migrations 001-007 are drafted. The migration runner and
  security/operations foundations are in progress.
- Waves 2-3: Booking and Payments API work is in progress; Games Backend and
  the PostgreSQL-backed live stream are being implemented against the contract.
- Prior known-issue fixes are present in the working tree; full integration
  verification is blocked until local PostgreSQL is installed and running.
