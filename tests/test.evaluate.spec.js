import assert from "node:assert/strict";
import test from "node:test";
import { toString } from "mdast-util-to-string";
import { withExpressionValues } from "../src/index.js";
import { runRemark } from "./util.js";

/** @typedef {import('mdast').Root} Root */
/** @typedef {import('unist').Node} Node */

const values = {
  text: "  Hello  ",
  name: "MDX",
  count: 2,
  zero: 0,
  empty: "",
  nothing: null,
  yes: true,
  infinite: Infinity,
  list: ["first", "second"],
  nested: { title: "Nested", inner: { value: "Deep" } },
  get broken() {
    throw new Error("getter");
  },
};

/**
 * Returns the text that the wrapped plugin sees for each expression.
 *
 * @param {string[]} expressions
 * @returns {Promise<string[]>}
 */
async function evaluate(expressions) {
  /** @type {string[]} */
  const seen = [];
  await runRemark(expressions.map((expression) => `# {${expression}}`).join("\n\n"), [
    withExpressionValues(
      () =>
        /** @param {Root} tree */
        (tree) => {
          for (const node of tree.children) seen.push(toString(node));
        },
      () => values,
    ),
  ]);
  return seen;
}

test("statically derivable expressions", async function (t) {
  await t.test("should derive names, members and literals", async function () {
    assert.deepEqual(
      await evaluate([
        "name",
        "nested.title",
        "nested.inner.value",
        'nested["title"]',
        "list[1]",
        "nested?.inner?.value",
        '"literal"',
        "42",
        "count",
        "list.length",
      ]),
      ["MDX", "Nested", "Deep", "Nested", "second", "Deep", "literal", "42", "2", "2"],
    );
  });

  await t.test("should derive templates, concatenation and string methods", async function () {
    assert.deepEqual(
      await evaluate([
        "`v${count}.${name}`",
        "`plain`",
        'name + " " + count',
        "count + count",
        "text.trim()",
        "text.trimStart()",
        "text.trimEnd()",
        "name.toLowerCase()",
        "`${name}`.toUpperCase()",
        "nested?.title.toUpperCase()",
      ]),
      ["v2.MDX", "plain", "MDX 2", "4", "Hello", "Hello  ", "  Hello", "mdx", "MDX", "NESTED"],
    );
  });

  await t.test("should derive logical and conditional expressions", async function () {
    assert.deepEqual(
      await evaluate([
        'nothing ?? "fallback"',
        'name ?? "fallback"',
        'empty || "fallback"',
        'name || "fallback"',
        'yes && "shown"',
        'zero && "hidden"',
        'yes ? "yes" : "no"',
        'zero ? "yes" : "no"',
      ]),
      ["fallback", "MDX", "fallback", "MDX", "shown", "0", "yes", "no"],
    );
  });

  await t.test("should leave expressions without a static value alone", async function () {
    const expressions = [
      // Unknown or not own names and members
      "missing",
      "toString",
      "nested.missing",
      "nested.toString",
      "count.toFixed",
      "nothing.value",
      "missing.value",
      "missing?.value",
      "nested[missing]",
      "nested[yes]",
      "missing[0]",
      // Values that render nothing or no text
      "nothing",
      "yes",
      "nested",
      "list",
      "infinite",
      "nothing?.value",
      // Operators and calls that are not supported
      "count - 1",
      "-count",
      "name + nested",
      "nested + name",
      "missing + name",
      "missing ?? name",
      "missing ? name : name",
      "`${nested}`",
      "`${missing}`",
      "name.slice(1)",
      'name["trim"]()',
      "name.normalize()",
      "count.toString()",
      "missing.trim()",
      "Date.now()",
      "name.trim",
      "/regex/",
      "10n",
      "(name, name)",
      "(() => name)()",
      "broken",
      // No expression
      "/* comment */",
    ];
    assert.deepEqual(await evaluate(expressions), expressions);
  });

  await t.test(
    "should leave expressions with unsupported syntax trees alone",
    async function () {
      /** @type {Node[]} */
      const nodes = [
        // `super.value` and `super.trim()` cannot be parsed outside a class.
        expression({
          type: "MemberExpression",
          object: { type: "Super" },
          property: { type: "Identifier", name: "value" },
          computed: false,
          optional: false,
        }),
        expression({
          type: "CallExpression",
          callee: {
            type: "MemberExpression",
            object: { type: "Super" },
            property: { type: "Identifier", name: "trim" },
            computed: false,
            optional: false,
          },
          arguments: [],
          optional: false,
        }),
        // `#private + name` cannot be parsed.
        expression({
          type: "BinaryExpression",
          operator: "+",
          left: { type: "PrivateIdentifier", name: "private" },
          right: { type: "Identifier", name: "name" },
        }),
        // `nested.#private` and a template with an invalid escape cannot be parsed.
        expression({
          type: "MemberExpression",
          object: { type: "Identifier", name: "nested" },
          property: { type: "PrivateIdentifier", name: "private" },
          computed: false,
          optional: false,
        }),
        expression({
          type: "TemplateLiteral",
          quasis: [
            { type: "TemplateElement", value: { raw: "\\u", cooked: null }, tail: true },
          ],
          expressions: [],
        }),
        // An expression without estree data.
        /** @type {Node} */ ({ type: "mdxTextExpression", value: "name" }),
      ];

      /** @type {unknown[]} */
      const seen = [];
      const tree = /** @type {Node} */ ({
        type: "root",
        children: [
          // An ESM node without estree data declares nothing.
          { type: "mdxjsEsm", value: "" },
          { type: "heading", depth: 1, children: nodes },
        ],
      });
      const transformer = withExpressionValues(
        () =>
          /** @param {Node} tree */
          (tree) => {
            seen.push(structuredClone(tree));
          },
        () => values,
      ).call(/** @type {never} */ (undefined));
      assert.ok(typeof transformer === "function");
      const before = structuredClone(tree);
      await transformer(tree, /** @type {never} */ (undefined), () => undefined);
      assert.deepEqual(seen, [before]);

      // A tree without children has nothing to replace.
      const leaf = { type: "text", value: "leaf" };
      await transformer(leaf, /** @type {never} */ (undefined), () => undefined);
      assert.deepEqual(seen, [before, leaf]);
    },
  );
});

/**
 * @param {unknown} expression
 * @returns {Node}
 */
function expression(expression) {
  return /** @type {Node} */ ({
    type: "mdxTextExpression",
    value: "",
    data: {
      estree: {
        type: "Program",
        sourceType: "module",
        body: [{ type: "ExpressionStatement", expression }],
      },
    },
  });
}
