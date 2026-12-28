import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("unified-mdx-expression-values", async function (t) {
  await t.test("should expose the public API", async function () {
    assert.deepEqual(Object.keys(await import("../src/index.js")).sort(), [
      "remarkMdxResolveExpressions",
      "withExpressionValues",
    ]);
  });

  await t.test("should have no runtime imports", function () {
    const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
    assert.doesNotMatch(source, /^import\s/m);
    assert.doesNotMatch(source, /\b(?:import|require)\s*\(/);
  });
});
