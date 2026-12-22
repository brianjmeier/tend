import { expect, test } from "bun:test";

import {
  TendyId,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/client/src/index";
import { UNREACHABLE } from "../../../../packages/client/src/real";
import { settingsFixture } from "../../../../packages/view/src/fake";
import { changeAnswerOf } from "../answers";
import type { Answers, AnyQuestion, Ask, Question } from "../descriptions/acts";
import { settingsReaders, settingsStore, type GardenAt } from "./readers";

type Asked = {
  readonly question: AnyQuestion;
  readonly answer: (answered: Answers[keyof Answers]) => void;
};

const asking = () => {
  const asked: Asked[] = [];
  const ask: Ask = <K extends keyof Answers>(question: Question<K>) =>
    new Promise<Answers[K]>(
      (resolve) =>
        void asked.push({
          question: question as AnyQuestion,
          answer: (answered) => resolve(answered as Answers[K]),
        }),
    );
  return {
    asked,
    readers: settingsReaders(
      settingsStore(),
      () => ask,
      async () => true,
    ),
  };
};

const HOME: GardenAt = {
  id: TendyId.spelled("t-juniper"),
  name: "Home",
  home: true,
  around: [TendyId.spelled("t-juniper")],
};

const MOSS: GardenAt = {
  id: TendyId.spelled("t-moss"),
  name: "Moss",
  home: false,
  around: [TendyId.spelled("t-moss"), TendyId.spelled("t-juniper")],
};

const settled = (): Promise<void> =>
  new Promise((resolve) => queueMicrotask(resolve));

const soundOf = (listed: readonly ListedSetting[]): ListedSetting =>
  listed.find((one) => one.setting.id === "agents.sound")!;

const withSound = (
  listed: readonly ListedSetting[],
  value: boolean,
): ListedSetting[] =>
  listed.map((one) =>
    one.setting.id === "agents.sound"
      ? { ...one, setting: { ...one.setting, value } }
      : one,
  );

test("each garden is read once while the live data stays, and once more for each move of it", () => {
  const { asked, readers } = asking();
  const first = { moved: 1 };
  for (const at of [HOME, MOSS, HOME, MOSS])
    readers.store.readFor(readers.sourceOf(at), first);
  const second = { moved: 2 };
  for (const at of [HOME, MOSS, HOME])
    readers.store.readFor(readers.sourceOf(at), second);
  expect(asked.map((one) => one.question)).toEqual([
    { kind: "readSettings", garden: "home" },
    { kind: "readSettings", garden: MOSS.id },
    { kind: "readSettings", garden: "home" },
    { kind: "readSettings", garden: MOSS.id },
  ]);
});

test("a reading answered after a newer one is dropped, and the newer listing stays", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(MOSS);
  void readers.store.read(source);
  void readers.store.read(source);
  const older = withSound(settingsFixture(MOSS.id), true);
  const newer = withSound(settingsFixture(MOSS.id), false);
  asked[1]!.answer({ kind: "read", listed: newer });
  await settled();
  asked[0]!.answer({ kind: "read", listed: older });
  await settled();
  expect(readers.store.held(MOSS.id).listing).toEqual({
    kind: "read",
    listed: newer,
  });
});

test("a refused change takes back the value pressed, and the row says why", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  void readers.store.read(source);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const sound = soundOf(listed).setting;
  const writing = readers.store.write(
    source,
    sound,
    { kind: "value", value: true },
    null,
  );
  const pressed = readers.store.held(HOME.id).edits.get(sound.id);
  asked[1]!.answer({ kind: "refused", why: "Home is busy" });
  await settled();
  asked[2]!.answer({ kind: "read", listed });
  await writing;
  const held = readers.store.held(HOME.id);
  expect([
    asked[1]!.question,
    pressed,
    held.edits.get(sound.id),
    held.listing,
    held.notes.get(sound.id),
  ]).toEqual([
    {
      kind: "changeSettings",
      garden: HOME.id,
      changes: [{ id: sound.id, value: true, was: false }],
    },
    { kind: "value", value: true },
    undefined,
    { kind: "read", listed },
    { words: "Home is busy", tone: "error" },
  ]);
});

test("a second press while the first is still saving waits for it, and is written over what the first one left", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  void readers.store.read(source);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const sound = soundOf(listed).setting;
  const pressed = (value: boolean) =>
    readers.store.write(source, sound, { kind: "value", value }, null);
  const first = pressed(true);
  const second = pressed(false);
  await settled();
  const whileSaving = asked.slice(1).map((one) => one.question);
  asked[1]!.answer({ kind: "done" });
  await settled();
  asked[2]!.answer({ kind: "read", listed: withSound(listed, true) });
  await first;
  await settled();
  const then = asked[3]!.question;
  asked[3]!.answer({ kind: "done" });
  await settled();
  asked[4]!.answer({ kind: "read", listed: withSound(listed, false) });
  const change = (value: boolean, was: boolean): AnyQuestion => ({
    kind: "changeSettings",
    garden: HOME.id,
    changes: [{ id: sound.id, value, was }],
  });
  expect([whileSaving, then, await second]).toEqual([
    [change(true, false)],
    change(false, true),
    null,
  ]);
});

test("a press resting on one that was refused is not sent, and the row keeps saying why the first was refused", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  void readers.store.read(source);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const sound = soundOf(listed).setting;
  const pressed = (value: boolean) =>
    readers.store.write(source, sound, { kind: "value", value }, null);
  const first = pressed(true);
  const second = pressed(false);
  asked[1]!.answer({ kind: "refused", why: "Home is busy" });
  await settled();
  asked[2]!.answer({ kind: "read", listed });
  await first;
  const told = await second;
  const held = readers.store.held(HOME.id);
  expect([
    asked.length,
    told,
    held.edits.size,
    held.notes.get(sound.id),
  ]).toEqual([
    3,
    { words: "Home is busy", tone: "error" },
    0,
    { words: "Home is busy", tone: "error" },
  ]);
});

test("a value the daemon keeps in other words than it was sent in shows as the daemon keeps it", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  void readers.store.read(source);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const sound = soundOf(listed).setting;
  const writing = readers.store.write(
    source,
    sound,
    { kind: "value", value: " true " },
    null,
  );
  asked[1]!.answer({ kind: "done" });
  await settled();
  asked[2]!.answer({ kind: "read", listed: withSound(listed, true) });
  await writing;
  expect(readers.store.held(HOME.id).edits.size).toBe(0);
});

test("a save that could not reach Tend says that Tend is not answering and nothing was changed", () => {
  expect([
    changeAnswerOf(refusal("unreachable", UNREACHABLE)),
    changeAnswerOf(refusal("unreachable", "the link to devbox is down")),
  ]).toEqual([
    {
      kind: "refused",
      why: "Tend is not answering, so nothing was changed.",
    },
    { kind: "refused", why: "the link to devbox is down" },
  ]);
});
