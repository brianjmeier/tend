import { describe, expect, test } from "bun:test";

import { fixture } from "../../../../packages/view/src/fake";
import { gardensOf } from "./gardens";

describe("the gardens the settings page has a section for", () => {
  test("are every Tendy under Home, depth first, and never a helper", () => {
    expect(gardensOf(fixture()).map((garden) => garden.name)).toEqual([
      "Moss",
      "Linden",
      "Rowan",
      "Maple",
      "Willow",
      "Thistle",
      "Fern",
      "Poppy",
    ]);
  });

  test("each names the machine it is on as the strip does: the machine you sit at, or a linked machine by its bare name", () => {
    expect(
      new Map(
        gardensOf(fixture()).map((garden) => [garden.name, garden.machine]),
      ),
    ).toEqual(
      new Map([
        ["Moss", "the machine you sit at"],
        ["Linden", "the machine you sit at"],
        ["Rowan", "the machine you sit at"],
        ["Maple", "the machine you sit at"],
        ["Willow", "the machine you sit at"],
        ["Thistle", "the machine you sit at"],
        ["Fern", "the machine you sit at"],
        ["Poppy", "devbox"],
      ]),
    );
  });
});
