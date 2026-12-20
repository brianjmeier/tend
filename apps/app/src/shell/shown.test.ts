import { describe, expect, test } from "bun:test";

import { TendyId, type Subject } from "../../../../packages/protocol/src/index";
import {
  HOME,
  focusedLeaf,
  opened,
  splitWith,
  tabsOf,
  workspaceOf,
  type Workspace,
} from "./layout";
import { backHome, shownIn, startedIn } from "./shown";

const MOSS: Subject = { kind: "tendy", tendy: TendyId.spelled("t-moss") };
const REED: Subject = { kind: "tendy", tendy: TendyId.spelled("t-reed") };
const SETTINGS: Subject = { kind: "settings" };

const ROOMY = { width: 2000, height: 1000 };

const atHome = workspaceOf([HOME], HOME);

const splitOpen = (): Workspace => {
  const two = opened(atHome, MOSS);
  const splitting = splitWith(
    two,
    focusedLeaf(two).id,
    "right",
    { tab: REED, from: null },
    ROOMY,
  );
  if (splitting.kind !== "split")
    throw new Error("The test's room should split.");
  return splitting.workspace;
};

describe("what the shell shows at each layout", () => {
  test("at the desktop's layout the panes are shown as they are held", () => {
    expect(shownIn(splitOpen(), "panes")).toEqual({ kind: "panes" });
  });

  test("one pane at a time opens on the list, with no way back because the list is where back leads", () => {
    expect(shownIn(atHome, "one")).toEqual({ kind: "one", shown: HOME });
  });

  test("one pane at a time shows the Tendy that was opened, with a way back", () => {
    expect(shownIn(opened(atHome, MOSS), "one")).toEqual({
      kind: "one",
      shown: MOSS,
    });
    expect(shownIn(opened(atHome, SETTINGS), "one")).toEqual({
      kind: "one",
      shown: SETTINGS,
    });
  });

  test("panes held from a wider screen show one at a time: the one in focus", () => {
    expect(shownIn(splitOpen(), "one")).toEqual({ kind: "one", shown: REED });
  });

  test("beside the list, the Tendy in focus is shown, and nothing while the list itself is in focus", () => {
    expect(shownIn(atHome, "beside")).toEqual({ kind: "beside", shown: null });
    expect(shownIn(opened(atHome, MOSS), "beside")).toEqual({
      kind: "beside",
      shown: MOSS,
    });
    expect(shownIn(splitOpen(), "beside")).toEqual({
      kind: "beside",
      shown: REED,
    });
  });
});

describe("going back", () => {
  test("back leads to the list and keeps what was open, so a wider screen still finds its tabs", () => {
    const back = backHome(opened(atHome, MOSS));
    expect(shownIn(back, "one")).toEqual({ kind: "one", shown: HOME });
    expect(tabsOf(back)).toEqual([HOME, MOSS]);
  });

  test("back from a pane that does not hold the list leads to the pane that does", () => {
    const back = backHome(splitOpen());
    expect(shownIn(back, "one")).toEqual({ kind: "one", shown: HOME });
    expect(tabsOf(back)).toEqual([HOME, MOSS, REED]);
  });

  test("back at the list leaves everything as it was", () => {
    expect(backHome(atHome)).toBe(atHome);
  });
});

describe("what a page shows when it starts", () => {
  test("one pane at a time starts on the list, keeping what was open", () => {
    const start = startedIn(opened(atHome, MOSS), "one");
    expect(shownIn(start, "one")).toEqual({ kind: "one", shown: HOME });
    expect(tabsOf(start)).toEqual([HOME, MOSS]);
  });

  test("panes, and the list beside, start where the page was left", () => {
    const left = opened(atHome, MOSS);
    expect(startedIn(left, "panes")).toBe(left);
    expect(startedIn(left, "beside")).toBe(left);
  });
});
