# WonderPark

WonderPark is a local-first amusement park management app and DevOps portfolio project. This first phase delivers the visitor web app, TypeScript API, PostgreSQL schema, ticket booking, rides, QR tickets, and staff operations. The later AWS, Ansible, CI/CD, Kubernetes, and observability phases are described in [.azure/project-plan.md](.azure/project-plan.md) and are not provisioned by this phase.

## Phase 1 features

- Visitor registration and sign-in with password hashing and expiring bearer tokens.
- Ticket catalog, dated bookings, capacity checks, and Stripe Checkout in test mode.
- Per-guest QR tickets created only after payment confirmation.
- Ride status and estimated wait times.
- Staff ride updates and one-time ticket validation; admin sales and entry summary.

## Prerequisites

- Node.js 20 or newer and npm.
- PostgreSQL 15 or newer.
- A Stripe test-mode secret key and Stripe CLI for checkout testing (optional until making a paid booking).

## Run locally

1. Create a PostgreSQL role and database. For example, from `psql` as a database administrator:

   ```sql
   CREATE ROLE wonderpark LOGIN PASSWORD 'choose-a-local-password';
   CREATE DATABASE wonderpark OWNER wonderpark;
   ```

2. Copy `.env.example` to `.env`. Update `DATABASE_URL` with the local database credentials and set `JWT_SECRET` to a random value of at least 32 characters. To enable admin sign-in, also configure the Google OAuth client ID and TOTP encryption key described in [Admin access](#admin-access).
3. Install dependencies and start the API and web app:

   ```powershell
   npm install
   npm run dev
   ```

   On first API startup, the schema and sample ticket and ride records are created. The web app is at `http://localhost:5173`, and the API health check is at `http://localhost:4000/api/health`.
4. To enable payments, set `STRIPE_SECRET_KEY` to a Stripe **test** secret key in `.env`, restart the API, then use the Stripe CLI to forward signed events:

   ```powershell
   stripe listen --forward-to localhost:4000/api/webhooks/stripe --events "checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired"
   ```

   Put the webhook signing secret printed by the CLI in `STRIPE_WEBHOOK_SECRET` and restart the API. Use Stripe's documented test card in Checkout; no live payment key should be used.

The Stripe secret is required before bookings can be created, so the app does not leave unpaid reservations behind when checkout is unavailable.

## Admin access

New accounts receive the `visitor` role. Register the account you want to administer, then promote that existing account from the project root:

```powershell
npm run admin:promote -w @wonderpark/api -- your-admin-email@example.com
```

There is no default admin account or public admin registration. The promotion command only changes an existing account's role; it does not create an account. Sign out after promotion and select **Log in → Secure admin sign-in**. Admins authenticate with Google and a six-digit code from an authenticator app. The first successful Google sign-in starts MFA enrollment; later sign-ins require a fresh authenticator code. Admin password sign-in is disabled. Operator accounts retain the regular email/password flow.

### Configure Google and authenticator MFA

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth client ID for a **Web application**. Add `http://localhost:5173` as an authorized JavaScript origin. Add your deployed web origin when configuring production.
2. Put the client ID (ending in `.apps.googleusercontent.com`) in both root `.env` values:

   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   ```

   The web value is a public client ID; the API independently verifies Google's signed ID token against the same audience. No Google client secret is needed for this flow.
3. Generate a base64-encoded 32-byte encryption key and put it in `TOTP_ENCRYPTION_KEY`:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

   Keep this key private and back it up securely. Admin authenticator secrets are encrypted in PostgreSQL with this key; replacing it without re-enrolling admins makes existing MFA secrets unreadable.
4. Restart the API and web app after editing `.env`. Open **Log in → Secure admin sign-in**, continue with the Google account whose email matches the promoted WonderPark account, then scan the QR code with an authenticator app and enter its six-digit code.

If an admin loses access to their authenticator, a trusted local database operator can reset that account's MFA enrollment, then the admin can enroll again at their next Google sign-in:

```sql
DELETE FROM admin_mfa
WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower('your-admin-email@example.com'));
```

Use the `operator` role for ride updates and ticket validation without access to admin sales summaries. Do not expose role promotion or MFA reset as a public API.

The gate validation form accepts the UUID represented by a ticket QR. A hardware/camera scanner is not included in Phase 1; a scanner that outputs QR text can enter the code into the field.

## API overview

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API and database health |
| `POST` | `/api/auth/register` | Public | Create visitor account |
| `POST` | `/api/auth/login` | Public | Sign in |
| `POST` | `/api/auth/admin/google` | Public | Verify Google identity and begin admin MFA |
| `POST` | `/api/auth/admin/mfa/setup` | MFA challenge | Create encrypted TOTP enrollment |
| `POST` | `/api/auth/admin/mfa/confirm` | MFA challenge | Confirm enrollment and create admin session |
| `POST` | `/api/auth/admin/mfa/verify` | MFA challenge | Verify authenticator code and create admin session |
| `GET` | `/api/ticket-types` | Public | List active ticket types |
| `GET` | `/api/rides` | Public | List rides and current waits |
| `POST` | `/api/bookings` | Visitor | Reserve ticket quantity for a date |
| `POST` | `/api/bookings/:id/checkout` | Booking owner | Start or resume Stripe Checkout |
| `GET` | `/api/me/bookings` | Signed-in user | View bookings and QR tickets |
| `POST` | `/api/entries/validate` | Operator/admin | Validate a ticket once |
| `GET` | `/api/admin/summary` | Admin | View ticket sales and entry summary |
| `PATCH` | `/api/admin/rides/:id` | Operator/admin | Update ride status and estimated wait |
| `POST` | `/api/webhooks/stripe` | Stripe signature | Confirm payment and issue tickets |

## Checks

```powershell
npm run typecheck
npm run build
npm test
```

`npm test` runs a PostgreSQL-backed integration test that checks booking totals and concurrent one-time QR admission. It uses the database from `.env`, so run it only against a local development/test database; it creates and removes a uniquely named test user and related records.

Dockerfiles and Docker Compose are intentionally part of Phase 2, not this Phase 1 implementation.
