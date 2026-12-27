// One runner for all Node suites: discover tests/**/*.test.ts (leaving
// Playwright's *.spec.ts files alone), build each entry with esbuild, and
// execute it in its own process. The contact tests need the Worker env shim.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const outDir = mkdtempSync(
  path.join(realpathSync(os.tmpdir()), "amanssur-tests-"),
);

function discover(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...discover(full));
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      found.push(path.relative(root, full).split(path.sep).join("/"));
    }
  }
  return found.sort();
}

function matchesFilter(relativeEntry, filter) {
  const key = relativeEntry.replace(/^tests\//, "").replace(/\.test\.ts$/, "");
  const normalized = filter
    .replace(/^tests\//, "")
    .replace(/\.test\.ts$/, "")
    .replace(/\/+$/, "");
  return key === normalized || key.startsWith(`${normalized}/`);
}

const discovered = discover(path.join(root, "tests"));
if (discovered.length === 0) {
  console.error("No tests/**/*.test.ts files found.");
  process.exit(1);
}

const filters = process.argv.slice(2).filter(Boolean);
const entries = filters.length
  ? discovered.filter((relativeEntry) =>
      filters.some((filter) => matchesFilter(relativeEntry, filter)),
    )
  : discovered;

if (entries.length === 0) {
  console.error(`No test files matched: ${filters.join(", ")}`);
  process.exit(1);
}

let exitCode = 0;

try {
  for (const relativeEntry of entries) {
    const entry = path.join(root, relativeEntry);
    const outfile = path.join(
      outDir,
      relativeEntry
        .replace(/^tests\//, "")
        .replace(/[\\/]/g, "-")
        .replace(/\.test\.ts$/, ".mjs"),
    );
    const options = {
      entryPoints: [entry],
      outfile,
      bundle: true,
      // Keep imported script modules external so their CLI entry guards see the
      // real source URL instead of the temporary test bundle URL.
      external: [path.join(root, "scripts", "*")],
      platform: "node",
      format: "esm",
      target: "node24",
      tsconfig: path.join(root, "tsconfig.json"),
    };
    if (relativeEntry.startsWith("tests/contact/")) {
      options.alias = {
        "cloudflare:workers": path.join(root, "tests/contact/worker-env.ts"),
      };
      options.define = {
        "import.meta.env.PROD": "true",
        "import.meta.env.SITE": '"http://127.0.0.1:4321"',
      };
    }
    await build(options);
    const result = spawnSync(process.execPath, [outfile], {
      cwd: root,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) exitCode = result.status ?? 1;
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

if (exitCode !== 0) process.exit(exitCode);
