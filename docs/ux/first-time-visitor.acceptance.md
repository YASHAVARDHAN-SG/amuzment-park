# First-Time Visitor — Acceptance Criteria

## Journey intent
A new park guest can understand WonderPark, explore the carnival at dusk, create a visitor account, and reach a ticket choice without losing their place.

## Route and page map
- `/` — WonderPark home; hero, park highlights, and primary "Plan your visit" action.
- `/#tickets` — ticket choices, visit date, pass quantity, and a return to the ride planner.
- `/#park-map` — live park map and selected-ride detail.
- `/#rides` — attraction cards, status, wait time, category, and height requirement.
- Auth dialog on `/` — registration and visitor login modes.

Public API reads: `GET /api/ticket-types`, `GET /api/rides`, `GET /api/availability?date=YYYY-MM-DD`, and `GET /api/games` where the game hall is exposed. Authentication: `POST /api/auth/register`, `POST /api/auth/login`.

## Acceptance criteria
1. **AC-FTV-01 — Public discovery:** Given a logged-out guest opens `/`, the page responds with a labeled WonderPark home, a `Plan your visit` link targeting `#tickets`, and links for map and rides. All primary navigation links resolve to visible in-page sections.
2. **AC-FTV-02 — Catalog load:** During public catalog requests, the tickets section exposes `role="status"` text "Getting the park ready…" and ride/map placeholders expose loading text. When both catalog calls complete, no loading placeholder remains.
3. **AC-FTV-03 — Catalog empty:** Given `GET /api/ticket-types` returns an empty array, the tickets section renders exactly one empty-state message instructing the guest to wait for ticket options. Given rides return an empty array, the ride and map areas render their corresponding empty-state text and contain no ride controls.
4. **AC-FTV-04 — Catalog error:** Given any public catalog request returns `500`, the page renders the returned human-readable error in a dismissible notice. The notice has `role="status"` and Dismiss is keyboard operable.
5. **AC-FTV-05 — Ticket browse:** For every active ticket returned by `GET /api/ticket-types`, the tickets section renders its name, description, and integer-cents price divided by 100 in USD. An unavailable date may not be presented as selectable for a booking.
6. **AC-FTV-06 — Availability:** Selecting a visit date calls `GET /api/availability?date=<YYYY-MM-DD>` and renders remaining admissions for each ticket. Past dates are rejected by the API and never submitted by the date control. A date with `available=false` cannot start a hold.
7. **AC-FTV-07 — Account prompt:** When a logged-out guest chooses a ticket, the auth dialog opens in registration mode and preserves the chosen ticket, date, and quantity. The dialog copy explicitly says a visitor account is needed to continue.
8. **AC-FTV-08 — Registration validation:** The registration form requires a name of 2–100 characters, a valid email, and a password of 10–72 characters. Native validation plus the API's `400` response prevents submission for invalid values; no password is stored outside session state.
9. **AC-FTV-09 — Registration success:** Given `POST /api/auth/register` returns `201`, the app stores the returned bearer token and `User`, closes the dialog, and replaces Log in/Create account with the first name and Sign out. The selected ticket, date, and quantity remain intact for continuation.
10. **AC-FTV-10 — Visitor login:** Given `POST /api/auth/login` returns `200`, the app applies the same signed-in state and continues or closes the dialog according to the journey that opened it. `400`, `401`, `429`, and `403` responses render an accessible error and do not create a signed-in state.
11. **AC-FTV-11 — Map and ride detail:** Selecting a ride control updates the selected ride detail and exposes status plus estimated wait or "Unavailable". If live ride data is unavailable, the map retains a noninteractive empty/fallback state and does not simulate a successful wait value.
12. **AC-FTV-12 — Return state:** When an authenticated visitor with a new hold navigates away and back to `/`, existing session state must restore the visitor name and My bookings link. Visitor tokens are expired after eight hours and do not remain authenticated after expiry.

## Loading, empty, and error states
- Loading: reserve layout height for catalog, map, and ride data; use text or `aria-busy`, never a blank panel.
- Empty: show original WonderPark copy for no tickets, no rides, no bookings, or no selected ride.
- Error: render API `error` strings; for `401`, clear the visitor session and offer visitor login; for `429`, preserve entered fields and expose retry messaging; for `500/503`, offer Dismiss and a manual refresh with no stale success claim.

## Mobile
1. At 360, 390, and 430 CSS-pixel widths, no horizontal page overflow is present.
2. Navigation, ticket quantity/date controls, ride cards, auth fields, and primary buttons have a visible touch target of at least 44 by 44 CSS pixels.
3. The ticket, map, and ride sections use one-column layouts at widths below 700 pixels.
4. Opening the auth dialog traps focus, prevents page scrolling, and closes with Escape or Close.
5. Checkout or external Stripe navigation never clears the chosen return context; cancelled checkout produces an on-page recovery notice.

## Accessibility and focus
1. Document title is "WonderPark" and the page has one h1.
2. Section headings use a logical h1/h2/h3 sequence; decorative icons are `aria-hidden="true"`.
3. All interactive controls have accessible names; ride pins expose ride name, status, and wait in their `aria-label`.
4. Auth, loading, result, and validation changes announce through `role="alert"` or `role="status"` where appropriate.
5. Keyboard Tab order follows visual order through navigation, hero, tickets, map, and rides.
6. Focus moves to the auth dialog title on open and returns to the ticket action that opened it on close.
7. Motion follows `prefers-reduced-motion`; parallax and entrance movement are disabled while opacity-only feedback remains available.
8. Color alone is never the only ride-status or validation indicator; text accompanies open/maintenance/closed and success/error states.

## Success measures
- 90% of test sessions reach the account step and retain ticket/date/quantity after registration or login.
- Registration and login complete within 2 seconds at the 50th percentile under the project test baseline.
- 95% of mobile ticket discovery sessions complete catalog and ride browsing without horizontal overflow.
- Automated axe scan reports zero serious or critical violations on `/`, `/#tickets`, `/#park-map`, and `/#rides`.
