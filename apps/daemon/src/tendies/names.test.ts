import { describe, expect, test } from "bun:test";

import { nameKey } from "../../../../packages/tend/src/ports";
import { nameOf, PLANT_NAMES } from "./names";

const takenIn = (held: Iterable<string>) => {
  const keys = new Set([...held].map(nameKey));
  return (name: string): boolean => keys.has(nameKey(name));
};

const NONE = takenIn([]);

describe("the names a Tendy can be given", () => {
  test("are trees, flowers and herbs: the design's names are among them, and no vegetable, fruit, grain, nut or spice is", () => {
    const design = [
      "Juniper",
      "Moss",
      "Fern",
      "Linden",
      "Rowan",
      "Maple",
      "Willow",
      "Thistle",
      "Poppy",
      "Iris",
      "Hazel",
      "Yarrow",
      "Tansy",
      "Sage",
      "Cedar",
      "Alder",
      "Sorrel",
      "Clover",
    ];
    const food = [
      "Broccoli",
      "Rutabaga",
      "Garlic",
      "Zucchini",
      "Cabbage",
      "Mango",
      "Barley",
      "Pistachio",
      "Paprika",
      "Hazelnut",
    ];
    expect([
      design.filter((name) => !PLANT_NAMES.includes(name)),
      food.filter((name) => PLANT_NAMES.includes(name)),
    ]).toEqual([[], []]);
  });
});

describe("nameOf", () => {
  test("a Tendy id is always called by the same one plant word, written as a name", () => {
    expect(nameOf("t-9d17c32c-a5ff", PLANT_NAMES, NONE)).toBe(
      nameOf("t-9d17c32c-a5ff", PLANT_NAMES, NONE),
    );
    expect(nameOf("t-9d17c32c-a5ff", PLANT_NAMES, NONE)).toMatch(
      /^[A-Z][a-z]+$/,
    );
    expect(PLANT_NAMES.map((name) => name.toLowerCase())).toContain(
      nameOf("t-9d17c32c-a5ff", PLANT_NAMES, NONE).toLowerCase(),
    );
  });

  test("a word already taken passes to the next free one", () => {
    const own = nameOf("t-a", PLANT_NAMES, NONE);
    const next = nameOf("t-a", PLANT_NAMES, takenIn([own]));
    expect(next).not.toBe(own);
    expect(next).toBe(
      PLANT_NAMES[(PLANT_NAMES.indexOf(own) + 1) % PLANT_NAMES.length]!,
    );
  });

  test("a word held in another case is taken too", () => {
    const own = nameOf("t-a", PLANT_NAMES, NONE);
    expect(nameOf("t-a", PLANT_NAMES, takenIn([own.toLowerCase()]))).not.toBe(
      own,
    );
  });

  test("a two-word name held with a hyphen is taken too", () => {
    const words = ["Moss", "Tayberry", "Clover"];
    const singles = takenIn(words);
    const pair = nameOf("t-a", words, singles);
    expect(
      nameOf(
        "t-a",
        words,
        takenIn([...words, pair.replace(" ", "-").toLowerCase()]),
      ),
    ).not.toBe(pair);
  });

  test("different ids start on different words, so names do not open alike", () => {
    const names = Array.from({ length: 40 }, (_, index) =>
      nameOf(
        `t-${index.toString(16).padStart(8, "0")}-0000`,
        PLANT_NAMES,
        NONE,
      ),
    );
    expect(new Set(names).size).toBeGreaterThan(30);
  });

  test("once every single word is taken, a Tendy is called by two different plant words, and no name is given twice", () => {
    const held: string[] = [];
    const mint = () => {
      const name = nameOf("t-a", PLANT_NAMES, takenIn(held));
      held.push(name);
      return name;
    };
    const singles: string[] = [];
    let name = mint();
    while (!name.includes(" ")) {
      singles.push(name);
      name = mint();
    }
    const second = mint();

    expect(singles.length).toBe(PLANT_NAMES.length);
    expect(new Set(singles).size).toBe(singles.length);
    expect(
      [name, second].every((pair) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(pair)),
    ).toBe(true);
    expect(name.split(" ")[0]).not.toBe(name.split(" ")[1]);
    expect(second).not.toBe(name);
    expect(singles).toContain(name.split(" ")[0]!);
  });

  test("once every pair is taken too, a pair is followed by a number, and still no name is given twice", () => {
    const words = ["Moss", "Tayberry", "Clover"];
    const held: string[] = [];
    const minted = Array.from({ length: 3 + 6 + 6 + 1 }, () => {
      const name = nameOf("t-a", words, takenIn(held));
      held.push(name);
      return name;
    });

    expect(new Set(minted.map(nameKey)).size).toBe(minted.length);
    expect(minted.slice(0, 3).sort()).toEqual([...words].sort());
    expect(
      minted
        .slice(3, 9)
        .every((name) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(name)),
    ).toBe(true);
    expect(
      minted
        .slice(9, 15)
        .every((name) => /^[A-Z][a-z]+ [A-Z][a-z]+ 2$/.test(name)),
    ).toBe(true);
    expect(minted.at(-1)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ 3$/);
  });
});
