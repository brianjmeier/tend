import { describe, expect, test } from "bun:test";

import {
  memoryKeep,
  type MemoryKeep,
  type Written,
} from "../../../../packages/client/src/pairing";
import { RegionId, TendyId } from "../../../../packages/protocol/src/index";
import type { PressedOn } from "../../../../packages/view/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import {
  keptNotes,
  notesAtStartup,
  unopenedWords,
  type NoteBase,
  type OpenedNotes,
} from "./starts-kept";
import {
  markOf,
  SETTLED_MS,
  startKey,
  startNotes,
  type Keeps,
  type Scripted,
} from "./starts";

const ON: PressedOn = {
  board: { kind: "tendy", tendy: TendyId.spelled("t-otter") },
  region: RegionId.spelled("canvas"),
};

const SPINS: Scripted = {
  kind: "scripted",
  html: "<p>Spinning</p><script>for (;;) {}</script>",
  presses: [],
  tells: false,
};

const KEY = startKey(ON);

const MARK = markOf(SPINS);

test("a stalled database cannot keep a window from opening, and an ordinary close still keeps its note", async () => {
  const clock = manualClock(0);
  const waiting = notesAtStartup(
    clock,
    () => new Promise<OpenedNotes>(() => {}),
  );
  clock.advance(2_000);
  const result = await waiting;
  expect(result.kind).toBe("refused");
  const earlier = earlierStorage({});
  const starts = () =>
    startNotes(keptNotes(result, earlier.keeps)).start(clock, ON, SPINS);
  expect((await starts().starting()).kind).toBe("refused");
  expect(earlier.kept(KEY)).toBe(MARK);
  expect(starts().stoppedLastTime()).toBe(true);
});

type Step =
  | { readonly kind: "put"; readonly key: string; readonly text: string }
  | { readonly kind: "remove"; readonly key: string };

type HeldBase = {
  readonly base: NoteBase;
  readonly steps: Step[];
  readonly answer: (written: Written) => void;
};

const heldBase = (held: ReadonlyMap<string, string>): HeldBase => {
  const steps: Step[] = [];
  const waiting: ((written: Written) => void)[] = [];
  const base: NoteBase = {
    held,
    put: (key, text) => {
      steps.push({ kind: "put", key, text });
      return new Promise((resolve) => waiting.push(resolve));
    },
    remove: (key) => void steps.push({ kind: "remove", key }),
  };
  return {
    base,
    steps,
    answer: (written) =>
      waiting.splice(0).forEach((resolve) => resolve(written)),
  };
};

type Earlier = {
  readonly keeps: Keeps;
  readonly kept: (key: string) => string | null;
};

const earlierStorage = (notes: Readonly<Record<string, string>>): Earlier => {
  const held = new Map<string, MemoryKeep>();
  const keeps = (key: string): MemoryKeep => {
    const keep = held.get(key) ?? memoryKeep();
    held.set(key, keep);
    return keep;
  };
  Object.entries(notes).forEach(([key, text]) => keeps(key).write(text));
  return { keeps, kept: (key) => keeps(key).text() };
};

const opened = (base: NoteBase): OpenedNotes => ({ kind: "opened", base });

const pending = async <T>(promise: Promise<T>): Promise<"pending" | T> => {
  const seen: { value: "pending" | T } = { value: "pending" };
  void promise.then((value) => (seen.value = value));
  for (const _ of Array.from({ length: 10 })) await Promise.resolve();
  return seen.value;
};

describe("a scripted page's start note kept in the window's database", () => {
  test("is read back at the next launch from what the database held when it opened, so the page does not run", () => {
    const { base } = heldBase(new Map([[KEY, MARK]]));
    const notes = startNotes(keptNotes(opened(base), earlierStorage({}).keeps));
    expect(notes.start(manualClock(0), ON, SPINS).stoppedLastTime()).toBe(true);
  });

  test("left in the window's storage by an earlier version still stops the page, and settling clears it there and in the database", () => {
    const { base, steps, answer } = heldBase(new Map());
    const earlier = earlierStorage({ [KEY]: MARK });
    const notes = startNotes(keptNotes(opened(base), earlier.keeps));
    const clock = manualClock(0);
    const stopped = notes.start(clock, ON, SPINS).stoppedLastTime();
    const again = notes.start(clock, ON, SPINS);
    void again.starting();
    answer({ kind: "written" });
    again.settle();
    clock.advance(SETTLED_MS);
    expect([stopped, earlier.kept(KEY), steps]).toEqual([
      true,
      null,
      [
        { kind: "put", key: KEY, text: MARK },
        { kind: "remove", key: KEY },
      ],
    ]);
  });

  test("is starting only once the database has answered that it kept the note", async () => {
    const { base, answer } = heldBase(new Map());
    const starting = startNotes(
      keptNotes(opened(base), earlierStorage({}).keeps),
    )
      .start(manualClock(0), ON, SPINS)
      .starting();
    const before = await pending(starting);
    answer({ kind: "written" });
    expect([before, await starting]).toEqual(["pending", { kind: "written" }]);
  });

  test("that the database refuses to keep is answered with its words", async () => {
    const { base, answer } = heldBase(new Map());
    const starting = startNotes(
      keptNotes(opened(base), earlierStorage({}).keeps),
    )
      .start(manualClock(0), ON, SPINS)
      .starting();
    answer({ kind: "refused", why: "The quota has been exceeded." });
    expect(await starting).toEqual({
      kind: "refused",
      why: "The quota has been exceeded.",
    });
  });

  test("in a database that did not open is refused in words, and a note an earlier version left in the window's storage still stops the page", async () => {
    const why = unopenedWords("IndexedDB is not available here");
    const notes = startNotes(
      keptNotes(
        { kind: "refused", why },
        earlierStorage({ [KEY]: MARK }).keeps,
      ),
    );
    const start = notes.start(manualClock(0), ON, SPINS);
    const stopped = start.stoppedLastTime();
    expect([stopped, await start.starting()]).toEqual([
      true,
      { kind: "refused", why },
    ]);
  });

  test("taken off before the database has answered asks to remove it after the write it asked for, so the remove lands last", () => {
    const { base, steps, answer } = heldBase(new Map());
    const keeps = keptNotes(opened(base), earlierStorage({}).keeps);
    const start = startNotes(keeps).start(manualClock(0), ON, SPINS);
    void start.starting();
    start.ended();
    answer({ kind: "written" });
    expect([steps, keeps(KEY).read()]).toEqual([
      [
        { kind: "put", key: KEY, text: MARK },
        { kind: "remove", key: KEY },
      ],
      null,
    ]);
  });

  test("cleared in this window is not read back from what the database held at launch, nor from an earlier version's storage", () => {
    const { base } = heldBase(new Map([[KEY, MARK]]));
    const keeps = keptNotes(
      opened(base),
      earlierStorage({ [KEY]: "an older page" }).keeps,
    );
    keeps(KEY).clear();
    expect(keeps(KEY).read()).toBeNull();
  });

  test("written in this window is read back before the database has answered, so a second pane and the settling see it at once", () => {
    const { base } = heldBase(new Map());
    const keeps = keptNotes(opened(base), earlierStorage({}).keeps);
    void keeps(KEY).write(MARK);
    expect(keeps(KEY).read()).toBe(MARK);
  });
});
