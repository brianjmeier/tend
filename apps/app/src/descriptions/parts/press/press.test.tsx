import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import type { Pressed } from "../../description";
import {
  drawnFrom,
  drawnPressing,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Press shows its glyph beside its word, and one with no word is not drawn", () => {
  const view = drawnFrom(
    'root = Stack("row", [Press("Open", "plus", @Do("open")), Press("", "x", @Do("close"))])',
  );
  const open = view.getByRole("button", { name: "Open" });
  expect(open.querySelector("svg")).not.toBeNull();
  expect(view.getAllByRole("button")).toHaveLength(1);
  expect(
    problemsOf(view).some((problem) => problem.startsWith("In root, Press")),
  ).toBe(true);
});

test("pressing a Press hands the page what the description named", () => {
  const pressed: string[] = [];
  const view = drawnPressing(
    'root = Stack("row", [Press("Settings", "settings", @Do("settings")), Press("Health", "health", @Do("health"))])',
    ({ what }) => pressed.push(what),
  );
  fireEvent.click(view.getByRole("button", { name: "Health" }));
  fireEvent.click(view.getByRole("button", { name: "Settings" }));
  expect(pressed).toEqual(["health", "settings"]);
});

test('a description with a Press that does anything but @Do("word") is not drawn at all, and says which', () => {
  for (const does of [
    '@OpenUrl("https://example.com")',
    '@ToAssistant("hello")',
    'Action([@Do("open")])',
    '@Do("")',
  ]) {
    const view = drawnFrom(
      `root = Stack("row", [Press("Other", "x", ${does}), Press("Open", "plus", @Do("open"))])`,
    );
    expect(view.queryAllByRole("button")).toEqual([]);
    expect(
      problemsOf(view).filter((problem) =>
        problem.startsWith("In root, Press"),
      ),
    ).toHaveLength(1);
    cleanup();
  }
});

test("pressing a Press hands the page the word the person saw and the whole sentence its Tendy is told", () => {
  const heard: Pressed[] = [];
  const view = drawnPressing(
    'root = Stack("row", [Press("Ship it", "play", @Do("Ship the kitchen to the staging machine now."))])',
    (pressed) => heard.push(pressed),
  );
  fireEvent.click(
    view.getByRole("button", {
      name: "Ship it",
      description: "Ship the kitchen to the staging machine now.",
    }),
  );
  expect(heard).toEqual([
    {
      word: "Ship it",
      what: "Ship the kitchen to the staging machine now.",
      done: { kind: "pressed" },
    },
  ]);
});
