import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const outDir = mkdtempSync(path.join(os.tmpdir(), "amanssur-locale-tests-"));
const outfile = path.join(outDir, "locale.test.mjs");

try {
  await build({
    entryPoints: [path.join(root, "tests/locale.test.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    tsconfig: path.join(root, "tsconfig.json"),
  });

  const result = spawnSync(process.execPath, [outfile], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
