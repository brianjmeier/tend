import { expect, test } from "bun:test";
import {
  RoleId,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { AllowedApp } from "../../../../packages/tend/src/allowed-apps";
import { done } from "../../../../packages/tend/src/answers";
import {
  fakeLookup,
  fakeRoster,
} from "../../../../packages/tend/src/testing/fakes";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import type { MachineId } from "../../../../packages/world/src/index";
import { OVERLAY_ALLOWED } from "../settings/tend";
import { openAllowedApps } from "./index";

const HOME = TendyId.spelled("t-home");
const SHOP = TendyId.spelled("t-shop");

const entry = (id: TendyId, parent: TendyId | null): RosterEntry => ({
  id,
  name: id,
  role: RoleId.spelled("builder"),
  parent,
  machine: "devbox" as MachineId,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

const yesFor = (bundle: string): AllowedApp => ({
  app: bundle,
  developer: "Harbour Ltd",
  in: "Shop",
  garden: SHOP,
  under: HOME,
  machine: "devbox",
  bundle,
  team: "TEAM1",
});

const opened = (starts: readonly Json[]) => {
  const roster = fakeRoster([entry(HOME, null), entry(SHOP, HOME)]);
  let list: Json = starts;
  const held = { meanwhile: () => {} };
  const apps = openAllowedApps({
    lookup: fakeLookup(roster),
    settings: {
      here: () => ({ chosen: list, default: [] }),
      add: async (_at, _id, item) => {
        held.meanwhile();
        list = [...(list as readonly Json[]), item];
        return done("written", OVERLAY_ALLOWED);
      },
      writeAll: async (_at, [chosen]) => {
        list = chosen!.value;
        return done("written", OVERLAY_ALLOWED);
      },
    },
  });
  return { roster, apps, held, list: () => list };
};

const goneWords =
  "Shop has ended or moved since this was asked, so nothing was allowed.";

test("a yes for a garden that stands is kept", async () => {
  const o = opened([]);
  expect((await o.apps.allow(yesFor("notes"))).kind).toBe("done");
  expect(o.list()).toEqual([yesFor("notes") as never]);
});

test("a yes for a garden that has ended is refused and never written", async () => {
  const o = opened([]);
  o.held.meanwhile = () => {
    throw new Error("it was written");
  };
  o.roster.remove(SHOP);
  expect(await o.apps.allow(yesFor("notes"))).toMatchObject({
    kind: "refused",
    refusal: { why: goneWords },
  });
  expect(o.list()).toEqual([]);
});

test("a yes is taken back when its garden ends while it is written", async () => {
  const o = opened([]);
  o.held.meanwhile = () => o.roster.remove(SHOP);
  expect(await o.apps.allow(yesFor("notes"))).toMatchObject({
    kind: "refused",
    refusal: { why: goneWords },
  });
  expect(o.list()).toEqual([]);
});

test("giving back leaves a record that does not read for the person to remove", async () => {
  const broken = { app: "Notes" };
  const o = opened([broken, yesFor("mail") as never]);
  await o.apps.giveBack();
  expect(o.list()).toEqual([broken, yesFor("mail") as never]);
  o.roster.remove(SHOP);
  await o.apps.giveBack();
  expect(o.list()).toEqual([broken]);
});
