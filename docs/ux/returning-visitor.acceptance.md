# Returning Visitor — Acceptance Criteria

## Journey intent
A previously registered guest can sign in, resume or review park plans, find tickets, manage an active booking, and return to the park without confusing unpaid and confirmed states.

## Route and page map
- `/` — signed-in visitor shell, highlights, tickets, map, rides, and My bookings.
- `/#tickets` — browse and start a new hold.
- `/#my-bookings` — bookings, pending checkout, QR tickets, cancel/reschedule actions.
- `/#park-map` and `/#rides` — live park information.
- Auth dialog on `/` — visitor login; secure admin sign-in is not a visitor path.

Account API: `POST /api/auth/login`, `GET /api/me/bookings`, `GET /api/bookings/:id`, `POST /api/bookings/:id/checkout`, `POST /api/bookings/:id/cancel`, `POST /api/bookings/:id/reschedule`. Public ticket/ride/availability routes remain available.

## Acceptance criteria
1. **AC-RTV-01 — Stored session:** Given valid visitor token and user data are in browser session storage, `/` restores user name, role-aware navigation, and My bookings. Given missing/invalid data, the app removes stale auth and renders a logged-out shell.
2. **AC-RTV-02 — Login:** The Login action opens the auth dialog in login mode. Valid credentials return `200` and update the signed-in shell; invalid credentials return `401` and do not create a session.
3. **AC-RTV-03 — Login limits and roles:** `400`, `429`, and unexpected `500` responses show distinct accessible messages. An admin/password response is not treated as a visitor success. An operator account, if used in the visitor sign-in form, sees no admin or operator controls without staff authorization.
4. **AC-RTV-04 — Eight-hour session:** A session is valid for eight hours from token issue. At expiry, an authenticated API call returning `401` clears the visitor token/user and opens or links to visitor login without displaying protected booking data.
5. **AC-RTV-05 — Booking load:** Signed-in `/` calls `GET /api/me/bookings`; pending, confirmed, expired, and cancelled records are returned in API order and retain API status. A network failure renders a retryable notice and no fabricated booking card.
6. **AC-RTV-06 — Booking empty:** Given an empty bookings array, `#my-bookings` renders exactly one empty state with "Your next park day is waiting." and an action targeting `#tickets`.
7. **AC-RTV-07 — Booking detail:** Selecting or opening a booking loads `GET /api/bookings/:id`. Guests, add-ons, promo, and tickets match the owning booking; an unowned or unknown ID returns `404` and shows no other guest PII.
8. **AC-RTV-08 — Pending hold:** A pending card shows ticket name, visit date, quantity, total, pending status, and a Continue checkout action. It does not show QR tickets. Continue calls `POST /api/bookings/:id/checkout`.
9. **AC-RTV-09 — Hold deadline:** The UI renders `expiresAt` as a hold deadline and disables continue at or after that time. `409` from checkout refreshes the booking and shows that the hold expired rather than enabling payment.
10. **AC-RTV-10 — Confirmed ticket:** A confirmed booking containing tickets renders one QR per admission. A used ticket is labeled "Already scanned" and each ticket's QR remains present only for its booking owner.
11. **AC-RTV-11 — Refresh:** The Refresh bookings action calls `GET /api/me/bookings` and replaces cards only after success. During refresh, a visible loading status prevents duplicate refresh clicks.
12. **AC-RTV-12 — Re-entry after checkout:** After Stripe success, the UI refreshes bookings after the documented delay, and payment confirmation may replace pending status but may not skip the server's ticket issuance state.
13. **AC-RTV-13 — Cancel:** The signed-in visitor can cancel a pending or eligible confirmed unused booking. Responses update status and refund data; `409` inside a cutoff or for used tickets leaves the original state visible and provides a reason.
14. **AC-RTV-14 — Reschedule:** The visitor can reschedule once only at least 24 hours before the original `visit_date` at 00:00 in `PARK_TIME_ZONE`. Capacity conflict or a prior reschedule produces `409`; successful UI state uses the returned booking's visit date.
15. **AC-RTV-15 — Live ride planning:** The existing live ride snapshot is available on `/` after sign-in. Ride status updates and estimated waits are not treated as private or user-specific.

## Loading, empty, and error states
- Loading: catalog and bookings use reserved skeleton/status regions and expose `aria-busy` or `role="status"`; no duplicate cards are inserted.
- Empty: no catalog, no rides, no bookings, and no tickets have distinct nonambiguous states.
- Error: protect PII, clear expired sessions on `401`, preserve booking/card state on `404/409`, and show retry for `500/429/503`.

## Mobile
1. Signed-in navigation includes My bookings and no staff-only item for visitor/operator mismatches.
2. Booking cards become vertical at widths below 700 pixels; action buttons remain at least 44 pixels tall.
3. QR ticket cards fit in a single column at 360 pixels and do not require zoom for the 92-pixel QR.
4. Auth and checkout return notices remain within viewport and do not obscure primary actions.
5. Refresh and booking actions do not duplicate controls while a request is in flight.

## Accessibility and focus
1. Sign-in errors use `role="alert"` and move or announce focus to the error region.
2. Booking refresh and hold status changes use `role="status"`; confirmation state change is announced.
3. Card actions have names containing ticket name and action, for example "Continue checkout for Family Pass".
4. QR containers have text alternatives for guest number and used/unused state.
5. Tab order follows nav, refresh, pending checkout, QR tickets, cancel/reschedule actions.
6. Focus remains on the initiating control after refresh unless an action explicitly opens a dialog or changes route.
7. Status differences use text and not only color.

## Success measures
- 95% of returning sessions authenticate and display My bookings within 3 seconds at the test baseline.
- 100% of expired/invalid token cases leave no protected content visible after `401`.
- 90% of pending booking recovery sessions reach Stripe without creating a duplicate hold.
- Returning-visitor E2E passes cancel, reschedule, used-ticket, expired-hold, and empty-history fixtures.
- Automated axe scan reports zero serious or critical violations on signed-in `/`, `/#my-bookings`, and auth dialog states.
