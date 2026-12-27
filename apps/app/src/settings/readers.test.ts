import { expect, test } from "bun:test";

import {
  done,
  doneLeaving,
  TendyId,
  type Json,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/client/src/index";
import { UNREACHABLE } from "../../../../packages/client/src/real";
import { settingsFixture } from "../../../../packages/view/src/fake";
import { changeAnswerOf } from "../answers";
import type { Answers, AnyQuestion, Ask, Question } from "../descriptions/acts";
import {
  settingsReaders,
  settingsStore,
  type GardenAt,
  seenIn,
} from "./readers";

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

test("each garden is read once per live snapshot after the previous read finishes", async () => {
  const { asked, readers } = asking();
  const first = { moved: 1 };
  for (const at of [HOME, MOSS, HOME, MOSS])
    readers.store.readFor(readers.sourceOf(at), first);
  for (const one of asked) one.answer({ kind: "read", listed: [] });
  await settled();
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

test.each(["readFor", "readOnLine"] as const)(
  "%s during a slow read shows its answer and requests just one refresh",
  async (update) => {
    const { asked, readers } = asking();
    const source = readers.sourceOf(HOME);
    const listed = settingsFixture("home");
    readers.store.readFor(source, 0);
    for (let move = 1; move < 20; move++) readers.store[update](source, move);
    expect(asked).toHaveLength(1);
    asked[0]!.answer({ kind: "read", listed });
    await settled();
    expect(readers.store.held(HOME.id).listing).toEqual({
      kind: "read",
      listed,
    });
    expect(asked).toHaveLength(2);
    const fresh = withSound(listed, true);
    asked[1]!.answer({ kind: "read", listed: fresh });
    await settled();
    readers.store[update](source, 19);
    expect([asked.length, readers.store.held(HOME.id).listing]).toEqual([
      2,
      { kind: "read", listed: fresh },
    ]);
  },
);

test("a save refreshes immediately over a slow read and is not held up by more live updates", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  const sound = soundOf(listed).setting;
  const store = readers.store;
  store.readFor(source, 0);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  store.readFor(source, 1);
  store.readFor(source, 2);
  const saved = store.write(
    source,
    sound,
    { kind: "value", value: true },
    null,
    seenIn(store.held(HOME.id), sound.id),
  );
  expect(asked[2]!.question.kind).toBe("changeSettings");
  asked[2]!.answer({ kind: "done" });
  await settled();
  expect(asked[3]!.question.kind).toBe("readSettings");
  store.readFor(source, 3);
  store.readOnLine(source, 1);
  expect(asked).toHaveLength(4);
  const fresh = withSound(listed, true);
  asked[3]!.answer({ kind: "read", listed: fresh });
  expect(await saved).toBeNull();
  asked[1]!.answer({ kind: "read", listed });
  await settled();
  expect([asked.length, store.held(HOME.id).listing]).toEqual([
    5,
    { kind: "read", listed: fresh },
  ]);
});

test("leaving settings drops a pending background refresh", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(MOSS);
  const leave = readers.store.subscribe(MOSS.id, () => {});
  readers.store.readFor(source, 1);
  readers.store.readFor(source, 2);
  leave();
  asked[0]!.answer({ kind: "read", listed: [] });
  await settled();
  expect(asked).toHaveLength(1);
});

test("reopening does not wait for the previous visit's read, even if its answer never comes", async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(MOSS);
  const store = readers.store;
  const leave = store.subscribe(MOSS.id, () => {});
  store.readFor(source, 1);
  leave();
  const close = store.subscribe(MOSS.id, () => {});
  store.readFor(source, 1);
  expect(asked).toHaveLength(2);
  asked[1]!.answer({ kind: "read", listed: [] });
  await settled();
  expect(store.held(MOSS.id).listing.kind).toBe("read");
  close();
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
    seenIn(readers.store.held(HOME.id), sound.id),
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
    readers.store.write(
      source,
      sound,
      { kind: "value", value },
      null,
      seenIn(readers.store.held(HOME.id), sound.id),
    );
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

const heldNow = async () => {
  const { asked, readers } = asking();
  const source = readers.sourceOf(HOME);
  const listed = settingsFixture("home");
  void readers.store.read(source);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const sound = soundOf(listed).setting;
  const holding = (value: Json): readonly ListedSetting[] =>
    listed.map((one) =>
      one.setting.id === sound.id
        ? { ...one, chosen: true, setting: { ...one.setting, value } }
        : one,
    );
  return {
    asked,
    cleared: () =>
      readers.store.write(
        source,
        sound,
        { kind: "default" },
        null,
        seenIn(readers.store.held(HOME.id), sound.id),
      ),
    listed,
    holding,
    held: () => readers.store.held(HOME.id),
    sound,
    pressed: (value: Json) =>
      readers.store.write(
        source,
        sound,
        { kind: "value", value },
        null,
        seenIn(readers.store.held(HOME.id), sound.id),
      ),
  };
};

test("a value typed while a refused one was still saving is sent, and the first reason goes once it is saved", async () => {
  const { asked, listed, holding, held, sound, pressed } = await heldNow();
  const first = pressed("bad");
  const second = pressed("good");
  asked[1]!.answer({ kind: "refused", why: "bad is no name" });
  await settled();
  asked[2]!.answer({ kind: "read", listed });
  await first;
  await settled();
  const why = held().notes.get(sound.id)?.words;
  const sent = asked[3]!.question;
  asked[3]!.answer({ kind: "done" });
  await settled();
  asked[4]!.answer({ kind: "read", listed: holding("good") });
  expect([why, sent, await second, held().notes.size]).toEqual([
    "bad is no name",
    {
      kind: "changeSettings",
      garden: HOME.id,
      changes: [{ id: sound.id, value: "good", was: false }],
    },
    null,
    0,
  ]);
});

test("a list built on one that was refused is not sent, and says why the first was refused", async () => {
  const { asked, listed, held, pressed } = await heldNow();
  const first = pressed(["a"]);
  const second = pressed(["a", "b"]);
  asked[1]!.answer({ kind: "refused", why: "Home is busy" });
  await settled();
  asked[2]!.answer({ kind: "read", listed });
  await first;
  expect([await second, asked.length, held().edits.size]).toEqual([
    { words: "Home is busy", tone: "error" },
    3,
    0,
  ]);
});

test("two items taken from a list right after each other are both gone, though the first answers late that something is left to do, and that is a note and no error", async () => {
  const { asked, holding, held, sound, pressed } = await heldNow();
  const first = pressed(["notes"]);
  const second = pressed([]);
  asked[1]!.answer(
    changeAnswerOf(
      doneLeaving(
        { kind: "done", done: done("written", sound.id) },
        "It still waits for Home.",
      ),
    ),
  );
  await settled();
  asked[2]!.answer({ kind: "read", listed: holding(["notes"]) });
  expect(await first).toEqual({
    words: "It still waits for Home.",
    tone: "info",
  });
  await settled();
  expect(asked[3]!.question).toEqual({
    kind: "changeSettings",
    garden: HOME.id,
    changes: [{ id: sound.id, value: [], was: ["notes"] }],
  });
  asked[3]!.answer({ kind: "done" });
  await settled();
  asked[4]!.answer({ kind: "read", listed: holding([]) });
  expect([await second, held().edits.size, held().notes.size]).toEqual([
    null,
    0,
    0,
  ]);
});

test("a list built on the one before is sent over that one, so an item added elsewhere between them is not written over", async () => {
  const { asked, holding, sound, pressed } = await heldNow();
  const first = pressed(["a"]);
  void pressed(["a", "b"]);
  asked[1]!.answer({ kind: "done" });
  await settled();
  asked[2]!.answer({ kind: "read", listed: holding(["a", "elsewhere"]) });
  await first;
  await settled();
  expect(asked[3]!.question).toEqual({
    kind: "changeSettings",
    garden: HOME.id,
    changes: [{ id: sound.id, value: ["a", "b"], was: ["a"] }],
  });
});

test("the last item taken from a list goes over the edit before it, so an item added elsewhere between them stays", async () => {
  const { asked, holding, sound, pressed, cleared } = await heldNow();
  const first = pressed(["b"]);
  void cleared();
  asked[1]!.answer({ kind: "done" });
  await settled();
  asked[2]!.answer({ kind: "read", listed: holding(["b", "elsewhere"]) });
  await first;
  await settled();
  expect(asked[3]!.question).toEqual({
    kind: "changeSettings",
    garden: HOME.id,
    changes: [{ id: sound.id, value: null, was: ["b"] }],
  });
});

test.each([
  ["the last item taken from a list", null],
  ["a record", { devbox: "devbox", attic: "attic" }],
] as const)("%s, built on a refused edit, is not sent", async (_name, next) => {
  const { asked, listed, pressed, cleared } = await heldNow();
  const first = pressed(next === null ? ["b"] : { devbox: "devbox" });
  const second = next === null ? cleared() : pressed(next);
  asked[1]!.answer({ kind: "refused", why: "Home is busy" });
  await settled();
  asked[2]!.answer({ kind: "read", listed });
  await first;
  expect([await second, asked.length]).toEqual([
    { words: "Home is busy", tone: "error" },
    3,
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
    seenIn(readers.store.held(HOME.id), sound.id),
  );
  asked[1]!.answer({ kind: "done" });
  await settled();
  asked[2]!.answer({ kind: "read", listed: withSound(listed, true) });
  await writing;
  expect(readers.store.held(HOME.id).edits.size).toBe(0);
});

test("a save that could not reach Tend says it may not have been saved, since the answer may be what was lost", () => {
  expect([
    changeAnswerOf(refusal("unreachable", UNREACHABLE)),
    changeAnswerOf(refusal("unreachable", "the link to devbox is down")),
  ]).toEqual([
    {
      kind: "refused",
      why: "Tend is not answering, so this may not have been saved.",
    },
    { kind: "refused", why: "the link to devbox is down" },
  ]);
});

test("a confirmed save can close while its refresh is in flight, keeping the new value visible", async () => {
  const { asked, readers } = asking();
  const store = readers.store,
    source = readers.sourceOf(HOME);
  const listed = settingsFixture("home"),
    sound = soundOf(listed).setting;
  store.readFor(source, 0);
  asked[0]!.answer({ kind: "read", listed });
  await settled();
  const saved = store.save(
    source,
    sound,
    true,
    null,
    seenIn(store.held(HOME.id), sound.id),
  );
  asked[1]!.answer({ kind: "done" });
  const result = await Promise.race([
    saved,
    new Promise<string>((resolve) => setImmediate(() => resolve("waiting"))),
  ]);
  expect(result).toBeNull();
  expect(asked[2]!.question.kind).toBe("readSettings");
  expect(seenIn(store.held(HOME.id), sound.id).value).toBe(true);
  asked[2]!.answer({ kind: "read", listed: withSound(listed, true) });
  await settled();
  expect(seenIn(store.held(HOME.id), sound.id)).toEqual({
    edit: null,
    value: true,
  });
});
