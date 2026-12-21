import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL must be set");
}

export const pool = new Pool({ connectionString });

pool.on("error", () => {
  console.error(JSON.stringify({
    level: "error",
    message: "Unexpected error from an idle PostgreSQL client"
  }));
});

const schemaPath = fileURLToPath(new URL("../db/schema.sql", import.meta.url));
const migrationsPath = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const migrationLockKey = [1_197_302_005, 1_297_304_652];

export async function initializeDatabase(): Promise<void> {
  const schema = await readFile(schemaPath, "utf8");
  await pool.query(schema);
  await runMigrations();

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

export async function runMigrations(): Promise<number> {
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", migrationLockKey);
    lockAcquired = true;

    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         filename TEXT PRIMARY KEY,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
       )`
    );

    const migrationFiles = (await readdir(migrationsPath))
      .filter((filename) => filename.endsWith(".sql"))
      .sort();
    const versions = new Set<string>();

    for (const filename of migrationFiles) {
      const match = /^(\d{3})_[a-z0-9_]+\.sql$/i.exec(filename);
      if (!match) {
        throw new Error(`Invalid migration filename: ${filename}`);
      }
      if (versions.has(match[1]!)) {
        throw new Error(`Duplicate migration version: ${match[1]}`);
      }
      versions.add(match[1]!);
    }

    const appliedResult = await client.query<{ filename: string }>(
      "SELECT filename FROM schema_migrations"
    );
    const applied = new Set(appliedResult.rows.map((row) => row.filename));
    let appliedCount = 0;

    for (const filename of migrationFiles) {
      if (applied.has(filename)) {
        continue;
      }

      const migration = await readFile(
        fileURLToPath(new URL(filename, new URL("../db/migrations/", import.meta.url))),
        "utf8"
      );
      await client.query("BEGIN");
      try {
        await client.query(migration);
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [filename]
        );
        await client.query("COMMIT");
        appliedCount += 1;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }

    return appliedCount;
  } finally {
    try {
      if (lockAcquired) {
        await client.query("SELECT pg_advisory_unlock($1, $2)", migrationLockKey);
      }
    } finally {
      client.release();
    }
  }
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
