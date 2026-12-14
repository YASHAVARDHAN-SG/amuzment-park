# Gate Operator — Acceptance Criteria

## Journey intent
A park gate operator can sign in, validate one ticket QR code at a time, receive an unambiguous admission decision, and keep ride operations available without seeing admin-only sales data.

## Route and page map
- `/` — application shell.
- Auth dialog on `/` — operator visitor-style email/password login through `POST /api/auth/login`.
- `/#operations` — Park Team rail, ride editor controls, Gate Check-In form, and live operations context.
- Operator may also browse public `/#rides` and `/#park-map`.

Staff API: `GET /api/staff/operations`, `PATCH /api/admin/rides/:id`, `POST /api/entries/validate`. Admission and ride updates require operator or admin role.

## Acceptance criteria
1. **AC-GATE-01 — Sign-in and role:** An operator signs in with the regular email/password form. A `200` `User.role=operator` reveals `#operations` and hides admin-only summary cards/invitations.
2. **AC-GATE-02 — Authorization:** An unauthenticated, expired, invalid, or visitor-token request to `POST /api/entries/validate` gets no success message and receives `401`/`403` accordingly. The operator UI immediately removes protected staff state on `401`.
3. **AC-GATE-03 — QR input:** The Gate Check-In form provides a labeled text field for the UUID QR token and a Validate entry button. The form rejects an empty or malformed value before calling the API and announces a field error.
4. **AC-GATE-04 — Successful admission:** Given `200 { message, entryId, enteredAt }`, the UI renders success text containing `message`, a stable entry ID where shown, and park-local entry time. The QR value is cleared after success.
5. **AC-GATE-05 — Unknown ticket:** Given `404`, the UI renders "Ticket not found" or the API human-readable message, adds no success styling, and keeps focus on or beside the ticket input for retry.
6. **AC-GATE-06 — Invalid state:** Given `409` for unpaid, wrong-day, used, or early Twilight Pass, the UI renders the API reason as an error. It never changes a ride or booking state as a side effect.
7. **AC-GATE-07 — Once-only admission:** A repeated validation of an already admitted UUID receives `409` and produces no second entry ID or success confirmation.
8. **AC-GATE-08 — Twilight rule:** Admission of a Twilight Pass before 16:00 park-local time is rejected with `409` and remains rejected regardless of browser timezone.
9. **AC-GATE-09 — Visit date rule:** Admission is accepted only on the ticket's visit date in `PARK_TIME_ZONE`; wrong-date codes return `409`.
10. **AC-GATE-10 — Audit feedback:** Every successful action corresponds to exactly one server entry ID and audit record; UI retries never submit the same code twice from a double-click or Enter key repeat.
11. **AC-GATE-11 — Loading:** The Validate entry control becomes disabled and text changes to "Checking…" from submit start until a response or timeout. Duplicate submission is blocked.
12. **AC-GATE-12 — Ride operations:** The operator can PATCH only `status` and `estimatedWaitMins` for a known ride. Invalid wait outside 0–240 or unknown ride returns `400/404`; UI does not apply a value not confirmed by the API.
13. **AC-GATE-13 — Live update:** An accepted ride update appears in connected public browsers within two seconds through the ride.updated SSE event or documented polling fallback.
14. **AC-GATE-14 — Operations snapshot:** `GET /api/staff/operations` supplies capacity, entries today, and ride state. A loading/empty/error state is shown rather than fabricated zeros.
15. **AC-GATE-15 — Session end:** Sign out removes operator token and user storage and hides `#operations` without a page reload; protected API calls are not attempted after sign-out.

## Loading, empty, and error states
- Loading: Gate form sets checking text and `aria-busy`; operations loads capacity/ride snapshots in reserved skeleton regions.
- Empty: no ride, no capacity, or no validation result is presented with explicit no-data text.
- Error: `400/404/409` stay actionable; `401/403` return to login and hide staff UI; `429` retains the token and disallows immediate retry; `500/503` provides retry without claiming admission.

## Mobile
1. Operations is usable at 360, 390, and 430 pixels with vertical sections and no horizontal overflow.
2. Ticket input and Validate entry action retain at least 44-pixel touch targets and are usable with a hardware scanner or paste.
3. Success/error cards remain in view after submission rather than moving offscreen.
4. Ride status controls use native form controls or 44-pixel buttons and never require hover.
5. The gate screen may remain mounted during a live update without resetting the ticket input or focus.

## Accessibility and focus
1. Gate Check-In h2/h3 headings form a logical sequence within the operations section.
2. The ticket input has an associated label and `aria-describedby` pointing to help/error text.
3. Validation result uses `role="status"` for success and `role="alert"` for error; it contains words, not only red/green.
4. Focus stays in the ticket input after error and moves to the success result after an accepted admission.
5. Ride status and wait controls have labels that include ride name.
6. Keyboard Enter submits once; no pointer-only state is present.
7. Staff controls hide from all `tab` and accessibility trees for visitor or signed-out users.

## Success measures
- 99.9% of valid one-admission test submissions produce exactly one entry record.
- Zero replayed QR submissions produce a second entry ID.
- 95th-percentile gate result UI appears within 1 second after API success.
- Wrong-day, used, unpaid, and pre-Twilight fixtures return the correct 409 outcome in automated E2E.
- Axe reports zero serious or critical violations in authenticated operator operations states.
