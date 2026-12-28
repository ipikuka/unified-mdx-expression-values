import { expectAssignable, expectError, expectType } from "tsd";
import type { Node } from "unist";
import type { Root as MdastRoot } from "mdast";
import type { Root as HastRoot } from "hast";
import { unified, type Plugin, type Processor, type Transformer } from "unified";
import type { VFile } from "vfile";
import rehypeFlexibleSlug, { type FlexibleSlugOptions } from "rehype-flexible-slug";
import rehypeFlexibleToc, { type FlexibleTocOptions } from "rehype-flexible-toc";
import {
  remarkMdxResolveExpressions,
  withExpressionValues,
} from "unified-mdx-expression-values";
import type {
  GetContext,
  GetDeclarations,
  Options,
  ResolveExpressionsOptions,
} from "unified-mdx-expression-values";

declare const getContext: GetContext;
declare const remarkPlugin: Plugin<[{ depth: number }], MdastRoot>;
declare const callbackPlugin: () => Transformer<MdastRoot>;

// The same signature as getSourceContext of next-mdx-remote-client.
declare function getSourceContext(
  target: Node | VFile,
): Readonly<Record<string, unknown>> | undefined;

expectAssignable<GetContext>(getSourceContext);
expectAssignable<GetContext>(() => ({ version: "2.4.0" }));
expectAssignable<GetContext>(() => undefined);
expectError<GetContext>(() => "2.4.0");
expectError<GetContext>((target: MdastRoot) => ({ target }));

// The same signature as getSourceDeclarations of next-mdx-remote-client.
declare function getSourceDeclarations(
  target: Node | VFile,
): readonly (Node & { type: "mdxjsEsm"; value: string })[] | undefined;

expectAssignable<GetDeclarations>(getSourceDeclarations);
expectError<GetDeclarations>(() => ["name"]);

expectAssignable<Options>({});
expectAssignable<Options>({ getDeclarations: getSourceDeclarations });
expectAssignable<Options>({ test: (node: Node) => node.type === "heading" });
expectError<Options>({ test: "heading" });

// The wrapper keeps the settings and the tree type of the wrapped plugin.
expectType<Plugin<[FlexibleSlugOptions?], HastRoot, HastRoot>>(
  withExpressionValues(rehypeFlexibleSlug, getContext),
);
expectType<Plugin<[options?: FlexibleTocOptions], HastRoot, HastRoot>>(
  withExpressionValues(rehypeFlexibleToc, getSourceContext),
);
expectType<Plugin<[{ depth: number }], MdastRoot, MdastRoot>>(
  withExpressionValues(remarkPlugin, getContext, { test: () => true }),
);
expectType<Plugin<[], MdastRoot, MdastRoot>>(withExpressionValues(callbackPlugin, getContext));
withExpressionValues(rehypeFlexibleSlug, getContext, null);
withExpressionValues(rehypeFlexibleSlug, getContext, undefined);

unified()
  .use(withExpressionValues(rehypeFlexibleSlug, getContext), { prefix: "doc-" })
  .use(withExpressionValues(remarkPlugin, getContext), { depth: 2 });

expectError(unified().use(withExpressionValues(rehypeFlexibleSlug, getContext), { prefix: 1 }));
expectError(withExpressionValues(rehypeFlexibleSlug));
expectError(withExpressionValues(rehypeFlexibleSlug, () => "value"));
expectError(withExpressionValues(rehypeFlexibleSlug, getContext, { test: "heading" }));
expectError(withExpressionValues("rehype-flexible-slug", getContext));
expectError(withExpressionValues(rehypeFlexibleSlug, getContext).call(undefined));

const attacher = withExpressionValues(rehypeFlexibleSlug, getContext);
declare const processor: Processor;
expectType<Transformer<HastRoot, HastRoot> | undefined | void>(attacher.call(processor));

expectAssignable<ResolveExpressionsOptions>({});
expectAssignable<ResolveExpressionsOptions>({ getContext: getSourceContext });
expectError<ResolveExpressionsOptions>({ getContext: () => "2.4.0" });

unified()
  .use(remarkMdxResolveExpressions)
  .use(remarkMdxResolveExpressions, null)
  .use(remarkMdxResolveExpressions, { getContext: getSourceContext })
  .use([[remarkMdxResolveExpressions, { getContext }]]);

expectError(unified().use(remarkMdxResolveExpressions, { getContext: "values" }));
expectError(remarkMdxResolveExpressions(getSourceContext));
