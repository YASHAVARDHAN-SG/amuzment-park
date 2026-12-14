import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { Pool, PoolClient } from "pg";
import Stripe from "stripe";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth.js";
import { getStripeCheckoutExpiresAt } from "../booking-policy.js";
import { inTransaction, pool } from "../db.js";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const configuredStripe = stripeSecretKey ? new Stripe(stripeSecretKey) : undefined;
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5500";
const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";

export interface PaymentsDependencies {
  database?: Pick<Pool, "query" | "connect">;
  stripe?: Stripe;
  webhookSecret?: string;
  webOrigin?: string;
  parkTimeZone?: string;
}

type PaymentDatabase = Pick<Pool, "query" | "connect">;

const defaultDatabase = pool;

export function createPaymentsRouter(dependencies: PaymentsDependencies = {}): Router {
  const database = dependencies.database ?? defaultDatabase;
  const stripe = dependencies.stripe ?? configuredStripe;
  const siteOrigin = dependencies.webOrigin ?? webOrigin;
  const timezone = dependencies.parkTimeZone ?? parkTimeZone;
  const router = Router();

  router.post("/bookings/:id/checkout", requireAuth, async (req, res, next) => {
    if (!stripe) {
      res.status(503).json({ error: "Online checkout is not configured. Add a Stripe test secret key to the API environment." });
      return;
    }

    const bookingId = req.params.id;
    if (!isUuid(bookingId) || !req.auth) {
      res.status(400).json({ error: "Invalid booking." });
      return;
    }
    const ownerId = req.auth.sub;

    try {
      const checkout = await inDatabaseTransaction(database, async (client) => {
        const result = await client.query<{
          id: string;
          user_id: string;
          email: string;
          ticket_name: string;
          quantity: number;
          total_cents: number;
          status: string;
          expires_at: Date;
          database_now: Date;
          stripe_session_id: string | null;
          hold_status: string | null;
          hold_expires_at: Date | null;
        }>(
          `SELECT b.id, b.user_id, u.email, tt.name AS ticket_name, b.quantity,
                  b.total_cents, b.status, b.expires_at, NOW() AS database_now,
                  b.stripe_session_id, h.status AS hold_status, h.expires_at AS hold_expires_at
           FROM bookings b
           JOIN users u ON u.id = b.user_id
           JOIN ticket_types tt ON tt.id = b.ticket_type_id
           LEFT JOIN booking_holds h ON h.booking_id = b.id
           WHERE b.id = $1 AND b.user_id = $2
           FOR UPDATE OF b`,
          [bookingId, ownerId]
        );
        const booking = result.rows[0];
        if (!booking || booking.status !== "pending" || booking.expires_at <= booking.database_now) {
          return { error: "This booking is unavailable or has expired. Please start a new booking." } as const;
        }
        if (booking.hold_status && !["held", "checkout"].includes(booking.hold_status)) {
          return { error: "This booking hold is no longer active. Please start a new booking." } as const;
        }

        if (booking.stripe_session_id) {
          const existingSession = await stripe.checkout.sessions.retrieve(booking.stripe_session_id);
          if (existingSession.status !== "open" || !existingSession.url) {
            return { error: "Checkout for this booking has already been completed or expired." } as const;
          }
          const existingExpiry = new Date(existingSession.expires_at * 1_000);
          if (existingExpiry <= booking.database_now) {
            return { error: "Checkout for this booking has already expired." } as const;
          }
          await alignBookingExpiry(client, booking.id, existingExpiry);
          return {
            checkoutUrl: existingSession.url,
            expiresAt: existingExpiry.toISOString()
          } as const;
        }

        const holdDeadline = booking.hold_expires_at && booking.hold_expires_at < booking.expires_at
          ? booking.hold_expires_at
          : booking.expires_at;
        const stripeExpiresAt = getStripeCheckoutExpiresAt(holdDeadline, booking.database_now);
        if (stripeExpiresAt === null) {
          return { error: "This booking is too close to expiry for Checkout. Please start a new booking." } as const;
        }

        const session = await stripe.checkout.sessions.create(
          {
            mode: "payment",
            customer_email: booking.email,
            line_items: [{
              quantity: 1,
              price_data: {
                currency: "usd",
                unit_amount: booking.total_cents,
                product_data: { name: booking.ticket_name }
              }
            }],
            metadata: { bookingId: booking.id },
            success_url: `${siteOrigin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${siteOrigin}/?checkout=cancelled`,
            expires_at: stripeExpiresAt
          },
          { idempotencyKey: `wonderpark-checkout-${booking.id}` }
        );
        if (!session.url) {
          throw new Error("Stripe did not return a checkout URL");
        }

        const expiry = new Date(session.expires_at * 1_000);
        await client.query(
          "UPDATE bookings SET stripe_session_id = $1 WHERE id = $2",
          [session.id, booking.id]
        );
        await alignBookingExpiry(client, booking.id, expiry);
        return { checkoutUrl: session.url, expiresAt: expiry.toISOString() } as const;
      });

      if ("error" in checkout) {
        res.status(409).json({ error: checkout.error });
        return;
      }
      res.json(checkout);
    } catch (error) {
      next(error);
    }
  });

  router.post("/bookings/:id/cancel", requireAuth, async (req, res, next) => {
    const bookingId = req.params.id;
    const input = z.object({ reason: z.string().trim().max(500).optional() }).safeParse(req.body ?? {});
    if (!isUuid(bookingId) || !req.auth || !input.success) {
      res.status(400).json({ error: "Enter a valid booking and optional cancellation reason." });
      return;
    }
    if (!stripe) {
      res.status(503).json({ error: "Online checkout is not configured. Add a Stripe test secret key to the API environment." });
      return;
    }
    const ownerId = req.auth.sub;

    try {
      const cancellation = await inDatabaseTransaction(database, async (client) => {
        const result = await client.query<{
          id: string;
          user_id: string;
          visit_date: string;
          quantity: number;
          guest_count: number;
          total_cents: number;
          status: string;
          expires_at: Date;
          ticket_name: string;
          stripe_session_id: string | null;
          has_used_ticket: boolean;
          can_refund: boolean;
        }>(
          `SELECT b.id, b.user_id, b.visit_date::text AS visit_date, b.quantity,
                  b.guest_count, b.total_cents, b.status, b.expires_at,
                  tt.name AS ticket_name, b.stripe_session_id,
                  EXISTS (SELECT 1 FROM tickets t
                          WHERE t.booking_id = b.id AND t.used_at IS NOT NULL) AS has_used_ticket,
                  (NOW() <= ((b.visit_date::timestamp AT TIME ZONE $3) - INTERVAL '24 hours')) AS can_refund
           FROM bookings b
           JOIN ticket_types tt ON tt.id = b.ticket_type_id
           WHERE b.id = $1 AND b.user_id = $2
           FOR UPDATE OF b`,
          [bookingId, ownerId, timezone]
        );
        const booking = result.rows[0];
        if (!booking) return { error: "Booking not found.", status: 404 } as const;
        if (booking.status === "expired") {
          return { error: "This booking has expired and cannot be cancelled.", status: 409 } as const;
        }
        if (booking.status === "confirmed" && booking.has_used_ticket) {
          return { error: "A booking with an admitted ticket cannot be cancelled.", status: 409 } as const;
        }
        if (booking.status === "confirmed" && !booking.can_refund) {
          return { error: "Confirmed bookings can only be cancelled at least 24 hours before the visit date.", status: 409 } as const;
        }
        if (booking.status !== "pending" && booking.status !== "confirmed" && booking.status !== "cancelled") {
          return { error: "This booking cannot be cancelled.", status: 409 } as const;
        }

        let session: Stripe.Checkout.Session | undefined;
        if (booking.stripe_session_id) {
          session = await stripe.checkout.sessions.retrieve(booking.stripe_session_id);
          if (booking.status === "pending" && session.status === "open") {
            session = await stripe.checkout.sessions.expire(booking.stripe_session_id);
          }
        } else if (booking.status === "confirmed") {
          return { error: "The payment for this booking cannot be refunded.", status: 503 } as const;
        }

        if (booking.status !== "cancelled") {
          await client.query(
            "UPDATE bookings SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1",
            [booking.id]
          );
          await client.query(
            `UPDATE booking_holds
             SET status = 'released', released_at = NOW()
             WHERE booking_id = $1 AND status IN ('held', 'checkout')`,
            [booking.id]
          );
        }

        const freshBooking = {
          id: booking.id,
          visit_date: booking.visit_date,
          quantity: booking.quantity,
          guest_count: booking.guest_count,
          total_cents: booking.total_cents,
          status: "cancelled",
          expires_at: booking.expires_at,
          ticket_name: booking.ticket_name
        };
        const paid = session?.payment_status === "paid" && session.mode === "payment";
        return { booking: freshBooking, session, paid } as const;
      });

      if ("error" in cancellation) {
        res.status(cancellation.status ?? 409).json({ error: cancellation.error });
        return;
      }
      let refund: { status: string; amountCents: number } = { status: "not_required", amountCents: 0 };
      if (cancellation.paid && cancellation.session) {
        const paymentIntentId = getPaymentIntentId(cancellation.session);
        if (!paymentIntentId) throw new Error("A paid Stripe Checkout session has no payment intent");
        const result = await stripe.refunds.create(
          { payment_intent: paymentIntentId, reason: "requested_by_customer" },
          { idempotencyKey: `wonderpark-refund-${cancellation.session.id}` }
        );
        refund = { status: result.status ?? "pending", amountCents: result.amount };
      }
      res.json({ booking: cancellation.booking, refund });
    } catch (error) {
      next(error);
    }
  });

  router.post("/entries/validate", requireAuth, requireRole("operator", "admin"), async (req, res, next) => {
    const input = z.object({ token: z.string().uuid() }).safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Scan or enter a valid ticket QR code." });
      return;
    }

    const actorId = req.auth?.sub;
    try {
      const outcome = await inDatabaseTransaction(database, async (client) => {
        const ticketResult = await client.query<{
          id: string;
          used_at: Date | null;
          status: string;
          is_visit_day: boolean;
          is_admission_time: boolean;
        }>(
          `SELECT t.id, t.used_at, b.status,
                  (b.visit_date = (NOW() AT TIME ZONE $2)::date) AS is_visit_day,
                  (tt.slug <> 'evening-pass'
                    OR (NOW() AT TIME ZONE $2)::time >= TIME '16:00') AS is_admission_time
           FROM tickets t
           JOIN bookings b ON b.id = t.booking_id
           JOIN ticket_types tt ON tt.id = b.ticket_type_id
           WHERE t.token = $1 FOR UPDATE OF t`,
          [input.data.token, timezone]
        );
        const ticket = ticketResult.rows[0];
        if (!ticket) {
          await recordEntryAttempt(client, actorId, undefined, "Ticket not found.");
          return { status: 404, error: "Ticket not found." } as const;
        }
        if (ticket.status !== "confirmed") {
          await recordEntryAttempt(client, actorId, ticket.id, "This ticket has not been paid for.");
          return { status: 409, error: "This ticket has not been paid for." } as const;
        }
        if (!ticket.is_visit_day) {
          await recordEntryAttempt(client, actorId, ticket.id, "This ticket is not valid for today.");
          return { status: 409, error: "This ticket is not valid for today." } as const;
        }
        if (!ticket.is_admission_time) {
          await recordEntryAttempt(client, actorId, ticket.id, "Twilight Pass admission starts at 4 PM.");
          return { status: 409, error: "Twilight Pass admission starts at 4 PM." } as const;
        }
        if (ticket.used_at) {
          await recordEntryAttempt(client, actorId, ticket.id, "This ticket has already been used.");
          return { status: 409, error: "This ticket has already been used." } as const;
        }

        await client.query("UPDATE tickets SET used_at = NOW() WHERE id = $1", [ticket.id]);
        const entryId = randomUUID();
        const entered = await client.query<{ entered_at: Date }>(
          "INSERT INTO entries (id, ticket_id) VALUES ($1, $2) RETURNING entered_at",
          [entryId, ticket.id]
        );
        await recordEntryAttempt(client, actorId, ticket.id);
        return {
          status: 200,
          message: "Ticket validated. Welcome to WonderPark!",
          entryId,
          enteredAt: entered.rows[0]?.entered_at?.toISOString() ?? new Date().toISOString()
        } as const;
      });
      res.status(outcome.status).json("error" in outcome
        ? { error: outcome.error }
        : { message: outcome.message, entryId: outcome.entryId, enteredAt: outcome.enteredAt });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createStripeWebhookHandler(
  dependencies: PaymentsDependencies = {}
): (request: Request, response: Response) => Promise<void> {
  const database = dependencies.database ?? defaultDatabase;
  const stripe = dependencies.stripe ?? configuredStripe;
  const webhookSecret = dependencies.webhookSecret ?? stripeWebhookSecret;

  return async (request, response) => {
    if (!stripe || !webhookSecret) {
      response.status(503).json({ error: "Stripe webhook is not configured." });
      return;
    }

    let event: Stripe.Event;
    try {
      const signature = request.header("stripe-signature");
      if (!signature || !Buffer.isBuffer(request.body)) {
        response.status(400).json({ error: "Missing or invalid Stripe signature." });
        return;
      }
      event = stripe.webhooks.constructEvent(request.body, signature, webhookSecret);
    } catch (error) {
      response.status(400).json({ error: error instanceof Error ? error.message : "Invalid Stripe webhook." });
      return;
    }

    const sessionEventTypes = [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded"
    ];
    try {
      if (sessionEventTypes.includes(event.type)) {
        const session = event.data.object as Stripe.Checkout.Session;
        const bookingId = session.metadata?.bookingId;
        if (session.payment_status === "paid" && bookingId && isUuid(bookingId)) {
          const result = await confirmPaidBooking(
            database,
            bookingId,
            session,
            typeof event.created === "number" ? event.created : Number.MAX_SAFE_INTEGER
          );
          if (result === "refund") {
            await refundSession(stripe, session);
          }
        }
      } else if (event.type === "checkout.session.expired") {
        const session = event.data.object as Stripe.Checkout.Session;
        const bookingId = session.metadata?.bookingId;
        if (bookingId && isUuid(bookingId)) {
          await expireBooking(database, bookingId, session.id);
        }
      }
    } catch (error) {
      console.error("Could not process Stripe webhook", error);
      response.status(500).json({ error: "Could not finish processing the Stripe event." });
      return;
    }

    response.json({ received: true });
  };
}

export const paymentsRouter = createPaymentsRouter();
export const handleStripeWebhook = createStripeWebhookHandler();

async function alignBookingExpiry(
  client: PoolClient,
  bookingId: string,
  expiry: Date
): Promise<void> {
  await client.query("UPDATE bookings SET expires_at = $1 WHERE id = $2", [expiry, bookingId]);
  await client.query(
    `INSERT INTO booking_holds (id, booking_id, user_id, status, expires_at)
     SELECT $1, b.id, b.user_id, 'checkout', $2
     FROM bookings b WHERE b.id = $3
     ON CONFLICT (booking_id) DO UPDATE
       SET status = 'checkout', expires_at = EXCLUDED.expires_at, released_at = NULL`,
    [randomUUID(), expiry, bookingId]
  );
}

async function confirmPaidBooking(
  database: PaymentDatabase,
  bookingId: string,
  session: Stripe.Checkout.Session,
  eventCreated: number
): Promise<"confirmed" | "refund"> {
  return inDatabaseTransaction(database, async (client) => {
    const result = await client.query<{
      status: string;
      expires_at: Date;
      quantity: number;
      admissions_per_pass: number;
      total_cents: number;
      stripe_session_id: string | null;
    }>(
      `SELECT b.status, b.expires_at, b.quantity, b.total_cents, b.stripe_session_id,
              tt.admissions_per_pass
       FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
       WHERE b.id = $1 FOR UPDATE OF b`,
      [bookingId]
    );
    const booking = result.rows[0];
    if (!booking) return "refund";
    if (booking.status === "confirmed" && booking.stripe_session_id === session.id) return "confirmed";
    if (booking.status !== "pending" || booking.stripe_session_id !== session.id) {
      return "refund";
    }

    const eventTime = new Date(eventCreated * 1_000);
    if (
      eventTime >= booking.expires_at ||
      session.mode !== "payment" ||
      session.currency?.toLowerCase() !== "usd" ||
      session.amount_total !== booking.total_cents
    ) {
      await expireBookingInTransaction(client, bookingId);
      return "refund";
    }

    await client.query("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [bookingId]);
    const guestCount = booking.quantity * booking.admissions_per_pass;
    for (let index = 0; index < guestCount; index += 1) {
      await client.query(
        "INSERT INTO tickets (id, booking_id, token) VALUES ($1, $2, $3)",
        [randomUUID(), bookingId, randomUUID()]
      );
    }
    await client.query(
      `UPDATE booking_holds
       SET status = 'converted', released_at = NOW()
       WHERE booking_id = $1 AND status IN ('held', 'checkout')`,
      [bookingId]
    );
    return "confirmed";
  });
}

async function expireBooking(database: PaymentDatabase, bookingId: string, sessionId: string): Promise<void> {
  await inDatabaseTransaction(database, async (client) => {
    const result = await client.query<{ status: string; stripe_session_id: string | null }>(
      "SELECT status, stripe_session_id FROM bookings WHERE id = $1 FOR UPDATE",
      [bookingId]
    );
    const booking = result.rows[0];
    if (booking?.status === "pending" && booking.stripe_session_id === sessionId) {
      await expireBookingInTransaction(client, bookingId);
    }
  });
}

async function expireBookingInTransaction(
  client: PoolClient,
  bookingId: string
): Promise<void> {
  await client.query(
    "UPDATE bookings SET status = 'expired' WHERE id = $1 AND status = 'pending'",
    [bookingId]
  );
  await client.query(
    `UPDATE booking_holds
     SET status = 'expired', released_at = NOW()
     WHERE booking_id = $1 AND status IN ('held', 'checkout')`,
    [bookingId]
  );
}

async function recordEntryAttempt(
  client: PoolClient,
  actorId: string | undefined,
  ticketId: string | undefined,
  rejectionReason?: string
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, 'ticket', $4, $5::jsonb)`,
    [
      randomUUID(),
      actorId ?? null,
      rejectionReason ? "ticket.validation.rejected" : "ticket.entry.validated",
      ticketId ?? null,
      JSON.stringify(rejectionReason
        ? { outcome: "rejected", reason: rejectionReason }
        : { outcome: "admitted" })
    ]
  );
}

async function refundSession(stripe: Stripe, session: Stripe.Checkout.Session): Promise<void> {
  const paymentIntentId = getPaymentIntentId(session);
  if (!paymentIntentId) {
    throw new Error(`Could not identify payment intent for Checkout session ${session.id}`);
  }
  await stripe.refunds.create(
    { payment_intent: paymentIntentId, reason: "requested_by_customer" },
    { idempotencyKey: `wonderpark-refund-${session.id}` }
  );
}

function getPaymentIntentId(session: Stripe.Checkout.Session): string | undefined {
  const intent = session.payment_intent;
  return typeof intent === "string" ? intent : intent?.id;
}

async function inDatabaseTransaction<T>(
  database: PaymentDatabase,
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (database === defaultDatabase) {
    return inTransaction(operation);
  }
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function isUuid(value: string | undefined): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
