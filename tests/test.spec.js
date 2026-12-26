import assert from "node:assert/strict";
import test from "node:test";
import { toString } from "mdast-util-to-string";
import { unified } from "unified";
import { VFile } from "vfile";
import { withExpressionValues } from "../src/index.js";
import { context, parse, runRemark } from "./util.js";

/** @typedef {import('mdast').Root} Root */

/**
 * Drops prototypes, such as those of estree nodes, which copies do not keep.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
const plain = (value) => JSON.parse(JSON.stringify(value));
/** @typedef {import('mdast').Heading} Heading */
/** @typedef {import('mdast').Paragraph} Paragraph */

/**
 * A remark plugin that records the text of the headings and paragraphs it sees.
 *
 * @param {string[]} seen
 * @param {string} [type]
 */
function record(seen, type = "heading") {
  return () =>
    /** @param {Root} tree */
    (tree) => {
      for (const node of tree.children) if (node.type === type) seen.push(toString(node));
    };
}

test("withExpressionValues", async function (t) {
  await t.test("should show the values to the wrapped plugin only", async function () {
    /** @type {string[]} */
    const before = [];
    /** @type {string[]} */
    const inside = [];
    /** @type {string[]} */
    const after = [];
    await runRemark("# {frontmatter.title}\n\n## {version} notes\n", [
      record(before),
      withExpressionValues(record(inside), context),
      record(after),
    ]);
    assert.deepEqual(before, ["frontmatter.title", "version notes"]);
    assert.deepEqual(inside, ["Getting Started", "2.4.0 notes"]);
    assert.deepEqual(after, ["frontmatter.title", "version notes"]);
  });

  await t.test("should restore the original nodes", async function () {
    const source = "# {frontmatter.title} and {version}\n";
    const expected = parse(source);
    const { tree } = await runRemark(source, [withExpressionValues(record([]), context)]);
    assert.deepEqual(tree, expected);
  });

  await t.test(
    "should select headings by default, and the ancestors that test selects",
    async function () {
      const source = "# {version}\n\nParagraph {version}\n\n- Item {version}\n";
      /** @type {string[]} */
      const headings = [];
      /** @type {string[]} */
      const paragraphs = [];
      /** @type {string[]} */
      const all = [];
      await runRemark(source, [
        withExpressionValues(record(headings), context),
        withExpressionValues(record(paragraphs, "paragraph"), context),
        withExpressionValues(record(all, "list"), context, { test: () => true }),
      ]);
      assert.deepEqual(headings, ["2.4.0"]);
      assert.deepEqual(paragraphs, ["Paragraph version"]);
      assert.deepEqual(all, ["Item 2.4.0"]);
    },
  );

  await t.test("should leave block expressions alone", async function () {
    const source = "{version}\n";
    let flow = "";
    await runRemark(source, [
      withExpressionValues(
        () =>
          /** @param {Root} tree */
          (tree) => {
            flow = tree.children[0].type;
          },
        context,
        { test: () => true },
      ),
    ]);
    assert.equal(flow, "mdxFlowExpression");
  });

  await t.test("should ask for the values of the node, then of the file", async function () {
    /** @type {string[]} */
    const asked = [];
    /** @type {import('../src/index.js').GetContext} */
    const getContext = (target) => {
      if (target instanceof VFile) {
        asked.push("file");
        return { version: "from file" };
      }
      asked.push("node");
      return undefined;
    };
    /** @type {string[]} */
    const seen = [];
    await runRemark("# {version}\n", [withExpressionValues(record(seen), getContext)]);
    assert.deepEqual(asked, ["node", "file"]);
    assert.deepEqual(seen, ["from file"]);

    /** @type {string[]} */

    const node = [];
    await runRemark("# {version}\n", [
      withExpressionValues(record(node), () => ({ version: "from node" })),
    ]);
    assert.deepEqual(node, ["from node"]);

    /** @type {string[]} */

    const none = [];
    await runRemark("# {version}\n", [withExpressionValues(record(none), () => undefined)]);
    assert.deepEqual(none, ["version"]);
  });

  await t.test("should let names declared in the MDX shadow the context", async function () {
    const declarations = [
      'import a from "a"',
      'import {b} from "b"',
      'import * as c from "c"',
      "export const d = 1",
      "export let {e, f: [, g, ...h], i = 1, ...j} = {}",
      "export function k() {}",
      "export class l {}",
      "export default function () {}",
      "export {m} from 'm'",
      "export * from 'n'",
    ];
    const names = "abcdefghijklmn".split("");
    const values = Object.fromEntries(names.map((name) => [name, name.toUpperCase()]));
    /** @type {string[]} */
    const seen = [];
    await runRemark(
      `${declarations.join("\n")}\n\n${names.map((name) => `# {${name}}`).join("\n\n")}\n`,
      [withExpressionValues(record(seen), () => values)],
    );
    // The value of d is known. f is a property key, and m and n are re-exported, so they keep
    // their values.
    assert.deepEqual(seen, [..."abc", "1", "e", "F", ..."ghijkl", "M", "N"]);
  });

  await t.test(
    "should pass the settings and the processor to the wrapped plugin",
    async function () {
      const processor = unified();
      /** @type {unknown[]} */
      const received = [];
      const wrapped = withExpressionValues(
        /**
         * @this {import('unified').Processor}
         * @param {string} first
         * @param {number} second
         */
        function (first, second) {
          received.push(this, first, second);
        },
        context,
      );
      assert.equal(wrapped.call(processor, "a", 1), undefined);
      assert.deepEqual(received, [processor, "a", 1]);
    },
  );

  await t.test("should support the transformer contracts of Unified", async function (t) {
    const source = "# {version}\n";
    const expected = parse(source);

    await t.test("a transformer that returns a new tree", async function () {
      /** @type {Root | undefined} */
      let replacement;
      const { tree } = await runRemark(source, [
        withExpressionValues(
          () =>
            /** @param {Root} tree */
            (tree) => {
              replacement = structuredClone(tree);
              return replacement;
            },
          context,
        ),
      ]);
      assert.equal(tree, replacement);
      assert.deepEqual(plain(tree), plain(expected));
    });

    await t.test("an async transformer", async function () {
      /** @type {string[]} */
      const seen = [];
      const { tree } = await runRemark(source, [
        withExpressionValues(
          () =>
            /** @param {Root} tree */
            async (tree) => {
              await Promise.resolve();
              seen.push(toString(tree));
            },
          context,
        ),
      ]);
      assert.deepEqual(seen, ["2.4.0"]);
      assert.deepEqual(tree, expected);
    });

    await t.test("a callback transformer", async function () {
      /** @type {string[]} */
      const seen = [];
      /** @type {Root | undefined} */
      let replacement;
      const { tree } = await runRemark(source, [
        withExpressionValues(
          () =>
            /**
             * @param {Root} tree
             * @param {VFile} _file
             * @param {import('unified').TransformCallback<Root>} next
             */
            (tree, _file, next) => {
              seen.push(toString(tree));
              replacement = structuredClone(tree);
              setTimeout(() => next(undefined, replacement), 0);
            },
          context,
        ),
      ]);
      assert.deepEqual(seen, ["2.4.0"]);
      assert.equal(tree, replacement);
      assert.deepEqual(plain(tree), plain(expected));
    });

    for (const [name, transformer] of /** @type {const} */ ([
      [
        "a transformer that throws",
        () => {
          throw new Error("failure");
        },
      ],
      ["a transformer that returns an error", () => new Error("failure")],
      [
        "a transformer that rejects",
        async () => {
          throw new Error("failure");
        },
      ],
      [
        "a callback transformer that reports an error",
        /**
         * @param {Root} _tree
         * @param {VFile} _file
         * @param {import('unified').TransformCallback<Root>} next
         */
        (_tree, _file, next) => next(new Error("failure")),
      ],
    ])) {
      await t.test(name, async function () {
        /** @type {Root | undefined} */
        let seen;
        await assert.rejects(
          runRemark(source, [
            () =>
              /** @param {Root} tree */
              (tree) => {
                seen = tree;
              },
            withExpressionValues(() => transformer, context),
          ]),
          /failure/,
        );
        assert.deepEqual(seen, expected);
      });
    }
  });

  await t.test("should leave the value in text nodes that a plugin keeps", async function () {
    /** @type {import('mdast').PhrasingContent[]} */
    const kept = [];
    const { tree } = await runRemark("# {version}\n", [
      withExpressionValues(
        () =>
          /** @param {Root} tree */
          (tree) => {
            kept.push(.../** @type {Heading} */ (tree.children[0]).children);
          },
        context,
      ),
    ]);
    assert.deepEqual(kept, [{ type: "text", value: "2.4.0", data: {} }]);
    assert.equal(
      /** @type {Heading} */ (tree.children[0]).children[0].type,
      "mdxTextExpression",
    );
  });

  await t.test("should restore the copies of replaced nodes", async function () {
    const source = "# {version}\n";
    const { tree } = await runRemark(source, [
      withExpressionValues(
        () =>
          /** @param {Root} tree */
          (tree) => {
            const heading = /** @type {Heading} */ (tree.children[0]);
            /** @type {Paragraph} */
            const paragraph = {
              type: "paragraph",
              children: structuredClone(heading.children),
            };
            tree.children.push(
              paragraph,
              { type: "paragraph", children: heading.children },
              { type: "paragraph", children: [...heading.children] },
            );
          },
        context,
      ),
    ]);
    const [heading, copy, shared, reused] = /** @type {Paragraph[]} */ (tree.children);
    assert.equal(heading.children[0].type, "mdxTextExpression");
    // A deep copy carries its own copy of the expression.
    assert.deepEqual(plain(copy.children), plain(heading.children));
    assert.notEqual(copy.children[0], heading.children[0]);
    // A shared children array stays shared.
    assert.equal(shared.children, heading.children);
    // A node used twice gets the expression the first time, and a copy of it the second time.
    assert.deepEqual(plain(reused.children), plain(heading.children));
    assert.notEqual(reused.children[0], heading.children[0]);
  });
});
