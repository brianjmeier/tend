import { expect } from "bun:test";

import {
  decodeWith,
  json,
  list,
  struct,
  text,
  type Json,
  type Region,
} from "../../../packages/protocol/src/index";
import { homeOf } from "../../../packages/view/src/index";
import type { Scenario } from "../scenario";
import { PERSON, eventually } from "../steps";

const HOUR_MS = 3_600_000;

const STOCKED = "pantry.stocked";

const pantryRegion: Region = {
  id: "pantry",
  title: "Pantry",
  component: "bound-list",
  source: { name: STOCKED, params: {} },
};

const stocked = struct<{
  readonly from: string;
  readonly groups: readonly Json[];
  readonly items: readonly Json[];
}>({ from: text, groups: list(json), items: list(json) });

const jars = (value: Json | undefined): number => {
  const read = decodeWith(stocked, value ?? null);
  return read.kind === "decoded" ? read.value.items.length : 0;
};

export const homeToolkitOnASchedule: Scenario = {
  name: "home-toolkit-on-a-schedule",
  proves:
    "A toolkit the Gardener picks (the pantry) runs its listener on its schedule as Home's Tendy and feeds a region of Home's board by name, with no Tendy started and no agent turn taken.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/listeners",
    "gardens/gardens",
    "gardens/boards",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "on",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const board = { kind: "home" } as const;
    const proposed = await home.call(
      "boards.propose",
      { board, edit: { kind: "add", region: pantryRegion } },
      PERSON,
    );
    expect(proposed.kind).toBe("proposed");
    expect(await home.call("boards.lock", { board }, PERSON)).toEqual({
      kind: "changed",
    });
    const before = await home.call("tendies.list", {}, PERSON);

    daemons.clock().advance(HOUR_MS);
    const stockedOf = async () =>
      (await home.call("tools.published", {}, PERSON)).find(
        (one) => one.name === STOCKED,
      )?.value;
    expect(
      jars(await eventually(daemons, stockedOf, (value) => jars(value) === 1)),
    ).toBe(1);

    daemons.clock().advance(HOUR_MS);
    expect(
      jars(await eventually(daemons, stockedOf, (value) => jars(value) === 2)),
    ).toBe(2);

    const data = await home.data();
    expect(homeOf(data)?.board.template.regions).toContainEqual(pantryRegion);
    expect(
      homeOf(data)?.readings?.find((one) => one.source.name === STOCKED)?.read
        .kind,
    ).toBe("read");
    expect(await home.call("tendies.list", {}, PERSON)).toEqual(before);
    expect(daemons.program(0).launches()).toHaveLength(0);
  },
};
