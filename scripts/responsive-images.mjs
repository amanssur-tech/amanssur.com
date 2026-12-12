// Regenerates the responsive WebP variants for every content image and writes
// the manifest the renderer reads (src/lib/image-manifest.json).
//
// One size for every device was the old behaviour: a 390px phone downloaded the
// same 1792px screenshot as a desktop. This produces the ladder the srcset needs.
//
// Run after adding or replacing an image:  node scripts/responsive-images.mjs
// Needs `cwebp` (brew install webp) and macOS `sips` for the intrinsic size.

import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const PUBLIC = join(ROOT, 'public');
const MANIFEST = join(ROOT, 'src/lib/image-manifest.json');

// every raster image the site actually renders (OG images and favicons excluded:
// they are fetched by crawlers at a fixed size and must not be resized)
const SOURCES = [
  '/images/projects/case-intake-automation.webp',
  '/images/projects/viz-dashboard.webp',
  '/images/projects/before-after.webp',
  '/images/projects/case-intake-canvas.webp',
  '/images/projects/case-intake-followup.webp',
  '/images/projects/case-intake-form.webp',
  '/images/projects/case-intake-sheet.webp',
  '/images/projects/case-intake-slack.webp',
  '/images/projects/tree-pdf.webp',
  '/images/projects/tree-render.webp',
  '/images/projects/viz-case-studies.webp',
  '/images/projects/viz-line-chart.webp',
  '/articles/mcp-before-you-trust-ai/cover.webp',
  '/images/hero-photo.webp',
  '/images/cv-photo.webp',
];

// a candidate width is only generated when it is meaningfully smaller than the
// original — upscaling would add bytes and no detail
const LADDER = [360, 720, 1080, 1440, 1792];

function dimensions(file) {
  const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
  const w = /pixelWidth:\s*(\d+)/.exec(out);
  const h = /pixelHeight:\s*(\d+)/.exec(out);
  if (!w || !h) throw new Error(`cannot read dimensions of ${file}`);
  return { width: Number(w[1]), height: Number(h[1]) };
}

// The JPEG twin is what link previews get: og:image must not be WebP, because
// several crawlers and chat clients still do not decode it.
function jpegTwin(src, file) {
  const candidate = file.replace(/\.webp$/, '.jpg');
  if (candidate === file || !existsSync(candidate)) return null;
  return src.replace(/\.webp$/, '.jpg');
}

function variantPath(src, width) {
  const ext = extname(src);
  return `${src.slice(0, -ext.length)}-${width}${ext}`;
}

const manifest = {};

for (const src of SOURCES) {
  const file = join(PUBLIC, src.replace(/^\//, ''));
  const { width, height } = dimensions(file);
  const variants = [];

  for (const target of LADDER) {
    if (target >= width * 0.9) continue;
    const out = join(PUBLIC, variantPath(src, target).replace(/^\//, ''));
    execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', '-resize', String(target), '0', file, '-o', out]);
    variants.push(target);
  }

  const jpeg = jpegTwin(src, file);
  manifest[src] = { width, height, variants, jpeg };
  console.log(
    `${src.padEnd(52)} ${width}x${height}  variants: ${variants.join(', ') || 'none'}` +
      `  og:${jpeg ?? 'none'}`,
  );
}

writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`\nmanifest written: ${basename(MANIFEST)} (${Object.keys(manifest).length} images)`);
