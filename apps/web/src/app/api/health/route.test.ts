import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

import { GET } from "./route";

const HEALTH_URL = "http://localhost/api/health";

test("health endpoint reports contract version and media probe shape", async () => {
  const previousRuntime = process.env.MEDIA_RUNTIME;
  // Force the non-local runtime branch so the probe returns deterministic
  // "unknown" statuses without shelling out to ffmpeg/ffprobe.
  process.env.MEDIA_RUNTIME = "lambda";

  try {
    const response = await GET(new NextRequest(HEALTH_URL), {} as never);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.data.status, "ok");
    assert.equal(body.data.contractsVersion, "v1");
    assert.ok(
      ["disabled", "sandbox", "live"].includes(body.data.publishMode),
      `unexpected publishMode: ${body.data.publishMode}`,
    );
    assert.ok(body.data.media, "media block should be present");
    assert.equal(body.data.media.ffmpeg, "unknown");
    assert.equal(body.data.media.ffprobe, "unknown");
  } finally {
    if (previousRuntime === undefined) delete process.env.MEDIA_RUNTIME;
    else process.env.MEDIA_RUNTIME = previousRuntime;
  }
});

test("health endpoint local media probe returns a defined status per binary", async () => {
  const env = process.env as Record<string, string | undefined>;
  const previousRuntime = env.MEDIA_RUNTIME;
  const previousNodeEnv = env.NODE_ENV;
  env.MEDIA_RUNTIME = "local";
  // Ensure we take the local branch regardless of surrounding NODE_ENV.
  env.NODE_ENV = "development";

  try {
    const response = await GET(new NextRequest(HEALTH_URL), {} as never);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(body.data.media);
    for (const key of ["ffmpeg", "ffprobe"] as const) {
      assert.ok(
        ["ok", "unavailable"].includes(body.data.media[key]),
        `${key} status should be ok|unavailable in local runtime, got ${body.data.media[key]}`,
      );
    }
  } finally {
    if (previousRuntime === undefined) delete env.MEDIA_RUNTIME;
    else env.MEDIA_RUNTIME = previousRuntime;
    if (previousNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previousNodeEnv;
  }
});
