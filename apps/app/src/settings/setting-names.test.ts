import { expect, test } from "bun:test";

import { NAME_MOST, shortened } from "./setting-names";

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
