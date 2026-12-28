import assert from "node:assert/strict";
import test from "node:test";
import rehypeFlexibleSlug from "rehype-flexible-slug";
import { remarkMdxResolveExpressions, withExpressionValues } from "../src/index.js";
import { runRehype, runRemark } from "./util.js";

/** @typedef {import('unist').Node} Node */

/**
 * The parts of the nodes that the tests read.
 *
 * @typedef {{
 *   type: string,
 *   name?: string | null,
 *   value?: unknown,
 *   attributes?: Loose[],
 *   children?: Loose[],
 *   data?: {_mdxExplicitJsx?: boolean, estree?: {body: Array<{expression: {type: string}}>}},
 *   position?: unknown
 * }} Loose
 */

const values = {
  yes: true,
  no: false,
  zero: 0,
  empty: "",
  nothing: null,
  count: 5,
  kind: "guide",
  topics: ["caching", "routing"],
  object: {},
};

/**
 * @param {string} source
 * @param {import('../src/index.js').ResolveExpressionsOptions | null} [options]
 * @returns {Promise<Loose[]>}
 */
async function resolve(source, options = { getContext: () => values }) {
  const { tree } = await runRemark(source, [[remarkMdxResolveExpressions, options]]);
  return /** @type {Loose[]} */ (/** @type {unknown} */ (tree.children));
}

/**
 * Prints a node in a short form: `<Name>` for an element, `{code}` for an expression.
 *
 * @param {Loose} node
 * @returns {string}
 */
function print(node) {
  if (node.type === "text") return JSON.stringify(node.value);
  if (node.type.endsWith("Expression")) return `{${String(node.value)}}`;
  if (node.type.startsWith("mdxJsx")) {
    const kind = node.type === "mdxJsxFlowElement" ? "flow" : "text";
    return `${kind}:${node.name ?? ""}[${(node.children ?? []).map(print).join(" ")}]`;
  }
  return node.type;
}

/** @param {string} source */
const printed = async (source) => (await resolve(source)).map(print).join(" ");

test("remarkMdxResolveExpressions", async function (t) {
  await t.test("should replace a condition with the JSX that it selects", async function () {
    for (const [source, expected] of [
      ["{yes && <Faq />}", "flow:Faq[]"],
      ["{no && <Faq />}", ""],
      ["{!no && <Faq />}", "flow:Faq[]"],
      ["{!yes && <Faq />}", ""],
      ["{no || <Faq />}", "flow:Faq[]"],
      ["{yes || <Faq />}", ""],
      ["{nothing ?? <Faq />}", "flow:Faq[]"],
      ["{no ?? <Faq />}", ""],
      ["{yes ? <Faq /> : <Other />}", "flow:Faq[]"],
      ["{no ? <Faq /> : <Other />}", "flow:Other[]"],
      ["{no ? <Faq /> : null}", ""],
      ["{no ? <Faq /> : undefined}", ""],
      ["{empty && <Faq />}", ""],
      ["{yes && (no ? <Faq /> : <Other />)}", "flow:Other[]"],
      ["{yes && !no && <Faq />}", "flow:Faq[]"],
      ["{object && <Faq />}", "flow:Faq[]"],
    ]) {
      assert.equal(await printed(source), expected, source);
    }
  });

  await t.test("should compare values", async function () {
    for (const [source, expected] of [
      ['{kind === "guide" && <Faq />}', "flow:Faq[]"],
      ['{kind !== "guide" && <Faq />}', ""],
      ["{nothing === null && <Faq />}", "flow:Faq[]"],
      ["{yes === true && <Faq />}", "flow:Faq[]"],
      ["{count > 3 && <Faq />}", "flow:Faq[]"],
      ["{count >= 6 && <Faq />}", ""],
      ["{count < 3 && <Faq />}", ""],
      ["{count <= 5 && <Faq />}", "flow:Faq[]"],
      ["{topics.length > 0 && <Faq />}", "flow:Faq[]"],
    ]) {
      assert.equal(await printed(source), expected, source);
    }
  });

  await t.test("should keep an expression that it cannot resolve", async function () {
    for (const code of [
      "missing && <Faq />",
      "!missing && <Faq />",
      "missing ? <Faq /> : <Other />",
      "props.show && <Faq />",
      "isOpen() && <Faq />",
      // React renders these values.
      "zero && <Faq />",
      "kind || <Faq />",
      'yes && "text"',
      "yes && missing",
      // Not a condition.
      "topics.map((topic) => <Faq key={topic} />)",
      "<Faq />",
      "no",
      "/* comment */",
      // Values that are not compared.
      "object === object && <Faq />",
      'count > "3" && <Faq />',
      "nothing < 1 && <Faq />",
      "count == 5 && <Faq />",
      "-count && <Faq />",
    ]) {
      assert.equal(await printed(`{${code}}`), `{${code}}`);
    }
  });

  await t.test("should not change an expression inside a sentence", async function () {
    const [paragraph] = await resolve("Text {yes && <Faq />} text");
    assert.deepEqual(paragraph.children?.map(print), [
      '"Text "',
      "{yes && <Faq />}",
      '" text"',
    ]);
  });

  await t.test("should keep the text inside JSX as text", async function () {
    const source = `{yes && (
  <div>
    # Not a heading

    two *lines*
    <b>bold</b>{" "}
    {kind}
  </div>
)}`;
    assert.equal(
      await printed(source),
      'flow:div["# Not a heading two *lines*" text:b["bold"] {" "} {kind}]',
    );
  });

  await t.test("should resolve the conditions inside the selected JSX", async function () {
    const source = `{yes && (
  <Box>
    {/* comment */}
    {no && <Faq />}
    {yes && <><Faq /><Other /></>}
    {count}
  </Box>
)}`;
    assert.equal(await printed(source), "flow:Box[flow:[flow:Faq[] flow:Other[]] {count}]");
    assert.equal(await printed("<Box>\n  {yes && <Faq />}\n</Box>"), "flow:Box[flow:Faq[]]");
    assert.equal(
      await printed("{yes && <A />}\n\n{no && <B />}\n\n{no && <C />}\n\n{yes && <D />}"),
      "flow:A[] flow:D[]",
    );
  });

  await t.test("should keep the names and the attributes", async function () {
    const [node] = await resolve(
      '{yes && <UI.Card.Title open a="1 &amp; 2" b={count + 1} {...object} c=<i /> xlink:href="#" />}',
    );
    assert.equal(node.name, "UI.Card.Title");
    assert.equal(node.data?._mdxExplicitJsx, true);
    assert.ok(node.position);

    const attributes = node.attributes ?? [];
    const [open, a, b, spread, c, link] = attributes;
    assert.deepEqual(open, { type: "mdxJsxAttribute", name: "open", value: null });
    assert.deepEqual(a, { type: "mdxJsxAttribute", name: "a", value: "1 & 2" });
    assert.deepEqual(link, { type: "mdxJsxAttribute", name: "xlink:href", value: "#" });

    const value = /** @type {Loose} */ (b.value);
    assert.equal(value.type, "mdxJsxAttributeValueExpression");
    assert.equal(value.value, "count + 1");
    assert.equal(value.data?.estree?.body[0].expression.type, "BinaryExpression");
    assert.equal(/** @type {Loose} */ (c.value).value, "<i />");

    assert.equal(spread.type, "mdxJsxExpressionAttribute");
    assert.equal(spread.value, "...object");
    assert.equal(spread.data?.estree?.body[0].expression.type, "ObjectExpression");
  });

  await t.test("should use the values that the document declares", async function () {
    const source = "export const open = true\n\n{open && <Faq />}\n\n{yes && <Other />}";
    for (const options of [undefined, null, {}, { getContext: () => undefined }]) {
      const { tree } = await runRemark(source, [[remarkMdxResolveExpressions, options]]);
      const nodes = /** @type {Loose[]} */ (/** @type {unknown} */ (tree.children));
      assert.deepEqual(nodes.map(print), ["mdxjsEsm", "flow:Faq[]", "{yes && <Other />}"]);
    }

    // A declared name wins over the context, also when its value is unknown.
    const nodes = await resolve("export const yes = isOpen()\n\n{yes && <Faq />}");
    assert.equal(print(nodes[1]), "{yes && <Faq />}");
  });

  await t.test("should ask for the values of the file when a node has none", async function () {
    const nodes = await resolve("{yes && <Faq />}", {
      getContext: (target) => ("type" in target ? undefined : values),
    });
    assert.deepEqual(nodes.map(print), ["flow:Faq[]"]);
  });

  await t.test("should leave a tree without children or estree data as it is", function () {
    const transform = remarkMdxResolveExpressions({ getContext: () => values });
    const file = /** @type {import('vfile').VFile} */ (/** @type {unknown} */ (""));
    const literal = { type: "text", value: "text" };
    transform(literal, file);
    assert.deepEqual(literal, { type: "text", value: "text" });

    const tree = { type: "root", children: [{ type: "mdxFlowExpression", value: "yes" }] };
    transform(tree, file);
    assert.equal(tree.children.length, 1);
  });

  await t.test("should work without the wrapper, and together with it", async function () {
    const getContext = () => values;
    const { tree } = await runRehype("{yes && <Faq />}\n\n## The {kind}", [
      withExpressionValues(rehypeFlexibleSlug, getContext),
    ]);
    const { tree: resolved } = await runRehype("{yes && <Faq />}\n\n## The {kind}", [
      () => remarkMdxResolveExpressions({ getContext }),
      withExpressionValues(rehypeFlexibleSlug, getContext),
    ]);
    assert.equal(tree.children[0].type, "mdxFlowExpression");
    assert.equal(resolved.children[0].type, "mdxJsxFlowElement");
    const heading = /** @type {import('hast').Element} */ (resolved.children.at(-1));
    assert.equal(heading.properties.id, "the-guide");
  });
});

test("withExpressionValues derives the same conditions in a heading", async function () {
  const { tree } = await runRehype(
    '## {kind === "guide" ? "Guide" : "Post"} {!yes ? "a" : "b"}',
    [withExpressionValues(rehypeFlexibleSlug, () => values)],
  );
  const heading = /** @type {import('hast').Element} */ (tree.children[0]);
  assert.equal(heading.properties.id, "guide-b");
});
