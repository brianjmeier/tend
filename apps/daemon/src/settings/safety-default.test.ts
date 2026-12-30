import { describe, expect, test } from "bun:test";

import {
  GATE_SAFETY,
  LISTENERS,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Registry } from "../registry/index";
import { openWriter } from "../state/index";
import { fakeSecretStore } from "./fake";
import { declarationsOf, settingsOn } from "./index";
import {
  LISTENERS_SETTING,
  listenerSwitchOf,
  GATE_SAFETY_SETTING,
  safetyOf,
} from "./tend";

const FAR_HOME = TendyId.spelled("t-far-home");
const HERE = TendyId.spelled("t-here");

const NOTHING: Registry = {
  role: () => null,
  roles: () => [],
  toolkit: () => null,
  toolkits: () => [],
  tool: () => null,
  listing: () => [],
  supervising: () => [],
};

describe("Safety and Listeners where Home's value cannot be heard", () => {
  test("a garden whose way up reaches a Home this daemon does not host, with nothing listed for it yet, reviews each call and keeps listeners paused", async () => {
    const fake = fakeWorld(FAKE_START);
    const writing = await openWriter(
      fake.world,
      "/bench/state",
      "the safety bench",
    );
    if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
    const found = declarationsOf(NOTHING, [
      GATE_SAFETY_SETTING,
      LISTENERS_SETTING,
    ]);
    if (found.kind !== "declared") throw new Error(found.why);
    const opening = await settingsOn({
      writer: writing.writer,
      declarations: () => found.declarations,
      above: (at) => (at === HERE ? [FAR_HOME] : []),
      root: () => FAR_HOME,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "reviewing",
      inUse: () => new Set(),
      hosts: (at) => at === HERE,
      satAt: () => false,
      sitsHere: true,
      far: () => null,
      farSafety: () => null,
      touched: () => {},
      report: () => {},
      chosenElsewhere: new Map(),
    });
    if (opening.kind !== "opened") throw new Error(opening.why);
    expect([
      safetyOf(opening.settings.taken(HERE, GATE_SAFETY)),
      safetyOf(opening.settings.taken(FAR_HOME, GATE_SAFETY)),
    ]).toEqual(["reviewing", "reviewing"]);
    expect([
      listenerSwitchOf(opening.settings.taken(HERE, LISTENERS)),
      listenerSwitchOf(opening.settings.taken(FAR_HOME, LISTENERS)),
    ]).toEqual(["off", "off"]);
  });
});
