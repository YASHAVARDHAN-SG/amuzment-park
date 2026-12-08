import "./config.js";
import { app } from "./app.js";
import { pool, initializeDatabase } from "./db.js";

const port = Number(process.env.API_PORT ?? "4000");

async function start(): Promise<void> {
  await initializeDatabase();
  app.listen(port, () => {
    console.log(`WonderPark API listening on http://localhost:${port}`);
  });
}

void start().catch(async (error: unknown) => {
  console.error("WonderPark API failed to start", error);
  await pool.end();
  process.exitCode = 1;
});

process.on("SIGINT", () => {
  void pool.end().then(() => process.exit(0));
});
