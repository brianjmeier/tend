import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered";
import { HOME, workspaceOf } from "./layout";
import { NO_WINDOWS, useTabs, type Opening, type Place } from "./tabs";

afterEach(cleanup);

const REFUSING: Place = {
  read: () => {
    throw new Error("the window's storage is blocked");
  },
  write: () => {
    throw new Error("the window's storage is full");
  },
};

test("a window whose kept panes cannot be read or written opens on its start and its tabs still change", () => {
  const opening: Opening = {
    start: workspaceOf([HOME], HOME),
    place: REFUSING,
    windows: NO_WINDOWS,
    reload: () => {},
  };
  const { result } = renderHook(() =>
    useTabs(opening, () => null, null, true, "panes", offeredBy(EVERY_CALL)),
  );
  act(() => result.current.open({ kind: "settings" }));

  expect(result.current.tabs.active).toEqual({ kind: "settings" });
});
