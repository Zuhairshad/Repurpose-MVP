import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

import { GET } from "./route";

test("connection refresh cron rejects requests without its bearer credential", async () => {
  const previous = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;

  try {
    const response = GET(new NextRequest("http://localhost/api/cron/connection-refresh"));
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "unauthorized");
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("connection refresh cron exposes the placeholder only with a valid credential", () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "integration-test-secret";

  try {
    const response = GET(new NextRequest("http://localhost/api/cron/connection-refresh", {
      headers: { authorization: "Bearer integration-test-secret" },
    }));

    assert.equal(response.status, 501);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
