import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { sameJson, type Json } from "../../../../packages/protocol/src/index";
import { settingsFixture } from "../../../../packages/view/src/fake";
import type { AsksFirst } from "./asked-change";
import {
  KEPT_UNDER_SECRETS,
  settingsStore,
  useHeld,
  type SettingsSource,
} from "./readers";

afterEach(cleanup);

test("a save the person cancels is told apart from one that was saved, so what they typed stays", async () => {
  const setting = settingsFixture("home")[0]!.setting;
  const source = {
    key: "home",
    name: "Home",
    around: [],
    read: async () =>
      ({ kind: "read", listed: settingsFixture("home") }) as const,
    change: async () => ({ kind: "done" }) as const,
  };
  const store = settingsStore();
  const saving = (answers: boolean) =>
    renderHook(() =>
      useHeld(store, source, 1, KEPT_UNDER_SECRETS, async () => answers),
    ).result.current.save(setting, "typed");
  expect([await saving(false), await saving(true)]).toEqual([
    { words: "Nothing was changed.", tone: "info" },
    null,
  ]);
});

const daemonHolding = (first: readonly Json[]) => {
  const listed = settingsFixture("home");
  const { setting } = listed[0]!;
  let own: Json = [...first];
  const unread = { next: false };
  const source: SettingsSource = {
    key: "home",
    name: "Home",
    around: [],
    read: async () => {
      if (unread.next) {
        unread.next = false;
        return { kind: "refused", why: "Home is busy" };
      }
      return {
        kind: "read",
        listed: [
          {
            ...listed[0]!,
            chosen: true,
            items: null,
            setting: { ...setting, value: own },
          },
        ],
      };
    },
    change: async ({ value, was }) => {
      if (!sameJson(was, own))
        return { kind: "refused", why: "It changed since it was read" };
      own = value;
      return { kind: "done" };
    },
  };
  return {
    source,
    setting,
    unread,
    own: () => own,
    elsewhere: (value: Json) => void (own = value),
  };
};

const pageOn = async (source: SettingsSource, asks: AsksFirst) => {
  const store = settingsStore();
  const page = renderHook(() =>
    useHeld(store, source, 1, KEPT_UNDER_SECRETS, asks),
  );
  await waitFor(() => expect(page.result.current.listing.kind).toBe("read"));
  return { store, now: () => page.result.current };
};

test("an item added elsewhere while the question was open is not written over: the save is refused", async () => {
  const daemon = daemonHolding(["a"]);
  const answer = Promise.withResolvers<boolean>();
  const { store, now } = await pageOn(daemon.source, () => answer.promise);
  const saving = now().save(daemon.setting, ["a", "b"]);
  daemon.elsewhere(["a", "elsewhere"]);
  await act(() => store.read(daemon.source));
  answer.resolve(true);
  const told = await act(() => saving);
  expect([told, daemon.own()]).toEqual([
    { words: "It changed since it was read", tone: "error" },
    ["a", "elsewhere"],
  ]);
});

test("a saved list gives way to a newer one at the next read that works, though the read after the save failed", async () => {
  const daemon = daemonHolding(["a"]);
  const { store, now } = await pageOn(daemon.source, async () => true);
  daemon.unread.next = true;
  await act(() => now().save(daemon.setting, ["a", "b"]));
  const kept = now().edits.size;
  daemon.elsewhere(["a"]);
  await act(() => store.read(daemon.source));
  expect([kept, now().edits.size]).toEqual([1, 0]);
});

test("a list saved again after a read that failed goes over the one saved before it", async () => {
  const daemon = daemonHolding(["a"]);
  const { now } = await pageOn(daemon.source, async () => true);
  daemon.unread.next = true;
  await act(() => now().save(daemon.setting, ["a", "b"]));
  const told = await act(() => now().save(daemon.setting, ["a", "b", "c"]));
  expect([told, daemon.own()]).toEqual([null, ["a", "b", "c"]]);
});

test("a value whose question was answered after the one before it was refused is sent over what is held", async () => {
  const daemon = daemonHolding([]);
  daemon.elsewhere("kept");
  const refused = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<boolean>();
  let asked = 0;
  const { now } = await pageOn(
    {
      ...daemon.source,
      change: async (one) => {
        if (one.value !== "bad") return daemon.source.change(one);
        await refused.promise;
        return { kind: "refused", why: "bad is no name" };
      },
    },
    () => ((asked += 1) === 1 ? Promise.resolve(true) : answer.promise),
  );
  let bad: Promise<unknown> = Promise.resolve();
  await act(async () => void (bad = now().save(daemon.setting, "bad")));
  const good = now().save(daemon.setting, "good");
  refused.resolve();
  await act(() => bad);
  answer.resolve(true);
  expect([await act(() => good), daemon.own()]).toEqual([null, "good"]);
});

test("a single value waiting behind another is not written over one set elsewhere in between", async () => {
  const daemon = daemonHolding([]);
  daemon.elsewhere("kept");
  const slow = Promise.withResolvers<void>();
  const { now } = await pageOn(
    {
      ...daemon.source,
      change: async (one) => {
        if (one.value === "one") await slow.promise;
        const told = await daemon.source.change(one);
        if (one.value === "one") daemon.elsewhere("elsewhere");
        return told;
      },
    },
    async () => true,
  );
  let first: Promise<unknown> = Promise.resolve();
  await act(async () => void (first = now().save(daemon.setting, "one")));
  const waiting = now().save(daemon.setting, "two");
  slow.resolve();
  await act(() => first);
  const second = await act(() => waiting);
  expect([second?.words, daemon.own()]).toEqual([
    "It changed since it was read",
    "elsewhere",
  ]);
});
