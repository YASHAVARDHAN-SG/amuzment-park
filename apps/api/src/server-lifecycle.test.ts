import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { createGracefulShutdown } from "./server-lifecycle.js";

test("graceful shutdown closes HTTP connections and the pool exactly once", async () => {
  const server = createServer((_request, response) => response.end("ok"));
  server.listen(0);
  await once(server, "listening");

  let poolEndCalls = 0;
  const shutdown = createGracefulShutdown(() => server, async () => {
    assert.equal(server.listening, false);
    poolEndCalls += 1;
  });

  await Promise.all([shutdown(), shutdown()]);

  assert.equal(server.listening, false);
  assert.equal(poolEndCalls, 1);
});
