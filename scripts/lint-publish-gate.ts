#!/usr/bin/env node
/**
 * Publish-gate lint. Fails CI if any file under packages/providers/**\/*.ts
 * performs network I/O to a provider (fetch, axios, undici, node:http(s))
 * without a co-located `assertCanPublish` or `assertCanPublishWithDb` call.
 *
 * This is a coarse guardrail, not a proof: it enforces the convention that a
 * publish-gate check lives in the same module as the network call so no
 * provider adapter can silently bypass PUBLISH_MODE. Files that legitimately
 * do network I/O without a publish gate (e.g. OAuth token exchange) may
 * opt out with the marker comment: `// publish-gate: exempt <reason>`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = join(ROOT, "packages", "providers", "src");

const NETWORK_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "fetch()", re: /\bfetch\s*\(/ },
  { label: "axios", re: /\baxios\b/ },
  { label: "undici request", re: /from\s+["']undici["']/ },
  { label: "node:http(s) request", re: /from\s+["']node:https?["']/ },
];

const GATE_PATTERNS = [/assertCanPublish\b/, /assertCanPublishWithDb\b/];
const EXEMPT_MARKER = /\/\/\s*publish-gate:\s*exempt\b/;

function walk(dir: string, out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    const s = statSync(full);
    if (s.isDirectory()) walk(full, out);
    else if (
      s.isFile() &&
      /\.ts$/.test(entry) &&
      !/\.test\.ts$/.test(entry) &&
      !/\.d\.ts$/.test(entry)
    ) {
      out.push(full);
    }
  }
  return out;
}

interface Violation {
  file: string;
  reasons: string[];
}

function lintFile(file: string): Violation | null {
  const src = readFileSync(file, "utf8");
  if (EXEMPT_MARKER.test(src)) return null;

  const hits = NETWORK_PATTERNS.filter((p) => p.re.test(src));
  if (hits.length === 0) return null;

  const gated = GATE_PATTERNS.some((p) => p.test(src));
  if (gated) return null;

  return {
    file: relative(ROOT, file),
    reasons: hits.map((h) => h.label),
  };
}

function main(): void {
  const files = walk(TARGET);
  const violations: Violation[] = [];
  for (const f of files) {
    const v = lintFile(f);
    if (v) violations.push(v);
  }

  if (violations.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`publish-gate lint: clean (${files.length} file(s) scanned).`);
    return;
  }

  // eslint-disable-next-line no-console
  console.error("publish-gate lint: FAIL");
  for (const v of violations) {
    // eslint-disable-next-line no-console
    console.error(
      `  ${v.file} does network I/O (${v.reasons.join(", ")}) without an ` +
        `assertCanPublish[WithDb] call in the same file.`,
    );
  }
  // eslint-disable-next-line no-console
  console.error(
    "\nEvery provider adapter that hits a network must call assertCanPublish() " +
      "or assertCanPublishWithDb() in the same module so PUBLISH_MODE cannot be " +
      "bypassed. If a file legitimately needs an exception, add:\n  " +
      "// publish-gate: exempt <reason>",
  );
  process.exit(1);
}

main();
