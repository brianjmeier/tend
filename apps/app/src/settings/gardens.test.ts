import { describe, expect, test } from "bun:test";

import { fixture } from "../../../../packages/view/src/fake";
import { aroundIn, gardensOf } from "./gardens";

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

  test("walks only listed branches even when a child precedes its parent", () => {
    const data = fixture();
    const named = (name: string) =>
      data.tendies.find((one) => one.name === name)!;
    const home = named("Juniper");
    const moss = named("Moss");
    const rowan = named("Rowan");
    const maple = named("Maple");
    const fern = named("Fern");
    const tendies = [maple, rowan, home, moss, fern];
    const gardens = gardensOf({ ...data, tendies });
    expect(gardens.map((one) => one.id)).toEqual([
      moss.id,
      rowan.id,
      maple.id,
      fern.id,
    ]);
    expect(aroundIn(gardens, maple.id)).toEqual([
      maple.id,
      rowan.id,
      moss.id,
      home.id,
    ]);
    expect(gardensOf({ ...data, tendies: [moss, rowan] })).toEqual([]);
    expect(
      gardensOf({
        ...data,
        tendies: [
          home,
          { ...moss, kept: { kind: "settings" } },
          rowan,
          maple,
          named("Poppy"),
        ],
      }),
    ).toEqual([]);
  });

  test("does not rescan the roster for each garden", () => {
    const data = fixture();
    let reads = 0;
    const tendies = data.tendies.map((one) => ({
      ...one,
      get parent() {
        reads++;
        return one.parent;
      },
    }));
    expect(gardensOf({ ...data, tendies })).toEqual(gardensOf(data));
    expect(reads).toBeLessThanOrEqual(3 * tendies.length);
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
