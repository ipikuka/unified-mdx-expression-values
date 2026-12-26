import assert from "node:assert/strict";
import test from "node:test";
import { toString } from "mdast-util-to-string";
import { VFile } from "vfile";
import { withExpressionValues } from "../src/index.js";
import { parse, runRemark } from "./util.js";

/** @typedef {import('mdast').Root} Root */
/** @typedef {import('unist').Node} Node */
/** @typedef {import('../src/index.js').GetContext} GetContext */
/** @typedef {import('../src/index.js').GetDeclarations} GetDeclarations */

/**
 * Returns the text that the wrapped plugin sees for each heading.
 *
 * @param {string} source
 * @param {Record<string, unknown>} [values]
 * @param {GetDeclarations} [getDeclarations]
 * @returns {Promise<string[]>}
 */
async function headings(source, values = {}, getDeclarations) {
  /** @type {string[]} */
  const seen = [];
  const expected = parse(source);
  const { tree } = await runRemark(source, [
    withExpressionValues(
      () =>
        /** @param {Root} tree */
        (tree) => {
          for (const node of tree.children)
            if (node.type === "heading") seen.push(toString(node));
        },
      () => values,
      { getDeclarations },
    ),
  ]);
  assert.deepEqual(tree, expected);
  return seen;
}

/**
 * @param {string} source
 * @returns {Node[]}
 */
const statements = (source) =>
  parse(source).children.filter((node) => node.type === "mdxjsEsm");

test("names that the document declares", async function (t) {
  await t.test("should derive the value of a const", async function () {
    assert.deepEqual(
      await headings(
        'export const name = "ipikuka"\nexport const year = 2026, next = year + 1\n\n# Hi {name}\n\n# {year} {next}\n',
      ),
      ["Hi ipikuka", "2026 2027"],
    );
  });

  await t.test("should derive a const that is declared after the heading", async function () {
    assert.deepEqual(await headings('# Hi {name}\n\nexport const name = "ipikuka"\n'), [
      "Hi ipikuka",
    ]);
  });

  await t.test(
    "should derive a const from earlier ones and from the context",
    async function () {
      assert.deepEqual(
        await headings(
          'export const name = "blog"\nexport const full = `${name} v${version}`\nexport const loud = full.toUpperCase()\nexport const meta = frontmatter\n\n# {loud} {meta.title}\n',
          { version: "2", frontmatter: { title: "Title" } },
        ),
        ["BLOG V2 Title"],
      );
    },
  );

  await t.test("should prefer the declared value to the context", async function () {
    assert.deepEqual(
      await headings('export const name = "local"\n\n# {name}\n', { name: "scoped" }),
      ["local"],
    );
  });

  await t.test("should not use the context for a value it cannot derive", async function () {
    const source = [
      'import imported from "a"',
      "export const called = compute()",
      "export let changed = 1",
      "export var old = 1",
      "export const {picked} = {picked: 1}",
      "export const early = late",
      "export const late = 1",
      "export const own = own",
      "export const broken = getter",
      "export const dependent = called + 1",
      "export function fn() {}",
    ].join("\n");
    const names = [
      ..."imported called changed old picked early own broken dependent fn".split(" "),
    ];
    const values = Object.fromEntries(names.map((name) => [name, "scoped"]));
    Object.defineProperty(values, "getter", {
      enumerable: true,
      get() {
        throw new Error("getter");
      },
    });
    assert.deepEqual(
      await headings(
        `${source}\n\n${[...names, "late"].map((name) => `# {${name}}`).join("\n\n")}\n`,
        values,
      ),
      [...names, "1"],
    );
  });

  await t.test("should distinguish null from an unknown value", async function () {
    assert.deepEqual(
      await headings('export const name = null\n\n# {name}\n\n# {name ?? "none"}\n', {
        name: "scoped",
      }),
      ["name", "none"],
    );
  });
});

test("getDeclarations", async function (t) {
  await t.test("should give each node the declarations of its document", async function () {
    const source = "# a {name}\n\n# b {name}\n\n# c {name}\n";
    const a = statements('export const name = "one"');
    const b = statements('export const name = "two"');
    /** @type {string[]} */
    const seen = [];
    /** @type {Node[]} */
    let nodes = [];
    await runRemark(source, [
      () =>
        /** @param {Root} tree */
        (tree) => {
          nodes = tree.children.map(
            (node) => /** @type {import('mdast').Heading} */ (node).children[1],
          );
        },
      withExpressionValues(
        () =>
          /** @param {Root} tree */
          (tree) => {
            for (const node of tree.children) seen.push(toString(node));
          },
        () => ({ name: "scoped" }),
        {
          getDeclarations: (target) =>
            target === nodes[0]
              ? a
              : target === nodes[1]
                ? b
                : target === nodes[2]
                  ? []
                  : undefined,
        },
      ),
    ]);
    assert.deepEqual(seen, ["a one", "b two", "c scoped"]);
  });

  await t.test("should ask for the node, then the file, then read the tree", async function () {
    const source = 'export const name = "tree"\n\n# {name}\n';
    /** @type {string[]} */
    const asked = [];
    assert.deepEqual(
      await headings(source, {}, (target) => {
        asked.push(target instanceof VFile ? "file" : "node");
        return undefined;
      }),
      ["tree"],
    );
    assert.deepEqual(asked, ["node", "file"]);

    assert.deepEqual(
      await headings(source, {}, (target) =>
        target instanceof VFile ? statements('export const name = "file"') : undefined,
      ),
      ["file"],
    );
  });
});

test("objects and arrays that the document declares", async function (t) {
  await t.test("should derive their members", async function () {
    assert.deepEqual(
      await headings(
        [
          'export const label = "Label"',
          "export const site = {",
          '  name: "ipikuka", "full-name": "Talat", 1: "one", ["comp" + "uted"]: "yes", label,',
          '  nested: {list: ["a", {deep: "b"}, 3]}, draft: true, none: null',
          "}",
          'export const tags = ["x", "y"]',
          "export const first = tags[0]",
          "",
          '# {site.name} {site["full-name"]} {site[1]} {site.computed} {site.label}',
          "",
          "# {site.nested.list[0]} {site.nested.list[1].deep} {site.nested?.list[2]}",
          "",
          '# {site.draft ? "draft" : "live"} {site.none ?? "none"} {first} {tags.length}',
          "",
        ].join("\n"),
      ),
      ["ipikuka Talat one yes Label", "a b 3", "draft none x 2"],
    );
  });

  await t.test("should lose only the members it cannot derive", async function () {
    assert.deepEqual(
      await headings(
        'export const meta = {date: new Date(0), format() {}, title: "Title", list: [compute(), "b"]}\n\n# {meta.title} {meta.list[1]}\n\n# {meta.date}\n\n# {meta.list[0]}\n\n# {meta.missing}\n\n# {meta.toString}\n\n# {meta}\n\n# {meta.date ?? "none"}\n',
        { meta: { date: "scoped", missing: "scoped" } },
      ),
      [
        "Title b",
        "meta.date",
        "meta.list[0]",
        "meta.missing",
        "meta.toString",
        "meta",
        'meta.date ?? "none"',
      ],
    );
  });

  await t.test("should not derive an object with an unknown shape", async function () {
    for (const init of [
      '{a: "a", ...rest}',
      '{a: "a", get b() { return 1 }}',
      '{a: "a", [unknown()]: "b"}',
      '{a: "a", __proto__: {b: "b"}}',
    ]) {
      assert.deepEqual(await headings(`export const o = ${init}\n\n# {o.a}\n`), ["o.a"], init);
    }
    for (const init of ['["a", ...rest]', '["a", , "b"]']) {
      assert.deepEqual(
        await headings(`export const o = ${init}\n\n# {o[0]}\n`),
        ["o[0]"],
        init,
      );
    }
  });

  await t.test("should derive the frontmatter that a plugin exports", async function () {
    /** @type {string[]} */
    const seen = [];
    await runRemark("# {frontmatter.title}\n", [
      // As remark-mdx-frontmatter does.
      () =>
        /** @param {Root} tree */
        (tree) => {
          const [node] = statements('export const frontmatter = {"title": "Getting Started"}');
          tree.children.unshift(/** @type {Root["children"][number]} */ (node));
        },
      withExpressionValues(
        () =>
          /** @param {Root} tree */
          (tree) => {
            seen.push(toString(tree.children[1]));
          },
        () => undefined,
      ),
    ]);
    assert.deepEqual(seen, ["Getting Started"]);
  });
});
