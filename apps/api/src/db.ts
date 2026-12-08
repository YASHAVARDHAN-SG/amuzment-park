import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL must be set");
}

export const pool = new Pool({ connectionString });

const schemaPath = fileURLToPath(new URL("../db/schema.sql", import.meta.url));

export async function initializeDatabase(): Promise<void> {
  const schema = await readFile(schemaPath, "utf8");
  await pool.query(schema);

  await pool.query(
    `INSERT INTO ticket_types
       (id, slug, name, description, price_cents, daily_capacity, admissions_per_pass)
     VALUES
       ('11111111-1111-4111-8111-111111111111', 'day-pass', 'Wonder Day Pass',
        'One full day of unlimited park access.', 5900, 500, 1),
       ('22222222-2222-4222-8222-222222222222', 'family-pass', 'Family Adventure',
        'A day out for four guests, with access to every open ride.', 18900, 120, 4),
       ('33333333-3333-4333-8333-333333333333', 'evening-pass', 'Twilight Pass',
        'Evening admission from 4 PM until park close.', 3900, 250, 1)
     ON CONFLICT (slug) DO NOTHING`
  );

  await pool.query(
    `INSERT INTO rides (id, slug, name, category, minimum_height_cm, status, estimated_wait_mins)
     VALUES
       ('44444444-4444-4444-8444-444444444444', 'sky-screamer', 'Sky Screamer', 'Thrill', 132, 'open', 25),
       ('55555555-5555-4555-8555-555555555555', 'river-quest', 'River Quest', 'Water', 100, 'open', 14),
       ('66666666-6666-4666-8666-666666666666', 'wonder-wheel', 'Wonder Wheel', 'Family', NULL, 'open', 8),
       ('77777777-7777-4777-8777-777777777777', 'comet-coaster', 'Comet Coaster', 'Thrill', 122, 'maintenance', 0)
     ON CONFLICT (slug) DO NOTHING`
  );
}

export async function inTransaction<T>(
  operation: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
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
