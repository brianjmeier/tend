import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";

import { settingsFixture } from "../../../../packages/view/src/fake";
import { KEPT_UNDER_SECRETS, settingsStore, useHeld } from "./readers";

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
