import { expect, test } from "bun:test";
import {
  SayId,
  TendyId,
  type At,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { partKey } from "../runtime/stores";
import { openWriter } from "../state/index";
import { SAYS_KEPT } from "../turns/recover";
import { wroteFromHere } from "./wrote";

const [FERN, MOSS] = ["t-fern", "t-moss"].map((id) => TendyId.spelled(id)) as [
  TendyId,
  TendyId,
];
const NOW = "2026-12-23T10:00:00.000Z" as At;
const LATER = "2026-12-23T10:00:01.000Z" as At;
const AGAIN = "2026-12-23T10:00:02.000Z" as At;

test("overlapping messages count once per recipient, alongside older timestamps and answers without IDs", async () => {
  const open = await openWriter(
    fakeWorld(FAKE_START).world,
    "/under/state",
    "the wrote test",
  );
  if (open.kind !== "opened") throw new Error(open.kind);
  const { writer } = open;
  try {
    await writer.commit(
      () => new Map([[partKey(["wrote-from-here"]), { [MOSS]: NOW }]]),
    );
    const wrote = wroteFromHere(
      writer,
      () => true,
      () => {},
    );
    const a = SayId.spelled("say-a");
    const b = SayId.spelled("say-b");
    expect(wrote.at(MOSS)).toBe(NOW);
    await Promise.all([
      wrote.note(FERN, NOW, a),
      wrote.note(FERN, LATER, b),
      wrote.note(FERN, AGAIN, a),
    ]);
    expect(wrote.at(FERN)).toBe(LATER);
    expect(wrote.at(MOSS)).toBe(NOW);
    await wrote.note(MOSS, LATER, a);
    expect(wrote.at(MOSS)).toBe(LATER);
    await wrote.note(FERN, AGAIN);
    expect(wrote.at(FERN)).toBe(AGAIN);
    await wrote.note(MOSS, AGAIN, null);
    expect(wrote.at(MOSS)).toBe(AGAIN);
  } finally {
    await writer.close();
  }
});

test("the last-written time remembers only the most recent message IDs for each recipient", async () => {
  const open = await openWriter(
    fakeWorld(FAKE_START).world,
    "/under/state",
    "the wrote test",
  );
  if (open.kind !== "opened") throw new Error(open.kind);
  const { writer } = open;
  try {
    const wrote = wroteFromHere(
      writer,
      () => true,
      () => {},
    );
    const say = (i: number) => SayId.spelled(`say-${i}`);
    for (let i = 0; i < SAYS_KEPT; i++) await wrote.note(FERN, NOW, say(i));
    await wrote.note(FERN, LATER, say(0));
    expect(wrote.at(FERN)).toBe(NOW);
    await wrote.note(FERN, LATER, say(SAYS_KEPT));
    await wrote.note(FERN, AGAIN, say(0));
    expect(wrote.at(FERN)).toBe(AGAIN);
  } finally {
    await writer.close();
  }
});

test("a damaged record of when the person wrote closes computer use, and their next words start it anew", async () => {
  const open = await openWriter(
    fakeWorld(FAKE_START).world,
    "/under/state",
    "the wrote test",
  );
  if (open.kind !== "opened") throw new Error(open.kind);
  const reports: string[] = [];
  const wrote = wroteFromHere(
    open.writer,
    () => true,
    (what) => void reports.push(what),
  );
  await wrote.note(MOSS, NOW);
  await open.writer.commit(
    () => new Map([[partKey(["wrote-from-here"]), "torn"]]),
  );
  expect(() => wrote.at(FERN)).toThrow("does not read");
  await wrote.note(FERN, NOW);
  expect(reports).toHaveLength(1);
  expect([wrote.at(FERN), wrote.at(MOSS)]).toEqual([NOW, ""]);

  await open.writer.close();
  await wrote.note(FERN, NOW);
  expect(reports).toHaveLength(2);
});
