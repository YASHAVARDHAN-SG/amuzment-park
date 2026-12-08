# WonderPark

WonderPark is an amusement park management platform built as a DevOps portfolio project. It brings visitor ticketing, ride information, and park operations together in one web application. The current version is a local-development demo; payments use Stripe test mode, not real charges.

## How it works

- **Visitors** can create an account, browse attractions and estimated waits, choose a ticket, and make a dated booking. After a successful test checkout, they can view their QR tickets and booking history.
- **Park operators** can update ride status and wait estimates, then validate a ticket at the entrance. A ticket can only be admitted once.
- **Administrators** can review park activity and ticket sales. Admin sign-in uses Google and authenticator-app MFA when configured.

The visitor experience also includes an interactive park map and responsive layouts for mobile screens.

## Technology

- **Frontend:** React, TypeScript, and Vite
- **API:** Node.js, Express, and TypeScript
- **Database:** PostgreSQL
- **Payments:** Stripe Checkout in test mode

The app is the first phase of a larger cloud-native project. Containerization, infrastructure as code, CI/CD, orchestration, and monitoring are planned future work; cloud deployment is not included in this phase.

## Project layout

```text
apps/
  web/      Visitor and staff web application
  api/      REST API, database schema, and tests
```

## Run locally

You will need Node.js 20 or newer and PostgreSQL 15 or newer.

1. Create a local PostgreSQL database.
2. Copy `.env.example` to `.env` and configure the database connection and a strong local JWT secret. Optional integrations such as Stripe test checkout and Google admin sign-in require their own configuration.
3. From the project root, install dependencies and start the app:

   ```powershell
   npm install
   npm run dev
   ```

On first API startup, the database schema and example rides and ticket types are initialized. The web app runs at `http://localhost:5173`; the API health check is at `http://localhost:4000/api/health`.

## Project checks

```powershell
npm run typecheck
npm run build
npm test
```

The API tests require a configured local PostgreSQL database.
