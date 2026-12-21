import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";

process.env.JWT_SECRET ??= "wonderpark-booking-test-secret-32chars";
const databaseConfigured = Boolean(process.env.DATABASE_URL);
const dependencies = databaseConfigured
  ? await Promise.all([
      import("../auth.js"),
      import("../db.js"),
      import("./router.js")
    ])
  : null;

const serverReferences: Array<ReturnType<express.Express["listen"]>> = [];
after(async () => {
  for (const server of serverReferences) {
    server.close();
    await once(server, "close");
  }
  if (dependencies) await dependencies[1].pool.end();
});

test("booking validates guests, prices add-ons/promotions, and expires holds on reads", {
  skip: !databaseConfigured
}, async () => {
  assert.ok(dependencies);
  const [{ createToken }, { pool }, { bookingRouter }] = dependencies;
  const userId = randomUUID();
  const ticketTypeId = randomUUID();
  const perAdmissionAddonId = randomUUID();
  const singleAddonId = randomUUID();
  const promoId = randomUUID();
  let bookingId = "";
  const email = `${userId}@booking-test.example`;
  const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";

  await pool.query(
    "INSERT INTO users (id, name, email, password_hash) VALUES ($1, 'Booking Test', $2, 'not-used')",
    [userId, email]
  );
  await pool.query(
    `INSERT INTO ticket_types (id, slug, name, description, price_cents, daily_capacity, admissions_per_pass)
     VALUES ($1, $2, 'Booking Test Pass', 'Test fixture.', 1000, 4, 2)`,
    [ticketTypeId, `booking-test-${ticketTypeId}`]
  );
  await pool.query(
    `INSERT INTO addons (id, slug, name, description, price_cents, per_admission)
     VALUES ($1, $2, 'Per Admission Test', 'Test fixture.', 500, TRUE),
            ($3, $4, 'Single Test', 'Test fixture.', 1000, FALSE)`,
    [perAdmissionAddonId, `booking-admission-${perAdmissionAddonId}`, singleAddonId, `booking-single-${singleAddonId}`]
  );
  await pool.query(
    `INSERT INTO promo_codes (id, code, discount_type, discount_value, max_redemptions)
     VALUES ($1, $2, 'fixed', 300, 5)`,
    [promoId, `TEST${promoId.replace(/-/g, "").slice(0, 12)}`]
  );
  const promoCode = `TEST${promoId.replace(/-/g, "").slice(0, 12)}`;
  const dateResult = await pool.query<{ visit_date: string }>(
    "SELECT ((NOW() AT TIME ZONE $1)::date + 30)::text AS visit_date",
    [parkTimeZone]
  );
  const visitDate = dateResult.rows[0]!.visit_date;

  const app = express();
  app.use(express.json());
  app.use("/api", bookingRouter);
  const server = app.listen(0);
  serverReferences.push(server);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}/api`;
  const token = createToken({ sub: userId, email, role: "visitor" });
  const request = async (path: string, method = "GET", body?: unknown) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { response, body: await response.json() as Record<string, any> };
  };

  try {
    const invalidGuests = await request("/bookings", "POST", {
      ticketTypeId, visitDate, quantity: 1, guests: [{ name: "One Guest", email: "one@example.test" }]
    });
    assert.equal(invalidGuests.response.status, 400);

    const validation = await request("/promotions/validate", "POST", {
      code: promoCode, ticketTypeId, visitDate, quantity: 1
    });
    assert.equal(validation.response.status, 200);
    assert.equal(validation.body.discountCents, 300);

    const created = await request("/bookings", "POST", {
      ticketTypeId,
      visitDate,
      quantity: 1,
      guests: [
        { name: "Guest One", email: "one@example.test" },
        { name: "Guest Two", email: "two@example.test" }
      ],
      addOns: [
        { addOnId: perAdmissionAddonId, quantity: 1 },
        { addOnId: singleAddonId, quantity: 1 }
      ],
      promoCode
    });
    assert.equal(created.response.status, 201);
    bookingId = created.body.booking.id;
    assert.equal(created.body.booking.totalCents, 2700);
    assert.equal(created.body.booking.status, "pending");

    const availability = await request(`/availability?date=${visitDate}`);
    assert.equal(availability.response.status, 200);
    assert.equal(
      availability.body.ticketTypes.find((item: { id: string }) => item.id === ticketTypeId).remainingAdmissions,
      2
    );
    const details = await request(`/bookings/${bookingId}`);
    assert.equal(details.response.status, 200);
    assert.equal(details.body.guests.length, 2);
    assert.equal(details.body.addOns.length, 2);
    assert.equal(details.body.promo.discountCents, 300);

    await pool.query("UPDATE bookings SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", [bookingId]);
    const listed = await request("/me/bookings");
    const listedBooking = listed.body.bookings.find((item: { id: string }) => item.id === bookingId);
    assert.equal(listedBooking.status, "expired");
    const hold = await pool.query<{ status: string }>(
      "SELECT status FROM booking_holds WHERE booking_id = $1",
      [bookingId]
    );
    assert.equal(hold.rows[0]?.status, "expired");
  } finally {
    if (bookingId) {
      await pool.query("DELETE FROM promo_code_redemptions WHERE booking_id = $1", [bookingId]);
      await pool.query("DELETE FROM tickets WHERE booking_id = $1", [bookingId]);
      await pool.query("DELETE FROM bookings WHERE id = $1", [bookingId]);
    }
    await pool.query("DELETE FROM promo_codes WHERE id = $1", [promoId]);
    await pool.query("DELETE FROM addons WHERE id = ANY($1::uuid[])", [[perAdmissionAddonId, singleAddonId]]);
    await pool.query("DELETE FROM ticket_types WHERE id = $1", [ticketTypeId]);
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
});

test("capacity is rechecked while holding the ticket-type lock", {
  skip: !databaseConfigured
}, async () => {
  assert.ok(dependencies);
  const [{ createToken }, { pool }, { bookingRouter }] = dependencies;
  const suffix = randomUUID();
  const ticketTypeId = randomUUID();
  const userIds = [randomUUID(), randomUUID()];
  const emails = userIds.map((id) => `${id}@capacity-test.example`);
  const parkTimeZone = process.env.PARK_TIME_ZONE ?? "America/New_York";
  await pool.query(
    "INSERT INTO users (id, name, email, password_hash) VALUES ($1, 'Capacity Test', $3, 'unused'), ($2, 'Capacity Test', $4, 'unused')",
    [userIds[0], userIds[1], emails[0], emails[1]]
  );
  await pool.query(
    `INSERT INTO ticket_types (id, slug, name, description, price_cents, daily_capacity)
     VALUES ($1, $2, 'Capacity Test Pass', 'Test fixture.', 100, 1)`,
    [ticketTypeId, `capacity-test-${suffix}`]
  );
  const dateResult = await pool.query<{ visit_date: string }>(
    "SELECT ((NOW() AT TIME ZONE $1)::date + 31)::text AS visit_date",
    [parkTimeZone]
  );
  const visitDate = dateResult.rows[0]!.visit_date;
  const app = express();
  app.use(express.json());
  app.use("/api", bookingRouter);
  const server = app.listen(0);
  serverReferences.push(server);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const createdBookingIds: string[] = [];

  try {
    const attempts = await Promise.all(userIds.map(async (userId, index) => {
      const response = await fetch(`${baseUrl}/bookings`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${createToken({ sub: userId, email: emails[index]!, role: "visitor" })}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({
          ticketTypeId, visitDate, quantity: 1,
          guests: [{ name: "One Guest", email: `guest-${index}@example.test` }]
        })
      });
      const body = await response.json() as { booking?: { id: string } };
      if (body.booking) createdBookingIds.push(body.booking.id);
      return response.status;
    }));
    assert.deepEqual(attempts.sort(), [201, 409]);
  } finally {
    if (createdBookingIds.length) {
      await pool.query("DELETE FROM bookings WHERE id = ANY($1::uuid[])", [createdBookingIds]);
    }
    await pool.query("DELETE FROM ticket_types WHERE id = $1", [ticketTypeId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
  }
});
