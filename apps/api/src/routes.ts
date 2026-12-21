import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { OAuth2Client } from "google-auth-library";
import { Router, type Request, type Response } from "express";
import Stripe from "stripe";
import { z } from "zod";
import {
  createAdminMfaToken,
  createAdminSessionToken,
  createToken,
  hashPassword,
  requireAuth,
  requireRole,
  verifyAdminMfaToken,
  verifyPassword,
  type AdminMfaStage
} from "./auth.js";
import {
  createTotpQrCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  getTotpEncryptionKey,
  verifyTotp
} from "./admin-mfa.js";
import { bookingHoldMinutes, getStripeCheckoutExpiresAt } from "./booking-policy.js";
import { inTransaction, pool } from "./db.js";
import type { AuthClaims } from "./types.js";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : undefined;
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:5500";
const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleOAuthClient = new OAuth2Client();
const totpEncryptionKey = getTotpEncryptionKey(process.env.TOTP_ENCRYPTION_KEY);
const adminAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many admin sign-in attempts. Please wait and try again." }
});
const visitorAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please wait and try again." }
});
const maximumActiveBookingHolds = 3;

export const apiRouter = Router();

apiRouter.get("/health", async (_req, res, next) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/auth/register", visitorAuthRateLimit, async (req, res, next) => {
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(72)
  }).safeParse(req.body);

  if (!input.success) {
    res.status(400).json({ error: "Enter a name, valid email, and password with at least 10 characters." });
    return;
  }

  try {
    const email = input.data.email.toLowerCase();
    const passwordHash = await hashPassword(input.data.password);
    const result = await pool.query<{ id: string; name: string; email: string; role: AuthClaims["role"] }>(
      `INSERT INTO users (id, name, email, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role`,
      [randomUUID(), input.data.name, email, passwordHash]
    );
    const user = result.rows[0];
    if (!user) {
      throw new Error("User registration returned no user");
    }

    const claims: AuthClaims = { sub: user.id, email: user.email, role: user.role };
    res.status(201).json({ token: createToken(claims), user: { name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    if (isPostgresError(error, "23505")) {
      res.status(409).json({ error: "An account with that email already exists." });
      return;
    }
    next(error);
  }
});

apiRouter.post("/auth/login", visitorAuthRateLimit, async (req, res, next) => {
  const input = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(72)
  }).safeParse(req.body);

  if (!input.success) {
    res.status(400).json({ error: "Enter a valid email and password." });
    return;
  }

  try {
    const result = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: AuthClaims["role"];
      password_hash: string;
    }>(
      "SELECT id, name, email, role, password_hash FROM users WHERE email = $1",
      [input.data.email.toLowerCase()]
    );
    const user = result.rows[0];
    if (!user || !(await verifyPassword(input.data.password, user.password_hash))) {
      res.status(401).json({ error: "Email or password is incorrect." });
      return;
    }
    if (user.role === "admin") {
      res.status(403).json({ error: "Admin accounts must sign in with Google and an authenticator code." });
      return;
    }

    const claims: AuthClaims = { sub: user.id, email: user.email, role: user.role };
    res.json({ token: createToken(claims), user: { name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/auth/admin/google", adminAuthRateLimit, async (req, res, next) => {
  const input = z.object({ credential: z.string().min(1).max(16_384) }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "A valid Google sign-in credential is required." });
    return;
  }
  if (!googleClientId || !totpEncryptionKey) {
    res.status(503).json({ error: "Admin sign-in is not configured. Set the Google client ID and TOTP encryption key." });
    return;
  }

  let googleEmail: string | undefined;
  try {
    const ticket = await googleOAuthClient.verifyIdToken({
      idToken: input.data.credential,
      audience: googleClientId
    });
    const payload = ticket.getPayload();
    if (payload?.email_verified === true) googleEmail = payload.email;
  } catch (error) {
    if (error instanceof Error) console.warn("Google admin sign-in credential was rejected:", error.message);
    res.status(401).json({ error: "Google sign-in could not be verified. Please try again." });
    return;
  }

  if (!googleEmail) {
    res.status(401).json({ error: "Use a Google account with a verified email address." });
    return;
  }

  try {
    const result = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: AuthClaims["role"];
      secret_encrypted: string | null;
    }>(
      `SELECT users.id, users.name, users.email, users.role, admin_mfa.secret_encrypted
       FROM users
       LEFT JOIN admin_mfa ON admin_mfa.user_id = users.id
       WHERE lower(users.email) = $1`,
      [googleEmail.toLowerCase()]
    );
    const user = result.rows[0];
    if (!user || user.role !== "admin") {
      res.status(403).json({ error: "This Google account is not enabled for WonderPark admin access." });
      return;
    }

    const stage: AdminMfaStage = user.secret_encrypted ? "verify" : "enroll";
    const claims: AuthClaims = { sub: user.id, email: user.email, role: "admin" };
    res.json({
      challengeToken: createAdminMfaToken(claims, stage),
      stage
    });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/auth/admin/mfa/setup", adminAuthRateLimit, async (req, res, next) => {
  const claims = readAdminChallenge(req, res, "enroll");
  if (!claims) return;
  if (!totpEncryptionKey) {
    res.status(503).json({ error: "Admin MFA is not configured. Set TOTP_ENCRYPTION_KEY and restart the API." });
    return;
  }

  try {
    const userResult = await findCurrentAdmin(claims);
    const user = userResult.rows[0];
    if (!user) {
      res.status(403).json({ error: "This account no longer has admin access." });
      return;
    }

    const secret = generateTotpSecret();
    const encryptedSecret = encryptTotpSecret(secret, user.id, totpEncryptionKey);
    const saved = await pool.query(
      `INSERT INTO admin_mfa (user_id, pending_secret_encrypted, pending_expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '10 minutes')
       ON CONFLICT (user_id) DO UPDATE
         SET pending_secret_encrypted = EXCLUDED.pending_secret_encrypted,
             pending_expires_at = EXCLUDED.pending_expires_at,
             failed_attempts = 0,
             failure_window_started_at = NULL,
             locked_until = NULL,
             updated_at = NOW()
         WHERE admin_mfa.secret_encrypted IS NULL
       RETURNING user_id`,
      [user.id, encryptedSecret]
    );
    if (!saved.rowCount) {
      res.status(409).json({ error: "Authenticator MFA is already enrolled. Sign in with your current code." });
      return;
    }

    res.json({
      secret,
      qrCodeDataUrl: await createTotpQrCode(user.email, secret)
    });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/auth/admin/mfa/confirm", adminAuthRateLimit, async (req, res, next) => {
  const claims = readAdminChallenge(req, res, "enroll");
  if (!claims) return;
  const input = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Enter the six-digit code from your authenticator app." });
    return;
  }
  if (!totpEncryptionKey) {
    res.status(503).json({ error: "Admin MFA is not configured. Set TOTP_ENCRYPTION_KEY and restart the API." });
    return;
  }

  try {
    const userResult = await findCurrentAdmin(claims);
    const user = userResult.rows[0];
    if (!user) {
      res.status(403).json({ error: "This account no longer has admin access." });
      return;
    }
    const mfaResult = await pool.query<{
      secret_encrypted: string | null;
      pending_secret_encrypted: string | null;
      pending_expires_at: Date | null;
      locked_until: Date | null;
    }>(
      `SELECT secret_encrypted, pending_secret_encrypted, pending_expires_at, locked_until
       FROM admin_mfa WHERE user_id = $1`,
      [user.id]
    );
    const mfa = mfaResult.rows[0];
    if (!mfa?.pending_secret_encrypted || !mfa.pending_expires_at || mfa.pending_expires_at <= new Date() || mfa.secret_encrypted) {
      res.status(409).json({ error: "MFA setup expired. Sign in with Google to start again." });
      return;
    }
    if (mfa.locked_until && mfa.locked_until > new Date()) {
      res.status(429).json({ error: "Too many incorrect codes. Wait ten minutes before trying again." });
      return;
    }

    const secret = decryptTotpSecret(mfa.pending_secret_encrypted, user.id, totpEncryptionKey);
    const matchedStep = verifyTotp(secret, input.data.code);
    if (matchedStep === null) {
      const locked = await recordFailedMfaAttempt(user.id);
      res.status(locked ? 429 : 401).json({
        error: locked
          ? "Too many incorrect codes. Wait ten minutes before trying again."
          : "That authenticator code is incorrect. Try the current six-digit code."
      });
      return;
    }

    const confirmed = await pool.query(
      `UPDATE admin_mfa
       SET secret_encrypted = pending_secret_encrypted,
           pending_secret_encrypted = NULL,
           pending_expires_at = NULL,
           last_used_step = $2,
           failed_attempts = 0,
           failure_window_started_at = NULL,
           locked_until = NULL,
           updated_at = NOW()
       WHERE user_id = $1 AND secret_encrypted IS NULL
         AND pending_expires_at > NOW() AND last_used_step < $2
       RETURNING user_id`,
      [user.id, matchedStep]
    );
    if (!confirmed.rowCount) {
      res.status(409).json({ error: "MFA setup expired or was already completed. Sign in again to continue." });
      return;
    }

    res.json({
      token: createAdminSessionToken({ sub: user.id, email: user.email, role: "admin" }),
      user: { name: user.name, email: user.email, role: "admin" }
    });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/auth/admin/mfa/verify", adminAuthRateLimit, async (req, res, next) => {
  const claims = readAdminChallenge(req, res, "verify");
  if (!claims) return;
  const input = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Enter the six-digit code from your authenticator app." });
    return;
  }
  if (!totpEncryptionKey) {
    res.status(503).json({ error: "Admin MFA is not configured. Set TOTP_ENCRYPTION_KEY and restart the API." });
    return;
  }

  try {
    const userResult = await findCurrentAdmin(claims);
    const user = userResult.rows[0];
    if (!user) {
      res.status(403).json({ error: "This account no longer has admin access." });
      return;
    }
    const mfaResult = await pool.query<{
      secret_encrypted: string | null;
      last_used_step: string;
      locked_until: Date | null;
    }>(
      `SELECT secret_encrypted, last_used_step, locked_until
       FROM admin_mfa WHERE user_id = $1`,
      [user.id]
    );
    const mfa = mfaResult.rows[0];
    if (!mfa?.secret_encrypted) {
      res.status(409).json({ error: "Authenticator MFA has not been enrolled. Sign in with Google to set it up." });
      return;
    }
    if (mfa.locked_until && mfa.locked_until > new Date()) {
      res.status(429).json({ error: "Too many incorrect codes. Wait ten minutes before trying again." });
      return;
    }

    const secret = decryptTotpSecret(mfa.secret_encrypted, user.id, totpEncryptionKey);
    const matchedStep = verifyTotp(secret, input.data.code);
    if (matchedStep === null || matchedStep <= Number(mfa.last_used_step)) {
      const locked = await recordFailedMfaAttempt(user.id);
      res.status(locked ? 429 : 401).json({
        error: locked
          ? "Too many incorrect codes. Wait ten minutes before trying again."
          : "That authenticator code is invalid or has already been used."
      });
      return;
    }

    const consumed = await pool.query(
      `UPDATE admin_mfa
       SET last_used_step = $2,
           failed_attempts = 0,
           failure_window_started_at = NULL,
           locked_until = NULL,
           updated_at = NOW()
       WHERE user_id = $1 AND secret_encrypted = $3
         AND last_used_step < $2
         AND (locked_until IS NULL OR locked_until <= NOW())
       RETURNING user_id`,
      [user.id, matchedStep, mfa.secret_encrypted]
    );
    if (!consumed.rowCount) {
      const locked = await recordFailedMfaAttempt(user.id);
      res.status(locked ? 429 : 401).json({
        error: locked
          ? "Too many incorrect codes. Wait ten minutes before trying again."
          : "That authenticator code is invalid or has already been used."
      });
      return;
    }

    res.json({
      token: createAdminSessionToken({ sub: user.id, email: user.email, role: "admin" }),
      user: { name: user.name, email: user.email, role: "admin" }
    });
  } catch (error) {
    next(error);
  }
});

apiRouter.get("/ticket-types", async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, slug, name, description, price_cents, daily_capacity, admissions_per_pass
       FROM ticket_types WHERE active = TRUE
       ORDER BY CASE slug
         WHEN 'day-pass' THEN 1
         WHEN 'family-pass' THEN 2
         WHEN 'evening-pass' THEN 3
         ELSE 4
       END, price_cents`
    );
    res.json({ ticketTypes: result.rows });
  } catch (error) {
    next(error);
  }
});

apiRouter.get("/rides", async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, slug, name, category, minimum_height_cm, status, estimated_wait_mins
       FROM rides ORDER BY name`
    );
    res.json({ rides: result.rows });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/bookings", requireAuth, async (req, res, next) => {
  if (!stripe) {
    res.status(503).json({ error: "Online checkout is not configured. Add a Stripe test secret key to the API environment." });
    return;
  }

  const input = z.object({
    ticketTypeId: z.string().uuid(),
    visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    quantity: z.number().int().min(1).max(10)
  }).safeParse(req.body);

  if (!input.success || !req.auth) {
    res.status(400).json({ error: "Choose a ticket type, visit date, and quantity from 1 to 10." });
    return;
  }

  if (!isRealDate(input.data.visitDate)) {
    res.status(400).json({ error: "Choose a valid visit date from today onward." });
    return;
  }

  try {
    const dateCheck = await pool.query<{ is_valid: boolean }>(
      "SELECT $1::date >= (NOW() AT TIME ZONE $2)::date AS is_valid",
      [input.data.visitDate, parkTimeZone]
    );
    if (!dateCheck.rows[0]?.is_valid) {
      res.status(400).json({ error: "Choose a valid visit date from today onward." });
      return;
    }

    const booking = await inTransaction(async (client) => {
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 FOR UPDATE",
        [req.auth?.sub]
      );
      if (!account.rowCount) {
        return { status: 401, error: "Your account is no longer available. Sign in again." } as const;
      }

      const activeHolds = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM bookings
         WHERE user_id = $1 AND status = 'pending' AND expires_at > NOW()`,
        [req.auth?.sub]
      );
      if (Number(activeHolds.rows[0]?.count ?? "0") >= maximumActiveBookingHolds) {
        return {
          status: 429,
          error: "You already have three active booking holds. Complete checkout or wait for a hold to expire."
        } as const;
      }

      const ticketType = await client.query<{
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
      const selectedType = ticketType.rows[0];
      if (!selectedType) {
        return { status: 409, error: "That ticket type is no longer available." } as const;
      }

      await client.query(
        `UPDATE bookings SET status = 'expired'
         WHERE ticket_type_id = $1 AND visit_date = $2
           AND status = 'pending' AND expires_at <= NOW()`,
        [selectedType.id, input.data.visitDate]
      );
      const reserved = await client.query<{ quantity: string }>(
        `SELECT COALESCE(SUM(b.quantity * tt.admissions_per_pass), 0)::text AS quantity
         FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
         WHERE b.ticket_type_id = $1 AND b.visit_date = $2
           AND (b.status = 'confirmed' OR (b.status = 'pending' AND b.expires_at > NOW()))`,
        [selectedType.id, input.data.visitDate]
      );
      const alreadyReserved = Number(reserved.rows[0]?.quantity ?? "0");
      if (alreadyReserved + input.data.quantity * selectedType.admissions_per_pass > selectedType.daily_capacity) {
        return {
          status: 409,
          error: "Not enough tickets remain for that date. Try a smaller quantity or another ticket type."
        } as const;
      }

      const id = randomUUID();
      const totalCents = selectedType.price_cents * input.data.quantity;
      const created = await client.query<{ expires_at: Date }>(
        `INSERT INTO bookings
           (id, user_id, ticket_type_id, visit_date, quantity, total_cents, status, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW() + ($7 * INTERVAL '1 minute'))
        RETURNING expires_at`,
        [id, req.auth?.sub, selectedType.id, input.data.visitDate, input.data.quantity, totalCents, bookingHoldMinutes]
      );
      const expiresAt = created.rows[0]?.expires_at;
      if (!expiresAt) {
        throw new Error("Booking creation returned no expiry time");
      }
      return {
        id,
        status: "pending",
        ticketName: selectedType.name,
        totalCents,
        currency: "usd",
        expiresAt: expiresAt.toISOString()
      } as const;
    });

    if (typeof booking.status === "number") {
      res.status(booking.status).json({ error: booking.error });
      return;
    }
    res.status(201).json({ booking });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/bookings/:id/checkout", requireAuth, async (req, res, next) => {
  if (!stripe) {
    res.status(503).json({ error: "Online checkout is not configured. Add a Stripe test secret key to the API environment." });
    return;
  }

  const bookingId = req.params.id;
  if (!isUuid(bookingId) || !req.auth) {
    res.status(400).json({ error: "Invalid booking." });
    return;
  }

  try {
    const checkout = await inTransaction(async (client) => {
      const result = await client.query<{
        id: string;
        ticket_name: string;
        quantity: number;
        total_cents: number;
        status: string;
        expires_at: Date;
        database_now: Date;
        stripe_session_id: string | null;
      }>(
        `SELECT b.id, tt.name AS ticket_name, b.quantity, b.total_cents, b.status,
                b.expires_at, NOW() AS database_now, b.stripe_session_id
         FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
         WHERE b.id = $1 AND b.user_id = $2
         FOR UPDATE OF b`,
        [bookingId, req.auth?.sub]
      );
      const booking = result.rows[0];
      if (!booking || booking.status !== "pending" || booking.expires_at <= booking.database_now) {
        return { error: "This booking is unavailable or has expired. Please start a new booking." } as const;
      }

      if (booking.stripe_session_id) {
        const existingSession = await stripe.checkout.sessions.retrieve(booking.stripe_session_id);
        if (existingSession.status === "open" && existingSession.url) {
          return { checkoutUrl: existingSession.url } as const;
        }
        return { error: "Checkout for this booking has already been completed or expired." } as const;
      }

      const stripeExpiresAt = getStripeCheckoutExpiresAt(booking.expires_at, booking.database_now);
      if (stripeExpiresAt === null) {
        return { error: "This booking is too close to expiry for Checkout. Please start a new booking." } as const;
      }

      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          customer_email: req.auth?.email,
          line_items: [{
            quantity: booking.quantity,
            price_data: {
              currency: "usd",
              unit_amount: booking.total_cents / booking.quantity,
              product_data: { name: booking.ticket_name }
            }
          }],
          metadata: { bookingId: booking.id },
          success_url: `${webOrigin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${webOrigin}/?checkout=cancelled`,
          expires_at: stripeExpiresAt
        },
        { idempotencyKey: `wonderpark-checkout-${booking.id}` }
      );
      if (!session.url) {
        throw new Error("Stripe did not return a checkout URL");
      }
      await client.query(
        "UPDATE bookings SET stripe_session_id = $1 WHERE id = $2",
        [session.id, booking.id]
      );
      return { checkoutUrl: session.url } as const;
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

apiRouter.get("/me/bookings", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT b.id, b.visit_date::text AS visit_date, b.quantity,
              b.quantity * tt.admissions_per_pass AS guest_count,
              b.total_cents,
              CASE WHEN b.status = 'pending' AND b.expires_at <= NOW()
                   THEN 'expired' ELSE b.status END AS status,
              b.created_at,
              tt.name AS ticket_name,
              COALESCE(json_agg(json_build_object('id', t.id, 'token', t.token, 'usedAt', t.used_at))
                FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS tickets
       FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
       LEFT JOIN tickets t ON t.booking_id = b.id
       WHERE b.user_id = $1
       GROUP BY b.id, tt.name, tt.admissions_per_pass ORDER BY b.created_at DESC`,
      [req.auth?.sub]
    );
    res.json({ bookings: result.rows });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/entries/validate", requireAuth, requireRole("operator", "admin"), async (req, res, next) => {
  const input = z.object({ token: z.string().uuid() }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Scan or enter a valid ticket QR code." });
    return;
  }

  try {
    const outcome = await inTransaction(async (client) => {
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
        [input.data.token, parkTimeZone]
      );
      const ticket = ticketResult.rows[0];
      if (!ticket) return { status: 404, error: "Ticket not found." } as const;
      if (ticket.status !== "confirmed") return { status: 409, error: "This ticket has not been paid for." } as const;
      if (!ticket.is_visit_day) {
        return { status: 409, error: "This ticket is not valid for today." } as const;
      }
      if (!ticket.is_admission_time) {
        return { status: 409, error: "Twilight Pass admission starts at 4 PM." } as const;
      }
      if (ticket.used_at) return { status: 409, error: "This ticket has already been used." } as const;

      await client.query("UPDATE tickets SET used_at = NOW() WHERE id = $1", [ticket.id]);
      await client.query("INSERT INTO entries (id, ticket_id) VALUES ($1, $2)", [randomUUID(), ticket.id]);
      return { status: 200, message: "Ticket validated. Welcome to WonderPark!" } as const;
    });
    res.status(outcome.status).json("error" in outcome ? { error: outcome.error } : { message: outcome.message });
  } catch (error) {
    next(error);
  }
});

apiRouter.get("/admin/summary", requireAuth, requireRole("admin"), async (_req, res, next) => {
  try {
    const [sales, visitors, rides] = await Promise.all([
      pool.query<{ tickets_sold: string; revenue_cents: string }>(
        `SELECT COALESCE(SUM(b.quantity * tt.admissions_per_pass), 0)::text AS tickets_sold,
                COALESCE(SUM(total_cents), 0)::text AS revenue_cents
         FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
         WHERE b.status = 'confirmed'`
      ),
      pool.query<{ visitors_today: string }>(
        "SELECT COUNT(*)::text AS visitors_today FROM entries WHERE (entered_at AT TIME ZONE $1)::date = (NOW() AT TIME ZONE $1)::date",
        [parkTimeZone]
      ),
      pool.query(
        `SELECT id, slug, name, category, minimum_height_cm, status, estimated_wait_mins
         FROM rides ORDER BY name`
      )
    ]);
    res.json({
      ticketsSold: Number(sales.rows[0]?.tickets_sold ?? "0"),
      revenueCents: Number(sales.rows[0]?.revenue_cents ?? "0"),
      visitorsToday: Number(visitors.rows[0]?.visitors_today ?? "0"),
      rides: rides.rows
    });
  } catch (error) {
    next(error);
  }
});

apiRouter.post("/staff/operators", requireAuth, requireRole("admin"), async (req, res, next) => {
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(72)
  }).safeParse(req.body);

  if (!input.success) {
    res.status(400).json({ error: "Enter a name, valid email, and password with at least 10 characters." });
    return;
  }

  try {
    const result = await pool.query<{ id: string; name: string; email: string; role: AuthClaims["role"] }>(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'operator')
       RETURNING id, name, email, role`,
      [randomUUID(), input.data.name, input.data.email.toLowerCase(), await hashPassword(input.data.password)]
    );
    const operator = result.rows[0];
    if (!operator) {
      throw new Error("Operator account creation returned no user");
    }
    res.status(201).json({ user: operator });
  } catch (error) {
    if (isPostgresError(error, "23505")) {
      res.status(409).json({ error: "An account with that email already exists." });
      return;
    }
    next(error);
  }
});

apiRouter.patch("/admin/rides/:id", requireAuth, requireRole("operator", "admin"), async (req, res, next) => {
  const input = z.object({
    status: z.enum(["open", "maintenance", "closed"]),
    estimatedWaitMins: z.number().int().min(0).max(240)
  }).safeParse(req.body);
  if (!input.success || !isUuid(req.params.id)) {
    res.status(400).json({ error: "Choose a valid ride status and wait time." });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE rides SET status = $1, estimated_wait_mins = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, name, status, estimated_wait_mins`,
      [input.data.status, input.data.estimatedWaitMins, req.params.id]
    );
    if (!result.rows[0]) {
      res.status(404).json({ error: "Ride not found." });
      return;
    }
    res.json({ ride: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

export async function handleStripeWebhook(request: Request, response: Response): Promise<void> {
  if (!stripe || !stripeWebhookSecret) {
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
    event = stripe.webhooks.constructEvent(request.body, signature, stripeWebhookSecret);
  } catch (error) {
    response.status(400).json({ error: error instanceof Error ? error.message : "Invalid Stripe webhook." });
    return;
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object;
    const bookingId = session.metadata?.bookingId;
    if (session.payment_status === "paid" && bookingId && isUuid(bookingId)) {
      try {
        const result = await confirmBooking(bookingId, session);
        if (result === "refund") {
          const paymentIntent = session.payment_intent;
          const paymentIntentId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id;
          if (!paymentIntentId || !stripe) {
            throw new Error(`Could not identify payment intent for expired booking ${bookingId}`);
          }
          await stripe.refunds.create(
            { payment_intent: paymentIntentId, reason: "requested_by_customer" },
            { idempotencyKey: `late-booking-refund-${bookingId}` }
          );
        }
      } catch (error) {
        console.error("Could not confirm paid booking", error);
        response.status(500).json({ error: "Could not finish processing the paid booking." });
        return;
      }
    }
  } else if (event.type === "checkout.session.expired") {
    const session = event.data.object;
    const bookingId = session.metadata?.bookingId;
    if (bookingId && isUuid(bookingId)) {
      try {
        await pool.query(
          "UPDATE bookings SET status = 'expired' WHERE id = $1 AND status = 'pending'",
          [bookingId]
        );
      } catch (error) {
        console.error("Could not expire checkout booking", error);
        response.status(500).json({ error: "Could not update the expired booking." });
        return;
      }
    }
  }

  response.json({ received: true });
}

async function confirmBooking(
  bookingId: string,
  session: Stripe.Checkout.Session
): Promise<"confirmed" | "already-confirmed" | "refund"> {
  return inTransaction(async (client) => {
    const result = await client.query<{
      status: string;
      expires_at: Date;
      quantity: number;
      admissions_per_pass: number;
    }>(
      `SELECT b.status, b.expires_at, b.quantity, tt.admissions_per_pass
       FROM bookings b JOIN ticket_types tt ON tt.id = b.ticket_type_id
       WHERE b.id = $1 FOR UPDATE OF b`,
      [bookingId]
    );
    const booking = result.rows[0];
    if (!booking) {
      throw new Error(`Paid booking ${bookingId} was not found`);
    }
    if (booking.status === "confirmed") {
      return "already-confirmed";
    }
    if (booking.status !== "pending" || booking.expires_at <= new Date()) {
      await client.query("UPDATE bookings SET status = 'expired' WHERE id = $1", [bookingId]);
      return "refund";
    }

    await client.query(
      "UPDATE bookings SET status = 'confirmed' WHERE id = $1",
      [bookingId]
    );
    const guestCount = booking.quantity * booking.admissions_per_pass;
    for (let index = 0; index < guestCount; index += 1) {
      await client.query(
        "INSERT INTO tickets (id, booking_id, token) VALUES ($1, $2, $3)",
        [randomUUID(), bookingId, randomUUID()]
      );
    }
    if (session.id) {
      await client.query(
        "UPDATE bookings SET stripe_session_id = $1 WHERE id = $2",
        [session.id, bookingId]
      );
    }
    return "confirmed";
  });
}

function readAdminChallenge(
  request: Request,
  response: Response,
  stage: AdminMfaStage
): AuthClaims | null {
  const authorization = request.header("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : undefined;
  const claims = token ? verifyAdminMfaToken(token, stage) : null;
  if (!claims) {
    response.status(401).json({ error: "Your admin sign-in step expired. Sign in with Google again." });
    return null;
  }
  return claims;
}

function findCurrentAdmin(claims: AuthClaims): Promise<{
  rows: Array<{ id: string; name: string; email: string }>;
}> {
  return pool.query<{ id: string; name: string; email: string }>(
    `SELECT id, name, email FROM users
     WHERE id = $1 AND lower(email) = $2 AND role = 'admin'`,
    [claims.sub, claims.email.toLowerCase()]
  );
}

async function recordFailedMfaAttempt(userId: string): Promise<boolean> {
  const result = await pool.query<{ locked_until: Date | null }>(
    `UPDATE admin_mfa
     SET failed_attempts =
           CASE WHEN failure_window_started_at IS NULL
                     OR failure_window_started_at < NOW() - INTERVAL '10 minutes'
                THEN 1 ELSE failed_attempts + 1 END,
         failure_window_started_at =
           CASE WHEN failure_window_started_at IS NULL
                     OR failure_window_started_at < NOW() - INTERVAL '10 minutes'
                THEN NOW() ELSE failure_window_started_at END,
         locked_until =
           CASE WHEN failure_window_started_at IS NULL
                     OR failure_window_started_at < NOW() - INTERVAL '10 minutes'
                THEN NULL
                WHEN failed_attempts + 1 >= 5
                THEN NOW() + INTERVAL '10 minutes'
                ELSE locked_until END,
         updated_at = NOW()
     WHERE user_id = $1
     RETURNING locked_until`,
    [userId]
  );
  const lockedUntil = result.rows[0]?.locked_until;
  return lockedUntil !== null && lockedUntil !== undefined && lockedUntil > new Date();
}

function isPostgresError(error: unknown, code: string): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === code;
}

function isUuid(value: string | undefined): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isRealDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
