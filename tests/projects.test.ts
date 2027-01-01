import { test } from "node:test";
import assert from "node:assert/strict";
import { projectMeta } from "../src/content/projects/metadata";
import {
  projectEntriesFor,
  projectLocale,
  projectSlug,
  publishedProjects,
} from "../src/lib/content/projects";

const entry = (id: string, marker: number) => ({ id, marker });

test("publishedProjects returns one English entry per published project in title order", () => {
  const entries = [
    entry("tree-markdown/en", 1),
    entry("viz-dashboard/de", 2),
    entry("case-intake-automation/fa-AF", 3),
    entry("viz-dashboard/en", 4),
    entry("case-intake-automation/en", 5),
  ];

  const published = publishedProjects(entries);

  assert.deepEqual(
    published.map(({ id }) => id),
    ["case-intake-automation/en", "viz-dashboard/en", "tree-markdown/en"],
  );
  assert.equal(published[0]?.marker, 5);
});

test("publishedProjects drops unpublished projects and unknown metadata", () => {
  const tree = projectMeta["tree-markdown"];
  assert.ok(tree);
  const original = tree.published;
  tree.published = false;

  try {
    const entries = [
      entry("case-intake-automation/en", 1),
      entry("tree-markdown/en", 2),
      entry("viz-dashboard/en", 3),
      entry("not-a-project/en", 4),
    ];

    assert.deepEqual(
      publishedProjects(entries).map(({ id }) => id),
      ["case-intake-automation/en", "viz-dashboard/en"],
    );
  } finally {
    tree.published = original;
  }
});

test("projectSlug and projectLocale use the shared locale codes", () => {
  assert.equal(
    projectSlug({ id: "case-intake-automation/fa-AF" }),
    "case-intake-automation",
  );
  assert.equal(projectLocale({ id: "tree-markdown/de" }), "de");
  assert.throws(() => projectSlug({ id: "tree-markdown/fr" }));
});

test("projectEntriesFor returns every localized entry for one slug", () => {
  const entries = [
    entry("case-intake-automation/en", 1),
    entry("tree-markdown/en", 2),
    entry("case-intake-automation/de", 3),
    entry("case-intake-automation/fa-AF", 4),
    entry("case-intake-automation/en", 5),
  ];

  const localized = projectEntriesFor(entries, "case-intake-automation");

  assert.deepEqual(
    {
      en: localized.en?.marker,
      de: localized.de?.marker,
      "fa-AF": localized["fa-AF"]?.marker,
    },
    { en: 1, de: 3, "fa-AF": 4 },
  );

  const missing = projectEntriesFor(entries, "missing");
  assert.deepEqual(
    {
      en: missing.en,
      de: missing.de,
      "fa-AF": missing["fa-AF"],
    },
    { en: undefined, de: undefined, "fa-AF": undefined },
  );
});

test("every project copy has an executive summary and valid related slugs", () => {
  for (const [slug, meta] of Object.entries(projectMeta)) {
    for (const locale of ["en", "de", "fa-AF"] as const) {
      const copy = meta.copy[locale];
      assert.ok(
        copy.relatedDescription.trim(),
        `${slug}/${locale} related description`,
      );
      const summary = copy.summary;
      assert.ok(summary.challenge.trim(), `${slug}/${locale} challenge`);
      assert.ok(summary.role.trim(), `${slug}/${locale} role`);
      assert.ok(summary.solution.trim(), `${slug}/${locale} solution`);
      assert.ok(summary.outcome.trim(), `${slug}/${locale} outcome`);
    }
    for (const related of meta.related?.projects ?? []) {
      assert.ok(projectMeta[related], `${slug} related project ${related}`);
      assert.notEqual(related, slug);
    }
  }
});
