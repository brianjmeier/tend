import { expect, test } from "bun:test";

import { becomes, stays, type Stored, type StoredRead } from "./stored";

export type Windows = {
  readonly one: Stored;
  readonly other: Stored;
  readonly cut: () => Promise<void>;
  readonly mend: () => Promise<void>;
};

const SEEN = { cards: ["the first card", "the second card"] };

type Hearing = {
  readonly hear: (read: StoredRead) => void;
  readonly heard: () => readonly StoredRead[];
  readonly until: (count: number) => Promise<readonly StoredRead[]>;
};

const hearing = (): Hearing => {
  const heard: StoredRead[] = [];
  const waiting = new Map<number, () => void>();
  return {
    hear: (read) => {
      heard.push(read);
      waiting.get(heard.length)?.();
    },
    heard: () => [...heard],
    until: (count) =>
      heard.length >= count
        ? Promise.resolve([...heard])
        : new Promise((resolve) => {
            waiting.set(count, () => resolve([...heard]));
          }),
  };
};

export const storedContract = (
  name: string,
  open: () => Promise<Windows>,
): void => {
  test(`${name}: what one window stores, another reads, and storing nothing removes it`, async () => {
    const { one, other } = await open();
    const unread = await other.read("seen", "once");
    const stored = await one.change("seen", () => becomes(SEEN), "once");
    const read = await other.read("seen", "once");
    const removed = await one.change("seen", () => becomes(null), "once");
    const gone = await other.read("seen", "once");
    expect([stored, removed]).toEqual([null, null]);
    expect([unread, read, gone]).toEqual([
      { kind: "read", value: null },
      { kind: "read", value: SEEN },
      { kind: "read", value: null },
    ]);
  });

  test(`${name}: a window following a fact hears it as it stands, then another window's write, without asking again`, async () => {
    const { one, other } = await open();
    await one.change("folded", () => becomes(false), "once");
    const followed = hearing();
    const stop = other.follow("folded", followed.hear);
    await followed.until(1);
    await one.change("folded", () => becomes(true), "once");
    const heard = await followed.until(2);
    stop();
    expect(heard).toEqual([
      { kind: "read", value: false },
      { kind: "read", value: true },
    ]);
  });

  test(`${name}: once a window stops following, it hears no more, while a window still following does`, async () => {
    const { one, other } = await open();
    const stopped = hearing();
    const still = hearing();
    const stop = other.follow("open", stopped.hear);
    const keep = other.follow("open", still.hear);
    await Promise.all([stopped.until(1), still.until(1)]);
    stop();
    await one.change("open", () => becomes("yes"), "once");
    const kept = await still.until(2);
    keep();
    expect([stopped.heard(), kept]).toEqual([
      [{ kind: "read", value: null }],
      [
        { kind: "read", value: null },
        { kind: "read", value: "yes" },
      ],
    ]);
  });

  test(`${name}: a follow hears a change made while its line was cut, once the line is back`, async () => {
    const { one, other, cut, mend } = await open();
    await one.change("cut", () => becomes("before"), "once");
    const followed = hearing();
    const stop = other.follow("cut", followed.hear);
    await followed.until(1);
    await cut();
    await one.change("cut", () => becomes("meanwhile"), "once");
    await mend();
    const heard = await followed.until(2);
    stop();
    expect(heard).toEqual([
      { kind: "read", value: "before" },
      { kind: "read", value: "meanwhile" },
    ]);
  });

  test(`${name}: following a second fact while the first is followed hears the second's next change at once`, async () => {
    const { one, other } = await open();
    const first = hearing();
    const second = hearing();
    const stopFirst = other.follow("first", first.hear);
    await first.until(1);
    const stopSecond = other.follow("second", second.hear);
    await second.until(1);
    await one.change("second", () => becomes("now"), "once");
    const heard = await second.until(2);
    stopFirst();
    stopSecond();
    expect([first.heard(), heard]).toEqual([
      [{ kind: "read", value: null }],
      [
        { kind: "read", value: null },
        { kind: "read", value: "now" },
      ],
    ]);
  });

  test(`${name}: after the only follow of a fact stops, nothing more is heard of it`, async () => {
    const { one, other } = await open();
    const stopped = hearing();
    const stop = other.follow("gone", stopped.hear);
    await stopped.until(1);
    stop();
    await one.change("gone", () => becomes("after"), "once");
    const later = hearing();
    const stopLater = other.follow("gone", later.hear);
    const heard = await later.until(1);
    stopLater();
    expect([stopped.heard(), heard]).toEqual([
      [{ kind: "read", value: null }],
      [{ kind: "read", value: "after" }],
    ]);
  });

  test(`${name}: a change is made from the fact as another window left it, and one that stays writes nothing and says why`, async () => {
    const { one, other } = await open();
    await one.change("marks", () => becomes(["one"]), "once");
    const added = await other.change(
      "marks",
      (value) => becomes([...(value as readonly string[]), "other"]),
      "once",
    );
    const stayed = await one.change("marks", () => stays("Not now."), "once");
    expect([added, stayed, await one.read("marks", "once")]).toEqual([
      null,
      "Not now.",
      { kind: "read", value: ["one", "other"] },
    ]);
  });
};
