import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  type RecentModel,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { openWriter, type Writer } from "../state/index";
import { recents } from "./recents";

const DIR = "/under/state";

const pick = (program: string, model: string): RecentModel => ({
  program: ProgramName.spelled(program),
  model: ModelId.spelled(model),
});

const opened = async (fake: ReturnType<typeof fakeWorld>): Promise<Writer> => {
  const open = await openWriter(fake.world, DIR, "the recents test");
  if (open.kind !== "opened") throw new Error(open.kind);
  return open.writer;
};

describe("the models picked lately", () => {
  test("none at first; each pick goes to the front, newest first", async () => {
    const kept = recents(await opened(fakeWorld(FAKE_START)));
    expect(kept.list()).toEqual([]);
    await kept.note(pick("work-pi", "lab/opus"));
    await kept.note(pick("claude", "sonnet"));
    expect(kept.list()).toEqual([
      pick("claude", "sonnet"),
      pick("work-pi", "lab/opus"),
    ]);
  });

  test("a repeat moves to the front and is kept once; the same model of another program is another entry", async () => {
    const kept = recents(await opened(fakeWorld(FAKE_START)));
    for (const one of [
      pick("work-pi", "a"),
      pick("claude", "a"),
      pick("work-pi", "b"),
      pick("work-pi", "a"),
    ])
      await kept.note(one);
    expect(kept.list()).toEqual([
      pick("work-pi", "a"),
      pick("work-pi", "b"),
      pick("claude", "a"),
    ]);
  });

  test("at most five, the oldest dropped", async () => {
    const kept = recents(await opened(fakeWorld(FAKE_START)));
    for (const model of ["a", "b", "c", "d", "e", "f"])
      await kept.note(pick("work-pi", model));
    expect(kept.list().map((one) => String(one.model))).toEqual([
      "f",
      "e",
      "d",
      "c",
      "b",
    ]);
  });

  test("picking the newest again writes nothing", async () => {
    const writer = await opened(fakeWorld(FAKE_START));
    const kept = recents(writer);
    await kept.note(pick("work-pi", "a"));
    const revision = writer.doc().revision;
    await kept.note(pick("work-pi", "a"));
    expect(writer.doc().revision).toBe(revision);
  });

  test("kept across a restart of the daemon", async () => {
    const fake = fakeWorld(FAKE_START);
    const first = await opened(fake);
    await recents(first).note(pick("work-pi", "a"));
    await recents(first).note(pick("claude", "b"));
    await first.close();
    expect(recents(await opened(fake)).list()).toEqual([
      pick("claude", "b"),
      pick("work-pi", "a"),
    ]);
  });
});
