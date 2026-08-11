import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  fetchMediaToFile,
  isDisallowedAddress,
  safeMediaFileName,
  type MediaFetchResponse,
  type ResolvedAddress,
} from "./fetch";

const publicAddress: ResolvedAddress = { address: "93.184.216.34", family: 4 };

test("rejects non-HTTPS schemes, credentials, and non-443 ports", async () => {
  for (const url of [
    "http://example.com/video.mp4",
    "file:///tmp/video.mp4",
    "https://example.com:444/video.mp4",
    "https://user:secret@example.com/video.mp4",
  ]) {
    await assert.rejects(() => fetchMediaToFile({ url, destinationPath: "/tmp/never-created" }), /media URL/);
  }
});

test("blocks private, loopback, link-local, metadata, multicast, and ULA addresses", () => {
  for (const address of [
    "10.0.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "224.0.0.1",
    "::1",
    "fe80::1",
    "fc00::1",
    "fec0::1",
    "ff02::1",
    "::ffff:192.168.1.1",
    "::ffff:c0a8:101",
    "64:ff9b::c0a8:101",
  ]) {
    assert.equal(isDisallowedAddress(address), true, address);
  }
  assert.equal(isDisallowedAddress("93.184.216.34"), false);
  assert.equal(isDisallowedAddress("2606:2800:220:1:248:1893:25c8:1946"), false);
  assert.equal(isDisallowedAddress("::ffff:5db8:d822"), false);
});

test("re-resolves and blocks a redirect whose host changes to a private address", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-fetch-"));
  const resolved: string[] = [];
  try {
    await assert.rejects(
      () => fetchMediaToFile(
        { url: "https://public.example/video", destinationPath: join(dir, "asset.mp4") },
        {
          resolve: async (hostname) => {
            resolved.push(hostname);
            return hostname === "public.example"
              ? [publicAddress]
              : [{ address: "169.254.169.254", family: 4 }];
          },
          request: async () => response(302, [], { location: "https://metadata.example/latest" }),
        },
      ),
      /disallowed address/,
    );
    assert.deepEqual(resolved, ["public.example", "metadata.example"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("allows three redirects and rejects a fourth hop", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-fetch-"));
  let calls = 0;
  try {
    await assert.rejects(
      () => fetchMediaToFile(
        { url: "https://example.com/0", destinationPath: join(dir, "asset.mp4") },
        {
          resolve: async () => [publicAddress],
          request: async ({ url }) => {
            calls += 1;
            return response(302, [], { location: `https://example.com/${Number(url.pathname.slice(1)) + 1}` });
          },
        },
      ),
      /redirect limit/,
    );
    assert.equal(calls, 4);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("streams within the byte cap and returns a stable checksum", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-fetch-"));
  const destinationPath = join(dir, "asset.mp4");
  try {
    const result = await fetchMediaToFile(
      { url: "https://example.com/video", destinationPath, maxBytes: 6 },
      {
        resolve: async () => [publicAddress],
        request: async () => response(200, [Buffer.from("abc"), Buffer.from("def")], {
          "content-type": "video/mp4; charset=binary",
          "content-length": "6",
        }),
      },
    );
    assert.equal((await readFile(destinationPath)).toString(), "abcdef");
    assert.equal(result.bytes, 6);
    assert.equal(result.checksum, "bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721");
    assert.equal(result.declaredMimeType, "video/mp4");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("removes a partial file when the streamed body exceeds the cap", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repurpose-fetch-"));
  const destinationPath = join(dir, "asset.mp4");
  try {
    await assert.rejects(
      () => fetchMediaToFile(
        { url: "https://example.com/video", destinationPath, maxBytes: 3 },
        {
          resolve: async () => [publicAddress],
          request: async () => response(200, [Buffer.from("abcd")]),
        },
      ),
      /byte limit/,
    );
    await assert.rejects(() => readFile(destinationPath), /ENOENT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("safe filenames reject traversal and absolute-path material", () => {
  assert.equal(safeMediaFileName("variant-01.mp4"), "variant-01.mp4");
  for (const value of ["../x.mp4", "a/../../x", "/tmp/x.mp4", "C:\\x.mp4", ".."] ) {
    assert.throws(() => safeMediaFileName(value), /unsafe/);
  }
});

function response(
  statusCode: number,
  chunks: readonly Uint8Array[],
  headers: Readonly<Record<string, string>> = {},
): MediaFetchResponse {
  return {
    statusCode,
    headers,
    body: (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    dispose() {},
  };
}
