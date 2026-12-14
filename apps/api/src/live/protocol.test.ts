import assert from "node:assert/strict";
import test from "node:test";
import { encodeEventCursor, encodeLiveEvent, parseEventCursor } from "./protocol.js";

test("event cursors preserve PostgreSQL bigint precision", () => {
  assert.equal(parseEventCursor("9007199254740993"), 9007199254740993n);
  assert.equal(parseEventCursor(undefined), null);
  assert.equal(parseEventCursor("1.2"), null);
  assert.equal(parseEventCursor("-1"), null);
});

test("SSE frames include an id, event name, and JSON data", () => {
  assert.equal(
    encodeLiveEvent("7", "ride.updated", { ride: { id: "ride-1" } as never }),
    'id: 7\nevent: ride.updated\ndata: {"ride":{"id":"ride-1"}}\n\n'
  );
  assert.equal(encodeEventCursor("8"), "id: 8\n\n");
});
