import assert from "node:assert/strict";
import test from "node:test";
import rehypeFlexibleSlug from "rehype-flexible-slug";
import rehypeFlexibleToc from "rehype-flexible-toc";
import { withExpressionValues } from "../src/index.js";
import { context, runRehype } from "./util.js";

/** @typedef {import('hast').Element} Element */

const source = `# {frontmatter.title}

## {\`v\${version}\`} release notes

## {props.missing} stays as it is

Paragraph {version}
`;

test("rehype plugins", async function (t) {
  await t.test("should get the values of headings in slugs and TOC", async function () {
    const { tree, file } = await runRehype(source, [
      [withExpressionValues(rehypeFlexibleSlug, context), { prefix: "doc-" }],
      withExpressionValues(rehypeFlexibleToc, context),
    ]);

    const headings = /** @type {Element[]} */ (
      tree.children.filter((node) => node.type === "element" && /^h\d$/.test(node.tagName))
    );
    assert.deepEqual(
      headings.map((node) => node.properties.id),
      ["doc-getting-started", "doc-v240-release-notes", "doc--stays-as-it-is"],
    );
    // The expressions are back, for MDX to render at run time.
    assert.deepEqual(
      headings.map((node) => node.children[0].type),
      ["mdxTextExpression", "mdxTextExpression", "mdxTextExpression"],
    );

    const toc = /** @type {import('rehype-flexible-toc').TocItem[]} */ (file.data.toc);
    assert.deepEqual(
      toc.map((item) => [item.href, item.value]),
      [
        ["#doc-v240-release-notes", "v2.4.0 release notes"],
        ["#doc--stays-as-it-is", " stays as it is"],
      ],
    );
    // The TOC keeps copies of the text nodes, with the values. A copy outside the tree keeps
    // the original expression in its data, because the wrapper cannot reach it.
    const [text] = /** @type {import('hast').Text[]} */ (toc[0].content);
    assert.equal(text.value, "v2.4.0");
    assert.equal(
      /** @type {Record<string, {type: string}>} */ (text.data).expressionValue.type,
      "mdxTextExpression",
    );
  });

  await t.test("should not show the values to plugins that are not wrapped", async function () {
    const { tree } = await runRehype(source, [rehypeFlexibleSlug]);
    const heading = /** @type {Element} */ (tree.children[0]);
    assert.equal(heading.properties.id, "");
  });
});
