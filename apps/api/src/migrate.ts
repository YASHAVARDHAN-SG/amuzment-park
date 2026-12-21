import "./config.js";
import { pool, runMigrations } from "./db.js";

async function main(): Promise<void> {
  try {
    const appliedCount = await runMigrations();
    console.info(`Applied ${appliedCount} database migration(s).`);
  } catch (error) {
    console.error("Database migration failed.", error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main();
