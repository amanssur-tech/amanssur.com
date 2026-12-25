// Bundle each contact suite with esbuild so source path aliases and the
// cloudflare:workers binding can be supplied as a local stub.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const outDir = mkdtempSync(path.join(os.tmpdir(), "amanssur-contact-tests-"));
const workerEnvStub = path.join(root, "tests/contact/worker-env.ts");
const entries = [
  "validation.test.ts",
  "blocklist.test.ts",
  "endpoint.test.ts",
  "mail.test.ts",
  "state.test.ts",
  "tooling.test.ts",
].map((file) => path.join(root, "tests/contact", file));

try {
  let exitCode = 0;
  for (const entry of entries) {
    const outfile = path.join(outDir, `${path.basename(entry, ".ts")}.mjs`);
    await build({
      entryPoints: [entry],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node24",
      tsconfig: path.join(root, "tsconfig.json"),
      define: {
        "import.meta.env.PROD": "true",
        "import.meta.env.DEV": "false",
      },
      plugins: [
        {
          name: "cloudflare-workers-stub",
          setup(build) {
            build.onResolve({ filter: /^cloudflare:workers$/ }, () => ({
              path: workerEnvStub,
            }));
          },
        },
      ],
    });

    const result = spawnSync(process.execPath, [outfile], {
      cwd: root,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) exitCode = result.status ?? 1;
  }
  process.exitCode = exitCode;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
