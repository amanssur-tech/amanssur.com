// Regenerates the responsive WebP variants for every content image and writes
// the manifest the renderer reads (src/lib/image-manifest.json).
//
// One size for every device was the old behaviour: a 390px phone downloaded the
// same 1792px screenshot as a desktop. This produces the ladder the srcset needs.
//
// Run after adding or replacing an image:  node scripts/responsive-images.mjs
// Needs `cwebp` (brew install webp) and macOS `sips` for the intrinsic size.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const PUBLIC = join(ROOT, 'public');
const MANIFEST = join(ROOT, 'src/lib/image-manifest.json');

// every raster image the site actually renders (OG images and favicons excluded:
// they are fetched by crawlers at a fixed size and must not be resized)
const SOURCES = [
  '/portfolio/case-intake-automation.webp',
  '/portfolio/viz-dashboard.webp',
  '/portfolio/before-after.webp',
  '/portfolio/case-intake-canvas.webp',
  '/portfolio/case-intake-followup.webp',
  '/portfolio/case-intake-form.webp',
  '/portfolio/case-intake-sheet.webp',
  '/portfolio/case-intake-slack.webp',
  '/portfolio/tree-pdf.webp',
  '/portfolio/tree-render.webp',
  '/portfolio/viz-case-studies.webp',
  '/portfolio/viz-line-chart.webp',
  '/articles/mcp-before-you-trust-ai/cover.webp',
  '/images/hero-photo.webp',
  '/images/cv-photo.webp',
];

// a candidate width is only generated when it is meaningfully smaller than the
// original — upscaling would add bytes and no detail
const LADDER = [360, 720, 1080, 1440, 1792];

function intrinsicWidth(file) {
  const out = execFileSync('sips', ['-g', 'pixelWidth', file], { encoding: 'utf8' });
  const m = /pixelWidth:\s*(\d+)/.exec(out);
  if (!m) throw new Error(`cannot read width of ${file}`);
  return Number(m[1]);
}

function variantPath(src, width) {
  const ext = extname(src);
  return `${src.slice(0, -ext.length)}-${width}${ext}`;
}

const manifest = {};

for (const src of SOURCES) {
  const file = join(PUBLIC, src.replace(/^\//, ''));
  const width = intrinsicWidth(file);
  const variants = [];

  for (const target of LADDER) {
    if (target >= width * 0.9) continue;
    const out = join(PUBLIC, variantPath(src, target).replace(/^\//, ''));
    execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', '-resize', String(target), '0', file, '-o', out]);
    variants.push(target);
  }

  manifest[src] = { width, variants };
  console.log(`${src.padEnd(52)} ${width}px  variants: ${variants.join(', ') || 'none'}`);
}

writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`\nmanifest written: ${basename(MANIFEST)} (${Object.keys(manifest).length} images)`);
