// Verify that content links and the local assets they rely on stay in sync
// with the static files that ship in public/. This intentionally checks the
// content sources and CV catalog, not generated HTML.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";

const root = path.resolve(import.meta.dirname, "..", "..");
const publicDir = path.join(root, "public");
const contentDir = path.join(root, "src", "content");
const localeCodes = new Set(["en", "de", "fa-AF"]);
const markdown = new MarkdownIt({ html: true, linkify: false, breaks: false });
const htmlAttributePattern =
  /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

export function splitFrontmatter(source) {
  const match =
    /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match) return { frontmatter: "", body: source };
  return { frontmatter: match[1], body: source.slice(match[0].length) };
}

export function frontmatterCoverTargets(frontmatter) {
  const targets = [];
  for (const match of frontmatter.matchAll(/^cover:\s*(.*?)\s*$/gm)) {
    let value = match[1];
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (value) targets.push(value);
  }
  return targets;
}

export function markdownTargets(source) {
  const targets = [];
  const visit = (tokens) => {
    for (const token of tokens) {
      if (token.type === "link_open") {
        const href = token.attrGet("href");
        if (href) targets.push(href);
      } else if (token.type === "image") {
        const src = token.attrGet("src");
        if (src) targets.push(src);
      } else if (token.type === "html_block" || token.type === "html_inline") {
        for (const match of token.content.matchAll(htmlAttributePattern)) {
          const value = match[1] ?? match[2] ?? match[3];
          if (value) targets.push(value);
        }
      }
      if (token.children) visit(token.children);
    }
  };
  visit(markdown.parse(source, {}));
  return targets;
}

function assetExtension(urlPath) {
  return /\.(?:avif|css|gif|ico|jpe?g|js|json|mp4|pdf|png|svg|txt|webmanifest|webp|woff2?|xml)$/i.test(
    urlPath,
  );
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

function checkContent() {
  const errors = [];
  let checkedLinks = 0;
  let checkedFiles = 0;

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
    if (!assetExtension(pathOnly) && routeSet.has(pathOnly)) return;
    errors.push(`${source}: missing local target ${target}`);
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
    const { frontmatter, body } = splitFrontmatter(text);
    for (const target of frontmatterCoverTargets(frontmatter)) {
      checkTarget(target, source);
    }
    for (const target of markdownTargets(body)) {
      checkTarget(target, source);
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
          errors.push(
            `src/content/projects/${entry.name}: missing ${locale}.md`,
          );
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
    process.exitCode = 1;
    return;
  }

  console.log(
    `Content integrity ok (${checkedFiles} files, ${checkedLinks} local link checks, ${cvFiles.size} CV PDFs).`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  checkContent();
}
