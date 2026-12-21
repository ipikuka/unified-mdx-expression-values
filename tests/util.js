import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMdx from "remark-mdx";
import remarkRehype from "remark-rehype";
import { VFile } from "vfile";

/** @typedef {import('mdast').Root} MdastRoot */
/** @typedef {import('hast').Root} HastRoot */
/** @typedef {import('unified').PluggableList} PluggableList */

/**
 * The MDX nodes that remark-rehype passes through to hast, as `@mdx-js/mdx` does.
 *
 * @type {Array<import('mdast').Nodes['type']>}
 */
export const passThrough = [
  "mdxFlowExpression",
  "mdxJsxFlowElement",
  "mdxJsxTextElement",
  "mdxTextExpression",
  "mdxjsEsm",
];

/** The values that the expressions of the test documents see. */
export const context = () => ({
  frontmatter: { title: "Getting Started" },
  version: "2.4.0",
});

/**
 * Parses MDX into mdast with estree data, as `@mdx-js/mdx` does.
 *
 * @param {string} source
 * @returns {MdastRoot}
 */
export function parse(source) {
  return unified().use(remarkParse).use(remarkMdx).parse(source);
}

/**
 * Runs remark plugins on MDX.
 *
 * @param {string} source
 * @param {PluggableList} plugins
 * @returns {Promise<{tree: MdastRoot, file: VFile}>}
 */
export async function runRemark(source, plugins) {
  const file = new VFile(source);
  const processor = unified().use(remarkParse).use(remarkMdx).use(plugins);
  const tree = await processor.run(processor.parse(file), file);
  return { tree: /** @type {MdastRoot} */ (tree), file };
}

/**
 * Runs rehype plugins on MDX, after remark-rehype.
 *
 * @param {string} source
 * @param {PluggableList} plugins
 * @returns {Promise<{tree: HastRoot, file: VFile}>}
 */
export async function runRehype(source, plugins) {
  const file = new VFile(source);
  const processor = unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(remarkRehype, { passThrough })
    .use(plugins);
  const tree = await processor.run(processor.parse(file), file);
  return { tree: /** @type {HastRoot} */ (/** @type {unknown} */ (tree)), file };
}
