#!/usr/bin/env node
// Export the singleton contact Durable Object directly from Cloudflare into a
// local SQLite file, then decode it into a JSON report without any public URL.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { buildContactStateExport } from "./contact-state-export.mjs";

const DEFAULT_WORKER = "amanssur-com";
const DEFAULT_CLASS = "ContactState";
const DEFAULT_OBJECT = "global";
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const DEFAULT_EXPORT_DIR = path.join(ROOT, ".contact-exports");

function defaultOutputPath() {
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  return path.join(DEFAULT_EXPORT_DIR, `contact-state-${stamp}.json`);
}

function usage() {
  console.log(`Usage:
  pnpm export:contact-state
  pnpm export:contact-state --output <file.json>
  pnpm export:contact-state --input <cloudflare-export.sqlite> --output <file.json>

Downloads the contact Durable Object SQLite database with:
  cf durable-objects export --worker <worker> --class <class> --name <object> --output <sqlite>

Options:
  --output <file>       JSON report destination (default: .contact-exports/contact-state-<timestamp>.json)
  --input <file>        Decode an already exported SQLite file instead of calling cf
  --sqlite-output <file> Keep the downloaded SQLite database at this path
  --worker <name>       Worker name (default: ${DEFAULT_WORKER})
  --class <name>        Durable Object class (default: ${DEFAULT_CLASS})
  --object-name <name>  Durable Object name (default: ${DEFAULT_OBJECT})
  --help                Show this help

The default folder is git-ignored and created on demand. The output contains
personal data from contact submissions; delete it when no longer needed.`);
}

function parseArgs(argv) {
  const options = {
    output: "",
    input: "",
    sqliteOutput: "",
    worker: DEFAULT_WORKER,
    className: DEFAULT_CLASS,
    objectName: DEFAULT_OBJECT,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (!value || value.startsWith("--"))
        throw new Error(`${arg} requires a value`);
      i += 1;
      return value;
    };
    switch (arg) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--output":
        options.output = next();
        break;
      case "--input":
        options.input = next();
        break;
      case "--sqlite-output":
        options.sqliteOutput = next();
        break;
      case "--worker":
        options.worker = next();
        break;
      case "--class":
        options.className = next();
        break;
      case "--object-name":
        options.objectName = next();
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    usage();
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    usage();
    return;
  }
  const usedDefaultOutput = !options.output;
  if (!options.output) {
    options.output = defaultOutputPath();
  }

  let tempDir = null;
  let sqlitePath = options.input;
  try {
    if (!sqlitePath) {
      if (options.sqliteOutput) {
        sqlitePath = options.sqliteOutput;
        mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true });
      } else {
        tempDir = mkdtempSync(path.join(os.tmpdir(), "contact-state-export-"));
        sqlitePath = path.join(tempDir, "contact-state.sqlite");
      }
      const result = spawnSync(
        "cf",
        [
          "durable-objects",
          "export",
          "--worker",
          options.worker,
          "--class",
          options.className,
          "--name",
          options.objectName,
          "--output",
          sqlitePath,
        ],
        { stdio: "inherit" },
      );
      if (result.error) {
        console.error(`Could not run cf: ${result.error.message}`);
        console.error(
          "Use --input with an exported SQLite file, or update the Cloudflare CLI so `cf durable-objects export` is available.",
        );
        process.exitCode = 1;
        return;
      }
      if (result.status !== 0 || !existsSync(sqlitePath)) {
        console.error(
          "Cloudflare export failed. If `cf durable-objects export` is unavailable, update cf or pass an already exported file with --input.",
        );
        process.exitCode = 1;
        return;
      }
    } else if (!existsSync(sqlitePath)) {
      console.error(`Input file not found: ${sqlitePath}`);
      process.exitCode = 1;
      return;
    }

    const report = buildContactStateExport(sqlitePath, {
      worker: options.worker,
      className: options.className,
      objectName: options.objectName,
    });
    const outputPath = path.resolve(options.output);
    mkdirSync(path.dirname(outputPath), { recursive: true, mode: 0o700 });
    if (
      !options.input &&
      options.sqliteOutput &&
      outputPath === path.resolve(sqlitePath)
    ) {
      console.error("--output must differ from --sqlite-output");
      process.exitCode = 1;
      return;
    }
    if (usedDefaultOutput) chmodSync(path.dirname(outputPath), 0o700);
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, {
      mode: 0o600,
    });
    chmodSync(outputPath, 0o600);
    console.log(`Wrote ${outputPath}`);
    console.log(
      `Submissions: ${report.totals.submissions} (pending digest: ${report.totals.pendingDigest}); jobs: ${report.totals.jobs} (pending: ${report.totals.pendingJobs}, sending: ${report.totals.sendingJobs})`,
    );
    console.log(
      "The export contains personal data; keep it local/ignored and delete it when no longer needed.",
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith("export-contact-state.mjs")
) {
  main();
}
