export const bookingHoldMinutes = 32;

const stripeMinimumCheckoutSeconds = 30 * 60;
const checkoutSafetySeconds = 30;

export function getStripeCheckoutExpiresAt(
  bookingExpiresAt: Date,
  databaseNow: Date
): number | null {
  const stripeExpiresAt = Math.floor(bookingExpiresAt.getTime() / 1_000);
  const earliestAllowedExpiry = Math.ceil(databaseNow.getTime() / 1_000) +
    stripeMinimumCheckoutSeconds + checkoutSafetySeconds;
  return stripeExpiresAt >= earliestAllowedExpiry ? stripeExpiresAt : null;
}
