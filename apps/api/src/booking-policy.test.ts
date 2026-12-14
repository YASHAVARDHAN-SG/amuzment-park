import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingHoldMinutes, getStripeCheckoutExpiresAt } from "./booking-policy.js";

test("Stripe Checkout expires by the booking hold deadline and keeps its minimum window", () => {
  const now = new Date("2026-01-01T12:00:00.250Z");
  const bookingExpiresAt = new Date(now.getTime() + bookingHoldMinutes * 60_000);

  assert.equal(getStripeCheckoutExpiresAt(bookingExpiresAt, now), Math.floor(bookingExpiresAt.getTime() / 1_000));
  assert.equal(
    getStripeCheckoutExpiresAt(new Date(now.getTime() + 30 * 60_000 + 29_000), now),
    null
  );
});
