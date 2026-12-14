# WonderPark

WonderPark is an amusement park management platform built as a DevOps portfolio project. It brings visitor ticketing, ride information, and park operations together in one web application. The current version is a local-development demo; payments use Stripe test mode, not real charges.

## Website preview

<p align="center">
  <img src="docs/screenshots/homepage.png" alt="WonderPark homepage with its carousel-inspired hero and park highlights" width="800">
</p>

<table>
  <tr>
    <td align="center">
      <img src="docs/screenshots/park-map.png" alt="Interactive map showing rides and current attraction details" width="420">
      <br><em>Explore the park map and ride status.</em>
    </td>
    <td align="center">
      <img src="docs/screenshots/rides.png" alt="Ride attraction cards with operating status and estimated wait times" width="420">
      <br><em>Browse attractions and estimated waits.</em>
    </td>
  </tr>
</table>

## How it works

- **Visitors** can create an account, browse attractions and estimated waits, choose a ticket, and make a dated booking. After a successful test checkout, they can view their QR tickets and booking history.
- **Park operators** can update ride status and wait estimates, then validate a ticket at the entrance. A ticket can only be admitted once.
- **Administrators** can review park activity and ticket sales. Admin sign-in uses Google and authenticator-app MFA when configured.

The visitor experience also includes an interactive park map and responsive layouts for mobile screens.

## Technology

- **Frontend:** React, TypeScript, and Vite, with Motion and GSAP for interface and scroll animation, React Three Fiber for the interactive 3D park map, Lottie for ticket confirmation, and Rive for the animated response in the live first-stop planner
- **API:** Node.js, Express, and TypeScript
- **Database:** PostgreSQL
- **Payments:** Stripe Checkout in test mode

The app is the first phase of a larger cloud-native project. Containerization, infrastructure as code, CI/CD, orchestration, and monitoring are planned future work; cloud deployment is not included in this phase.

The park planner uses Rive's public demo animation from `cdn.rive.app`; the 3D map and Lottie confirmation animation are bundled with the app. The planner remains usable if the external Rive animation cannot load.

## Project layout

```text
apps/
  web/      Visitor and staff web application
  api/      REST API, database schema, and tests
```

## Run locally

You will need Node.js 20 or newer and PostgreSQL 15 or newer.

1. Create a local PostgreSQL database.
2. Copy `.env.example` to `.env` and configure the database connection, a strong local JWT secret, and the park's IANA time zone in `PARK_TIME_ZONE` (defaults to `America/New_York`). Optional integrations such as Stripe test checkout and Google admin sign-in require their own configuration.
3. From the project root, install dependencies and start the app:

   ```powershell
   npm install
   npm run dev
   ```

On first API startup, the database schema and example rides and ticket types are initialized. The web app runs at `http://localhost:5500`; the API health check is at `http://localhost:4000/api/health`.

## Project checks

```powershell
npm run typecheck
npm run build
npm test
```

The API tests require a configured local PostgreSQL database.
