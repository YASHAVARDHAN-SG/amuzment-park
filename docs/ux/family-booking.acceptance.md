# Family Booking — Acceptance Criteria

## Journey intent
A family can select enough admissions for every guest, review a server-calculated total, complete test checkout, and keep their QR tickets together.

## Route and page map
- `/` and `/#tickets` — date, ticket quantity, add-ons, promotion, guest details, and review.
- Auth dialog on `/` — visitor account gate; registration or login.
- External Stripe Checkout — payment only; no card data is collected by WonderPark.
- `/#my-bookings` — pending hold, checkout continuation, confirmed/expired/cancelled status, QR tickets, cancellation, and reschedule.
- Cancel/reschedule are confirmation actions within the booking detail or booking card.

Booking API: `POST /api/promotions/validate`, `POST /api/bookings`, `POST /api/bookings/:id/checkout`, `GET /api/me/bookings`, `GET /api/bookings/:id`, `POST /api/bookings/:id/cancel`, `POST /api/bookings/:id/reschedule`, plus Stripe `POST /api/webhooks/stripe`.

## Acceptance criteria
1. **AC-FAM-01 — Booking entry:** A signed-out guest may choose a ticket, date, and quantity, then completes visitor registration or login before hold creation. A signed-in guest may start hold creation directly.
2. **AC-FAM-02 — Admission count:** Quantity maps to admissions as `quantity * admissions_per_pass`. The guest-details step requires exactly that many `{ name, email }` records. It rejects missing/invalid names or emails with field-level `400`-equivalent messages and does not create a hold.
3. **AC-FAM-03 — Date and availability:** The date control accepts only `YYYY-MM-DD`, disallows past park-local dates, and calls availability for the chosen date. Booking UI disables a ticket that is unavailable or has fewer remaining admissions than the requested count.
4. **AC-FAM-04 — Add-ons:** Add-ons are shown from `GET /api/add-ons`; each selected `{ addOnId, quantity }` is sent with the hold. The UI does not calculate or assert final prices; all prices are recalculated by the server.
5. **AC-FAM-05 — Promotion validation:** Given a promo code, the UI calls `POST /api/promotions/validate` with code, ticket type, date, and quantity. It renders only the server-returned `discountCents` and eligible state and sends the code to hold creation. Ineligible, inactive, expired, unknown, or 429 responses leave the booking unchanged and show an accessible error.
6. **AC-FAM-06 — Server totals:** The review step displays no final total until `POST /api/bookings` succeeds. It then renders `totalCents / 100` in USD and the returned hold `expiresAt`.
7. **AC-FAM-07 — Hold creation:** Given a valid hold request, the API returns `201` with `status=pending` and an authoritative hold deadline. The UI opens Stripe Checkout immediately and records the booking ID for return/recovery.
8. **AC-FAM-08 — Hold limit:** When the API returns active-hold limit `429`, the UI preserves entered family details, stops submission, and links to `#my-bookings` to continue or release an existing hold.
9. **AC-FAM-09 — Conflict states:** Capacity, unavailable product, invalid promo, and checkout conflicts return `409`. The UI refreshes availability and booking state, never claiming a ticket was reserved or paid.
10. **AC-FAM-10 — Checkout cancel:** Given `?checkout=cancelled`, `/` renders a status notice that the hold remains active and offers a Continue checkout action in `#my-bookings`.
11. **AC-FAM-11 — Checkout return:** Given `?session_id=<id>`, the UI refreshes `/api/me/bookings` after 1.2 seconds and renders a progress status until confirmed tickets or an expiry/state change appears. It does not display a QR before a verified paid booking contains tickets.
12. **AC-FAM-12 — Ticket display:** Each ticket object from `GET /api/me/bookings` renders one QR, a guest label, and used/not-used text. QR value is the opaque ticket `token`; no booking ID or guest PII is encoded in it.
13. **AC-FAM-13 — Cancel:** A pending hold cancel action calls `POST /api/bookings/:id/cancel` with an optional reason and renders the returned cancellation/refund state. A confirmed unused booking inside the 24-hour cutoff receives `409` and remains unchanged. Successful cancellation refreshes availability and booking data.
14. **AC-FAM-14 — Reschedule:** A reschedule action calls `POST /api/bookings/:id/reschedule` with `visitDate`; rescheduling is allowed only at least 24 hours before the original `visit_date` at 00:00 in `PARK_TIME_ZONE`. The UI renders `409` for cutoff, capacity, or already-rescheduled conflicts and does not alter the original card until success.
15. **AC-FAM-15 — No overbooking:** Repeating a hold or checkout request cannot issue duplicate bookings or tickets. The UI displays replay/conflict responses and does not invent a second QR set.

## Loading, empty, and error states
- Loading: disable duplicate submit/continue controls and announce "Preparing your family’s park day…" or "Starting checkout…".
- Empty: no prior bookings shows "Your next park day is waiting." and a link to `#tickets`; no add-ons shows no add-on controls.
- Error: field `400` errors map to fields; `401` clears auth and restores the booking entry; `404` says the booking is not available to this account; `409` refreshes capacity/state; `429` preserves all fields; `500/503` offer retry.

## Mobile
1. Date, quantity, guest, add-on, promo, review, and continue steps remain usable at 360, 390, and 430 pixels with no horizontal overflow.
2. Guest fields, add-on quantity controls, promo input, and confirmation actions have at least 44 by 44 pixel targets.
3. Sensitive family details are not rendered in URLs or browser history; only Stripe's external Checkout URL and return parameters may leave WonderPark.
4. The booking summary remains readable as a vertical card; QR tickets stack one per row and remain at least 92 CSS pixels wide.
5. Mobile cancellation/reschedule actions require an explicit confirmation and leave focus on a status or the originating control after success.

## Accessibility and focus
1. Every guest, date, quantity, add-on, and promo control has an associated label and a stable accessible name.
2. Inline errors use `aria-describedby`, field-level `role="alert"`, and do not rely on color alone.
3. Hold, checkout, payment return, cancellation, and reschedule changes use polite status announcements.
4. Moving between steps sends focus to the step heading and announces the current step name and position.
5. Confirmation dialogs trap focus and default focus to Cancel unless an explicit destructive action is named.
6. The booking status is text plus icon; QR alternatives contain guest number and ticket status.
7. Tab and Enter/Space can complete the full journey without pointer input.

## Success measures
- 95% of scripted family bookings preserve the exact admissions count through review and payment.
- Booking total equals server `totalCents / 100` for every tested ticket, add-on, and promo combination.
- 100% of payment success fixtures produce QR tickets once, and replayed webhooks add no duplicate tickets.
- Median step transition is under 500 ms excluding Stripe-hosted Checkout and network provider latency.
- Cancellation and reschedule automation passes cutoff, capacity, and already-rescheduled conflict cases.
