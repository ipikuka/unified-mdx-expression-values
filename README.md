# unified-mdx-expression-values

**A robust Next.js newsletter `Next.js Weekly` is sponsoring me** 💖
[![NextjsWeekly banner](https://raw.githubusercontent.com/ipikuka/next-mdx-remote-client/main/assets/next-js-weekly.png)](https://nextjsweekly.com/)


A warm thanks 🙌 to [@ErfanEbrahimnia](https://github.com/ErfanEbrahimnia), [@avitorio](https://github.com/avitorio), [@recepkyk](https://github.com/recepkyk), and [@LSeaburg](https://github.com/LSeaburg) for the [support](https://github.com/sponsors/ipikuka) 💖

---

[![npm version][badge-npm-version]][url-npm-package]
[![npm downloads][badge-npm-download]][url-npm-package]
[![publish to npm][badge-publish-to-npm]][url-publish-github-actions]
[![code-coverage][badge-codecov]][url-codecov]
[![type-coverage][badge-type-coverage]][url-github-package]
[![typescript][badge-typescript]][url-typescript]
[![license][badge-license]][url-license]

**`unified-mdx-expression-values`** lets [Unified][unified] plugins work with the values of MDX expressions. It has two independent exports:

| | [`withExpressionValues`](#withexpressionvalues) | [`remarkMdxResolveExpressions`](#remarkmdxresolveexpressions) |
| - | ----- | ----- |
| It is | a wrapper around another plugin | a remark plugin |
| For | a value in a heading: `## New in {version}` | a condition around JSX: `{isOpen && <Faq />}` |
| It puts | the value, as text | the JSX that the condition selects, or nothing |
| How long | only while the wrapped plugin runs | permanently, so the page follows it too |

Use only the one you need. They also work together.

## When should I use this?

In MDX, a heading may contain an expression instead of text:

```mdx
# {frontmatter.title}

## What is new in {version}
```

The page shows `Getting Started` and `What is new in 2.4.0`, but remark and rehype plugins do not see these values. In the syntax tree, an expression is an `mdxTextExpression` node whose `value` is its code, not its result. So plugins that read the text of a heading produce wrong results:

| Plugin | Reads | Produces |
| ------ | ----- | -------- |
| A remark plugin with [`mdast-util-to-string`][mdast-util-to-string] | the code of the expression | `frontmatter.title`, `What is new in version` |
| [`rehype-flexible-slug`][rehype-flexible-slug], [`rehype-flexible-toc`][rehype-flexible-toc] and other plugins that read only `text` nodes | nothing for the expression | an empty ID `""`, `what-is-new-in` |

**`unified-mdx-expression-values`** fixes this without changing those plugins. You wrap the plugin that needs the values, and give the wrapper a function that returns the values the expressions see. While the wrapped plugin runs, each expression whose value can be derived is a plain text node with that value. Then the expressions are back, so MDX still renders them at run time and other plugins see the tree as it was.

Conditions have a similar problem. In `{isOpen && <Faq />}`, plugins see only code, not a `<Faq />` element. See [Resolve conditions around JSX](#resolve-conditions-around-jsx).

It works best with [`next-mdx-remote-client`][nmrc], which provides that function, [`getSourceContext`](#with-next-mdx-remote-client), ready to use: it knows the frontmatter and the scope of each document, imported documents included.

It also works with [`@mdx-js/mdx`][mdx-js], [`@next/mdx`][next-mdx] and [`next-mdx-remote`][next-mdx-remote], where you write that function yourself. See [With other MDX integrations](#with-other-mdx-integrations).

## Install

This package is [ESM only][esm]. In Node.js (version 20+), install with [npm][]:

```sh
npm install unified-mdx-expression-values
```

In Deno with [`esm.sh`][esmsh]:

```js
import {withExpressionValues} from 'https://esm.sh/unified-mdx-expression-values'
```

In browsers with [`esm.sh`][esmsh]:

```html
<script type="module">
  import {withExpressionValues} from 'https://esm.sh/unified-mdx-expression-values?bundle'
</script>
```

## Use

### With a remark plugin

Say a remark plugin collects the text of the headings with [`mdast-util-to-string`][mdast-util-to-string]:

```js
import {toString} from 'mdast-util-to-string'

function remarkHeadingList() {
  return (tree, file) => {
    file.data.headings = tree.children
      .filter((node) => node.type === 'heading')
      .map((node) => toString(node))
  }
}
```

Wrap it, and give the wrapper the values that the expressions see:

```js
import {unified} from 'unified'
import remarkParse from 'remark-parse'
import remarkMdx from 'remark-mdx'
import {VFile} from 'vfile'
import {withExpressionValues} from 'unified-mdx-expression-values'

const getContext = () => ({frontmatter: {title: 'Getting Started'}, version: '2.4.0'})

const processor = unified()
  .use(remarkParse)
  .use(remarkMdx)
  .use(withExpressionValues(remarkHeadingList, getContext))

const file = new VFile('# {frontmatter.title}\n\n## What is new in {version}')
await processor.run(processor.parse(file), file)

console.log(file.data.headings)
```

Yields:

```js
['Getting Started', 'What is new in 2.4.0']
```

Without the wrapper, the plugin yields `['frontmatter.title', 'What is new in version']`.

### With rehype plugins

The wrapped plugin takes the same options as before, so a plugin with options goes into a tuple as usual. With [`@mdx-js/mdx`][mdx-js]:

```js
import {compile} from '@mdx-js/mdx'
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import {withExpressionValues} from 'unified-mdx-expression-values'

const getContext = () => ({props: {version: '2.4.0'}})

const file = await compile('## What is new in {props.version}', {
  rehypePlugins: [[withExpressionValues(rehypeFlexibleSlug, getContext), {prefix: 'doc-'}]]
})
```

The heading gets the ID `doc-what-is-new-in-240`. The compiled page still renders `{props.version}` at run time, with the props it gets.

When several plugins need the values, wrap each of them separately. Each wrapper puts the expressions back when its plugin finishes, so the plugins between them see the expressions.

### Resolve conditions around JSX

An author can show a component only sometimes:

```mdx
{isOpen && <Faq />}
```

The page is correct, but remark and rehype plugins see one `mdxFlowExpression` node, and no `Faq` element. If `isOpen` is known when the document is compiled, `remarkMdxResolveExpressions` puts the result into the tree:

```js
import {compile} from '@mdx-js/mdx'
import {remarkMdxResolveExpressions} from 'unified-mdx-expression-values'

const getContext = () => ({isOpen: true})

const file = await compile('{isOpen && <Faq />}', {
  remarkPlugins: [[remarkMdxResolveExpressions, {getContext}]]
})
```

| `isOpen` | The document is compiled as |
| -------- | --------------------------- |
| `true` | `<Faq />` |
| `false` | an empty document |
| not known | `{isOpen && <Faq />}`, as without the plugin |

Put it first in `remarkPlugins`, so the other plugins see the result. Once is enough: the change is permanent. `withExpressionValues` is not needed for it.

> [!IMPORTANT]
> The decision is made at compile time. If `isOpen` changes later, for example in the browser, the page does not change. Do not use the plugin for such a condition.

It resolves these conditions, when they stand in their own block, also inside other JSX:

| Syntax | Example |
| ------ | ------- |
| `&&`, `\|\|` and `??` | `{isOpen && <Faq />}` |
| `? :` | `{isOpen ? <Faq /> : <Other />}` |
| `!` | `{!isHidden && <Faq />}` |
| `===` and `!==` with strings, numbers, booleans, `null` and `undefined` | `{frontmatter.type === "guide" && <Faq />}` |
| `<`, `<=`, `>` and `>=` with two numbers or two strings | `{topics.length > 3 && <Faq />}` |

The values come from `getContext` and from the `const` declarations of the document, [as below](#which-values-are-derived).

Everything else stays as it is, without an error, and the page still renders it:

* a value that is not known, such as `{props.isOpen && <Faq />}` without a `props` value, or `{isOpen() && <Faq />}`;
* a list, such as `{topics.map((topic) => <Faq key={topic} />)}`;
* a condition inside a sentence, such as `See {isOpen && <Faq />} below`;
* a condition that renders text or a number, such as `{count && <Faq />}` when `count` is `0`, because React renders the `0`.

## How it works

This section is about `withExpressionValues`.

### The wrapper does not know the plugin it wraps

`withExpressionValues(plugin, getContext)` returns a new plugin. When Unified attaches it, it attaches the wrapped plugin with the same processor and options, and takes its transformer. When the transformer is about to run, the wrapper:

1. replaces each expression that it can derive with a text node that holds the value, and keeps the original expression on that text node;
2. runs the transformer of the wrapped plugin, whether it is synchronous, returns a Promise or takes a callback;
3. puts each original expression back, also when the plugin failed, and reports the failure as before.

The wrapper never looks at what the plugin is, or what it does. It does not know whether the plugin is a remark or a rehype plugin, a slug, a TOC or anything else. It looks only at the tree it receives at that moment. So it works with any plugin that reads text, including plugins you write yourself.

### mdast and hast

Remark plugins work on [mdast][] and rehype plugins on [hast][], which have different node types. The wrapper needs only the nodes that the two trees share:

| | mdast | hast |
| - | ----- | ---- |
| Expression | `mdxTextExpression` | `mdxTextExpression`, the same node passed through |
| Imports and exports | `mdxjsEsm` | `mdxjsEsm` |
| The node that holds the value | `text` | `text` |
| Heading, for the default selection | `heading` | `element` with `tagName` `h1` to `h6` |

So one wrapper works in both stages, the same way.

### Which expressions get a value

Only **inline expressions** (`mdxTextExpression`) in the **selected ancestors** get a value. By default, the selected ancestors are the headings. The [`test`](#options) option selects other ancestors, such as paragraphs or footnote definitions, or the whole tree.

An expression that stands alone in its own block (`mdxFlowExpression`) is left alone. Its value is not part of the text around it, MDX renders it without a paragraph, and it rarely renders plain text.

### Which values are derived

The wrapper does not run the code of an expression. It reads the syntax tree that the MDX parser attaches to it, and derives a value only from what it knows to be free of side effects:

| Syntax | Example |
| ------ | ------- |
| Names in the values that `getContext` returns | `{version}` |
| Names that the document declares with `const` | `{name}`, for `export const name = "ipikuka"`; `{site.name}`, for `export const site = {name: "ipikuka"}` |
| Members, also computed and optional | `{frontmatter.title}`, `{authors[0]}`, `{meta?.subtitle}` |
| `props` and its members, when `getContext` returns a `props` value | `{props.version}`, `{props.frontmatter.title}`, `{props.authors?.[0]}` |
| String and number literals | `{"text"}`, `{42}` |
| Template literals | `` {`v${version}`} `` |
| `+` with strings and numbers | `{name + " " + version}` |
| `??`, `\|\|`, `&&` and `? :` | `{subtitle ?? title}` |
| `!`, `===`, `!==`, `<`, `<=`, `>` and `>=`, in a condition | `{type === "guide" ? "Guide" : "Post"}` |
| String methods without arguments | `{title.toUpperCase()}`, `.toLowerCase()`, `.trim()`, `.trimStart()`, `.trimEnd()` |

The result is used only when it is a string or a finite number, the values that React renders as text. Booleans, `null` and `undefined` render nothing, so they are not used.

Everything else leaves the expression as it is, without an error: unknown names, `props` when `getContext` returns no `props` value, other function calls such as `{Date.now()}`, and comments. The wrapped plugin then sees the expression as it would without the wrapper.

### Names that the document declares

An MDX document can declare a value itself:

```mdx
export const name = "ipikuka"

## Welcome to the {name} blog
```

The wrapper looks at the document first, and asks `getContext` only for names that the document does not declare:

| In the document | What the wrapped plugin sees for `{name}` |
| --------------- | ----------------------------------------- |
| `export const name = "ipikuka"` | `ipikuka` |
| `export const name = getName()` | the expression, as without the wrapper |
| `name` is not declared | the value from `getContext` |

In the second row, the value is not known before the code runs. The wrapper does not use a `name` from `getContext` instead, because the page would show another value. There is no error or warning.

A `const` gets a value when the table above supports its code, also when it uses an earlier `const` or a value from `getContext`, such as ``export const full = `${name} v${version}` ``. These never get a value: names from `import`, `let`, `var`, functions, classes, and destructuring such as `export const {title} = frontmatter`.

A `const` can also be an object or an array, nested too. A member whose value is not known does not affect the others:

```mdx
export const site = {name: "ipikuka", tags: ["mdx", "react"], built: new Date()}

## {site.name} and {site.tags[0]}
```

The heading becomes `ipikuka and mdx`, while `{site.built}` would stay an expression. An object or an array with a spread (`...rest`), a getter or a setter gets no value at all. The wrapper reads the value as it is written, so do not use it for an object that your code changes later.

## With next-mdx-remote-client

To find the value of an expression, the wrapper needs the values that its document sees: the frontmatter, the scope, and in imported documents, their own frontmatter. Collecting them yourself is not easy. Your `getContext` would have to know which document a node comes from, and which frontmatter and scope that document gets.

[**`next-mdx-remote-client`**][nmrc] does this for you. Its **`getSourceContext(node)`** returns exactly the values that the MDX expressions of the node's document see at run time: `frontmatter`, and every name of `scope`. It has the signature that the wrapper expects, so you pass it directly:

```js
import {evaluate, getSourceContext} from 'next-mdx-remote-client/rsc'
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import {withExpressionValues} from 'unified-mdx-expression-values'

const source = `---
title: Getting Started
---

## {frontmatter.title}

## What is new in {version}
`

const {content} = await evaluate({
  source,
  options: {
    parseFrontmatter: true,
    scope: {version: '2.4.0'},
    mdxOptions: {
      rehypePlugins: [withExpressionValues(rehypeFlexibleSlug, getSourceContext)]
    }
  }
})
```

The headings get the IDs `getting-started` and `what-is-new-in-240`.

Why it is easier with `next-mdx-remote-client`:

* **No setup:** the frontmatter and the scope you pass to `evaluate` or `serialize` are the values. You do not repeat them in a `getContext` function.
* **The frontmatter is not an export:** `next-mdx-remote-client` gives the frontmatter to the expressions without adding an `export const frontmatter` to the document. With setups that add such an export, such as `remark-mdx-frontmatter`, `frontmatter` is a name that the document declares, and the wrapper reads its value from there ([see below](#with-remark-mdx-frontmatter)).
* **Imported documents:** with its source composition features, an MDX document can import other MDX documents. `getSourceContext` returns the frontmatter of the document a node comes from, so `## {frontmatter.title}` in an imported `note.mdx` gets the title of `note.mdx`, not the title of the article. When the same document is used twice, each use gets its own values.
* **Names that a document declares:** a composed AST contains several documents without their `import` and `export` statements, so the wrapper cannot find `export const name = "ipikuka"` in it. Pass `getSourceDeclarations`, which returns the statements of the document a node comes from:

  ```js
  withExpressionValues(rehypeFlexibleToc, getSourceContext, {
    getDeclarations: getSourceDeclarations
  })
  ```

* **Conditions:** `remarkMdxResolveExpressions` takes the same function: `remarkPlugins: [[remarkMdxResolveExpressions, {getContext: getSourceContext}]]`. Then an imported document in a condition, such as `{isOpen && <Faq />}`, is a part of the composed AST, so its headings are in the TOC.
* **Both routers:** `getSourceContext` is exported from `next-mdx-remote-client/rsc` for the App Router and from `next-mdx-remote-client/serialize` for the Pages Router.

`getSourceContext` is available in the beta release of `next-mdx-remote-client`, from version `3.1.0-beta.9`, and `getSourceDeclarations` from version `3.1.0-beta.15`:

```sh
npm install next-mdx-remote-client@beta
```

See the [`next-mdx-remote-client` documentation][nmrc] for imported documents, and for combining the wrapper with its composed AST, for example a TOC over the article and its imported documents with `operateOnlyInComposedAst(withExpressionValues(rehypeFlexibleToc, getSourceContext))`.

## With other MDX integrations

The wrapper works with any MDX pipeline that parses with `remark-mdx`. There, you write `getContext` yourself, and it returns the values that the expressions see.

In [`@mdx-js/mdx`][mdx-js] and [`@next/mdx`][next-mdx], a document gets its values through `props`, so its expressions read `{props.version}` and `{props.frontmatter.title}`. Then `getContext` returns them under the name `props`: the same object that you pass to the component as props. The values must be known when the document is compiled.

### @mdx-js/mdx

Parse the frontmatter with [`vfile-matter`][vfile-matter], pass it with the other values as props, and return the same props from `getContext`:

```js
import {evaluate} from '@mdx-js/mdx'
import * as runtime from 'react/jsx-runtime'
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import {VFile} from 'vfile'
import {matter} from 'vfile-matter'
import {withExpressionValues} from 'unified-mdx-expression-values'

const file = new VFile(`---
title: Getting Started
---

## {props.frontmatter.title}

## What is new in {props.version}
`)
matter(file, {strip: true})

const props = {frontmatter: file.data.matter, version: '2.4.0'}
const getContext = () => ({props})

const {default: Content} = await evaluate(file, {
  ...runtime,
  rehypePlugins: [withExpressionValues(rehypeFlexibleSlug, getContext)]
})

// Render <Content {...props} />
```

The headings get the IDs `getting-started` and `what-is-new-in-240`.

#### With remark-mdx-frontmatter

[`remark-mdx-frontmatter`][remark-mdx-frontmatter] adds the frontmatter to the document as `export const frontmatter = {title: 'Getting Started'}`. The wrapper finds the values there, so `getContext` has nothing to return:

```js
import {evaluate} from '@mdx-js/mdx'
import * as runtime from 'react/jsx-runtime'
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
import {withExpressionValues} from 'unified-mdx-expression-values'

const source = `---
title: Getting Started
---

## {frontmatter.title}
`

const {default: Content} = await evaluate(source, {
  ...runtime,
  remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter],
  rehypePlugins: [withExpressionValues(rehypeFlexibleSlug, () => undefined)]
})
```

The heading gets the ID `getting-started`.

If you wrap a **remark** plugin, put it after `remarkMdxFrontmatter`. Before that plugin runs, the document does not contain the export yet. Rehype plugins always run later, so their order does not matter for this.

### @next/mdx

`@next/mdx` has two constraints that shape the setup:

1. **The values must be known at build time.** `@next/mdx` compiles the MDX files when the application is built, so the plugins run then, while the props arrive only when the page renders. `getContext` returns fixed values, and the page passes the same values as props.
2. **Turbopack accepts only serializable options.** Turbopack passes the options of `@next/mdx` to its loader as plain data, so a plugin cannot be given as a function: the build stops with an error that the loader *does not have serializable options*. A plugin is given as the path of its module instead, and the path must be absolute, because the loader resolves a relative path from the folder of each MDX file. Webpack has no such limit.

So, for Turbopack, put the wrapped plugin in a module of its own:

```js
// lib/rehype-slug-with-values.mjs
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import {withExpressionValues} from 'unified-mdx-expression-values'

export default withExpressionValues(rehypeFlexibleSlug, () => ({props: {version: '2.4.0'}}))
```

#### With Turbopack

Next.js builds with Turbopack by default. Give the absolute path of the module, with the options of the wrapped plugin:

```js
// next.config.mjs
import {fileURLToPath} from 'node:url'
import createMDX from '@next/mdx'

/** @type {import('next').NextConfig} */
const nextConfig = {
  pageExtensions: ['js', 'jsx', 'md', 'mdx', 'ts', 'tsx']
}

const withMDX = createMDX({
  options: {
    rehypePlugins: [
      [
        fileURLToPath(new URL('./lib/rehype-slug-with-values.mjs', import.meta.url)),
        {prefix: 'doc-'}
      ]
    ]
  }
})

export default withMDX(nextConfig)
```

#### With Webpack

With `next build --webpack` and `next dev --webpack`, the wrapped plugin can be passed directly, so no separate module is needed:

```js
// next.config.mjs
import createMDX from '@next/mdx'
import rehypeFlexibleSlug from 'rehype-flexible-slug'
import {withExpressionValues} from 'unified-mdx-expression-values'

/** @type {import('next').NextConfig} */
const nextConfig = {
  pageExtensions: ['js', 'jsx', 'md', 'mdx', 'ts', 'tsx']
}

const withMDX = createMDX({
  options: {
    rehypePlugins: [
      [
        withExpressionValues(rehypeFlexibleSlug, () => ({props: {version: '2.4.0'}})),
        {prefix: 'doc-'}
      ]
    ]
  }
})

export default withMDX(nextConfig)
```

Install `@next/mdx` and add the `mdx-components` file as in the [Next.js MDX guide][next-mdx]. In both cases, render the document with the same values as props. For `## What is new in {props.version}` in `release.mdx`, `<Release version="2.4.0" />` renders `<h2 id="doc-what-is-new-in-240">`.

### next-mdx-remote

[`next-mdx-remote`][next-mdx-remote] gives the scope and the frontmatter to the expressions as names, as `next-mdx-remote-client` does, so use the wrapper the same way, with a `getContext` that returns those values, such as `() => ({...scope, frontmatter})`.

## API

This package exports the identifiers [**`withExpressionValues`**][api-with-expression-values] and [**`remarkMdxResolveExpressions`**](#remarkmdxresolveexpressions). There is no default export.

### `withExpressionValues`

**`withExpressionValues(plugin, getContext[, options])`**

Wraps a remark or rehype plugin. While the wrapped plugin runs, each inline MDX expression in the selected ancestors whose value can be derived is a text node with that value. When the plugin finishes, even with an error, the expressions are put back.

###### Parameters

*   `plugin` ([`Plugin`][plugin])
    — the plugin that needs the values; a function, not a preset
*   `getContext` ([`GetContext`][api-get-context])
    — returns the values that the expressions of a node's document see
*   `options` ([`Options`][api-options], optional)
    — configuration

###### Returns

A plugin that takes the same options as the wrapped plugin, and works on the same tree type.

### `remarkMdxResolveExpressions`

**`unified().use(remarkMdxResolveExpressions[, options])`**

A remark plugin that replaces a condition around JSX, such as `{isOpen && <Faq />}`, with the JSX that it selects, or removes it. See [Resolve conditions around JSX](#resolve-conditions-around-jsx).

```ts
type ResolveExpressionsOptions = {
  getContext?: GetContext
}
```

*   `getContext` ([`GetContext`][api-get-context], optional)
    — returns the values that the expressions of a node's document see; default: only the values that the document declares with `const` are known

The text inside the JSX stays text, as MDX treats it: `{isOpen && <div># Hi</div>}` does not become a heading. The new nodes get the position of the expression.

### `getContext`

```ts
type GetContext = (target: Node | VFile) => Readonly<Record<string, unknown>> | undefined
```

A function that returns the values that the expressions of a node's document see, by name. For each expression, the wrapper calls `getContext` with the expression node. When it returns `undefined`, the wrapper calls it again with the file being compiled. When that also returns `undefined`, only the values that the document itself contains are available, such as `export const name = "ipikuka"`. So `() => undefined` is enough for a document that needs no other values.

A function that returns the same values for every node, such as `() => ({version: '2.4.0'})`, is enough for a single document. For documents that read `props`, return them under that name, such as `() => ({props: {version: '2.4.0'}})`. `getSourceContext` of `next-mdx-remote-client` has this signature.

### `Options`

```ts
type Options = {
  test?: (node: Node) => boolean
  getDeclarations?: (target: Node | VFile) => readonly Node[] | undefined
}
```

*   `test` (`(node: Node) => boolean`, optional)
    — selects the ancestors whose inline expressions get values; default: headings, `heading` in mdast and `h1` to `h6` in hast

The wrapper calls `test` with the nodes of the tree it receives: mdast nodes when it wraps a remark plugin, and hast nodes when it wraps a rehype plugin. An expression gets a value when `test` returns `true` for one of its ancestors. For example, to include the paragraphs of a remark stage:

```js
withExpressionValues(remarkPlugin, getContext, {
  test: (node) => node.type === 'heading' || node.type === 'paragraph'
})
```

To include the whole tree, use `test: () => true`.

*   `getDeclarations` ([`GetDeclarations`][api-options], optional)
    — returns the `import` and `export` nodes (`mdxjsEsm`) of a node's document; default: the ones at the top level of the tree

Most setups do not need `getDeclarations`, because the tree of a single document contains its own imports and exports. Pass it when the tree does not contain them, or combines several documents. The wrapper calls it like `getContext`: with the expression node, and when that returns `undefined`, with the file. When that also returns `undefined`, it reads the tree.

## Notes

* **Temporary values:** the values exist in the tree only while the wrapped plugin runs. What the plugin stores outside the tree keeps the values, such as the items of a TOC in `file.data`.
* **Kept nodes:** a text node that held a value and that the plugin keeps, stays a text node with the value. When the plugin keeps the node itself, the wrapper removes its mark. When the plugin keeps a copy of it, as `rehype-flexible-toc` does in the `content` of its items, the copy keeps the original expression node in `data.expressionValue`, because the wrapper cannot reach it.
* **Copies in the tree:** when the wrapped plugin copies a node that holds a value into the tree, the copy gets the expression back too. Each copy gets its own copy of the expression node.
* **One stage:** wrap a remark plugin in the remark stage and a rehype plugin in the rehype stage. Each wrapper works on the tree of its own stage.
* **Order:** a wrapper replaces the expressions only for its own plugin. Plugins before and after it see the expressions, so the wrapper does not change their results.
* **JSX attributes:** expressions in attributes, such as `<Card title={frontmatter.title} />`, are not nodes of the tree and are left alone.
* **Presets:** the wrapper takes a plugin function. To use a preset, wrap the plugins in it one by one.
* **Trusted content:** the wrapper does not execute the code of expressions, but MDX itself is executable code. Compile only MDX you trust.

## Types

This package is fully typed with TypeScript (using JSDoc). It exports the types `GetContext`, `GetDeclarations`, `Options` and `ResolveExpressionsOptions`, and the type of the plugins it accepts, `Attacher`.

The plugin it returns keeps the option types and the tree type of the wrapped plugin. For example, `withExpressionValues(rehypeFlexibleSlug, getContext)` takes the options of `rehype-flexible-slug` and works on a hast `Root`.

The package has no runtime dependencies. Unified, `vfile` and `@types/unist` are install dependencies for public type resolution; **the implementation does not import anything at runtime**.

## Compatibility

This package is ESM-only and browser-compatible. The implementation does not use Node.js built-in modules. It uses `structuredClone`, which Node.js 17+ and modern browsers provide.

It works with the trees of `remark-mdx`, used by `@mdx-js/mdx` and `next-mdx-remote-client`, which attach the syntax tree of each expression to its node.

To run the browser smoke test locally, build the package, serve the repository root over HTTP (for example, `python3 -m http.server 8000`), and open `http://localhost:8000/tests/browser.html`.

## My Plugins

I like to contribute the Unified / Remark / MDX ecosystem, so I recommend you to have a look my plugins.

### Support My Work ([become a sponsor](https://github.com/sponsors/ipikuka) 🚀)

If you find **`unified-mdx-expression-values`** or any of my projects is useful and helpful, please consider supporting my work. Your sponsorship means a lot to me and keeps these projects alive and updated! 💖

My sponsors are going to be featured at the very top of the page and proudly displayed on my [Sponsor Wall](https://github.com/sponsors/ipikuka).

Thank you for supporting open source! 🙌

### My Remark Plugins

- [`remark-flexible-code-titles`](https://www.npmjs.com/package/remark-flexible-code-titles)
  – Remark plugin to add titles or/and containers for the code blocks with customizable properties
- [`remark-flexible-containers`](https://www.npmjs.com/package/remark-flexible-containers)
  – Remark plugin to add custom containers with customizable properties in markdown
- [`remark-flexible-paragraphs`](https://www.npmjs.com/package/remark-flexible-paragraphs)
  – Remark plugin to add custom paragraphs with customizable properties in markdown
- [`remark-flexible-markers`](https://www.npmjs.com/package/remark-flexible-markers)
  – Remark plugin to add custom `mark` element with customizable properties in markdown
- [`remark-flexible-toc`](https://www.npmjs.com/package/remark-flexible-toc)
  – Remark plugin to expose the table of contents via `vfile.data` or via an option reference
- [`remark-ins`](https://www.npmjs.com/package/remark-ins)
  – Remark plugin to add `ins` element in markdown
- [`remark-underline-u`](https://www.npmjs.com/package/remark-underline-u)
  – Remark plugin to add `u` element in markdown
- [`remark-guillemets`](https://www.npmjs.com/package/remark-guillemets)
  – Remark plugin to turn paired `<<` `>>` into guillemets `«` `»` with a customizable inner space, the same way in markdown and MDX
- [`remark-mdx-tolerant`](https://www.npmjs.com/package/remark-mdx-tolerant)
  – Remark plugin to tolerate the `<` sequences that can never be JSX (`<<`, `<=`, `<-`, `<3`), the unclosed `<br>` and `<hr>`, and optionally the custom id `{#id}` in MDX, instead of throwing an error
- [`remark-mdx-remove-esm`](https://www.npmjs.com/package/remark-mdx-remove-esm)
  – Remark plugin to remove import and/or export statements (mdxjsEsm)
- [`remark-mdx-remove-expressions`](https://www.npmjs.com/package/remark-mdx-remove-expressions)
  – Remark plugin to remove MDX expressions within curlybraces {} in MDX content

### My Rehype Plugins

- [`rehype-pre-language`](https://www.npmjs.com/package/rehype-pre-language)
  – Rehype plugin to add language information as a property to `pre` element
- [`rehype-code-meta`](https://www.npmjs.com/package/rehype-code-meta)
  – Rehype plugin to copy `code.data.meta` to `code.properties.metastring`
- [`rehype-highlight-code-lines`](https://www.npmjs.com/package/rehype-highlight-code-lines)
  – Rehype plugin to add line numbers to code blocks and allow highlighting of desired code lines
- [`rehype-image-toolkit`](https://www.npmjs.com/package/rehype-image-toolkit)
  – Rehype plugin to enhance Markdown image syntax `![]()` and Markdown/MDX media elements (`<img>`, `<audio>`, `<video>`) by auto-linking bracketed or parenthesized image URLs, wrapping them in `<figure>` with optional captions, unwrapping images/videos/audio from paragraph, parsing directives in title for styling and adding attributes, and dynamically converting images into `<video>` or `<audio>` elements based on file extension.
- [`rehype-flexible-slug`](https://www.npmjs.com/package/rehype-flexible-slug)
  – Rehype plugin to add IDs to headings with customizable prefixes
- [`rehype-flexible-toc`](https://www.npmjs.com/package/rehype-flexible-toc)
  – Rehype plugin to expose the table of contents via `vfile.data` or via an option reference

### My Recma Plugins

- [`recma-mdx-escape-missing-components`](https://www.npmjs.com/package/recma-mdx-escape-missing-components)
  – Recma plugin to set the default value `() => null` for the Components in MDX in case of missing or not provided so as not to throw an error
- [`recma-mdx-html-override`](https://www.npmjs.com/package/recma-mdx-html-override)
  – Recma plugin to allow selected raw HTML elements to be overridden via MDX components.
- [`recma-mdx-interpolate`](https://www.npmjs.com/package/recma-mdx-interpolate)
  – Recma plugin to enable interpolation of identifiers wrapped in curly braces within the `alt`, `src`, `href`, and `title` attributes of markdown link and image syntax in MDX.
- [`recma-mdx-change-props`](https://www.npmjs.com/package/recma-mdx-change-props)
  – Recma plugin to change the `props` parameter into the `_props` in the `function _createMdxContent(props) {/* */}` in the compiled source in order to be able to use `{props.foo}` like expressions. It is useful for the `next-mdx-remote` or `next-mdx-remote-client` users in `nextjs` applications.
- [`recma-mdx-change-imports`](https://www.npmjs.com/package/recma-mdx-change-imports)
  – Recma plugin to convert import declarations for assets and media with relative links into variable declarations with string URLs, enabling direct asset URL resolution in compiled MDX.
- [`recma-mdx-import-media`](https://www.npmjs.com/package/recma-mdx-import-media)
  – Recma plugin to turn media relative paths into import declarations for both markdown and html syntax in MDX.
- [`recma-mdx-import-react`](https://www.npmjs.com/package/recma-mdx-import-react)
  – Recma plugin to ensure getting `React` instance from the arguments and to make the runtime props `{React, jsx, jsxs, jsxDEV, Fragment}` is available in the dynamically imported components in the compiled source of MDX.
- [`recma-mdx-share-react`](https://www.npmjs.com/package/recma-mdx-share-react)
  – Recma plugin to share the React instance of the page with the components that MDX imports, so that they can use hooks and JSX.

### My Utilities and Unified Plugins

I also build low-level utilities and plugins for the Unified ecosystem that can be used across Remark, Rehype, Recma, and other unist-based abstract syntax trees (ASTs).

- [`unified-log-tree`](https://www.npmjs.com/package/unified-log-tree)
  – Unified plugin to log abstract syntax trees (ASTs) for debugging without mutating.
- [`unified-ast-transform`](https://www.npmjs.com/package/unified-ast-transform)
  – Utility to transform syntax trees with Unified-compatible transformers, without a processor.
- [`unified-mdx-expression-values`](https://www.npmjs.com/package/unified-mdx-expression-values)
  – Unified plugin wrapper to show the values of MDX expressions to the remark or rehype plugin it wraps, and to restore the expressions afterwards.
- [`unist-util-find-between`](https://www.npmjs.com/package/unist-util-find-between)
  – Unist utility to find the nodes between two nodes.
- [`hast-util-compose`](https://www.npmjs.com/package/hast-util-compose)
  – Hast utility to compose multiple independent trees into a single mutable tree without mutating the original trees.
- [`mdast-util-compose`](https://www.npmjs.com/package/mdast-util-compose)
  – Mdast utility to compose multiple independent trees into a single mutable tree without mutating the original trees.
- [`mdast-util-mdx-tolerant`](https://www.npmjs.com/package/mdast-util-mdx-tolerant)
  – Mdast utility to turn the tolerated MDX tokens into text and JSX element nodes, for `micromark-extension-mdx-tolerant`.
- [`micromark-extension-mdx-tolerant`](https://www.npmjs.com/package/micromark-extension-mdx-tolerant)
  – Micromark extension to parse the `<` sequences that can never be JSX (`<<`, `<=`, `<-`, `<3`) as text, the unclosed `<br>` and `<hr>` as JSX elements, and optionally the custom id `{#id}` as text in MDX.

## License

[MIT License](./LICENSE) © ipikuka

<!-- Definitions -->

[npm]: https://docs.npmjs.com/cli/install
[esm]: https://gist.github.com/sindresorhus/a39789f98801d908bbc7ff3ecc99d99c
[esmsh]: https://esm.sh
[unist]: https://github.com/syntax-tree/unist
[api-with-expression-values]: #withexpressionvalues
[api-get-context]: #getcontext
[api-options]: #options
[unified]: https://github.com/unifiedjs/unified
[vfile]: https://github.com/vfile/vfile
[plugin]: https://github.com/unifiedjs/unified#plugin
[mdast-util-to-string]: https://github.com/syntax-tree/mdast-util-to-string
[rehype-flexible-slug]: https://github.com/ipikuka/rehype-flexible-slug
[rehype-flexible-toc]: https://github.com/ipikuka/rehype-flexible-toc
[mdx-js]: https://mdxjs.com/packages/mdx/
[next-mdx]: https://nextjs.org/docs/app/guides/mdx
[next-mdx-remote]: https://github.com/hashicorp/next-mdx-remote
[remark-mdx-frontmatter]: https://github.com/remcohaszing/remark-mdx-frontmatter
[vfile-matter]: https://github.com/vfile/vfile-matter
[nmrc]: https://github.com/ipikuka/next-mdx-remote-client
[mdast]: https://github.com/syntax-tree/mdast
[hast]: https://github.com/syntax-tree/hast

[badge-npm-version]: https://img.shields.io/npm/v/unified-mdx-expression-values
[badge-npm-download]:https://img.shields.io/npm/dt/unified-mdx-expression-values
[url-npm-package]: https://www.npmjs.com/package/unified-mdx-expression-values
[url-github-package]: https://github.com/ipikuka/unified-mdx-expression-values

[badge-license]: https://img.shields.io/github/license/ipikuka/unified-mdx-expression-values
[url-license]: https://github.com/ipikuka/unified-mdx-expression-values/blob/main/LICENSE

[badge-publish-to-npm]: https://github.com/ipikuka/unified-mdx-expression-values/actions/workflows/publish.yml/badge.svg
[url-publish-github-actions]: https://github.com/ipikuka/unified-mdx-expression-values/actions/workflows/publish.yml

[badge-typescript]: https://img.shields.io/npm/types/unified-mdx-expression-values
[url-typescript]: https://www.typescriptlang.org/

[badge-codecov]: https://codecov.io/gh/ipikuka/unified-mdx-expression-values/graph/badge.svg
[url-codecov]: https://codecov.io/gh/ipikuka/unified-mdx-expression-values

[badge-type-coverage]: https://img.shields.io/badge/dynamic/json.svg?label=type-coverage&prefix=%E2%89%A5&suffix=%&query=$.typeCoverage.atLeast&uri=https%3A%2F%2Fraw.githubusercontent.com%2Fipikuka%2Funified-mdx-expression-values%2Fmain%2Fpackage.json
