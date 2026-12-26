// Verify that content links and the local assets they rely on stay in sync
// with the static files that ship in public/. This intentionally checks the
// content sources and CV catalog, not generated HTML.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const publicDir = path.join(root, "public");
const contentDir = path.join(root, "src", "content");
const errors = [];
let checkedLinks = 0;
let checkedFiles = 0;

const localeCodes = new Set(["en", "de", "fa-AF"]);
const routeSet = new Set([
  "/",
  "/articles",
  "/projects",
  "/cv",
  "/legal",
  "/404",
  "/api/contact",
  "/sitemap.xml",
  "/robots.txt",
]);
const assetExtensions =
  /\.(?:avif|css|gif|ico|jpe?g|js|json|mp4|pdf|png|svg|txt|webmanifest|webp|woff2?|xml)$/i;

function publicFileFor(urlPath) {
  const relative = decodeURIComponent(urlPath).replace(/^\/+/, "");
  return path.join(publicDir, relative);
}

function checkTarget(target, source) {
  if (
    !target ||
    target.startsWith("#") ||
    target.startsWith("//") ||
    /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(target)
  ) {
    return;
  }
  if (!target.startsWith("/")) return;

  const pathOnly = target.split("#")[0].split("?")[0] || "/";
  checkedLinks += 1;
  const publicFile = publicFileFor(pathOnly);
  if (fs.existsSync(publicFile) && fs.statSync(publicFile).isFile()) return;
  if (!assetExtensions.test(pathOnly) && routeSet.has(pathOnly)) return;
  errors.push(`${source}: missing local target ${target}`);
}

function walk(dir, extension) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, extension));
    else if (entry.name.endsWith(extension)) out.push(full);
  }
  return out.sort();
}

// Project and article pages gain their routes from the content collection.
const projectRoot = path.join(contentDir, "projects");
for (const entry of fs.readdirSync(projectRoot, { withFileTypes: true })) {
  if (entry.isDirectory()) routeSet.add(`/projects/${entry.name}`);
}
const articleRoot = path.join(contentDir, "articles");
if (fs.existsSync(articleRoot)) {
  for (const entry of fs.readdirSync(articleRoot)) {
    if (entry.endsWith(".md") || entry.endsWith(".mdx")) {
      routeSet.add(`/articles/${entry.replace(/\.mdx?$/, "")}`);
    }
  }
}

const markdownFiles = walk(contentDir, ".md");
for (const file of markdownFiles) {
  checkedFiles += 1;
  const source = path.relative(root, file);
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(
    /!?\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g,
  )) {
    checkTarget(match[1].replace(/^<|>$/g, ""), source);
  }
  for (const match of text.matchAll(/(?:href|src)="([^"]+)"/g)) {
    checkTarget(match[1], source);
  }
}

// Project metadata contains image paths that are not always in Markdown.
const metadataFile = path.join(projectRoot, "metadata.ts");
if (fs.existsSync(metadataFile)) {
  checkedFiles += 1;
  const source = path.relative(root, metadataFile);
  const text = fs.readFileSync(metadataFile, "utf8");
  for (const match of text.matchAll(
    /["'](\/[^"']+\.(?:webp|jpe?g|png|svg))["']/g,
  )) {
    checkTarget(match[1], source);
  }
  const metadataSlugs = new Set(
    [...text.matchAll(/^ {2}["']([^"']+)["']:\s*\{/gm)].map(
      (match) => match[1],
    ),
  );
  for (const entry of fs.readdirSync(projectRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!metadataSlugs.has(entry.name)) {
      errors.push(`src/content/projects/${entry.name}: no metadata entry`);
    }
    for (const locale of localeCodes) {
      const localeFile = path.join(projectRoot, entry.name, `${locale}.md`);
      if (!fs.existsSync(localeFile)) {
        errors.push(`src/content/projects/${entry.name}: missing ${locale}.md`);
      }
    }
  }
  for (const slug of metadataSlugs) {
    if (!fs.existsSync(path.join(projectRoot, slug, "en.md"))) {
      errors.push(
        `src/content/projects/metadata.ts: metadata slug ${slug} has no content directory`,
      );
    }
  }
}

// The CV download catalog must point at the six shipped PDFs.
const cvFiles = new Set();
for (const locale of localeCodes) {
  const file = path.join(root, "src", "lib", "i18n", `${locale}.ts`);
  const text = fs.readFileSync(file, "utf8");
  for (const match of text.matchAll(
    /file(?:NoPhoto|WithPhoto):\s*["']([^"']+\.pdf)["']/g,
  )) {
    checkedFiles += 1;
    cvFiles.add(match[1]);
    const pdfPath = path.join(publicDir, "docs", match[1]);
    if (!fs.existsSync(pdfPath)) {
      errors.push(
        `${path.relative(root, file)}: missing public/docs/${match[1]}`,
      );
    }
  }
}
if (cvFiles.size !== 6) {
  errors.push(`CV catalog: expected 6 PDF filenames, found ${cvFiles.size}`);
}

if (errors.length > 0) {
  for (const error of errors) console.error(error);
  console.error(`${errors.length} content integrity error(s)`);
  process.exit(1);
}

console.log(
  `Content integrity ok (${checkedFiles} files, ${checkedLinks} local link checks, ${cvFiles.size} CV PDFs).`,
);
