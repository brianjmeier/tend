import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("routine states read as plain text", () => {
  const view = drawnFrom(
    'root = Stack("row", [Badge("Going", "good"), Badge("Ended", "plain")])',
  );
  for (const words of ["Going", "Ended"]) {
    const state = view.getByText(words);
    expect(state.classList.contains("text-muted")).toBe(true);
    expect(state.className).not.toContain("bg-");
  }
});

test("a Badge in the waits tone carries the waits dot beside plain words with no wash, and a warn Badge keeps its own", () => {
  const view = drawnFrom(
    'root = Stack("row", [Badge("Waiting on you", "waits"), Badge("Disk nearly full", "warn")])',
  );
  const waits = view.getByText("Waiting on you").className;
  const warn = view.getByText("Disk nearly full").className;
  expect([
    waits.includes("before:bg-waits"),
    waits.includes("text-ink") && !waits.includes("wash"),
    warn.includes("amber"),
    warn.includes("waits"),
  ]).toEqual([true, true, true, false]);
});
