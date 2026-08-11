import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const productionRoots = [
  join(repositoryRoot, "packages/providers/src"),
  join(repositoryRoot, "packages/workers/src"),
  join(repositoryRoot, "apps/web/src/app/api/oauth"),
  join(repositoryRoot, "apps/web/src/app/api/webhooks"),
  join(repositoryRoot, "apps/web/src/app/api/queue"),
  join(repositoryRoot, "apps/web/src/app/api/cron"),
];
const productionFiles = [join(repositoryRoot, "apps/web/src/lib/providers.ts")];

test("provider and worker production paths have no unreviewed logging sinks", () => {
  const violations: string[] = [];
  for (const file of [
    ...productionRoots.flatMap(sourceFiles),
    ...productionFiles,
  ]) {
    const text = readFileSync(file, "utf8");
    if (/\b(?:console|logger)\.(?:debug|info|warn|error|log)\s*\(/.test(text)) {
      violations.push(relative(repositoryRoot, file));
    }
  }
  assert.deepEqual(
    violations,
    [],
    "logging sinks require a redaction review before use in provider/worker paths",
  );
});

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) {
      return [];
    }
    return [path];
  });
}
