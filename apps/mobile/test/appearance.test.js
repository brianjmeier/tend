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

test.each(["light", "dark"])("the launcher uses the current Tend %s palette without accent controls", async appearance => {
  const [page, design] = await Promise.all([
    readFile(new URL("../bootstrap/index.html", import.meta.url), "utf8"),
    readFile(new URL("../../../packages/kit/src/design-system.css", import.meta.url), "utf8"),
  ]);
  const launcher = blockAfter(page, appearance === "light" ? ":root {" : ':root[data-appearance="dark"] {');
  const shared = blockAfter(design, appearance === "light" ? "@theme {" : ':root[data-appearance="dark"] {');
  for (const name of ["paper", "surface", "ink", "muted"]) {
    expect(token(launcher, name)).toBe(token(shared, `color-${name}`));
  }
  expect(token(launcher, "line")).toBe(token(shared, "color-line-strong"));
  expect(page).not.toContain("var(--accent");
});

test("launcher fonts are the renderer's exact bundled faces", async () => {
  for (const face of ["caveat", "geist"]) {
    const [launcher, renderer] = await Promise.all([
      readFile(new URL(`../bootstrap/fonts/${face}-latin.woff2`, import.meta.url)),
      readFile(new URL(`../../../packages/renderer/public/fonts/${face}-latin.woff2`, import.meta.url)),
    ]);
    expect(launcher.equals(renderer)).toBe(true);
  }
});
