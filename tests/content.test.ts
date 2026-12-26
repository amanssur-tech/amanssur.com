import { test } from "node:test";
import assert from "node:assert/strict";
import {
  frontmatterCoverTargets,
  markdownTargets,
  splitFrontmatter,
} from "../scripts/repo/check-content.mjs";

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
