import { describe, expect, test } from "bun:test";

import {
  cutStanding,
  NAME_AT_MOST,
  nameRefusal,
  STANDING_AT_MOST,
  tidiedName,
} from "./tendies";

describe("the rules a Tendy's name keeps, wherever it comes from", () => {
  test("a name is tidied: its ends trimmed and every run of blanks one space", () => {
    expect(tidiedName("  checkout \n  speed\t")).toBe("checkout speed");
  });

  test("an empty name, one longer than the limit and one another Tendy holds are refused in words; any other passes", () => {
    expect([
      nameRefusal("", "willow", null),
      nameRefusal("a".repeat(NAME_AT_MOST + 1), "willow", null),
      nameRefusal("shelf", "willow", { name: "shelf", ended: false }),
      nameRefusal("shelf", "willow", { name: "shelf", ended: true }),
      nameRefusal("a".repeat(NAME_AT_MOST), "willow", null),
    ]).toEqual([
      "A name cannot be empty: type the name willow should go by.",
      `A name is at most ${NAME_AT_MOST} characters, and this one has ${NAME_AT_MOST + 1}: type a shorter one.`,
      "shelf is taken by shelf: type a name no other Tendy here goes by.",
      "shelf is taken by shelf, which has ended: type a name no other Tendy here goes by.",
      null,
    ]);
  });

  test("a name keeps no control or direction characters", () => {
    expect([
      tidiedName("Moss\u202efield\u0000"),
      tidiedName("Moss\u200bfield "),
      tidiedName(" Frost\ttable "),
    ]).toEqual(["Mossfield", "Mossfield", "Frost table"]);
  });

  test("Tend, Safety, Settings and Home, in any case, are refused as names: they are Tend's own words; a name holding one among others passes", () => {
    expect([
      nameRefusal("Tend", "willow", null),
      nameRefusal("safety", "willow", null),
      nameRefusal("Settings", "willow", null),
      nameRefusal("HOME", "willow", null),
      nameRefusal("Home shelf", "willow", null),
    ]).toEqual([
      "Tend is a word Tend keeps for its own, not a name: type the name willow should go by.",
      "safety is a word Tend keeps for its own, not a name: type the name willow should go by.",
      "Settings is a word Tend keeps for its own, not a name: type the name willow should go by.",
      "HOME is a word Tend keeps for its own, not a name: type the name willow should go by.",
      null,
    ]);
  });

  test("Tendy, in any case, is refused as a name: it is the word for what every Tendy is", () => {
    expect([
      nameRefusal("Tendy", "willow", null),
      nameRefusal("tENDY", "willow", null),
      nameRefusal("Tendy Rose", "willow", null),
    ]).toEqual([
      "Tendy is the word for what every Tendy is, not a name: type the name willow should go by.",
      "tENDY is the word for what every Tendy is, not a name: type the name willow should go by.",
      null,
    ]);
  });
});

test("a line cut for a list keeps to its length and never splits a joined emoji, a flag or an accent", () => {
  const cutBefore = (letter: string) =>
    cutStanding(`${"a".repeat(STANDING_AT_MOST - 2)}${letter}${"b".repeat(9)}`);
  const whole = "a".repeat(STANDING_AT_MOST);
  expect([
    cutStanding(whole),
    [...cutStanding(`${whole}a`)].length,
    ...["👩‍🌾", "🇳🇱", "e\u0301"].map(cutBefore),
  ]).toEqual([
    whole,
    STANDING_AT_MOST,
    ...Array.from({ length: 3 }, () => `${"a".repeat(STANDING_AT_MOST - 2)}…`),
  ]);
});
