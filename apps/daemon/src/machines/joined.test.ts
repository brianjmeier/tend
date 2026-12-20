import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import { joined } from "./joined";

const at = (id: string, parent: string | null) => ({
  id: TendyId.spelled(id),
  parent: parent === null ? null : TendyId.spelled(parent),
});

const HOME = TendyId.spelled("t-home");

describe("the roster a daemon joins from its own Tendies and each peer's: a Tendy is on it when its chain of parents reaches the root", () => {
  test("a far Tendy stands under its parent wherever that parent runs, in the far machine's order, after this daemon's own", () => {
    const here = [at("t-home", null), at("t-near", "t-home")];
    const far = [
      at("t-grand", "t-far"),
      at("t-far", "t-near"),
      at("t-under-home", "t-home"),
    ];
    expect(joined(HOME, here, far).map((one) => String(one.id))).toEqual([
      "t-home",
      "t-near",
      "t-grand",
      "t-far",
      "t-under-home",
    ]);
  });

  test("a far machine's own parentless Tendy is left out, and so is every far Tendy whose parent no one holds", () => {
    const here = [at("t-home", null)];
    const far = [
      at("t-far-home", null),
      at("t-under-far-home", "t-far-home"),
      at("t-orphan", "t-ended"),
      at("t-kept", "t-home"),
    ];
    expect(joined(HOME, here, far).map((one) => String(one.id))).toEqual([
      "t-home",
      "t-kept",
    ]);
  });

  test("a far line for a Tendy this daemon holds itself is its own", () => {
    const here = [at("t-home", null), at("t-near", "t-home")];
    expect(
      joined(HOME, here, [
        { ...at("t-near", "t-home") },
        at("t-far", "t-near"),
      ]),
    ).toEqual([...here, at("t-far", "t-near")]);
  });

  test("on a daemon that hosts no root, its own Tendies stand under the root the peer lists, its own first", () => {
    const here = [at("t-mine", "t-home"), at("t-under-mine", "t-mine")];
    const far = [at("t-home", null), at("t-near", "t-home")];
    expect(joined(HOME, here, far).map((one) => String(one.id))).toEqual([
      "t-mine",
      "t-under-mine",
      "t-home",
      "t-near",
    ]);
  });

  test("a daemon's own Tendy whose chain does not reach the root is left out, and so is everything under it", () => {
    const here = [
      at("t-mine", "t-home"),
      at("t-lost", "t-gone"),
      at("t-under-lost", "t-lost"),
    ];
    const far = [at("t-home", null)];
    expect(joined(HOME, here, far).map((one) => String(one.id))).toEqual([
      "t-mine",
      "t-home",
    ]);
  });

  test("with no root known, nothing is joined", () => {
    expect(
      joined(null, [at("t-mine", "t-home")], [at("t-near", "t-home")]),
    ).toEqual([]);
  });

  test("a Tendy named as the root is joined only when it is listed: a root no one lists holds nothing up", () => {
    expect(joined(HOME, [at("t-mine", "t-home")], [])).toEqual([]);
  });
});
