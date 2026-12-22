import MarkdownIt from "markdown-it";
import anchor from "markdown-it-anchor";
import {
  SIZES,
  dimensionsFor,
  ogImageFor,
  sizesForClass,
  srcsetFor,
} from "./responsive";
import { headingSlug } from "./heading-id";

/**
 * Markdown rendering for every surface on the site.
 *
 * Two flavours, because these documents are not the same kind of text:
 * `prose` is long-form copy (articles, case studies), where a bare URL should
 * become a link and a single newline should break the line; `plain` is
 * structured documents (CV, legal pages), where neither is wanted.
 * `anchored` is `plain` plus heading ids, for documents whose own table of
 * contents links into them.
 *
 * The instances are created once per module and reused — markdown-it's render
 * call is stateless, so sharing them across components and requests is safe.
 */
const prose = new MarkdownIt({ html: true, linkify: true, breaks: true }).use(
  anchor,
  {
    slugify: headingSlug,
    uniqueSlugStartIndex: 1,
  },
);
const plain = new MarkdownIt({ html: true, linkify: false, breaks: false });
const anchored = new MarkdownIt({
  html: true,
  linkify: false,
  breaks: false,
}).use(anchor, {
  slugify: headingSlug,
  uniqueSlugStartIndex: 1,
});

export type ProseOptions = {
  /** Layout cap for this column; see lib/responsive. */
  sizes?: string;
};

/**
 * Upgrades every raster `<img>` the writers put in a document:
 *
 * - `srcset`/`sizes` from the generated ladder, so each screen downloads the
 *   width it can actually show instead of the full-size capture
 * - `loading="lazy"` below the fold, `eager` + `fetchpriority="high"` for an
 *   image marked `data-eager` (the article cover, which is the LCP element)
 * - `decoding="async"`, so decoding never blocks the first paint
 *
 * Vectors are left alone: an SVG has no useful pixel width to ladder.
 */
function upgradeImages(html: string, sizes: string): string {
  return html.replace(/<img\b([^>]*)>/gi, (match, rawAttrs: string) => {
    let attrs = rawAttrs;
    const src = /\bsrc="([^"]+)"/i.exec(attrs)?.[1];
    if (!src || /\.svg(\?|$)/i.test(src)) return match;

    const eager = /\s*\bdata-eager\b/.test(attrs);
    attrs = attrs.replace(/\s*\bdata-eager\b/, "");

    // a trailing slash would end up in the middle of the attribute list
    const selfClosing = /\/\s*$/.test(attrs);
    if (selfClosing) attrs = attrs.replace(/\/\s*$/, "");

    const sizesAttr = sizesForClass(attrs, sizes);
    const srcset = /\bsrcset=/i.test(attrs) ? null : srcsetFor(src);
    const jpeg = ogImageFor(src);

    // Intrinsic dimensions, so the box is reserved before the bytes arrive. The
    // CSS still decides the rendered size; these only carry the aspect ratio.
    if (!/\bwidth=/i.test(attrs) && !/\bheight=/i.test(attrs)) {
      const dims = dimensionsFor(src);
      if (dims) attrs += ` width="${dims.width}" height="${dims.height}"`;
    }

    if (!/\bloading=/i.test(attrs)) {
      attrs += eager
        ? ' loading="eager" fetchpriority="high"'
        : ' loading="lazy"';
    }
    if (!/\bdecoding=/i.test(attrs)) attrs += ' decoding="async"';

    // An image with a JPEG twin is emitted as <picture>: the WebP ladder goes on
    // the <source>, the JPEG becomes the plain <img>. Browsers that cannot decode
    // WebP then still get a picture instead of nothing.
    if (jpeg) {
      attrs = attrs.replace(/\bsrc="[^"]*"/i, `src="${jpeg}"`);
      const source = srcset
        ? `<source srcset="${srcset}" sizes="${sizesAttr}" type="image/webp">`
        : "";
      return `<picture>${source}<img${attrs}${selfClosing ? " /" : ""}></picture>`;
    }

    if (srcset) attrs += ` srcset="${srcset}" sizes="${sizesAttr}"`;
    return `<img${attrs}${selfClosing ? " /" : ""}>`;
  });
}

export const renderProse = (source: string, options: ProseOptions = {}) =>
  upgradeImages(prose.render(source), options.sizes ?? SIZES.article);

export const renderPlain = (source: string) => plain.render(source);
export const renderAnchored = (source: string) => anchored.render(source);
