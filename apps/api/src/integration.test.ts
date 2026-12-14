import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { config } from "dotenv";
import { after, before, test } from "node:test";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });
if (!process.env.STRIPE_SECRET_KEY) {
  process.env.STRIPE_SECRET_KEY = "sk_test_wonderpark";
}
process.env.JWT_SECRET ??= "wonderpark-integration-test-secret-32chars";
process.env.TOTP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

if (!process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL in the root .env file before running integration tests.");
}

const [{ app }, { initializeDatabase, pool }, { createAdminMfaToken }, { generateTotpCode }] = await Promise.all([
  import("./app.js"),
  import("./db.js"),
  import("./auth.js"),
  import("./admin-mfa.js")
]);

let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let userId = "";
let operatorId = "";
let ticketTypeId = "";
const email = `integration-${randomUUID()}@wonderpark.test`;
const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";

before(async () => {
  await initializeDatabase();
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}/api`;
});

after(async () => {
  if (userId) {
    await pool.query(
      `DELETE FROM entries
       WHERE ticket_id IN (SELECT id FROM tickets WHERE booking_id IN
         (SELECT id FROM bookings WHERE user_id = $1))`,
      [userId]
    );
    await pool.query(
      "DELETE FROM tickets WHERE booking_id IN (SELECT id FROM bookings WHERE user_id = $1)",
      [userId]
    );
    await pool.query("DELETE FROM bookings WHERE user_id = $1", [userId]);
    if (ticketTypeId) {
      await pool.query("DELETE FROM ticket_types WHERE id = $1", [ticketTypeId]);
    }
    if (operatorId) await pool.query("DELETE FROM users WHERE id = $1", [operatorId]);
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
  const runningServer = server;
  if (runningServer) {
    runningServer.close();
    await once(runningServer, "close");
  }
  await pool.end();
});

test("booking enforces capacity and a ticket QR can only be admitted once", async () => {
  const registration = await api("/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Test Visitor",
      email,
      password: "WonderPark-Test-Password-1"
    })
  });
  assert.equal(registration.response.status, 201);
  const registrationBody = registration.body as { token: string };
  const user = await pool.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
  userId = user.rows[0]?.id ?? "";
  assert.ok(userId, "registration creates a database user");
  assert.equal((await api("/staff/operators", {
    method: "POST",
    token: registrationBody.token,
    body: JSON.stringify({ name: "Blocked Operator", email: `blocked-${email}`, password: "WonderPark-Test-Password-1" })
  })).response.status, 403, "visitors cannot create operator accounts");

  ticketTypeId = randomUUID();
  const priceCents = 6400;
  await pool.query(
    `INSERT INTO ticket_types (id, slug, name, description, price_cents, daily_capacity)
     VALUES ($1, $2, 'Integration Test Pass', 'Test-only ticket.', $3, 1)`,
    [ticketTypeId, `integration-${ticketTypeId}`, priceCents]
  );
  const dateResult = await pool.query<{ visit_date: string }>(
    "SELECT ((NOW() AT TIME ZONE $1)::date + 30)::text AS visit_date",
    [parkTimeZone]
  );
  const visitDate = dateResult.rows[0]?.visit_date;
  assert.ok(visitDate, "a future test visit date is available");
  const booking = await api("/bookings", {
    method: "POST",
    token: registrationBody.token,
    body: JSON.stringify({
      ticketTypeId,
      visitDate,
      quantity: 1
    })
  });
  assert.equal(booking.response.status, 201);
  const bookingBody = booking.body as {
    booking: { id: string; totalCents: number; status: string; currency: string; expiresAt: string };
  };
  assert.equal(bookingBody.booking.totalCents, priceCents);
  assert.equal(bookingBody.booking.status, "pending");
  assert.equal(bookingBody.booking.currency, "usd");
  assert.ok(Date.parse(bookingBody.booking.expiresAt) > Date.now());
  const overCapacity = await api("/bookings", {
    method: "POST",
    token: registrationBody.token,
    body: JSON.stringify({
      ticketTypeId,
      visitDate,
      quantity: 1
    })
  });
  assert.equal(overCapacity.response.status, 409);

  await pool.query(
    "UPDATE bookings SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
    [bookingBody.booking.id]
  );
  const myBookings = await api("/me/bookings", { token: registrationBody.token });
  assert.equal(myBookings.response.status, 200);
  const listedBookings = (myBookings.body as { bookings: Array<{ id: string; visit_date: string; status: string }> }).bookings;
  const listedBooking = listedBookings.find((item) => item.id === bookingBody.booking.id);
  assert.ok(listedBooking, "the new booking appears in the visitor's booking list");
  assert.match(listedBooking.visit_date, /^\d{4}-\d{2}-\d{2}$/, "visit dates are returned as date-only strings");
  assert.equal(listedBooking.status, "expired", "expired pending bookings are reported as expired");

  for (const offset of [31, 32, 33, 34]) {
    const holdDateResult = await pool.query<{ visit_date: string }>(
      "SELECT ($1::date + $2::integer)::text AS visit_date",
      [visitDate, offset]
    );
    const hold = await api("/bookings", {
      method: "POST",
      token: registrationBody.token,
      body: JSON.stringify({
        ticketTypeId,
        visitDate: holdDateResult.rows[0]?.visit_date,
        quantity: 1
      })
    });
    assert.equal(hold.response.status, offset === 34 ? 429 : 201);
  }

  await pool.query("UPDATE users SET role = 'operator' WHERE id = $1", [userId]);
  const login = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "WonderPark-Test-Password-1" })
  });
  assert.equal(login.response.status, 200);
  const operatorToken = (login.body as { token: string }).token;
  const ticketBookingId = randomUUID();
  const ticketId = randomUUID();
  const ticketToken = randomUUID();
  await pool.query(
    `INSERT INTO bookings
       (id, user_id, ticket_type_id, visit_date, quantity, total_cents, status, expires_at)
     VALUES ($1, $2, $3, (NOW() AT TIME ZONE $5)::date, 1, $4, 'confirmed', NOW() + INTERVAL '1 day')`,
    [ticketBookingId, userId, ticketTypeId, priceCents, parkTimeZone]
  );
  await pool.query(
    "INSERT INTO tickets (id, booking_id, token) VALUES ($1, $2, $3)",
    [ticketId, ticketBookingId, ticketToken]
  );

  const validationRequests = await Promise.all([
    api("/entries/validate", {
      method: "POST",
      token: operatorToken,
      body: JSON.stringify({ token: ticketToken })
    }),
    api("/entries/validate", {
      method: "POST",
      token: operatorToken,
      body: JSON.stringify({ token: ticketToken })
    })
  ]);
  assert.deepEqual(
    validationRequests.map((result) => result.response.status).sort(),
    [200, 409]
  );
  const entryCount = await pool.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM entries WHERE ticket_id = $1",
    [ticketId]
  );
  assert.equal(entryCount.rows[0]?.count, "1");

  const promoteScript = fileURLToPath(new URL("../scripts/promote-admin.mjs", import.meta.url));
  const promotion = execFileSync(process.execPath, [promoteScript, email], { encoding: "utf8" });
  assert.match(promotion, /Admin access enabled/);
  const promotedRole = await pool.query<{ role: string }>("SELECT role FROM users WHERE id = $1", [userId]);
  assert.equal(promotedRole.rows[0]?.role, "admin");
  const passwordAdminLogin = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "WonderPark-Test-Password-1" })
  });
  assert.equal(passwordAdminLogin.response.status, 403);

  const adminClaims = { sub: userId, email, role: "admin" as const };
  const enrollmentChallenge = createAdminMfaToken(adminClaims, "enroll");
  const setup = await api("/auth/admin/mfa/setup", { method: "POST", token: enrollmentChallenge });
  assert.equal(setup.response.status, 200);
  const setupBody = setup.body as { secret: string; qrCodeDataUrl: string };
  assert.match(setupBody.qrCodeDataUrl, /^data:image\/png;base64,/);
  const storedSecret = await pool.query<{ pending_secret_encrypted: string }>(
    "SELECT pending_secret_encrypted FROM admin_mfa WHERE user_id = $1",
    [userId]
  );
  assert.ok(storedSecret.rows[0]?.pending_secret_encrypted);
  assert.ok(!storedSecret.rows[0].pending_secret_encrypted.includes(setupBody.secret));

  const initialCode = generateTotpCode(setupBody.secret, Math.floor(Date.now() / 30_000));
  const enrollment = await api("/auth/admin/mfa/confirm", {
    method: "POST",
    token: enrollmentChallenge,
    body: JSON.stringify({ code: initialCode })
  });
  assert.equal(enrollment.response.status, 200);
  const adminToken = (enrollment.body as { token: string }).token;
  const operatorCreation = await api("/staff/operators", {
    method: "POST",
    token: adminToken,
    body: JSON.stringify({
      name: "Integration Operator",
      email: `operator-${email}`,
      password: "WonderPark-Operator-Password-1"
    })
  });
  assert.equal(operatorCreation.response.status, 201);
  const operator = (operatorCreation.body as { user: { id: string; role: string } }).user;
  operatorId = operator.id;
  assert.equal(operator.role, "operator");
  const operatorLogin = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `operator-${email}`,
      password: "WonderPark-Operator-Password-1"
    })
  });
  assert.equal(operatorLogin.response.status, 200);
  const createdOperatorToken = (operatorLogin.body as { token: string }).token;

  const twilightType = await pool.query<{ id: string }>(
    "SELECT id FROM ticket_types WHERE slug = 'evening-pass'"
  );
  const twilightTicketTypeId = twilightType.rows[0]?.id;
  assert.ok(twilightTicketTypeId);
  const parkNow = await pool.query<{ visit_date: string; before_admission: boolean }>(
    `SELECT (NOW() AT TIME ZONE $1)::date::text AS visit_date,
            (NOW() AT TIME ZONE $1)::time < TIME '16:00' AS before_admission`,
    [parkTimeZone]
  );
  const twilightBookingId = randomUUID();
  const twilightTicketId = randomUUID();
  const twilightToken = randomUUID();
  await pool.query(
    `INSERT INTO bookings
       (id, user_id, ticket_type_id, visit_date, quantity, total_cents, status, expires_at)
     VALUES ($1, $2, $3, $4, 1, 3900, 'confirmed', NOW() + INTERVAL '1 day')`,
    [twilightBookingId, userId, twilightTicketTypeId, parkNow.rows[0]?.visit_date]
  );
  await pool.query(
    "INSERT INTO tickets (id, booking_id, token) VALUES ($1, $2, $3)",
    [twilightTicketId, twilightBookingId, twilightToken]
  );
  const twilightAdmission = await api("/entries/validate", {
    method: "POST",
    token: createdOperatorToken,
    body: JSON.stringify({ token: twilightToken })
  });
  assert.equal(
    twilightAdmission.response.status,
    parkNow.rows[0]?.before_admission ? 409 : 200,
    "Twilight Pass admission follows park-local 4 PM"
  );
  if (parkNow.rows[0]?.before_admission) {
    assert.deepEqual(twilightAdmission.body, { error: "Twilight Pass admission starts at 4 PM." });
  }

  assert.equal((await api("/admin/summary", { token: adminToken })).response.status, 200);
  assert.equal(
    (await api("/admin/summary", { token: enrollmentChallenge })).response.status,
    401,
    "an MFA enrollment challenge cannot access admin APIs"
  );

  const mfaChallenge = createAdminMfaToken(adminClaims, "verify");
  const nextCode = generateTotpCode(setupBody.secret, Math.floor(Date.now() / 30_000) + 1);
  const mfaLogin = await api("/auth/admin/mfa/verify", {
    method: "POST",
    token: mfaChallenge,
    body: JSON.stringify({ code: nextCode })
  });
  assert.equal(mfaLogin.response.status, 200);
  const replay = await api("/auth/admin/mfa/verify", {
    method: "POST",
    token: mfaChallenge,
    body: JSON.stringify({ code: nextCode })
  });
  assert.equal(replay.response.status, 401, "a TOTP time step can only be used once");
});

test("visitor registration and login share a per-IP rate limit", async () => {
  let limited = false;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const result = await api("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name: "x", email: "invalid", password: "short" })
    });
    if (result.response.status === 429) {
      limited = true;
      break;
    }
    assert.equal(result.response.status, 400);
  }
  assert.ok(limited, "registration attempts are rate limited before input validation");

  const login = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "visitor@example.test", password: "wrong-password" })
  });
  assert.equal(login.response.status, 429, "login uses the same visitor authentication limit");
});

async function api(
  path: string,
  options: { method?: string; token?: string; body?: string } = {}
): Promise<{ response: Response; body: unknown }> {
  const headers = new Headers();
  if (options.body) headers.set("Content-Type", "application/json");
  if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body
  });
  return { response, body: await response.json() as unknown };
}
