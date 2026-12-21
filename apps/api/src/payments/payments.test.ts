import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import Stripe from "stripe";
import { after, before, test } from "node:test";

process.env.JWT_SECRET ??= "wonderpark-payments-test-secret-key-32-chars";
process.env.DATABASE_URL ??= "postgres://localhost/wonderpark-payments-test";

const { createToken } = await import("../auth.js");
const { createPaymentsRouter, createStripeWebhookHandler } = await import("./index.js");

const userId = "11111111-1111-4111-8111-111111111111";
const bookingId = "22222222-2222-4222-8222-222222222222";
const ticketToken = "55555555-5555-4555-8555-555555555555";
const ownerToken = createToken({ sub: userId, email: "visitor@test.invalid", role: "visitor" });
const operatorToken = createToken({ sub: userId, email: "operator@test.invalid", role: "operator" });

class FakeDatabase {
  booking = this.newBooking();
  hold: { status: string; expires_at: Date } | undefined;
  tickets: Array<{ id: string; token: string; used_at: Date | null }> = [];
  entries: Array<{ id: string; ticket_id: string; entered_at: Date }> = [];
  admissionTimeAllowed = true;
  async connect(): Promise<PoolClient> {
    return this as unknown as PoolClient;
  }
  release(): void {}
  async query<R extends QueryResultRow = QueryResultRow>(
    sql: string,
    values: unknown[] = []
  ): Promise<QueryResult<R>> {
    const text = sql.replace(/\s+/g, " ").trim();
    const now = new Date();
    let rows: unknown[] = [];

    if (text.startsWith("SELECT b.id, b.user_id, u.email")) {
      rows = [{
        id: this.booking.id,
        user_id: userId,
        email: "visitor@test.invalid",
        ticket_name: "Test pass",
        quantity: this.booking.quantity,
        total_cents: this.booking.total_cents,
        status: this.booking.status,
        expires_at: this.booking.expires_at,
        database_now: now,
        stripe_session_id: this.booking.stripe_session_id,
        hold_status: this.hold?.status ?? null,
        hold_expires_at: this.hold?.expires_at ?? null
      }];
    } else if (text.startsWith("SELECT b.id, b.user_id, b.visit_date::text")) {
      rows = [{
        id: this.booking.id,
        user_id: userId,
        visit_date: "2099-12-31",
        quantity: this.booking.quantity,
        guest_count: 2,
        total_cents: this.booking.total_cents,
        status: this.booking.status,
        expires_at: this.booking.expires_at,
        ticket_name: "Test pass",
        stripe_session_id: this.booking.stripe_session_id,
        has_used_ticket: this.tickets.some((ticket) => ticket.used_at !== null),
        can_refund: true
      }];
    } else if (text.startsWith("SELECT t.id, t.used_at, b.status")) {
      const ticket = this.tickets.find((item) => item.token === values[0]);
      rows = ticket ? [{
        id: ticket.id,
        used_at: ticket.used_at,
        status: this.booking.status,
        is_visit_day: true,
        is_admission_time: this.admissionTimeAllowed
      }] : [];
    } else if (text.startsWith("SELECT b.status, b.expires_at")) {
      rows = [{
        status: this.booking.status,
        expires_at: this.booking.expires_at,
        quantity: this.booking.quantity,
        admissions_per_pass: 2,
        total_cents: this.booking.total_cents,
        stripe_session_id: this.booking.stripe_session_id
      }];
    } else if (text.startsWith("SELECT status, stripe_session_id FROM bookings")) {
      rows = [{ status: this.booking.status, stripe_session_id: this.booking.stripe_session_id }];
    } else if (text.startsWith("UPDATE bookings SET stripe_session_id")) {
      this.booking.stripe_session_id = String(values[0]);
    } else if (text.startsWith("UPDATE bookings SET expires_at")) {
      this.booking.expires_at = new Date(values[0] as Date);
    } else if (text.startsWith("INSERT INTO booking_holds")) {
      this.hold = { status: "checkout", expires_at: new Date(values[1] as Date) };
    } else if (text.startsWith("UPDATE bookings SET status = 'confirmed'")) {
      this.booking.status = "confirmed";
    } else if (text.startsWith("UPDATE bookings SET status = 'expired'")) {
      if (this.booking.status === "pending") this.booking.status = "expired";
    } else if (text.startsWith("UPDATE bookings SET status = 'cancelled'")) {
      this.booking.status = "cancelled";
    } else if (text.startsWith("UPDATE booking_holds")) {
      this.hold = { status: text.includes("SET status = 'converted'") ? "converted" :
        text.includes("SET status = 'expired'") ? "expired" : "released", expires_at: this.booking.expires_at };
    } else if (text.startsWith("INSERT INTO tickets")) {
      this.tickets.push({ id: String(values[0]), token: String(values[2]), used_at: null });
    } else if (text.startsWith("UPDATE tickets SET used_at")) {
      const ticket = this.tickets.find((item) => item.id === values[0]);
      if (ticket) ticket.used_at = now;
    } else if (text.startsWith("INSERT INTO entries")) {
      const entry = { id: String(values[0]), ticket_id: String(values[1]), entered_at: now };
      this.entries.push(entry);
      rows = [{ entered_at: now }];
    }

    return {
      rows: rows as R[],
      rowCount: rows.length || 1,
      command: "",
      oid: 0,
      fields: []
    };
  }

  reset(status = "pending"): void {
    this.booking = this.newBooking(status);
    this.hold = undefined;
    this.tickets = [];
    this.entries = [];
    this.admissionTimeAllowed = true;
  }

  private newBooking(status = "pending") {
    const now = new Date();
    return {
      id: bookingId,
      status,
      quantity: 1,
      total_cents: 5900,
      expires_at: new Date(now.getTime() + 32 * 60_000),
      stripe_session_id: null as string | null
    };
  }
}

const database = new FakeDatabase();
const currentSession = {
  id: "cs_test_wonderpark",
  object: "checkout.session",
  status: "open" as "open" | "complete" | "expired",
  payment_status: "unpaid" as "paid" | "unpaid" | "no_payment_required",
  mode: "payment",
  amount_total: 5900,
  currency: "usd",
  expires_at: Math.floor((Date.now() + 32 * 60_000) / 1_000),
  url: "https://checkout.stripe.test/session",
  metadata: { bookingId },
  payment_intent: "pi_test_wonderpark"
};
const refunds = new Map<string, { status: string; amount: number }>();
let eventFixture: Stripe.Event;

const stripeMock = {
  checkout: {
    sessions: {
      create: async (data: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => {
        currentSession.expires_at = data.expires_at ?? currentSession.expires_at;
        currentSession.status = "open";
        assert.ok(options.idempotencyKey);
        return currentSession;
      },
      retrieve: async () => currentSession,
      expire: async () => {
        currentSession.status = "expired";
        return currentSession;
      }
    }
  },
  refunds: {
    create: async (
      _params: Stripe.RefundCreateParams,
      options: Stripe.RequestOptions
    ) => {
      const key = options.idempotencyKey ?? "missing";
      const previous = refunds.get(key);
      if (previous) return previous;
      const refund = { status: "succeeded", amount: currentSession.amount_total };
      refunds.set(key, refund);
      return refund;
    }
  },
  webhooks: {
    constructEvent: (body: Buffer, signature: string) => {
      assert.ok(Buffer.isBuffer(body));
      assert.equal(signature, "signed-test-fixture");
      return eventFixture;
    }
  }
} as unknown as Stripe;

const dependencies = {
  database: database as unknown as Pick<Pool, "query" | "connect">,
  stripe: stripeMock,
  webhookSecret: "whsec_test_fixture"
};
const app = express();
app.post("/webhook", express.raw({ type: "application/json" }), createStripeWebhookHandler(dependencies));
app.use(express.json());
app.use("/api", createPaymentsRouter(dependencies));
let server: ReturnType<typeof app.listen>;
let baseUrl = "";

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await once(server, "close");
});

test("checkout aligns both hold deadlines with Stripe's minimum-valid expiry", async () => {
  database.reset();
  const response = await fetch(`${baseUrl}/api/bookings/${bookingId}/checkout`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { checkoutUrl: string; expiresAt: string };
  assert.equal(body.checkoutUrl, currentSession.url);
  assert.equal(new Date(body.expiresAt).getTime(), currentSession.expires_at * 1_000);
  assert.equal(database.booking.expires_at.getTime(), currentSession.expires_at * 1_000);
  assert.equal(database.hold?.expires_at.getTime(), currentSession.expires_at * 1_000);
});

test("checkout rejects a deadline that cannot satisfy Stripe's 30-minute minimum", async () => {
  database.reset();
  database.booking.expires_at = new Date(Date.now() + 29 * 60_000);
  const response = await fetch(`${baseUrl}/api/bookings/${bookingId}/checkout`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(response.status, 409);
  assert.equal(database.booking.stripe_session_id, null);
});

test("paid completion issues admissions once and entry scans remain once-only", async () => {
  database.reset();
  database.booking.stripe_session_id = currentSession.id;
  currentSession.status = "complete";
  currentSession.payment_status = "paid";
  currentSession.expires_at = Math.floor((Date.now() + 5 * 60_000) / 1_000);
  await sendWebhook("checkout.session.completed", Math.floor(Date.now() / 1_000));
  await sendWebhook("checkout.session.completed", Math.floor(Date.now() / 1_000));

  assert.equal(database.booking.status, "confirmed");
  assert.equal(database.tickets.length, 2, "one QR is issued per admission");
  const scan = () => fetch(`${baseUrl}/api/entries/validate`, {
    method: "POST",
    headers: { authorization: `Bearer ${operatorToken}`, "content-type": "application/json" },
    body: JSON.stringify({ token: database.tickets[0]?.token })
  });
  const first = await scan();
  const replay = await scan();
  assert.deepEqual([first.status, replay.status].sort(), [200, 409]);
  assert.equal(database.entries.length, 1);
});

test("Twilight admissions are rejected before the local 4 PM gate", async () => {
  database.reset("confirmed");
  database.admissionTimeAllowed = false;
  database.tickets.push({ id: "66666666-6666-4666-8666-666666666666", token: ticketToken, used_at: null });
  const response = await fetch(`${baseUrl}/api/entries/validate`, {
    method: "POST",
    headers: { authorization: `Bearer ${operatorToken}`, "content-type": "application/json" },
    body: JSON.stringify({ token: ticketToken })
  });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "Twilight Pass admission starts at 4 PM." });
  assert.equal(database.entries.length, 0);
});

test("expired and late paid webhook replays are idempotent and late payment is refunded", async () => {
  database.reset();
  database.booking.stripe_session_id = currentSession.id;
  currentSession.status = "expired";
  currentSession.payment_status = "paid";
  currentSession.expires_at = Math.floor((Date.now() - 60_000) / 1_000);
  await sendWebhook("checkout.session.expired", Math.floor(Date.now() / 1_000));
  await sendWebhook("checkout.session.expired", Math.floor(Date.now() / 1_000));
  await sendWebhook("checkout.session.async_payment_succeeded", Math.floor(Date.now() / 1_000));
  await sendWebhook("checkout.session.async_payment_succeeded", Math.floor(Date.now() / 1_000));

  assert.equal(database.booking.status, "expired");
  assert.equal(database.tickets.length, 0);
  assert.equal(refunds.get(`wonderpark-refund-${currentSession.id}`)?.status, "succeeded");
});

test("cancelling a confirmed booking refunds the paid session with a stable key", async () => {
  database.reset("confirmed");
  database.booking.stripe_session_id = currentSession.id;
  currentSession.status = "complete";
  currentSession.payment_status = "paid";
  const response = await fetch(`${baseUrl}/api/bookings/${bookingId}/cancel`, {
    method: "POST",
    headers: { authorization: `Bearer ${ownerToken}`, "content-type": "application/json" },
    body: JSON.stringify({ reason: "Plans changed" })
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { booking: { status: string }; refund: { status: string; amountCents: number } };
  assert.equal(body.booking.status, "cancelled");
  assert.equal(body.refund.status, "succeeded");
  assert.equal(body.refund.amountCents, 5900);
  assert.equal(database.hold?.status, "released");
});

async function sendWebhook(type: string, created: number): Promise<void> {
  eventFixture = {
    id: `evt_${type.replaceAll(".", "_")}`,
    object: "event",
    api_version: "2024-06-20",
    created,
    data: { object: currentSession } as Stripe.Event.Data,
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type
  } as Stripe.Event;
  const response = await fetch(`${baseUrl}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": "signed-test-fixture" },
    body: JSON.stringify({ fixture: true })
  });
  assert.equal(response.status, 200);
}
