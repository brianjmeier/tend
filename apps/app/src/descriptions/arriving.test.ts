import { expect, test } from "bun:test";

import { entrancesIn } from "./arriving";

test("only a confirmed start consumes the first entrance, including across windows and restarts", async () => {
  const values = new Map<string, string>();
  const open = () =>
    entrancesIn((key) => ({
      read: () => values.get(key) ?? null,
      write: (value) => void values.set(key, value),
    }));
  const first = open();
  const other = open();
  expect(first.next("pointer", false)).toBe("rappel");
  expect(first.next("pointer", false)).toBe("rappel");
  await first.confirmed("rappel");
  expect(
    [first, other, open()].map((window) => window.next("pointer", false)),
  ).toEqual(["brief", "brief", "brief"]);
});

test("overlapping first starts give the rappel only to the first window to confirm", async () => {
  let saved: string | null = null;
  const open = () =>
    entrancesIn(() => ({
      read: () => saved,
      write: (text) => {
        saved = text;
      },
    }));
  const a = open();
  const b = open();
  const before = a.next("pointer", false);
  const after = b.next("pointer", false);
  expect([before, after]).toEqual(["rappel", "rappel"]);
  expect(await Promise.all([b.confirmed(after), a.confirmed(before)])).toEqual([
    "rappel",
    "brief",
  ]);
});

test("a keyboard confirmation in another window also consumes the first entrance", async () => {
  let saved: string | null = null;
  const open = () =>
    entrancesIn(() => ({
      read: () => saved,
      write: (text) => {
        saved = text;
      },
    }));
  const a = open();
  const pending = a.next("pointer", false);
  expect(await open().confirmed("instant")).toBe("instant");
  expect(await a.confirmed(pending)).toBe("brief");
});

test("keyboard and reduced-motion starts are instant even on first use, and unavailable storage never blocks a start", async () => {
  const unavailable = (): never => {
    throw new Error("Storage is disabled");
  };
  const starts = entrancesIn(() => ({ read: unavailable, write: unavailable }));
  expect([
    starts.next("keys", false),
    starts.next("pointer", true),
    starts.next("pointer", false),
  ]).toEqual(["instant", "instant", "rappel"]);
  await starts.confirmed("rappel");
  expect([
    starts.next("keys", false),
    starts.next("pointer", true),
    starts.next("pointer", false),
  ]).toEqual(["instant", "instant", "brief"]);
});
