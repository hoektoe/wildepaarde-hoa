// Wilde Paarde addition (not in upstream SignuDoc).
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

import { signEstateLifeRequest } from "./estate-life.ts";

// The format MEL verifies (myestatelife-ops hosted/dashboard/src/server/service.ts).
function expected(secret: string, parts: string[], body: string) {
  const bodyHash = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", secret)
    .update(["v1", ...parts, bodyHash].join("\n"))
    .digest("hex");
}

test("Estate Life requests are signed the way MEL checks them", async () => {
  const secret = "synthetic-signing-secret-0123456789-abcdef";
  const body = JSON.stringify({ recordIds: ["a"], scanId: "s" });
  const headers = await signEstateLifeRequest(secret, {
    actor: "admin@example.com",
    body,
    method: "POST",
    path: "/api/service/uploads",
    timestamp: 1_800_000_000,
  });

  assert.deepEqual(headers, {
    "x-estate-actor": "admin@example.com",
    "x-estate-signature": expected(
      secret,
      ["POST", "/api/service/uploads", "admin@example.com", "1800000000"],
      body,
    ),
    "x-estate-timestamp": "1800000000",
  });
});

test("an empty body is signed as the hash of nothing", async () => {
  const secret = "synthetic-signing-secret-0123456789-abcdef";
  const headers = await signEstateLifeRequest(secret, {
    actor: "admin@example.com",
    body: "",
    method: "GET",
    path: "/api/service/scans/staff",
    timestamp: 1_800_000_000,
  });

  assert.equal(
    headers["x-estate-signature"],
    expected(
      secret,
      ["GET", "/api/service/scans/staff", "admin@example.com", "1800000000"],
      "",
    ),
  );
});
