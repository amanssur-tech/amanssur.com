// Bundle the contact tests with esbuild so source path aliases and the
// cloudflare:workers binding can be supplied as a local stub.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const outDir = mkdtempSync(path.join(os.tmpdir(), "amanssur-contact-tests-"));
const outfile = path.join(outDir, "contact.test.mjs");
const workerEnvStub = path.join(root, "tests/contact/worker-env.ts");

try {
  await build({
    entryPoints: [path.join(root, "tests/contact/contact.test.ts")],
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
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
