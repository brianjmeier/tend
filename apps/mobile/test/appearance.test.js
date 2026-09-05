import { readFile } from "node:fs/promises";

import { expect, test } from "bun:test";

const blockAfter = (text, marker) => {
  const start = text.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  return text.slice(start + marker.length).split("\n}", 1)[0];
};

const token = (block, name) => {
  const value = block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
  expect(value).toBeDefined();
  return value;
};

test("the shared Android and iOS launcher uses the current Tend dark palette", async () => {
  const [page, design] = await Promise.all([
    readFile(new URL("../bootstrap/index.html", import.meta.url), "utf8"),
    readFile(new URL("../../../packages/kit/src/design-system.css", import.meta.url), "utf8"),
  ]);
  const launcher = blockAfter(page, ":root {");
  const dark = blockAfter(design, ':root[data-appearance="dark"] {');

  expect(token(launcher, "paper")).toBe(token(dark, "color-paper"));
  expect(token(launcher, "surface")).toBe(token(dark, "color-surface"));
  expect(token(launcher, "ink")).toBe(token(dark, "color-ink"));
  expect(token(launcher, "muted")).toBe(token(dark, "color-muted"));
  expect(token(launcher, "accent")).toBe(token(dark, "color-accent"));
  expect(token(launcher, "accent-hover")).toBe(token(dark, "color-accent-text"));
  expect(token(launcher, "danger")).toBe(token(dark, "color-red"));
});
