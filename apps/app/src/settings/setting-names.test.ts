import { expect, test } from "bun:test";

import { NAME_MOST, nameOf, shortened } from "./setting-names";

test("a label short enough to be a name stays as its toolkit wrote it, a full stop inside it too", () => {
  for (const label of [
    "Mode",
    "Shade. Grey unless it is named",
    "x".repeat(NAME_MOST),
  ])
    expect(shortened(label)).toBe(label);
});

test("a label that is a paragraph is named by its first sentence", () => {
  expect(
    shortened(
      "Beds the watering leaves out. Write each bed's own name, exactly as the plan shows it. A comma ends a name.",
    ),
  ).toBe("Beds the watering leaves out");
  expect(
    shortened(
      "May the watering start before dawn? It is louder than the birds, and the beds nearest the house hear it first.",
    ),
  ).toBe("May the watering start before dawn?");
});

test("one long sentence is named by its first whole words, and shows that more follows", () => {
  const name = shortened(
    "When the watering finds a bed that is still wet, its message lists every bed it left out, each with the hour it was last watered",
  );
  expect(name).toBe(
    "When the watering finds a bed that is still wet, its message lists every bed it…",
  );
  expect(name.length).toBeLessThanOrEqual(NAME_MOST);
});

test("a label without a space to end at is still cut to a name", () => {
  expect(shortened("w".repeat(300)).length).toBe(NAME_MOST);
});

test("the Backyard role keeps the daemon's name in both its control and confirmation", () => {
  const label = "The Backyard's role";
  expect(nameOf({ id: "snooze.role", label })).toBe(label);
});

test("abbreviations inside a long label do not end its name", () => {
  for (const name of [
    "Compare local vs. Remote models",
    "Use examples, e.g. Python and Ruby",
    "Ask Dr. Green before watering",
  ])
    expect(
      shortened(
        `${name}. This explanation is deliberately long enough to need a shorter name in Settings.`,
      ),
    ).toBe(name);
});

test("shortening keeps emoji and combining marks whole", () => {
  for (const letter of ["🌱", "👩🏽‍🌾", "e\u0301"]) {
    const name = shortened(letter.repeat(100));
    expect(name.endsWith("…")).toBe(true);
    expect(name.length).toBeLessThanOrEqual(NAME_MOST);
    expect(name.slice(0, -1).split(letter).join("")).toBe("");
  }
});
