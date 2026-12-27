import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { headingSlug, uniqueHeadingId } from "../src/lib/heading-id";
import { renderAnchored, renderProse } from "../src/lib/markdown";
import {
  frontmatterCoverTargets,
  markdownTargets,
  splitFrontmatter,
} from "../scripts/repo/check-content.mjs";

describe("markdown rendering and heading ids", () => {
  test("heading slugs preserve non-Latin text and normalize punctuation", () => {
    assert.equal(headingSlug("Was ist das?"), "was-ist-das");
    assert.equal(headingSlug("Überblick"), "überblick");
    assert.equal(headingSlug("چرا این کار؟"), "چرا-این-کار");
  });

  test("prose headings get stable unique ids including duplicates", () => {
    const html = renderProse("## Intro\n\n## Intro\n\n## چرا\n\n## Überblick");
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(ids, ["intro", "intro-1", "چرا", "überblick"]);
  });

  test("anchored headings also deduplicate with the same slug rules", () => {
    const html = renderAnchored("## Privacy Policy\n\n## Privacy Policy");
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(ids, ["privacy-policy", "privacy-policy-1"]);
  });

  test("uniqueHeadingId avoids existing ids", () => {
    const used = new Set(["intro", "intro-1"]);
    assert.equal(uniqueHeadingId("intro", used), "intro-2");
    assert.equal(uniqueHeadingId("intro", used), "intro-3");
  });
});

describe("content link and cover extraction", () => {
  test("content link parsing resolves inline, reference and HTML targets", () => {
    const targets = markdownTargets(
      [
        "[inline](/images/inline.webp)",
        "",
        "[reference][target]",
        "",
        "[target]: /images/reference.webp",
        "",
        '<img src="/images/html.webp" alt="">',
      ].join("\n"),
    );
    assert.deepEqual(targets, [
      "/images/inline.webp",
      "/images/reference.webp",
      "/images/html.webp",
    ]);
  });

  test("content link parsing ignores links inside code examples", () => {
    const targets = markdownTargets(
      [
        "```md",
        "[fenced](/images/fenced.webp)",
        "```",
        "",
        "`[inline code](/images/inline-code.webp)`",
        "",
        "Regular [outside](/images/outside.webp) link.",
      ].join("\n"),
    );
    assert.deepEqual(targets, ["/images/outside.webp"]);
  });

  test("frontmatter cover targets support quoted and unquoted values", () => {
    const { frontmatter, body } = splitFrontmatter(
      "---\ntitle: Test\ncover: /images/cover.webp\n---\n\nBody",
    );
    assert.deepEqual(frontmatterCoverTargets(frontmatter), [
      "/images/cover.webp",
    ]);
    assert.equal(body.trim(), "Body");
    assert.deepEqual(frontmatterCoverTargets('cover: "/images/quoted.webp"'), [
      "/images/quoted.webp",
    ]);
  });
});
