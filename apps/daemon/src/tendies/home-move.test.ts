import { expect, test } from "bun:test";

import {
  DIALING_MACHINE,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { partKey } from "../runtime/stores";
import { openWriter, type PartKey } from "../state/index";
import { crossesHome } from "./home-copy";
import {
  homeGated,
  homeOlderWords,
  homeRefusedThereWords,
  homeStoppedThereWords,
  homeUnansweredWords,
  homeUnlinkedWords,
  homeUnreadWords,
  homeUntakenWords,
  homeWaitsWords,
  leaveUnansweredWords,
  leftUnheldWords,
  secretsAgainWords,
  stopUnansweredWords,
  unlinkMovingWords,
} from "./home-move";
import {
  homeAlreadyMovingWords,
  homeArrivingWords,
  homeMovingWords,
  homeRunsWords,
  homeThereWords,
  homeWritesWaitWords,
} from "./index";

type Said = (...said: readonly string[]) => string;

const BUILT: readonly Said[] = [
  homeOlderWords,
  (to) => homeRefusedThereWords(to, "another"),
  (to) => homeRefusedThereWords(to, "unread"),
  (to) => homeRefusedThereWords(to, "behind"),
  homeStoppedThereWords,
  (to) => leftUnheldWords(to, "mac"),
  (to) => leaveUnansweredWords(to, "mac"),
  homeArrivingWords,
  homeUnansweredWords,
  homeUnlinkedWords,
  homeUnreadWords,
  homeUntakenWords,
  homeWaitsWords,
  stopUnansweredWords,
  unlinkMovingWords,
  homeAlreadyMovingWords,
  homeMovingWords,
  homeRunsWords,
  homeThereWords,
  homeWritesWaitWords,
];

const sentencesOn = (machine: string): readonly string[] => [
  ...BUILT.map((build) => build(machine, "its disk is full")),
  secretsAgainWords(machine, ["GitHub token"]),
];

test("every sentence of Home's move names the machine you sit at in the page's words and never by its id, and names a linked machine by its name", () => {
  const sat = sentencesOn(DIALING_MACHINE);
  const linked = sentencesOn("box");
  expect(
    sat.filter((sentence) =>
      new RegExp(`\\b${DIALING_MACHINE}\\b`).test(sentence),
    ),
  ).toEqual([]);
  expect(linked.filter((sentence) => !sentence.includes("box"))).toEqual([]);
});

const HOME_ID = TendyId.spelled("t-home");

const gatedBench = async (why: (key: PartKey) => string | null) => {
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    "/bench/state",
    "the gate bench",
  );
  if (opened.kind !== "opened") throw new Error("the gate bench did not open");
  return {
    own: opened.writer,
    gated: homeGated(opened.writer, (key, value, was) =>
      crossesHome(HOME_ID, key, value ?? was) ? why(key) : null,
    ),
  };
};

test("one gate on the store refuses, in its words, any write that crosses Home while Home moves, leaves the store as it was, and lets every other write through", async () => {
  const bench = await gatedBench(() => homeWritesWaitWords("box"));
  await bench.own.commit(
    () =>
      new Map<PartKey, Json | null>([
        [partKey(["boards", HOME_ID]), { kept: true }],
      ]),
  );
  const crossing = [
    partKey(["boards", HOME_ID]),
    partKey(["settings", "home"]),
    partKey(["listeners", HOME_ID, "look"]),
  ];
  const refusals = await Promise.all(
    crossing.map((key) =>
      bench.gated
        .commit(() => new Map<PartKey, Json | null>([[key, { changed: true }]]))
        .then(
          () => "written",
          (error: unknown) => (error as Error).message,
        ),
    ),
  );
  const deleted = await bench.gated
    .commit(
      () =>
        new Map<PartKey, Json | null>([[partKey(["boards", HOME_ID]), null]]),
    )
    .then(
      () => "written",
      (error: unknown) => (error as Error).message,
    );
  const asked = await bench.gated
    .commit(
      () =>
        new Map<PartKey, Json | null>([
          [partKey(["asks", "a-1"]), { ask: { from: HOME_ID } }],
        ]),
    )
    .then(
      () => "written",
      (error: unknown) => (error as Error).message,
    );
  const other = await bench.gated
    .commit(
      () =>
        new Map<PartKey, Json | null>([
          [partKey(["boards", "t-garden"]), { kept: true }],
        ]),
    )
    .then(
      () => "written",
      (error: unknown) => (error as Error).message,
    );
  const doc = bench.own.doc();
  expect([...refusals, deleted, asked, other]).toEqual([
    ...crossing.map(() => homeWritesWaitWords("box")),
    homeWritesWaitWords("box"),
    homeWritesWaitWords("box"),
    "written",
  ]);
  expect([
    doc.part(partKey(["boards", HOME_ID])),
    doc.part(partKey(["settings", "home"])),
    doc.part(partKey(["boards", "t-garden"])),
  ]).toEqual([{ kept: true }, null, { kept: true }]);
});
