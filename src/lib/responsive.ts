import manifest from './image-manifest.json';

/**
 * Responsive images.
 *
 * `scripts/responsive-images.mjs` writes the width ladder for every content
 * image into the manifest; this module turns that into the `srcset`/`sizes`
 * pairs the markup needs. Without it the same 1792px screenshot was sent to a
 * 390px phone as to a 2560px monitor.
 *
 * The `sizes` values mirror the CSS caps, not the viewport: a case-study body
 * image can never exceed 896px, an article one 672px, a card 350px. Declaring
 * the real cap is what lets the browser pick a smaller file on every screen,
 * not just on phones.
 */
type Entry = { width: number; variants: number[] };

const images = manifest as Record<string, Entry>;

export const SIZES = {
  /** case-study body: max-w-4xl column, px-6 */
  caseStudy: '(max-width: 960px) calc(100vw - 48px), 896px',
  /** article body and cover: max-w-3xl column, px-6 */
  article: '(max-width: 768px) calc(100vw - 48px), 672px',
  /** project detail hero: max-w-5xl column, px-6 */
  projectHero: '(max-width: 1100px) calc(100vw - 48px), 908px',
  /** project card (overview grid and Selected Work row) */
  card: '(max-width: 640px) calc(100vw - 48px), 350px',
  /** homepage portrait: fixed 320px */
  hero: '320px',
  /** CV portrait: 14.3745em on the scaled sheet */
  portrait: '274px',
} as const;

/**
 * Builds the `srcset` for an image, or null when there is only one size to
 * offer (no variants generated, or the src is not in the manifest).
 */
export function srcsetFor(src: string | null | undefined): string | null {
  if (!src) return null;

  const entry = images[src];
  if (!entry || entry.variants.length === 0) return null;

  const ext = src.slice(src.lastIndexOf('.'));
  const base = src.slice(0, src.length - ext.length);

  const parts = entry.variants.map((width) => `${base}-${width}${ext} ${width}w`);
  parts.push(`${src} ${entry.width}w`);

  return parts.join(', ');
}

/**
 * The CSS classes used for the two images that are deliberately narrower than
 * the column, so their `sizes` can stay honest.
 */
const SIZES_BY_CLASS: [RegExp, string][] = [
  [/\bform-shot\b/, '440px'],
  [/\bslack-shot\b/, '730px'],
];

export function sizesForClass(attrs: string, fallback: string): string {
  for (const [pattern, sizes] of SIZES_BY_CLASS) {
    if (pattern.test(attrs)) return sizes;
  }
  return fallback;
}
