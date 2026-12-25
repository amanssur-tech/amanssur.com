import manifest from "./image-manifest.json";

/**
 * Responsive images.
 *
 * `scripts/images/responsive-images.mjs` writes a width ladder for every content image
 * into the manifest; this module turns that into the `srcset`/`sizes` pairs the
 * markup needs, so each screen downloads a usable width instead of the full
 * capture.
 *
 * The `sizes` values mirror the CSS caps, not the viewport: declaring the real
 * column or card cap lets the browser choose a smaller file on every screen.
 */
type Entry = {
  width: number;
  height?: number;
  variants: number[];
  jpeg?: string | null;
};

const images = manifest as Record<string, Entry>;

export const SIZES = {
  /** case-study body column */
  caseStudy: "(max-width: 960px) calc(100vw - 48px), 896px",
  /** article body and cover column */
  article: "(max-width: 768px) calc(100vw - 48px), 672px",
  /** project detail hero column */
  projectHero: "(max-width: 1100px) calc(100vw - 48px), 908px",
  /** project and article cards in the two-column overview grids */
  cardOverview:
    "(max-width: 767px) calc(100vw - 48px), (max-width: 1023px) calc(50vw - 36px), 350px",
  /** selected-work card in its two-column row */
  cardRow:
    "(max-width: 639px) calc(100vw - 48px), (max-width: 1023px) calc(50vw - 36px), 350px",
  /** homepage portrait */
  hero: "320px",
  /** CV portrait on the scaled sheet */
  portrait: "274px",
} as const;

/**
 * Builds the `srcset` for an image, or null when there is only one size to
 * offer (no variants generated, or the src is not in the manifest).
 */
export function srcsetFor(src: string | null | undefined): string | null {
  if (!src) return null;

  const entry = images[src];
  if (!entry || entry.variants.length === 0) return null;

  const ext = src.slice(src.lastIndexOf("."));
  const base = src.slice(0, src.length - ext.length);

  const parts = entry.variants.map(
    (width) => `${base}-${width}${ext} ${width}w`,
  );
  parts.push(`${src} ${entry.width}w`);

  return parts.join(", ");
}

/**
 * The JPEG twin, for `og:image` and every other link preview.
 *
 * WebP is what the site renders, but a share card is decoded by whoever the
 * crawler is — Slack, LinkedIn, WhatsApp, mail clients — and a fair number of
 * them still refuse WebP. So previews always get the JPEG, and an image with no
 * twin returns null so the caller can fall back to the site banner instead of
 * advertising a URL that would 404.
 */
export function ogImageFor(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/\.jpe?g$/i.test(src)) return src;
  return images[src]?.jpeg ?? null;
}

/** Intrinsic size of a known image, for `og:image:width`/`height`. */
export function dimensionsFor(
  src: string | null | undefined,
): { width: number; height: number } | null {
  if (!src) return null;
  const entry = images[src];
  if (!entry?.height) return null;
  return { width: entry.width, height: entry.height };
}

/**
 * The CSS classes used for the two images that are deliberately narrower than
 * the column, so their `sizes` can stay honest.
 */
const SIZES_BY_CLASS: [RegExp, string][] = [
  [/\bform-shot\b/, "440px"],
  [/\bslack-shot\b/, "730px"],
];

export function sizesForClass(attrs: string, fallback: string): string {
  for (const [pattern, sizes] of SIZES_BY_CLASS) {
    if (pattern.test(attrs)) return sizes;
  }
  return fallback;
}
