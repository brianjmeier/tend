import { expect, test } from "bun:test";

import {
  ComponentId,
  lockedBoard,
  TendyId,
  type GardenBoard,
  type Json,
  type Region,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { UPGRADES } from "../upgrades/index";
import { boardKey } from "./index";
import { forgetTrains } from "./old-trains";

const TALK: Region = {
  id: "talk",
  title: "Pull requests",
  component: ComponentId.spelled("pr.pull-request"),
};

const TRAIN: Region = {
  id: "train",
  title: "The merge train",
  component: ComponentId.spelled("pr.train"),
};

const DRAWN: Region = {
  id: "graph",
  title: "Order",
  component: "bound-graph",
  source: { name: "pr.train", params: {} },
};

const boardOf = (...regions: readonly Region[]): GardenBoard =>
  lockedBoard({ id: "board.garden", regions });

const by = { kind: "role", role: "gardener" } as const;

const at = "2026-12-20T10:00:00.000Z";

test("an update takes the merge train off every kept board, drawn or still proposed, and leaves the rest of each as it is", async () => {
  const { world } = fakeWorld(FAKE_START);
  const opened = await openWriter(world, "/state", "boards test");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  const { writer } = opened;
  const keys = ["t-a", "t-b", "t-c", "t-d"].map((id) =>
    boardKey(TendyId.spelled(id)),
  );
  const more: Region = { ...TALK, id: "more" };
  const boards: readonly GardenBoard[] = [
    boardOf(TALK, TRAIN),
    boardOf(DRAWN, TALK),
    {
      ...boardOf(TALK),
      proposals: [
        { id: "p-1", edit: { kind: "add", region: TRAIN }, by, at },
        { id: "p-2", edit: { kind: "add", region: more }, by, at },
      ],
    } as GardenBoard,
    boardOf(TALK),
  ];
  await writer.commit(
    () => new Map(keys.map((key, i) => [key, boards[i] as unknown as Json])),
  );
  await forgetTrains(writer);
  const kept = keys.map(
    (key) => writer.doc().part(key) as unknown as GardenBoard,
  );
  expect([
    kept.map((one) => one.template.regions.map((region) => region.id)),
    kept.map((one) => one.proposals.map((proposal) => proposal.id)),
    UPGRADES.some((one) => one.step === forgetTrains),
  ]).toEqual([
    [["talk"], ["talk"], ["talk"], ["talk"]],
    [[], [], ["p-2"], []],
    true,
  ]);
});
