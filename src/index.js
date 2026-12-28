/**
 * @import {Expression, Pattern, Program} from 'estree'
 * @import {JSXAttribute, JSXElement, JSXFragment, JSXSpreadAttribute} from 'estree-jsx'
 * @import {Node} from 'unist'
 * @import {Plugin, Processor, TransformCallback} from 'unified'
 * @import {VFile} from 'vfile'
 */

/**
 * @callback GetContext
 *   Returns the values that the MDX expressions of a node's document see, for example
 *   `getSourceContext` of `next-mdx-remote-client`.
 * @param {Node | VFile} target
 *   An expression node, or the file being compiled when the node gives no result.
 * @returns {Readonly<Record<string, unknown>> | undefined}
 *   The values by name, or `undefined` when they are unknown.
 */

/**
 * @callback GetDeclarations
 *   Returns the ESM nodes (`mdxjsEsm`) of a node's document in document order, for example
 *   `getSourceDeclarations` of `next-mdx-remote-client`.
 * @param {Node | VFile} target
 *   An expression node, or the file being compiled when the node gives no result.
 * @returns {readonly Node[] | undefined}
 *   The nodes, or `undefined` when they are unknown.
 */

/**
 * @typedef {object} Options
 *   Configuration.
 * @property {((node: Node) => boolean) | undefined} [test]
 *   Selects the ancestors whose inline expressions get values. The wrapper calls it with mdast
 *   nodes in the remark stage and with hast nodes in the rehype stage. Default: headings, in
 *   both stages (`heading` in mdast, `h1` to `h6` in hast).
 * @property {GetDeclarations | undefined} [getDeclarations]
 *   Returns the imports and exports of a node's document. Needed only for a tree that does not
 *   contain them, or that combines several documents. Default: the ones in the tree.
 */

/**
 * @typedef {object} ResolveExpressionsOptions
 *   Configuration of `remarkMdxResolveExpressions`.
 * @property {GetContext | undefined} [getContext]
 *   Returns the values that the expressions of a node's document see. Default: only the values
 *   that the document declares with `const` are known.
 */

/**
 * @template {unknown[]} Settings
 * @template {Node} Tree
 * @typedef {(this: Processor, ...settings: Settings) =>
 *   ((tree: Tree, file: VFile, next: TransformCallback<Tree>) => unknown) | undefined | void
 * } Attacher
 *   A remark or rehype plugin whose transformer may be synchronous, return a Promise, or take a
 *   callback.
 */

const MARK = "expressionValue";
const FAIL = Symbol("fail");

/** Methods without arguments that a string value may call. */
const STRING_METHODS = new Set(["toUpperCase", "toLowerCase", "trim", "trimStart", "trimEnd"]);

/**
 * Wraps a remark or rehype plugin. While the wrapped plugin runs, each inline MDX expression in
 * the selected ancestors whose value can be derived statically is replaced by a text node with
 * that value. When the plugin finishes, even with an error, the expressions are put back.
 *
 * @template {unknown[]} Settings
 * @template {Node} Tree
 * @param {Attacher<Settings, Tree>} plugin
 *   The plugin that needs the values.
 * @param {GetContext} getContext
 *   Returns the values that the expressions of a node's document see.
 * @param {Options | null | undefined} [options]
 *   Configuration.
 * @returns {Plugin<Settings, Tree, Tree>}
 *   A plugin that takes the same settings as the wrapped plugin.
 */
export function withExpressionValues(plugin, getContext, options) {
  const test = options?.test ?? isHeading;
  const getDeclarations = options?.getDeclarations;

  /**
   * @this {Processor}
   * @param {Settings} settings
   */
  function attacher(...settings) {
    const transformer = plugin.apply(this, settings);
    if (!transformer) return;

    /**
     * @param {Tree} tree
     * @param {VFile} file
     * @returns {unknown}
     */
    return function (tree, file) {
      const texts = inject(tree, file, getContext, test, getDeclarations);

      /** @param {unknown} output */
      const finish = (output) => {
        restore(tree);
        if (isNode(output) && output !== tree) restore(output);
        // A plugin may keep the text nodes, such as a TOC; they keep the value, not the mark.
        for (const text of texts) delete text.data[MARK];
        return output;
      };

      /** @param {unknown} error */
      const fail = (error) => {
        finish(undefined);
        throw error;
      };

      /** @type {unknown} */
      let result;
      try {
        // As in trough, a transformer that declares a third parameter completes by calling it.
        result =
          transformer.length >= 3
            ? new Promise((resolve, reject) => {
                transformer(tree, file, (error, output) => {
                  if (error) reject(error);
                  else resolve(output);
                  return undefined;
                });
              })
            : transformer(tree, file, () => undefined);
      } catch (error) {
        fail(error);
      }

      if (!(result instanceof Promise)) return finish(result);
      /** @type {Promise<unknown>} */
      const promise = result;
      return promise.then(finish, fail);
    };
  }

  return /** @type {Plugin<Settings, Tree, Tree>} */ (attacher);
}

/**
 * A remark plugin that resolves the conditions around JSX, such as `{isOpen && <Faq />}`, when
 * their values are known at compile time. The expression is replaced by the JSX that it
 * selects, or removed. The change is permanent, so the page follows it too.
 *
 * Only expressions in their own block are resolved. Any other expression stays as it is.
 *
 * @param {ResolveExpressionsOptions | null | undefined} [options]
 *   Configuration.
 * @returns {(tree: Node, file: VFile) => undefined}
 *   Transformer.
 */
export function remarkMdxResolveExpressions(options) {
  const getContext = options?.getContext;

  return function (tree, file) {
    const source = String(file);
    const esm = isParent(tree) ? tree.children.filter((node) => node.type === "mdxjsEsm") : [];

    /**
     * @param {Node} node
     * @returns {undefined}
     */
    const walk = (node) => {
      if (!isParent(node)) return;

      for (let index = 0; index < node.children.length; index++) {
        const child = node.children[index];
        const result = child.type === "mdxFlowExpression" ? resolveNode(child) : undefined;

        if (result) {
          node.children.splice(index, 1, ...result);
          index--; // The result may contain other conditions.
        } else {
          walk(child);
        }
      }
    };

    /**
     * @param {Node} node
     * @returns {Node[] | undefined}
     */
    const resolveNode = (node) => {
      const body = statementsOf(node);
      if (body?.length !== 1 || body[0].type !== "ExpressionStatement") return undefined;

      const { expression } = body[0];
      if (
        expression.type !== "LogicalExpression" &&
        expression.type !== "ConditionalExpression"
      ) {
        return undefined;
      }

      const context = getContext?.(node) ?? getContext?.(file) ?? {};
      const declared = declaredValues(esm, context);
      const selected = select(expression, (part) => evaluate(part, context, declared));

      if (selected === undefined) return undefined;
      return selected ? [toNode(selected, node, source, true)] : [];
    };

    walk(tree);
  };
}

/**
 * @param {Node} node
 * @returns {boolean}
 */
function isHeading(node) {
  return (
    node.type === "heading" ||
    (node.type === "element" &&
      "tagName" in node &&
      typeof node.tagName === "string" &&
      /^h[1-6]$/.test(node.tagName))
  );
}

/**
 * @param {unknown} value
 * @returns {value is Node}
 */
function isNode(value) {
  return typeof value === "object" && value !== null && "type" in value;
}

/**
 * @param {Node} node
 * @returns {node is Node & {children: Node[]}}
 */
function isParent(node) {
  return "children" in node && Array.isArray(node.children);
}

/**
 * Replaces the expressions in the selected ancestors with marked text nodes.
 *
 * @param {Node} tree
 * @param {VFile} file
 * @param {GetContext} getContext
 * @param {(node: Node) => boolean} test
 * @param {GetDeclarations | undefined} getDeclarations
 * @returns {Array<Node & {data: Record<string, unknown>}>}
 *   The text nodes that replaced expressions.
 */
function inject(tree, file, getContext, test, getDeclarations) {
  const own = isParent(tree) ? tree.children.filter((node) => node.type === "mdxjsEsm") : [];
  /** @type {Array<Node & {value: string, data: Record<string, unknown>}>} */
  const texts = [];

  /**
   * @param {Node} node
   * @param {boolean} open
   * @returns {undefined}
   */
  const walk = (node, open) => {
    if (!isParent(node)) return;
    const inside = open || test(node);

    // Replace in place, so that references to the children arrays stay valid.
    for (const [index, child] of node.children.entries()) {
      // Only inline expressions: their value is part of the surrounding text. A block
      // expression renders without a paragraph, and rarely renders a plain string.
      if (inside && child.type === "mdxTextExpression") {
        const context = getContext(child) ?? getContext(file) ?? {};
        const declarations = getDeclarations?.(child) ?? getDeclarations?.(file) ?? own;
        const value = valueOf(child, context, declaredValues(declarations, context));
        if (value !== undefined) {
          const text = { type: "text", value, data: { [MARK]: child } };
          node.children[index] = text;
          texts.push(text);
        }
      } else {
        walk(child, inside);
      }
    }
  };

  walk(tree, false);
  return texts;
}

/**
 * Puts every expression back, including in copies of marked nodes that a plugin made.
 *
 * @param {Node} tree
 * @returns {undefined}
 */
function restore(tree) {
  /** @type {Set<Node>} */
  const used = new Set();

  /**
   * @param {Node} node
   * @returns {undefined}
   */
  const walk = (node) => {
    if (!isParent(node)) return;

    for (const [index, child] of node.children.entries()) {
      const original = markOf(child);
      if (original) {
        // A plugin may copy a marked node; each copy gets its own copy of the expression.
        node.children[index] = used.has(original) ? structuredClone(original) : original;
        used.add(original);
      } else {
        walk(child);
      }
    }
  };

  walk(tree);
}

/**
 * @param {Node} node
 * @returns {Node | undefined}
 */
function markOf(node) {
  const data = /** @type {Record<string, unknown> | undefined} */ (node.data);
  const original = data?.[MARK];
  return isNode(original) ? original : undefined;
}

/**
 * Returns the text that the expression renders, or `undefined` when it cannot be derived.
 *
 * @param {Node} node
 * @param {Readonly<Record<string, unknown>>} context
 * @param {ReadonlyMap<string, unknown>} declared
 * @returns {string | undefined}
 */
function valueOf(node, context, declared) {
  const body = statementsOf(node);
  if (body?.length !== 1 || body[0].type !== "ExpressionStatement") return undefined;

  const value = evaluate(body[0].expression, context, declared);

  // React renders strings and numbers; booleans, null and undefined render nothing.
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/**
 * A small evaluator without side effects of its own. Anything it does not support fails.
 *
 * @param {Expression} expression
 * @param {Readonly<Record<string, unknown>>} context
 * @param {ReadonlyMap<string, unknown>} declared
 * @returns {unknown}
 */
function evaluate(expression, context, declared) {
  /**
   * @param {Expression} node
   * @returns {unknown}
   */
  const run = (node) => {
    switch (node.type) {
      case "Identifier": {
        // A declared name wins, also when its value is unknown.
        if (declared.has(node.name)) return declared.get(node.name);
        if (Object.hasOwn(context, node.name)) return context[node.name];
        return node.name === "undefined" ? undefined : FAIL;
      }

      case "Literal":
        return "regex" in node || "bigint" in node ? FAIL : node.value;

      case "TemplateLiteral": {
        let text = "";
        for (const [index, quasi] of node.quasis.entries()) {
          if (quasi.value.cooked == null) return FAIL;
          text += quasi.value.cooked;
          if (index < node.expressions.length) {
            const part = run(/** @type {Expression} */ (node.expressions[index]));
            if (!isPrintable(part)) return FAIL;
            text += String(part);
          }
        }
        return text;
      }

      // A member without a known value holds `FAIL`, so the other members stay available.
      case "ArrayExpression": {
        /** @type {unknown[]} */
        const items = [];
        for (const element of node.elements) {
          // A spread or a hole changes what the other indexes hold.
          if (!element || element.type === "SpreadElement") return FAIL;
          items.push(run(element));
        }
        return items;
      }

      case "ObjectExpression": {
        /** @type {Record<string | number, unknown>} */
        const object = Object.create(null);
        for (const property of node.properties) {
          // A spread or an accessor may change the other members.
          if (property.type === "SpreadElement" || property.kind !== "init") return FAIL;
          const key = keyOf(/** @type {Expression} */ (property.key), property.computed);
          // `__proto__: value` sets the prototype.
          if (!isPrintable(key) || (key === "__proto__" && !property.computed)) return FAIL;
          object[key] = run(/** @type {Expression} */ (property.value));
        }
        return object;
      }

      case "ChainExpression":
        return run(node.expression);

      case "MemberExpression": {
        if (node.object.type === "Super") return FAIL;
        const object = run(node.object);
        if (object === FAIL) return FAIL;
        if (object == null) return node.optional ? undefined : FAIL;
        const key = keyOf(/** @type {Expression} */ (node.property), node.computed);
        if (!isPrintable(key) || typeof object !== "object" || !Object.hasOwn(object, key)) {
          return FAIL;
        }
        return /** @type {Record<string | number, unknown>} */ (object)[key];
      }

      case "UnaryExpression": {
        if (node.operator !== "!") return FAIL;
        const value = run(node.argument);
        return value === FAIL ? FAIL : !value;
      }

      case "BinaryExpression": {
        if (node.left.type === "PrivateIdentifier") return FAIL;
        const left = run(node.left);
        const right = run(node.right);
        if (node.operator !== "+") return compare(node.operator, left, right);
        if (!isPrintable(left) || !isPrintable(right)) return FAIL;
        return typeof left === "number" && typeof right === "number"
          ? left + right
          : String(left) + String(right);
      }

      case "LogicalExpression": {
        const left = run(node.left);
        if (left === FAIL) return FAIL;
        if (node.operator === "??") return left ?? run(node.right);
        if (node.operator === "||") return left || run(node.right);
        return left && run(node.right);
      }

      case "ConditionalExpression": {
        const condition = run(node.test);
        if (condition === FAIL) return FAIL;
        return condition ? run(node.consequent) : run(node.alternate);
      }

      case "CallExpression": {
        const callee = node.callee;
        if (
          node.arguments.length > 0 ||
          callee.type !== "MemberExpression" ||
          callee.computed ||
          callee.object.type === "Super" ||
          callee.property.type !== "Identifier" ||
          !STRING_METHODS.has(callee.property.name)
        ) {
          return FAIL;
        }
        const object = run(callee.object);
        if (typeof object !== "string") return FAIL;
        const method = /** @type {"trim"} */ (callee.property.name);
        return object[method]();
      }

      default:
        return FAIL;
    }
  };

  /**
   * @param {Expression} node
   * @param {boolean} computed
   * @returns {unknown}
   */
  const keyOf = (node, computed) =>
    !computed && node.type === "Identifier" ? node.name : run(node);

  try {
    return run(expression);
  } catch {
    // A getter or a proxy in the context may throw.
    return FAIL;
  }
}

/**
 * Compares two values, only when both are primitive: an object that the document declares is a
 * copy here, so its identity says nothing about the page.
 *
 * @param {string} operator
 * @param {unknown} left
 * @param {unknown} right
 * @returns {unknown}
 */
function compare(operator, left, right) {
  if (!isComparable(left) || !isComparable(right)) return FAIL;
  if (operator === "===") return left === right;
  if (operator === "!==") return left !== right;

  // JavaScript converts mixed types in its own way, which is rarely what the author means.
  if (!isPrintable(left) || !isPrintable(right) || typeof left !== typeof right) return FAIL;
  if (operator === "<") return left < right;
  if (operator === "<=") return left <= right;
  if (operator === ">") return left > right;
  if (operator === ">=") return left >= right;
  return FAIL;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isComparable(value) {
  return value == null || typeof value === "boolean" || isPrintable(value);
}

/**
 * @param {unknown} value
 * @returns {value is string | number}
 */
function isPrintable(value) {
  return typeof value === "string" || typeof value === "number";
}

/**
 * Returns the names that a document declares itself, which shadow the context. The value is
 * `FAIL` unless it can be derived, which is possible only for `const`.
 *
 * @param {readonly Node[]} nodes
 * @param {Readonly<Record<string, unknown>>} context
 * @returns {Map<string, unknown>}
 */
function declaredValues(nodes, context) {
  /** @type {Map<string, unknown>} */
  const values = new Map();
  /** @type {Array<[name: string, init: Expression]>} */
  const constants = [];

  /**
   * @param {Pattern | null | undefined} pattern
   * @returns {undefined}
   */
  const add = (pattern) => {
    if (!pattern) return;
    if (pattern.type === "Identifier") values.set(pattern.name, FAIL);
    else if (pattern.type === "ObjectPattern") {
      for (const property of pattern.properties) {
        add(property.type === "RestElement" ? property.argument : property.value);
      }
    } else if (pattern.type === "ArrayPattern") {
      for (const element of pattern.elements) add(element);
    } else if (pattern.type === "RestElement") add(pattern.argument);
    else if (pattern.type === "AssignmentPattern") add(pattern.left);
  };

  for (const node of nodes) {
    for (const statement of statementsOf(node) ?? []) {
      if (statement.type === "ImportDeclaration") {
        for (const specifier of statement.specifiers) values.set(specifier.local.name, FAIL);
        continue;
      }

      const declaration =
        statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
      if (declaration?.type === "VariableDeclaration") {
        for (const { id, init } of declaration.declarations) {
          add(id);
          if (declaration.kind === "const" && id.type === "Identifier" && init) {
            constants.push([id.name, init]);
          }
        }
      } else if (
        (declaration?.type === "FunctionDeclaration" ||
          declaration?.type === "ClassDeclaration") &&
        declaration.id
      ) {
        values.set(declaration.id.name, FAIL);
      }
    }
  }

  // Every name is known by now, so a constant that uses a later one fails, as at run time.
  for (const [name, init] of constants) values.set(name, evaluate(init, context, values));

  return values;
}

/**
 * Returns the statements that the MDX parser attached to an expression or ESM node.
 *
 * @param {Node} node
 * @returns {Program["body"] | undefined}
 */
function statementsOf(node) {
  const data = /** @type {{estree?: Program | null | undefined} | undefined} */ (node.data);
  return data?.estree?.body;
}

/**
 * Returns the JSX that an expression renders, `null` when it renders nothing, or `undefined`
 * when that is not known, or when it renders something else.
 *
 * @param {Expression} expression
 * @param {(expression: Expression) => unknown} valueOf
 * @returns {JSXElement | JSXFragment | null | undefined}
 */
function select(expression, valueOf) {
  if (expression.type === "JSXElement" || expression.type === "JSXFragment") return expression;

  if (expression.type === "ConditionalExpression") {
    const condition = valueOf(expression.test);
    if (condition === FAIL) return undefined;
    return select(condition ? expression.consequent : expression.alternate, valueOf);
  }

  if (expression.type === "LogicalExpression") {
    const left = valueOf(expression.left);
    if (left === FAIL) return undefined;
    const { operator } = expression;
    const useRight = operator === "&&" ? left : operator === "||" ? !left : left == null;
    return useRight ? select(expression.right, valueOf) : renderless(left);
  }

  return renderless(valueOf(expression));
}

/**
 * React renders nothing for these values. It renders the others, also `0`.
 *
 * @param {unknown} value
 * @returns {null | undefined}
 */
function renderless(value) {
  return value == null || typeof value === "boolean" || value === "" ? null : undefined;
}

/**
 * Turns JSX inside an expression into the node that the MDX parser creates for JSX outside of
 * one. The text in it stays text: markdown has no meaning inside an expression.
 *
 * @param {JSXElement | JSXFragment} jsx
 * @param {Node} origin
 *   The expression node, whose position the new nodes get.
 * @param {string} source
 * @param {boolean} flow
 *   Whether the element is in its own block, not next to text.
 * @returns {Node}
 */
function toNode(jsx, origin, source, flow) {
  /** @type {Array<string | JSXElement | JSXFragment | Expression>} */
  const parts = [];
  for (const child of jsx.children) {
    if (child.type === "JSXText") {
      const text = cleanText(child.value);
      if (text) parts.push(text);
    } else if (child.type === "JSXElement" || child.type === "JSXFragment") {
      parts.push(child);
    } else if (child.expression.type !== "JSXEmptyExpression") {
      parts.push(child.expression);
    }
  }

  const inner = flow && !parts.some((part) => typeof part === "string");
  const children = parts.map((part) => {
    if (typeof part === "string") return { type: "text", value: part };
    if (part.type === "JSXElement" || part.type === "JSXFragment") {
      return toNode(part, origin, source, inner);
    }
    return {
      type: inner ? "mdxFlowExpression" : "mdxTextExpression",
      ...toCode(part, source),
      position: origin.position,
    };
  });

  const opening = jsx.type === "JSXElement" ? jsx.openingElement : undefined;
  const node = {
    type: flow ? "mdxJsxFlowElement" : "mdxJsxTextElement",
    name: opening ? nameOf(opening.name) : null,
    attributes: (opening?.attributes ?? []).map((attribute) => toAttribute(attribute, source)),
    children,
    position: origin.position,
    // As MDX marks the JSX that an author writes: `components` do not replace its HTML tags.
    data: { _mdxExplicitJsx: true },
  };
  return node;
}

/**
 * @param {JSXAttribute | JSXSpreadAttribute} attribute
 * @param {string} source
 * @returns {object}
 */
function toAttribute(attribute, source) {
  if (attribute.type === "JSXSpreadAttribute") {
    /** @type {Expression} */
    const object = {
      type: "ObjectExpression",
      properties: [{ type: "SpreadElement", argument: attribute.argument }],
    };
    return {
      type: "mdxJsxExpressionAttribute",
      value: `...${codeOf(attribute.argument, source)}`,
      data: { estree: programOf(object) },
    };
  }

  const { value } = attribute;
  const name = nameOf(attribute.name);
  if (!value) return { type: "mdxJsxAttribute", name, value: null };
  if (value.type === "Literal") {
    return { type: "mdxJsxAttribute", name, value: String(value.value) };
  }

  // JSX without braces, as in `icon=<Star />`, is an expression too.
  const expression = /** @type {Expression} */ (
    value.type === "JSXExpressionContainer" ? value.expression : value
  );
  return {
    type: "mdxJsxAttribute",
    name,
    value: { type: "mdxJsxAttributeValueExpression", ...toCode(expression, source) },
  };
}

/**
 * @param {JSXElement["openingElement"]["name"] | JSXAttribute["name"]} name
 * @returns {string}
 */
function nameOf(name) {
  if (name.type === "JSXIdentifier") return name.name;
  if (name.type === "JSXNamespacedName") return `${name.namespace.name}:${name.name.name}`;
  return `${nameOf(name.object)}.${name.property.name}`;
}

/**
 * @param {Expression} expression
 * @param {string} source
 * @returns {{value: string, data: {estree: Program}}}
 */
function toCode(expression, source) {
  return { value: codeOf(expression, source), data: { estree: programOf(expression) } };
}

/**
 * @param {Expression} expression
 * @param {string} source
 * @returns {string}
 */
function codeOf(expression, source) {
  // The parser adds the offsets, which the ESTree types do not have.
  const { start, end } = /** @type {{start: number, end: number}} */ (
    /** @type {unknown} */ (expression)
  );
  return source.slice(start, end);
}

/**
 * @param {Expression} expression
 * @returns {Program}
 */
function programOf(expression) {
  return {
    type: "Program",
    body: [{ type: "ExpressionStatement", expression }],
    sourceType: "module",
    comments: [],
  };
}

/**
 * Removes the line breaks and the indentation from JSX text, as JSX compilers do.
 *
 * @param {string} value
 * @returns {string}
 */
function cleanText(value) {
  const lines = value.split(/\r\n|\n|\r/);
  return lines
    .map((line, index) => {
      let text = line.replace(/\t/g, " ");
      if (index > 0) text = text.replace(/^ +/, "");
      if (index < lines.length - 1) text = text.replace(/ +$/, "");
      return text;
    })
    .filter(Boolean)
    .join(" ");
}
