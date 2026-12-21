# Administrator — Acceptance Criteria

## Journey intent
An explicitly promoted administrator can complete MFA-protected sign-in, review park performance, manage ride status/waits, invite or revoke operators, and retain operator/gate capabilities.

## Route and page map
- `/` — application shell with public and signed-in sections.
- Auth dialog on `/` — secure admin sign-in.
- `/api/auth/admin/google` challenge flow — Google credential, MFA enrollment or verification.
- `/#operations` — Park Team operations, ride editors, gate validator, admin summary metrics, and operator invitations when exposed.

Admin API: `GET /api/admin/summary`, `GET /api/staff/operations`, `PATCH /api/admin/rides/:id`, `POST /api/staff/operators/invitations`, `DELETE /api/staff/operators/invitations/:id`, `POST /api/entries/validate`. Admin sign-in: Google/MFA endpoints listed in the contract.

## Acceptance criteria
1. **AC-ADM-01 — Public password prohibition:** Visitor password Login exposes no admin grant action. Secure admin sign-in is a separate action that calls `POST /api/auth/admin/google`.
2. **AC-ADM-02 — Google challenge:** A valid Google credential but non-enrolled admin returns `challengeToken` plus `stage=enroll`; an enrolled admin returns `stage=verify`. Invalid Google identity or insufficient role receives `401/403/503` and opens no admin session.
3. **AC-ADM-03 — MFA enrollment:** In enroll state, `POST /api/auth/admin/mfa/setup` renders a QR and setup secret. The setup key is not persisted to browser storage. A six-digit code confirms through `POST /api/auth/admin/mfa/confirm`.
4. **AC-ADM-04 — MFA verification:** In verify state, only one six-digit numeric code may be submitted. `POST /api/auth/admin/mfa/verify` issues the admin bearer and `User.role=admin`; invalid code returns `400/409/429` and does not issue a session.
5. **AC-ADM-05 — MFA setup errors:** `503` for missing Google/MFA configuration and `409` for invalid setup state render a clear message. A challenge token is never interpreted as a final admin token.
6. **AC-ADM-06 — Admin summary:** An admin `/#operations` call requests `GET /api/admin/summary` and renders integer tickets sold, USD revenue from `revenueCents / 100`, guests admitted today, and returned ride data. API `500` renders an error and no estimated data.
7. **AC-ADM-07 — Role separation:** Visitor and operator users never receive admin summary cards or invitation controls. Direct calls with insufficient role return `403`; UI never uses successful public loading as proof of role.
8. **AC-ADM-08 — Ride update:** An admin PATCH includes ride ID, status one of open/maintenance/closed, and wait 0–240. Success applies only the server-returned ride. `400/404/500` leave the prior ride state and show the reason.
9. **AC-ADM-09 — Live operations:** An operator/admin ride update changes connected browser ride data within two seconds or through the contract-defined snapshot fallback. An SSE 503 closes the stream and UI reconnects with backoff.
10. **AC-ADM-10 — Gate capability:** An admin may use the gate validator and receives the same once-only result semantics as an operator. The admin must not receive any different QR or admission behavior.
11. **AC-ADM-11 — Invite operator:** With `name` and a valid email, `POST /api/staff/operators/invitations` renders `201` success and a one-time operator invitation lifecycle. The invite token is shown only according to the secure admin workflow and never written to public URLs.
12. **AC-ADM-12 — Invitation expiry/revoke:** Revoking an invitation calls `DELETE /api/staff/operators/invitations/:id` and removes it only after `204`. Invitation acceptance fails after 24 hours or use; duplicate or existing account conflicts display `409`.
13. **AC-ADM-13 — Session security:** Admin bearer tokens require MFA and expire after 1 hour, unlike visitor bearer tokens that expire after 8 hours. Sign out removes token, user, challenge, setup, and MFA code state.
14. **AC-ADM-14 — Sensitive action confirmation:** Ride status changes and invitation revocation are confirmed by clear action labels and remain reversible through a follow-up PATCH or re-invite, as applicable.

## Loading, empty, and error states
- Loading: admin summary and operations use reserved loading regions; MFA setup and verify submit states disable duplicate requests.
- Empty: no rides, no admissions, or no capacity are explicit zero/empty states; empty states are never represented as an API success.
- Error: `401/403` returns to secure admin sign-in and clears role-specific UI; `404/409/429/500/503` retain the prior screen and provide a specific retry or recovery action.

## Mobile
1. Summary cards, ride editors, gate form, and invitation controls are usable at 360, 390, and 430 pixels without horizontal overflow.
2. All staff inputs and buttons have at least 44-pixel targets.
3. MFA QR setup remains legible or provides the setup-key alternative on small screens.
4. Live updates do not reorder focus or reset entered staff form values.
5. Destructive confirmations use full-width buttons and remain inside the viewport.

## Accessibility and focus
1. Secure admin sign-in dialog follows label, Google, QR/setup, and MFA form focus order.
2. MFA code fields accept only six digits, expose numeric keyboard support, and announce invalid length or server rejection.
3. Admin summary values use visible labels and are not announced as loaded until API success.
4. Ride editor labels include ride name, status, and wait; status changes use text plus state color.
5. Invitation and ride success/error messages use live regions; focus moves to the relevant result or remains on the submitted control if no route change occurs.
6. No setup secret or QR is exposed in accessible text except the setup key alternative and explicit labels.
7. `401/403` state changes remove staff controls from keyboard and accessibility trees.

## Success measures
- 100% of successful admin sessions pass Google identity and a fresh six-digit MFA code.
- Direct unauthorized admin route/action fixtures receive `403` and reveal no protected summary or invite data.
- Ride status/wait changes reach a connected browser within two seconds in 95% of test runs.
- Invitation creation/revoke tests show no duplicate invitation or use-eligible revoked token.
- Axe reports zero serious or critical violations in admin auth and operations states.
