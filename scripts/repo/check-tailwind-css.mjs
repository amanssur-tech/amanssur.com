// Tailwind diagnostics come from the official VS Code Tailwind CSS IntelliSense
// extension. The extension only provides a UI client; the diagnostics are
// produced by the language server it bundles. Spawning that server here keeps
// `pnpm check` identical to the editor's Problems panel without pulling in a
// third-party linter with its own class preferences.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..");
const extensionsDir = path.join(os.homedir(), ".vscode", "extensions");
const skippedDirs = new Set([
  ".git",
  ".astro",
  ".local",
  ".wrangler",
  "dist",
  "node_modules",
]);

function findLanguageServer() {
  if (!fs.existsSync(extensionsDir)) {
    throw new Error(`VS Code extensions directory not found: ${extensionsDir}`);
  }
  const candidates = fs
    .readdirSync(extensionsDir)
    .filter((name) =>
      /^(bradlc\.vscode-tailwindcss|tailwindlabs\.tailwindcss-intellisense)-/.test(
        name,
      ),
    )
    .map((name) => path.join(extensionsDir, name, "dist", "tailwindServer.js"))
    .filter((candidate) => fs.existsSync(candidate))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  if (candidates.length === 0) {
    throw new Error(
      "Tailwind CSS IntelliSense extension is not installed in VS Code",
    );
  }
  return candidates[0];
}

function findCssFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skippedDirs.has(entry.name) && !entry.name.startsWith(".")) {
        findCssFiles(path.join(dir, entry.name), out);
      }
    } else if (entry.name.endsWith(".css")) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out.sort();
}

const args = process.argv.slice(2);
const files = args.length
  ? args.map((file) => path.resolve(file))
  : findCssFiles(root);

if (files.length === 0) {
  console.log("No CSS files found.");
  process.exit(0);
}

const proc = spawn(process.execPath, [findLanguageServer(), "--stdio"], {
  stdio: ["pipe", "pipe", "inherit"],
});

let buffer = Buffer.alloc(0);
let nextId = 0;
const send = (message) => {
  const body = JSON.stringify(message);
  proc.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
};
const request = (method, params) => {
  const id = ++nextId;
  send({ jsonrpc: "2.0", id, method, params });
  return id;
};
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });

const rootUri = pathToFileURL(root).href;
const filesByUri = new Map(
  files.map((file) => [pathToFileURL(file).href, file]),
);
const diagnostics = new Map();
let initId = -1;
let projectReady = false;
let opened = false;
let finished = false;

function openFiles() {
  if (opened) return;
  opened = true;
  for (const [uri, file] of filesByUri) {
    notify("textDocument/didOpen", {
      textDocument: {
        uri,
        languageId: "css",
        version: 1,
        text: fs.readFileSync(file, "utf8"),
      },
    });
  }
}

function finish() {
  if (finished) return;
  finished = true;
  let failed = false;
  for (const [uri, file] of filesByUri) {
    const relative = path.relative(root, file);
    if (!diagnostics.has(uri)) {
      failed = true;
      console.log(
        `${relative}: no diagnostics received (language server timed out)`,
      );
      continue;
    }
    const items = diagnostics.get(uri);
    if (items.length === 0) {
      console.log(`${relative}: ok`);
      continue;
    }
    failed = true;
    console.log(`${relative}:`);
    for (const item of [...items].sort(
      (a, b) =>
        a.range.start.line - b.range.start.line ||
        a.range.start.character - b.range.start.character,
    )) {
      const line = item.range.start.line + 1;
      const column = item.range.start.character + 1;
      console.log(
        `  ${line}:${column}  ${item.code ?? "tailwind"}  ${item.message}`,
      );
    }
  }
  try {
    request("shutdown", null);
    notify("exit", null);
  } catch {
    // The process is about to be killed; a closed pipe here does not matter.
  }
  setTimeout(() => {
    proc.kill();
    process.exit(failed ? 1 : 0);
  }, 100);
}

function maybeFinish() {
  if (!opened || finished) return;
  if (diagnostics.size < filesByUri.size) return;
  setTimeout(finish, 300);
}

proc.stdout.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd < 0) break;
    const match = /Content-Length:\s*(\d+)/i.exec(
      buffer.subarray(0, headerEnd).toString(),
    );
    if (!match) {
      buffer = buffer.subarray(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    if (buffer.length < headerEnd + 4 + length) break;
    const message = JSON.parse(
      buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString(),
    );
    buffer = buffer.subarray(headerEnd + 4 + length);

    if (message.id !== undefined && message.method) {
      // Server-to-client requests. The server only needs defaults here.
      if (message.method === "workspace/configuration") {
        send({
          jsonrpc: "2.0",
          id: message.id,
          result: (message.params.items ?? []).map(() => ({})),
        });
      } else if (message.method === "workspace/workspaceFolders") {
        send({
          jsonrpc: "2.0",
          id: message.id,
          result: [{ uri: rootUri, name: path.basename(root) }],
        });
      } else {
        send({ jsonrpc: "2.0", id: message.id, result: null });
      }
    } else if (message.id === initId) {
      notify("initialized", {});
      setTimeout(() => {
        if (!projectReady) openFiles();
      }, 3000);
    } else if (message.method === "@tailwindCSS/projectInitialized") {
      projectReady = true;
      openFiles();
    } else if (
      message.method === "textDocument/publishDiagnostics" &&
      filesByUri.has(message.params.uri)
    ) {
      diagnostics.set(message.params.uri, message.params.diagnostics ?? []);
      maybeFinish();
    }
  }
});

initId = request("initialize", {
  processId: process.pid,
  clientInfo: { name: "tailwind-css-check" },
  rootUri,
  workspaceFolders: [{ uri: rootUri, name: path.basename(root) }],
  capabilities: {
    workspace: {
      workspaceFolders: true,
      configuration: true,
      didChangeConfiguration: { dynamicRegistration: false },
    },
    textDocument: {
      publishDiagnostics: { relatedInformation: true },
      synchronization: { dynamicRegistration: false, didSave: true },
    },
  },
  initializationOptions: {},
});

// The server normally initializes within a couple of seconds. These timers
// keep the check from hanging forever if the extension changes its handshake.
setTimeout(() => {
  if (!opened) openFiles();
}, 12000);
setTimeout(() => {
  if (!finished) finish();
}, 30000);
