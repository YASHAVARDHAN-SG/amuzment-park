import type { Server } from "node:http";

export function createGracefulShutdown(
  getServer: () => Server | undefined,
  endPool: () => Promise<void>
): () => Promise<void> {
  let shutdownTask: Promise<void> | undefined;

  return () => {
    if (!shutdownTask) {
      shutdownTask = (async () => {
        const server = getServer();
        if (server?.listening) {
          await new Promise<void>((resolve, reject) => {
            const forceCloseTimer = setTimeout(() => server.closeAllConnections(), 5_000);
            forceCloseTimer.unref();
            server.close((error) => {
              clearTimeout(forceCloseTimer);
              if (error) reject(error);
              else resolve();
            });
          });
        }
        await endPool();
      })();
    }
    return shutdownTask;
  };
}
