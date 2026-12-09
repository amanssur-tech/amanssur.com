/**
 * The homepage "Selected Work" row.
 *
 * Hand-picked, not derived: the order below is the order on the page, and
 * removing an entry removes its card. Nothing here is chosen by recency,
 * popularity or automation. A slug that no longer resolves is skipped by the
 * component rather than breaking the section.
 */
export type FeaturedItem =
  | { type: 'project'; slug: string }
  | { type: 'article'; slug: string };

export const featured: FeaturedItem[] = [
  { type: 'project', slug: 'case-intake-automation' },
  { type: 'article', slug: 'mcp-before-you-trust-ai' },
  { type: 'project', slug: 'viz-dashboard' },
];
