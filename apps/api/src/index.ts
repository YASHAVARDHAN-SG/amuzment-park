import "./config.js";
import { app } from "./app.js";
import { pool, initializeDatabase } from "./db.js";
import { getErrorDetails } from "./error-details.js";
import { createGracefulShutdown } from "./server-lifecycle.js";

const port = Number(process.env.API_PORT ?? "4000");
let server: ReturnType<typeof app.listen> | undefined;
const shutdown = createGracefulShutdown(() => server, () => pool.end());

async function start(): Promise<void> {
  await initializeDatabase();
  server = app.listen(port, () => {
    console.info(JSON.stringify({
      level: "info",
      message: "WonderPark API listening",
      address: `http://localhost:${port}`
    }));
  });
}

function handleShutdownSignal(signal: "SIGINT" | "SIGTERM"): void {
  console.info(JSON.stringify({ level: "info", message: "Shutdown signal received", signal }));
  void shutdown().catch((error: unknown) => {
    console.error(JSON.stringify({
      level: "error",
      message: "WonderPark API shutdown failed",
      error: getErrorDetails(error)
    }));
    process.exitCode = 1;
  });
}

process.on("SIGINT", () => handleShutdownSignal("SIGINT"));
process.on("SIGTERM", () => handleShutdownSignal("SIGTERM"));

void start().catch(async (error: unknown) => {
  console.error(JSON.stringify({
    level: "error",
    message: "WonderPark API failed to start",
    error: getErrorDetails(error)
  }));
  try {
    await shutdown();
  } catch (shutdownError) {
    console.error(JSON.stringify({
      level: "error",
      message: "WonderPark API shutdown after startup failure failed",
      error: getErrorDetails(shutdownError)
    }));
  }
  process.exitCode = 1;
});
