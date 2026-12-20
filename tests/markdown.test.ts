import assert from 'node:assert/strict';
import test from 'node:test';
import { headingSlug, uniqueHeadingId } from '../src/lib/heading-id';
import { renderAnchored, renderProse } from '../src/lib/markdown';

test('heading slugs preserve non-Latin text and normalize punctuation', () => {
  assert.equal(headingSlug('Was ist das?'), 'was-ist-das');
  assert.equal(headingSlug('Überblick'), 'überblick');
  assert.equal(headingSlug('چرا این کار؟'), 'چرا-این-کار');
});

test('prose headings get stable unique ids including duplicates', () => {
  const html = renderProse('## Intro\n\n## Intro\n\n## چرا\n\n## Überblick');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, ['intro', 'intro-1', 'چرا', 'überblick']);
});

test('anchored headings also deduplicate with the same slug rules', () => {
  const html = renderAnchored('## Privacy Policy\n\n## Privacy Policy');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, ['privacy-policy', 'privacy-policy-1']);
});

test('uniqueHeadingId avoids existing ids', () => {
  const used = new Set(['intro', 'intro-1']);
  assert.equal(uniqueHeadingId('intro', used), 'intro-2');
  assert.equal(uniqueHeadingId('intro', used), 'intro-3');
});
