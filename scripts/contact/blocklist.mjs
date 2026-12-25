#!/usr/bin/env node
// Validate and build the private contact blocklist before uploading it as the
// CONTACT_BLOCKLIST Worker secret. Canonical rules live in .blocklist/*.txt,
// which is git-ignored and never part of tracked source.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const dir = path.join(root, ".blocklist");
const outFile = path.join(dir, "contact-blocklist.json");
const MAX_RULES = 500;
const MAX_RULE_LENGTH = 300;

const files = [
  { key: "emails", file: "emails.txt" },
  { key: "domains", file: "domains.txt" },
  { key: "ips", file: "ips.txt" },
  { key: "names", file: "names.txt" },
  { key: "companies", file: "companies.txt" },
  { key: "messagePatterns", file: "message-patterns.txt" },
];

const args = new Set(process.argv.slice(2));
if (args.has("--help") || args.has("-h")) {
  console.log(`Usage:
  pnpm blocklist            validate and build .blocklist/contact-blocklist.json
  pnpm blocklist:push       validate, build, then upload CONTACT_BLOCKLIST to amanssur-com
  node scripts/contact/blocklist.mjs --help

Rule files: ${files.map((entry) => entry.file).join(", ")}
One rule per line; blank lines and lines starting with # are ignored.`);
  process.exit(0);
}

if (!existsSync(dir)) {
  console.error(
    `Private blocklist folder not found: ${path.relative(root, dir)}`,
  );
  process.exit(1);
}

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeHost(value) {
  let raw = value.trim();
  if (!raw || /\s/.test(raw)) return "";
  if (raw.includes("@") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    raw = raw.slice(raw.lastIndexOf("@") + 1);
  }
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
      ? raw
      : `http://${raw}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/\.+$/, "");
  } catch {
    return "";
  }
}

function validateRule(key, raw) {
  const normalized =
    key === "domains" ? normalizeHost(raw) : normalizeText(raw);
  if (!normalized) {
    return key === "domains" ? "invalid host rule" : "empty rule";
  }
  if (raw.length > MAX_RULE_LENGTH || normalized.length > MAX_RULE_LENGTH) {
    return `rule exceeds ${MAX_RULE_LENGTH} characters`;
  }
  if (["emails", "domains", "ips"].includes(key) && /\s/.test(raw)) {
    return "value must not contain whitespace";
  }
  if (key === "emails" && !raw.includes("@"))
    return "email rule must contain @";
  if (key === "domains" && raw.includes("@"))
    return "domain rule must not contain @";
  return null;
}

const config = {};
const errors = [];
const summary = {};

for (const { key, file } of files) {
  const source = path.join(dir, file);
  if (!existsSync(source)) {
    errors.push(`${file}: missing rule file`);
    continue;
  }
  const lines = readFileSync(source, "utf8").split(/\r?\n/);
  const values = [];
  const seen = new Set();
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const problem = validateRule(key, trimmed);
    if (problem) {
      errors.push(
        `${file}:${index + 1}: ${problem}: ${JSON.stringify(trimmed)}`,
      );
      continue;
    }
    const normalized =
      key === "domains" ? normalizeHost(trimmed) : normalizeText(trimmed);
    if (seen.has(normalized)) {
      errors.push(
        `${file}:${index + 1}: duplicate rule: ${JSON.stringify(trimmed)}`,
      );
      continue;
    }
    seen.add(normalized);
    values.push(key === "domains" ? normalized : trimmed);
  }
  if (values.length > MAX_RULES) {
    errors.push(
      `${file}: ${values.length} rules exceeds ${MAX_RULES} per field`,
    );
  }
  config[key] = values;
  summary[key] = values.length;
}

if (errors.length > 0) {
  console.error("Blocklist validation failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const json = JSON.stringify(config);
writeFileSync(outFile, `${json}\n`);
console.log(
  `Built ${path.relative(root, outFile)}\nRules: ${JSON.stringify(summary)}\nSize: ${Buffer.byteLength(json)} bytes`,
);

if (args.has("--push")) {
  const wrangler = path.join(root, "node_modules/.bin/wrangler");
  if (!existsSync(wrangler)) {
    console.error(`Wrangler not found at ${wrangler}`);
    process.exit(1);
  }
  const result = spawnSync(
    wrangler,
    ["secret", "put", "CONTACT_BLOCKLIST", "--name", "amanssur-com"],
    { cwd: root, input: json, stdio: ["pipe", "inherit", "inherit"] },
  );
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}
