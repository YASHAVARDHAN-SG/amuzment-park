import assert from "node:assert/strict";
import { test } from "node:test";
import { getErrorDetails } from "./error-details.js";

test("aggregate connection errors include their causes when the parent message is empty", () => {
  const ipv6Error = Object.assign(new Error("connect ECONNREFUSED ::1:5432"), { code: "ECONNREFUSED" });
  const ipv4Error = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });

  const aggregate = Object.assign(new AggregateError([ipv6Error, ipv4Error], ""), { code: "ECONNREFUSED" });
  assert.deepEqual(getErrorDetails(aggregate), {
    name: "AggregateError",
    message: "Multiple underlying operations failed.",
    code: "ECONNREFUSED",
    causes: [
      { name: "Error", message: "connect ECONNREFUSED ::1:5432", code: "ECONNREFUSED" },
      { name: "Error", message: "connect ECONNREFUSED 127.0.0.1:5432", code: "ECONNREFUSED" }
    ]
  });
});
