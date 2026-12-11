import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir = src): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

function moduleName(file: string) {
  return relative(src, file).split(sep).join("/").replace(/\.tsx?$/, "");
}

function imports(file: string) {
  const text = readFileSync(file, "utf8");
  const statement = /^\s*(?:import\s+(?:[^"';]*?\sfrom\s+)?|export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\s+)["']([^"']+)["']/gm;
  return [...text.matchAll(statement)].map(([, specifier]) =>
    specifier.startsWith(".") ? moduleName(resolve(dirname(file), specifier)) : specifier);
}

const importersOf = (target: string) => sourceFiles().filter(file => imports(file).includes(target)).map(moduleName);

test("search and graph logic stays free of React and the page, so node --test can run it", () => {
  const pure = ["editor/highlight", "editor/search", "editor/graphSearch", "editor/syntaxGuide", "editor/practiceSheets", "graph/labels", "graph/toFlow", "graph/contract"];
  for (const name of pure) {
    const outside = imports(join(src, name + ".ts")).filter(target => !pure.includes(target));
    assert.deepEqual(outside, [], `${name} may import only ${pure.join(", ")}`);
  }
});

test("the page mounts search in one place, and the graph depends on no search panel code", () => {
  assert.deepEqual(importersOf("editor/syntaxGuideController"), ["main"]);
  assert.deepEqual(importersOf("editor/SyntaxGuidePanel"), ["editor/syntaxGuideController"]);
  assert.deepEqual(importersOf("editor/searchController"), ["main"]);
  assert.deepEqual(importersOf("editor/SearchSidebar"), ["editor/searchController"]);
  assert.deepEqual(importersOf("editor/searchHighlight"), ["editor/searchController"]);
});

test("search.css states each selector once", () => {
  const css = readFileSync(join(src, "editor/search.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const seen = new Set<string>();
  const repeated: string[] = [];
  const record = (name: string) => { if (seen.has(name)) repeated.push(name); else seen.add(name); };
  const tidy = (text: string) => text.trim().replace(/\s+/g, " ");
  function rules(block: string, context: string) {
    for (let at = 0; at < block.length;) {
      const open = block.indexOf("{", at);
      if (open < 0) break;
      let depth = 1, close = open + 1;
      for (; depth > 0 && close < block.length; close++) depth += block[close] === "{" ? 1 : block[close] === "}" ? -1 : 0;
      assert.equal(depth, 0, "search.css has a brace that never closes");
      const prelude = tidy(block.slice(at, open));
      record(context + prelude);
      if (prelude.startsWith("@")) rules(block.slice(open + 1, close - 1), prelude + " ");
      at = close;
    }
  }
  rules(css, "");
  assert.ok(seen.size > 100, "the stylesheet was read");
  assert.deepEqual(repeated, []);
});
