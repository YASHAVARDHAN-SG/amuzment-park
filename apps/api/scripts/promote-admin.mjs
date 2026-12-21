import { config } from "dotenv";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";

config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)) });

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || email.length > 254 || !email.includes("@")) {
    console.error("Usage: npm run admin:promote -w @wonderpark/api -- <registered-email>");
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Add it to the project root .env file.");
    process.exitCode = 1;
    return;
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const promoted = await pool.query(
      `UPDATE users SET role = 'admin'
       WHERE lower(email) = $1 AND role IN ('visitor', 'operator')
       RETURNING email`,
      [email]
    );
    if (promoted.rows[0]) {
      console.log(`Admin access enabled for ${promoted.rows[0].email}.`);
      console.log("The account must sign in with Google and enroll an authenticator app.");
      return;
    }

    const existing = await pool.query(
      "SELECT role FROM users WHERE lower(email) = $1",
      [email]
    );
    if (existing.rows[0]?.role === "admin") {
      console.log("This account already has admin access.");
      return;
    }
    if (existing.rows[0]) {
      console.error("The account could not be promoted from its current role.");
    } else {
      console.error("No account found. Register the visitor account before promoting it.");
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

void main().catch((error) => {
  console.error("Admin promotion failed:", error instanceof Error ? error.message : "Unexpected error.");
  process.exitCode = 1;
});
