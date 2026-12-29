import { expect, test } from "bun:test";

import {
  lockedBoard,
  TendyId,
  type GardenBoard,
  type Json,
} from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { stampOf } from "../../../../packages/world/src/index";
import { boardKey } from "../boards/index";
import { LEASE_LISTS_TURNED } from "../boards/lease-lists";
import { partKey } from "../runtime/stores";
import { CARRIED_LIMITS } from "../settings/carried-limits";
import { RENAMES } from "../settings/renamed-toolkits";
import { openWriter, type PartKey } from "../state/index";
import { finishingPart, obligationsOnly } from "../tendies/finishing";
import { UPGRADES, upgradedAtStart } from "./index";

const OLD = "commands.leases";
const TENDY = TendyId.spelled("t-builder");

const finishing = (toolkit: string) => {
  const turn = {
    toolkit: ToolkitId.spelled("commands"),
    key: "turn",
    words: "commands and commands.leases",
    until: stampOf(FAKE_START + 60_000),
    excuses: "everything" as const,
  };
  return finishingPart(TENDY, {
    ...obligationsOnly(),
    promised: [
      { ...turn, toolkit: ToolkitId.spelled(toolkit) },
      { ...turn, key: "turn-next", excuses: "result" },
      { ...turn, toolkit: ToolkitId.spelled("other") },
    ],
    settledRounds: [{ toolkit: turn.toolkit, key: turn.key, n: 1 }],
  });
};

const board = (name: string): GardenBoard => {
  const list = {
    id: "commands",
    title: OLD,
    component: "bound-list",
    source: { name, params: {} },
  };
  return {
    ...lockedBoard({
      id: "board.garden",
      regions: [
        list,
        {
          ...list,
          id: "other",
          source: { name: "commands.leases.more", params: { name: OLD } },
        },
      ],
    }),
    proposals: [
      {
        id: "add",
        edit: { kind: "add", region: { ...list, id: "more" } },
        by: { kind: "person" },
        at: stampOf(FAKE_START),
      },
    ],
    places: [{ card: { kind: "note", name: OLD }, x: 20, y: 40 }],
  };
};

test("opening previously upgraded state moves only command turns and their board sources to Resources, including after rollback", async () => {
  const { world } = fakeWorld(FAKE_START);
  const open = async () => {
    const opened = await openWriter(world, "/state", "command turns test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    return opened.writer;
  };
  const before = await open();
  const key = boardKey(TENDY);
  const message = partKey(["messages", TENDY]);
  const words = { name: "commands", words: OLD, source: { name: OLD } };
  const prior = await before.commit(
    () =>
      new Map<PartKey, Json>([
        ...RENAMES.map(({ done }) => [done, true] as const),
        [CARRIED_LIMITS, {}],
        [LEASE_LISTS_TURNED, { [key]: board(OLD) }],
        [message, words],
        finishing("commands"),
        [key, board(OLD)],
      ]),
  );
  await before.close();

  const start = async () => {
    const writer = await open();
    const answer = await upgradedAtStart(
      writer,
      UPGRADES,
      "as the state opens",
      (_, error) => {
        throw error;
      },
    );
    expect(answer.kind).toBe("upgraded");
    return writer;
  };
  const first = await start();
  const [promise, moved] = finishing("resources");
  expect([first.doc().part(promise), first.doc().part(key)]).toEqual([
    moved,
    board("resources.commands"),
  ]);
  expect(first.doc().part(message)).toEqual(words);
  expect(first.doc().part(LEASE_LISTS_TURNED)).toEqual({ [key]: board(OLD) });
  expect(first.doc().revision).toBe(prior.revision + 1);
  const later = boardKey(TendyId.spelled("t-later"));
  const saved = await first.commit(
    () => new Map<PartKey, Json>([finishing("commands"), [later, board(OLD)]]),
  );
  await first.close();

  const again = await start();
  expect(again.doc().part(promise)).toEqual(moved);
  expect(again.doc().part(key)).toEqual(board("resources.commands"));
  expect(again.doc().part(later)).toEqual(board("resources.commands"));
  expect(again.doc().revision).toBe(saved.revision + 1);
  await again.close();
  const current = await start();
  expect(current.doc().revision).toBe(saved.revision + 1);
  await current.close();
});
