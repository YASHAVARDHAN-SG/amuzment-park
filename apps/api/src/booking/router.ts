import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth.js";
import { bookingHoldMinutes } from "../booking-policy.js";
import { inTransaction, pool } from "../db.js";

const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";
const maximumActiveBookingHolds = 3;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate);
const uuidSchema = z.string().uuid();

const bookingInputSchema = z.object({
  ticketTypeId: uuidSchema,
  visitDate: dateSchema,
  quantity: z.number().int().min(1).max(10),
  guests: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(254)
  })).max(32767),
  addOns: z.array(z.object({
    addOnId: uuidSchema,
    quantity: z.number().int().min(1).max(100)
  })).max(50).optional().default([]),
  promoCode: z.string().trim().min(1).max(100).optional()
});

const promotionInputSchema = z.object({
  code: z.string().trim().min(1).max(100),
  ticketTypeId: uuidSchema,
  visitDate: dateSchema,
  quantity: z.number().int().min(1).max(10)
});

const rescheduleInputSchema = z.object({ visitDate: dateSchema });

type RouteOutcome = { status: number; error: string };
type AddOnInput = { addOnId: string; quantity: number };

export function createBookingRouter(): Router {
  const router = Router();

  router.get("/add-ons", async (_req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT id, slug, name, description, price_cents, per_admission
         FROM addons WHERE active = TRUE ORDER BY name`
      );
      res.json({ addOns: result.rows });
    } catch (error) {
      next(error);
    }
  });

  router.get("/availability", async (req, res, next) => {
    const parsedDate = dateSchema.safeParse(req.query.date);
    if (!parsedDate.success) {
      res.status(400).json({ error: "Choose a valid visit date from today onward." });
      return;
    }
    try {
      const outcome = await inTransaction(async (client) => {
        const validDate = await isVisitDateAvailable(client, parsedDate.data);
        if (!validDate) return { error: "Choose a valid visit date from today onward." } as const;
        await expireHolds(client);
        const result = await client.query<{
          id: string;
          daily_capacity: number;
          reserved_admissions: string;
        }>(
          `SELECT tt.id, tt.daily_capacity,
                  COALESCE(SUM(b.quantity * tt.admissions_per_pass)
                    FILTER (WHERE b.status = 'confirmed'
                      OR (b.status = 'pending' AND b.expires_at > NOW())), 0)::text AS reserved_admissions
           FROM ticket_types tt
           LEFT JOIN bookings b
             ON b.ticket_type_id = tt.id AND b.visit_date = $1
           WHERE tt.active = TRUE
           GROUP BY tt.id ORDER BY tt.id`,
          [parsedDate.data]
        );
        return {
          date: parsedDate.data,
          ticketTypes: result.rows.map((row) => {
            const remainingAdmissions = Math.max(
              0,
              row.daily_capacity - Number(row.reserved_admissions)
            );
            return { id: row.id, remainingAdmissions, available: remainingAdmissions > 0 };
          })
        };
      });
      if ("error" in outcome) {
        res.status(400).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (error) {
      next(error);
    }
  });

  router.post("/promotions/validate", requireAuth, requireRole("visitor"), async (req, res, next) => {
    const input = promotionInputSchema.safeParse(req.body);
    if (!input.success || !req.auth) {
      res.status(400).json({ error: "Enter a valid promotion code, ticket type, visit date, and quantity." });
      return;
    }
    try {
      const outcome = await inTransaction(async (client) => {
        if (!(await isVisitDateAvailable(client, input.data.visitDate))) {
          return { status: 400, error: "Choose a valid visit date from today onward." } as const;
        }
        const ticket = await client.query<{ price_cents: number }>(
          "SELECT price_cents FROM ticket_types WHERE id = $1 AND active = TRUE",
          [input.data.ticketTypeId]
        );
        if (!ticket.rowCount) return { status: 409, error: "That ticket type is no longer available." } as const;
        const promo = await findValidPromotion(client, input.data.code);
        if ("status" in promo) return { status: promo.status, error: promo.error } as const;
        const ticketSubtotal = ticket.rows[0]!.price_cents * input.data.quantity;
        return {
          code: promo.code,
          discountCents: calculateDiscount(ticketSubtotal, promo.discount_type, promo.discount_value),
          eligible: true
        } as const;
      });
      if ("error" in outcome) {
        res.status(outcome.status ?? 500).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (error) {
      next(error);
    }
  });

  router.post("/bookings", requireAuth, requireRole("visitor"), async (req, res, next) => {
    const input = bookingInputSchema.safeParse(req.body);
    if (!input.success || !req.auth) {
      res.status(400).json({ error: "Enter a ticket type, visit date, quantity, and one guest per admission." });
      return;
    }

    try {
      const result = await inTransaction(async (client) => {
        if (!(await isVisitDateAvailable(client, input.data.visitDate))) {
          return { status: 400, error: "Choose a valid visit date from today onward." } as const;
        }

        const account = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [req.auth!.sub]);
        if (!account.rowCount) return { status: 401, error: "Your account is no longer available. Sign in again." } as const;
        await expireHolds(client);
        const activeHolds = await client.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM bookings
           WHERE user_id = $1 AND status = 'pending' AND expires_at > NOW()`,
          [req.auth!.sub]
        );
        if (Number(activeHolds.rows[0]?.count ?? "0") >= maximumActiveBookingHolds) {
          return {
            status: 429,
            error: "You already have three active booking holds. Complete checkout or wait for a hold to expire."
          } as const;
        }

        const ticketResult = await client.query<{
          id: string;
          name: string;
          price_cents: number;
          daily_capacity: number;
          admissions_per_pass: number;
        }>(
          `SELECT id, name, price_cents, daily_capacity, admissions_per_pass
           FROM ticket_types WHERE id = $1 AND active = TRUE FOR UPDATE`,
          [input.data.ticketTypeId]
        );
        const ticket = ticketResult.rows[0];
        if (!ticket) return { status: 409, error: "That ticket type is no longer available." } as const;
        const guestCount = input.data.quantity * ticket.admissions_per_pass;
        if (input.data.guests.length !== guestCount) {
          return { status: 400, error: "Provide exactly one guest for each admission." } as const;
        }

        const reserved = await getReservedAdmissions(client, ticket.id, input.data.visitDate);
        if (reserved + guestCount > ticket.daily_capacity) {
          return { status: 409, error: "Not enough tickets remain for that date. Try a smaller quantity or another ticket type." } as const;
        }

        const addOnsResult = await getAddOns(client, input.data.addOns);
        if ("error" in addOnsResult) return { status: 409, error: addOnsResult.error } as const;

        const ticketSubtotal = checkedCents(ticket.price_cents * input.data.quantity);
        let promo: { id: string; code: string; discount_type: string; discount_value: number } | undefined;
        let promoDiscount = 0;
        if (input.data.promoCode) {
          const promotion = await findValidPromotion(client, input.data.promoCode, true);
          if ("status" in promotion) return { status: 409, error: promotion.error } as const;
          promo = promotion;
          promoDiscount = calculateDiscount(ticketSubtotal, promo.discount_type, promo.discount_value);
        }
        const addOnTotal = addOnsResult.items.reduce((total, item) => {
          const itemQuantity = item.per_admission ? item.quantity * guestCount : item.quantity;
          if (itemQuantity > 100) throw new RangeError("Add-on quantity exceeds the booking limit");
          return checkedCents(total + checkedCents(item.price_cents * itemQuantity));
        }, 0);
        const totalCents = checkedCents(ticketSubtotal - promoDiscount + addOnTotal);
        const bookingId = randomUUID();
        const created = await client.query<{ expires_at: Date }>(
          `INSERT INTO bookings
             (id, user_id, ticket_type_id, visit_date, quantity, guest_count,
              total_cents, status, expires_at, promo_code_id, promo_discount_cents)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending',
                   NOW() + ($8 * INTERVAL '1 minute'), $9, $10)
           RETURNING expires_at`,
          [
            bookingId, req.auth!.sub, ticket.id, input.data.visitDate, input.data.quantity,
            guestCount, totalCents, bookingHoldMinutes, promo?.id ?? null, promoDiscount
          ]
        );
        const expiresAt = created.rows[0]?.expires_at;
        if (!expiresAt) throw new Error("Booking creation returned no expiry time");

        await client.query(
          `INSERT INTO booking_items
             (id, booking_id, line_number, item_type, ticket_type_id, quantity,
              unit_price_cents, line_total_cents)
           VALUES ($1, $2, 1, 'ticket', $3, $4, $5, $6)`,
          [randomUUID(), bookingId, ticket.id, input.data.quantity, ticket.price_cents, ticketSubtotal]
        );
        for (const [index, item] of addOnsResult.items.entries()) {
          const itemQuantity = item.per_admission ? item.quantity * guestCount : item.quantity;
          await client.query(
            `INSERT INTO booking_items
               (id, booking_id, line_number, item_type, add_on_id, quantity,
                unit_price_cents, line_total_cents)
             VALUES ($1, $2, $3, 'add_on', $4, $5, $6, $7)`,
            [
              randomUUID(), bookingId, index + 2, item.id, itemQuantity,
              item.price_cents, checkedCents(item.price_cents * itemQuantity)
            ]
          );
        }
        for (const [index, guest] of input.data.guests.entries()) {
          await client.query(
            `INSERT INTO booking_guests (id, booking_id, guest_number, name, email)
             VALUES ($1, $2, $3, $4, $5)`,
            [randomUUID(), bookingId, index + 1, guest.name, guest.email.toLowerCase()]
          );
        }
        await client.query(
          `INSERT INTO booking_holds (id, booking_id, user_id, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [randomUUID(), bookingId, req.auth!.sub, expiresAt]
        );
        if (promo) {
          await client.query(
            `INSERT INTO promo_code_redemptions
               (id, promo_code_id, user_id, booking_id, discount_cents)
             VALUES ($1, $2, $3, $4, $5)`,
            [randomUUID(), promo.id, req.auth!.sub, bookingId, promoDiscount]
          );
        }
        return {
          booking: {
            id: bookingId,
            status: "pending",
            totalCents,
            currency: "usd",
            expiresAt: expiresAt.toISOString()
          }
        } as const;
      });
      if ("error" in result) {
        res.status(result.status ?? 500).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof RangeError) {
        res.status(400).json({ error: "The selected add-on quantity is too large." });
        return;
      }
      next(error);
    }
  });

  router.get("/me/bookings", requireAuth, requireRole("visitor"), async (req, res, next) => {
    try {
      const bookings = await inTransaction(async (client) => {
        await expireHolds(client);
        const result = await client.query(
          `SELECT b.id, b.visit_date::text AS visit_date, b.quantity, b.guest_count,
                  b.total_cents, b.status, b.expires_at, b.created_at,
                  tt.name AS ticket_name,
                  COALESCE(json_agg(json_build_object(
                    'id', t.id, 'token', t.token, 'usedAt', t.used_at
                  )) FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS tickets
           FROM bookings b
           JOIN ticket_types tt ON tt.id = b.ticket_type_id
           LEFT JOIN tickets t ON t.booking_id = b.id
           WHERE b.user_id = $1
           GROUP BY b.id, tt.name ORDER BY b.created_at DESC`,
          [req.auth!.sub]
        );
        return result.rows;
      });
      res.json({ bookings });
    } catch (error) {
      next(error);
    }
  });

  router.get("/bookings/:id", requireAuth, requireRole("visitor"), async (req, res, next) => {
    if (!uuidSchema.safeParse(req.params.id).success) {
      res.status(400).json({ error: "Invalid booking." });
      return;
    }
    try {
      const result = await inTransaction(async (client) => {
        await expireHolds(client);
        const bookingResult = await client.query(
          `SELECT b.id, b.visit_date::text AS visit_date, b.quantity, b.guest_count,
                  b.total_cents, b.status, b.expires_at, tt.name AS ticket_name
           FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
           WHERE b.id = $1 AND b.user_id = $2`,
          [req.params.id, req.auth!.sub]
        );
        const booking = bookingResult.rows[0];
        if (!booking) return null;
        const [guests, addOns, promo, tickets] = await Promise.all([
          client.query(
            `SELECT guest_number, name, email FROM booking_guests
             WHERE booking_id = $1 ORDER BY guest_number`,
            [req.params.id]
          ),
          client.query(
            `SELECT a.id, a.slug, a.name, a.description, bi.quantity,
                    bi.unit_price_cents, bi.line_total_cents, a.per_admission
             FROM booking_items bi JOIN addons a ON a.id = bi.add_on_id
             WHERE bi.booking_id = $1 AND bi.item_type = 'add_on'
             ORDER BY bi.line_number`,
            [req.params.id]
          ),
          client.query<{ code: string; discount_cents: number }>(
            `SELECT pc.code, b.promo_discount_cents AS discount_cents
             FROM bookings b LEFT JOIN promo_codes pc ON pc.id = b.promo_code_id
             WHERE b.id = $1`,
            [req.params.id]
          ),
          client.query(
            `SELECT id, token, used_at AS "usedAt" FROM tickets
             WHERE booking_id = $1 ORDER BY id`,
            [req.params.id]
          )
        ]);
        return {
          booking,
          guests: guests.rows,
          addOns: addOns.rows,
          promo: promo.rows[0]?.code
            ? { code: promo.rows[0].code, discountCents: promo.rows[0].discount_cents }
            : null,
          tickets: tickets.rows
        };
      });
      if (!result) {
        res.status(404).json({ error: "Booking not found." });
        return;
      }
      res.json({ booking: result.booking, guests: result.guests, addOns: result.addOns, promo: result.promo, tickets: result.tickets });
    } catch (error) {
      next(error);
    }
  });

  router.post("/bookings/:id/reschedule", requireAuth, requireRole("visitor"), async (req, res, next) => {
    const input = rescheduleInputSchema.safeParse(req.body);
    if (!uuidSchema.safeParse(req.params.id).success || !input.success || !req.auth) {
      res.status(400).json({ error: "Enter a valid booking and visit date." });
      return;
    }
    try {
      const outcome = await inTransaction(async (client) => {
        await expireHolds(client);
        const bookingResult = await client.query<{
          id: string;
          ticket_type_id: string;
          visit_date: string;
          quantity: number;
          guest_count: number;
          total_cents: number;
          status: string;
          expires_at: Date;
          reschedule_count: number;
        }>(
          `SELECT b.id, b.ticket_type_id, b.visit_date::text AS visit_date,
                  b.quantity, b.guest_count, b.total_cents, b.status,
                  b.expires_at, b.reschedule_count
           FROM bookings b
           WHERE b.id = $1 AND b.user_id = $2 FOR UPDATE`,
          [req.params.id, req.auth!.sub]
        );
        const booking = bookingResult.rows[0];
        if (!booking) return { status: 404, error: "Booking not found." } as const;
        if (
          booking.status === "expired" ||
          booking.status === "cancelled" ||
          (booking.status === "pending" && booking.expires_at <= new Date())
        ) {
          return { status: 409, error: "This booking can no longer be rescheduled." } as const;
        }
        if (booking.reschedule_count >= 1) {
          return { status: 409, error: "This booking has already been rescheduled." } as const;
        }
        const cutoff = await client.query<{ eligible: boolean }>(
          "SELECT NOW() <= (($1::date::timestamp AT TIME ZONE $2) - INTERVAL '24 hours') AS eligible",
          [booking.visit_date, parkTimeZone]
        );
        if (!cutoff.rows[0]?.eligible) {
          return { status: 409, error: "Bookings can only be rescheduled at least 24 hours before the visit date." } as const;
        }
        if (!(await isVisitDateAvailable(client, input.data.visitDate))) {
          return { status: 400, error: "Choose a valid visit date from today onward." } as const;
        }
        const ticketResult = await client.query<{ daily_capacity: number }>(
          "SELECT daily_capacity FROM ticket_types WHERE id = $1 AND active = TRUE FOR UPDATE",
          [booking.ticket_type_id]
        );
        if (!ticketResult.rowCount) return { status: 409, error: "That ticket type is no longer available." } as const;
        const reserved = await getReservedAdmissions(client, booking.ticket_type_id, input.data.visitDate, booking.id);
        if (reserved + booking.guest_count > ticketResult.rows[0]!.daily_capacity) {
          return { status: 409, error: "Not enough tickets remain for that date." } as const;
        }
        await client.query(
          "UPDATE bookings SET visit_date = $1, reschedule_count = reschedule_count + 1 WHERE id = $2",
          [input.data.visitDate, booking.id]
        );
        return {
          booking: {
            id: booking.id,
            visit_date: input.data.visitDate,
            quantity: booking.quantity,
            guest_count: booking.guest_count,
            total_cents: booking.total_cents,
            status: booking.status,
            expires_at: booking.expires_at.toISOString()
          }
        } as const;
      });
      if ("error" in outcome) {
        res.status(outcome.status ?? 500).json({ error: outcome.error });
        return;
      }
      res.json(outcome);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export const bookingRouter = createBookingRouter();

async function expireHolds(client: PoolClient): Promise<void> {
  await client.query(
    `UPDATE bookings SET status = 'expired'
     WHERE status = 'pending' AND expires_at <= NOW()`
  );
  await client.query(
    `UPDATE booking_holds bh SET status = 'expired', released_at = NOW()
     WHERE bh.status IN ('held', 'checkout')
       AND (bh.expires_at <= NOW() OR EXISTS (
         SELECT 1 FROM bookings b WHERE b.id = bh.booking_id AND b.status = 'expired'
       ))`
  );
}

async function isVisitDateAvailable(
  client: PoolClient,
  date: string
): Promise<boolean> {
  const result = await client.query<{ valid: boolean }>(
    "SELECT $1::date >= (NOW() AT TIME ZONE $2)::date AS valid",
    [date, parkTimeZone]
  );
  return Boolean(result.rows[0]?.valid);
}

async function getReservedAdmissions(
  client: PoolClient,
  ticketTypeId: string,
  date: string,
  excludedBookingId?: string
): Promise<number> {
  const result = await client.query<{ quantity: string }>(
    `SELECT COALESCE(SUM(b.quantity * tt.admissions_per_pass), 0)::text AS quantity
     FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
     WHERE b.ticket_type_id = $1 AND b.visit_date = $2
       AND (b.status = 'confirmed' OR (b.status = 'pending' AND b.expires_at > NOW()))
       AND ($3::uuid IS NULL OR b.id <> $3)`,
    [ticketTypeId, date, excludedBookingId ?? null]
  );
  return Number(result.rows[0]?.quantity ?? "0");
}

async function getAddOns(
  client: PoolClient,
  addOns: AddOnInput[]
): Promise<{ items: Array<{ id: string; price_cents: number; per_admission: boolean; quantity: number }> } | { error: string }> {
  if (new Set(addOns.map((item) => item.addOnId)).size !== addOns.length) {
    return { error: "Choose each add-on only once." };
  }
  if (!addOns.length) return { items: [] };
  const result = await client.query<{
    id: string;
    price_cents: number;
    per_admission: boolean;
  }>(
    "SELECT id, price_cents, per_admission FROM addons WHERE active = TRUE AND id = ANY($1::uuid[]) FOR SHARE",
    [addOns.map((item) => item.addOnId)]
  );
  if (result.rowCount !== addOns.length) return { error: "One or more selected add-ons are no longer available." };
  return {
    items: result.rows.map((item) => ({
      ...item,
      quantity: addOns.find((selection) => selection.addOnId === item.id)!.quantity
    }))
  };
}

async function findValidPromotion(
  client: PoolClient,
  code: string,
  lock = false
): Promise<
  | { status: 404; error: string }
  | { status: 409; error: string }
  | { id: string; code: string; discount_type: string; discount_value: number }
> {
  const promoResult = await client.query<{
    id: string;
    code: string;
    discount_type: string;
    discount_value: number;
    active: boolean;
    starts_at: Date | null;
    expires_at: Date | null;
    max_redemptions: number | null;
  }>(
    `SELECT id, code, discount_type, discount_value, active, starts_at, expires_at, max_redemptions
     FROM promo_codes WHERE UPPER(code) = UPPER($1)${lock ? " FOR UPDATE" : ""}`,
    [code]
  );
  const promo = promoResult.rows[0];
  if (!promo) return { status: 404, error: "Promotion code not found." };
  if (!promo.active) return { status: 409, error: "This promotion is no longer active." };
  const window = await client.query<{ valid: boolean }>(
    `SELECT ($1::timestamptz IS NULL OR $1::timestamptz <= NOW())
       AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW()) AS valid`,
    [promo.starts_at, promo.expires_at]
  );
  if (!window.rows[0]?.valid) return { status: 409, error: "This promotion is outside its valid date range." };
  if (promo.max_redemptions !== null) {
    const count = await client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM promo_code_redemptions WHERE promo_code_id = $1",
      [promo.id]
    );
    if (Number(count.rows[0]?.count ?? "0") >= promo.max_redemptions) {
      return { status: 409, error: "This promotion has reached its redemption limit." };
    }
  }
  return {
    id: promo.id,
    code: promo.code,
    discount_type: promo.discount_type,
    discount_value: promo.discount_value
  };
}

function calculateDiscount(ticketSubtotal: number, type: string, value: number): number {
  return Math.min(ticketSubtotal, type === "percent" ? Math.floor(ticketSubtotal * value / 100) : value);
}

function checkedCents(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("Booking price exceeds the supported range");
  return value;
}

function isRealDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
