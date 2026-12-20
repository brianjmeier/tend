import { describe, expect, test } from "bun:test";

import { TendyId, type Subject } from "../../../../packages/protocol/src/index";
import {
  EMPTY_TRAIL,
  pushed,
  stepped,
  TRAIL_CAP,
  parseTrail,
  visited,
} from "./history";
import {
  adjusted,
  allClosed,
  archivedEverywhere,
  besideFocused,
  closedEverywhere,
  closedIn,
  evened,
  focusedAt,
  focusedLeaf,
  HOME,
  leaves,
  movedInto,
  opened,
  openedNext,
  othersClosed,
  paneClosed,
  pruned,
  rightClosed,
  sameTab,
  split,
  splitWith,
  steppedTo,
  tabKey,
  tabsOf,
  tabStepped,
  walked,
  workspaceOf,
  workspaceRead,
  workspaceText,
  type Splitting,
  type Workspace,
} from "./layout";

const garden = (name: string): Subject => ({
  kind: "tendy",
  tendy: TendyId.spelled(name),
});
const MOSS = garden("moss");
const FERN = garden("fern");
const REED = garden("reed");
const SETTINGS: Subject = { kind: "settings" };
const ROOMY = { width: 1600, height: 1000 };
const NARROW = { width: 700, height: 500 };

const shown = (workspace: Workspace): string[][] =>
  leaves(workspace.panes).map((leaf) => leaf.tabs.map(tabKey));
const actives = (workspace: Workspace): string[] =>
  leaves(workspace.panes).map((leaf) => tabKey(leaf.active));
const focus = (workspace: Workspace): string =>
  tabKey(focusedLeaf(workspace).active);
const splitDone = (splitting: Splitting): Workspace => {
  if (splitting.kind !== "split") throw new Error("the split was refused");
  return splitting.workspace;
};
const always = () => true;
const ratios = (workspace: Workspace): number[] =>
  workspace.panes.kind === "split"
    ? workspace.panes.children.map((child) => child.ratio)
    : [];

const twoPanes = (): Workspace =>
  splitDone(
    split(
      opened(opened(workspaceOf([HOME], HOME), MOSS), FERN),
      "right",
      ROOMY,
    ),
  );

describe("a garden opened in a tab of its own", () => {
  test("opens just after the tab in view and comes into view, leaving that tab as it was", () => {
    const three = workspaceOf([HOME, MOSS, FERN], HOME);
    const next = openedNext(three, REED);
    expect([shown(next), focus(next)]).toEqual([
      [["home", "tendy:reed", "tendy:moss", "tendy:fern"]],
      "tendy:reed",
    ]);
    expect(shown(openedNext(workspaceOf([HOME, MOSS], MOSS), REED))).toEqual([
      ["home", "tendy:moss", "tendy:reed"],
    ]);
  });

  test("a garden a tab already shows comes into view there and no second tab opens, in another pane too", () => {
    const two = opened(workspaceOf([HOME], HOME), MOSS);
    expect([
      shown(openedNext(two, HOME)),
      focus(openedNext(two, HOME)),
    ]).toEqual([[["home", "tendy:moss"]], "home"]);
    const panes = twoPanes();
    expect([
      shown(openedNext(panes, MOSS)),
      focus(openedNext(panes, MOSS)),
    ]).toEqual([
      [["home", "tendy:moss", "tendy:fern"], ["tendy:fern"]],
      "tendy:moss",
    ]);
  });
});

describe("stepping into a garden", () => {
  test("replaces the garden in view in its own tab, Home included, and stepping back out puts Home in the same tab", () => {
    const into = steppedTo(workspaceOf([HOME], HOME), MOSS);
    expect([shown(into), focus(into)]).toEqual([
      [["tendy:moss"]],
      "tendy:moss",
    ]);
    const deeper = steppedTo(into, REED);
    expect(shown(deeper)).toEqual([["tendy:reed"]]);
    expect(shown(steppedTo(deeper, HOME))).toEqual([["home"]]);
  });

  test("a garden already in a tab is shown there, not doubled, and in a split it replaces only the focused pane's garden", () => {
    const two = opened(workspaceOf([HOME], HOME), MOSS);
    expect([shown(steppedTo(two, HOME)), focus(steppedTo(two, HOME))]).toEqual([
      [["home", "tendy:moss"]],
      "home",
    ]);
    const panes = twoPanes();
    expect(shown(steppedTo(panes, REED))).toEqual([
      ["home", "tendy:moss", "tendy:fern"],
      ["tendy:reed"],
    ]);
  });

  test("with Settings in view a garden opens in a tab of its own, as before", () => {
    const settings = opened(workspaceOf([HOME], HOME), SETTINGS);
    expect(shown(steppedTo(settings, MOSS))).toEqual([
      ["home", "settings", "tendy:moss"],
    ]);
  });
});

describe("tabs", () => {
  test("open adds a tab once and shows it; opening it again only shows it", () => {
    const one = opened(workspaceOf([HOME], HOME), MOSS);
    expect(shown(one)).toEqual([["home", "tendy:moss"]]);
    const back = opened(opened(one, HOME), MOSS);
    expect(shown(back)).toEqual([["home", "tendy:moss"]]);
    expect(focus(back)).toBe("tendy:moss");
  });

  test("closing the shown tab shows the first one left; Home closes like any tab, and closing the last tab of all leaves Home", () => {
    const open = opened(opened(workspaceOf([HOME], HOME), MOSS), FERN);
    const closed = closedIn(open, open.focus, FERN);
    expect(shown(closed)).toEqual([["home", "tendy:moss"]]);
    expect(focus(closed)).toBe("home");
    expect(shown(closedIn(closed, closed.focus, HOME))).toEqual([
      ["tendy:moss"],
    ]);
    const alone = workspaceOf([MOSS], MOSS);
    const left = closedIn(alone, alone.focus, MOSS);
    expect([shown(left), focus(left)]).toEqual([[["home"]], "home"]);
    const home = workspaceOf([HOME], HOME);
    expect(closedIn(home, home.focus, HOME)).toBe(home);
  });

  test("closing a Tendy read from the Archive goes back to the Archive; one reached any other way still shows the first one left", () => {
    const ARCHIVE: Subject = { kind: "archive" };
    const read = steppedTo(
      opened(opened(workspaceOf([HOME], HOME), MOSS), ARCHIVE),
      FERN,
    );
    expect([shown(read), focus(read)]).toEqual([
      [["home", "tendy:moss", "archive", "tendy:fern"]],
      "tendy:fern",
    ]);
    const back = closedIn(read, read.focus, FERN);
    expect([shown(back), focus(back)]).toEqual([
      [["home", "tendy:moss", "archive"]],
      "archive",
    ]);
    expect(focus(closedEverywhere(read, FERN))).toBe("archive");
    const elsewhere = opened(opened(read, MOSS), FERN);
    expect(focus(closedIn(elsewhere, elsewhere.focus, FERN))).toBe("home");
  });

  test("next and previous step through the focused pane's tabs and wrap", () => {
    const open = opened(opened(workspaceOf([HOME], HOME), MOSS), FERN);
    expect(focus(tabStepped(open, 1))).toBe("home");
    expect(focus(tabStepped(open, -1))).toBe("tendy:moss");
    expect(focus(tabStepped(tabStepped(open, 1), 1))).toBe("tendy:moss");
  });

  test("a tab closed everywhere that was the only one left leaves Home", () => {
    const alone = workspaceOf([MOSS], MOSS);
    expect(shown(closedEverywhere(alone, MOSS))).toEqual([["home"]]);
  });

  test("a tab closed everywhere leaves every pane that held it", () => {
    const panes = twoPanes();
    expect(shown(panes)).toEqual([
      ["home", "tendy:moss", "tendy:fern"],
      ["tendy:fern"],
    ]);
    expect(shown(closedEverywhere(panes, FERN))).toEqual([
      ["home", "tendy:moss"],
    ]);
  });

  test("an archived garden opens the garden above in the tab that closed when it was shown, or switches to it if already open; an inactive tab simply closes", () => {
    const shownAbove = archivedEverywhere(
      workspaceOf([FERN, SETTINGS], FERN),
      TendyId.spelled("fern"),
      MOSS,
    );
    expect([shown(shownAbove), focus(shownAbove)]).toEqual([
      [["tendy:moss", "settings"]],
      "tendy:moss",
    ]);

    const alreadyOpen = archivedEverywhere(
      workspaceOf([SETTINGS, FERN, MOSS], FERN),
      TendyId.spelled("fern"),
      MOSS,
    );
    expect([shown(alreadyOpen), focus(alreadyOpen)]).toEqual([
      [["settings", "tendy:moss"]],
      "tendy:moss",
    ]);

    const inactive = archivedEverywhere(
      workspaceOf([FERN, SETTINGS], SETTINGS),
      TendyId.spelled("fern"),
      HOME,
    );
    expect([shown(inactive), focus(inactive)]).toEqual([
      [["settings"]],
      "settings",
    ]);

    const withTerminal = archivedEverywhere(
      workspaceOf(
        [FERN, { kind: "terminal", tendy: TendyId.spelled("fern") }, SETTINGS],
        FERN,
      ),
      TendyId.spelled("fern"),
      HOME,
    );
    expect([shown(withTerminal), focus(withTerminal)]).toEqual([
      [["home", "settings"]],
      "home",
    ]);

    const terminalShown = archivedEverywhere(
      workspaceOf(
        [SETTINGS, FERN, { kind: "terminal", tendy: TendyId.spelled("fern") }],
        { kind: "terminal", tendy: TendyId.spelled("fern") },
      ),
      TendyId.spelled("fern"),
      MOSS,
    );
    expect([shown(terminalShown), focus(terminalShown)]).toEqual([
      [["settings", "tendy:moss"]],
      "tendy:moss",
    ]);
  });
});

describe("a tab's menu", () => {
  const wide = (): Workspace =>
    opened(
      opened(opened(opened(workspaceOf([HOME], HOME), MOSS), FERN), REED),
      SETTINGS,
    );

  test("Close others keeps only the clicked tab, Home included in what closes, and shows it; a tab alone changes nothing", () => {
    const open = wide();
    const kept = othersClosed(open, open.focus, FERN);
    expect(shown(kept)).toEqual([["tendy:fern"]]);
    expect(focus(kept)).toBe("tendy:fern");
    const home = othersClosed(open, open.focus, HOME);
    expect(shown(home)).toEqual([["home"]]);
    const alone = workspaceOf([MOSS], MOSS);
    expect(othersClosed(alone, alone.focus, MOSS)).toBe(alone);
    const homeAndOne = opened(workspaceOf([HOME], HOME), MOSS);
    expect(shown(othersClosed(homeAndOne, homeAndOne.focus, MOSS))).toEqual([
      ["tendy:moss"],
    ]);
  });

  test("Close to the right keeps the clicked tab and those before it; the active tab stays when it survives", () => {
    const open = opened(wide(), MOSS);
    const kept = rightClosed(open, open.focus, FERN);
    expect(shown(kept)).toEqual([["home", "tendy:moss", "tendy:fern"]]);
    expect(focus(kept)).toBe("tendy:moss");
    const handed = rightClosed(wide(), wide().focus, FERN);
    expect(focus(handed)).toBe("tendy:fern");
    const last = wide();
    expect(rightClosed(last, last.focus, SETTINGS)).toBe(last);
  });

  test("Close to the right closes Home too when it stands to the right", () => {
    const open = movedInto(wide(), { tab: HOME, from: 1 }, 1, null);
    expect(shown(open)).toEqual([
      ["tendy:moss", "tendy:fern", "tendy:reed", "settings", "home"],
    ]);
    expect(shown(rightClosed(open, open.focus, MOSS))).toEqual([
      ["tendy:moss"],
    ]);
  });

  test("the edits touch only the pane they were asked of, and focus it", () => {
    const panes = twoPanes();
    const [left, right] = leaves(panes.panes);
    const kept = othersClosed(panes, left!.id, MOSS);
    expect(shown(kept)).toEqual([["tendy:moss"], ["tendy:fern"]]);
    expect(kept.focus).toBe(left!.id);
    expect(othersClosed(panes, right!.id, FERN)).toBe(panes);
  });

  test("Close all closes the pane when there are others; in the last pane it leaves one tab showing Home", () => {
    const panes = twoPanes();
    const [left, right] = leaves(panes.panes);
    expect(shown(allClosed(panes, right!.id))).toEqual([
      ["home", "tendy:moss", "tendy:fern"],
    ]);
    expect(shown(allClosed(panes, left!.id))).toEqual([["tendy:fern"]]);
    const open = wide();
    const one = allClosed(open, open.focus);
    expect(shown(one)).toEqual([["home"]]);
    expect(focus(one)).toBe("home");
    expect(allClosed(one, one.focus)).toBe(one);
  });

  test("Close all in a last pane without Home leaves Home", () => {
    const window = opened(workspaceOf([MOSS], MOSS), FERN);
    const closed = allClosed(window, window.focus);
    expect([shown(closed), focus(closed)]).toEqual([[["home"]], "home"]);
  });
});

describe("panes", () => {
  test("split right puts the shown tab in a new pane beside it and focuses it; split down stacks it below", () => {
    const right = twoPanes();
    expect(right.panes.kind === "split" && right.panes.direction).toBe("row");
    expect(actives(right)).toEqual(["tendy:fern", "tendy:fern"]);
    expect(focusedLeaf(right).id).toBe(leaves(right.panes)[1]!.id);
    const down = splitDone(split(right, "bottom", ROOMY));
    expect(
      down.panes.kind === "split" &&
        down.panes.children[1]!.node.kind === "split" &&
        down.panes.children[1]!.node.direction,
    ).toBe("column");
    expect(leaves(down.panes)).toHaveLength(3);
  });

  test("a pane too narrow to halve refuses the split; one never measured splits", () => {
    expect(split(workspaceOf([HOME], HOME), "right", NARROW).kind).toBe(
      "narrow",
    );
    expect(
      split(workspaceOf([HOME], HOME), "bottom", { width: 1600, height: 600 })
        .kind,
    ).toBe("narrow");
    expect(
      split(workspaceOf([HOME], HOME), "right", { width: 0, height: 0 }).kind,
    ).toBe("split");
  });

  test("focus by number picks the nth pane in reading order; a number past the last does nothing", () => {
    const three = splitDone(split(twoPanes(), "bottom", ROOMY));
    const ids = leaves(three.panes).map((leaf) => leaf.id);
    expect(focusedAt(three, 0).focus).toBe(ids[0]!);
    expect(focusedAt(three, 2).focus).toBe(ids[2]!);
    expect(focusedAt(three, 5)).toBe(three);
  });

  test("closing a pane gives its space back to its neighbour, and what it held goes with it", () => {
    const panes = twoPanes();
    const [left, right] = leaves(panes.panes);
    const rightGone = paneClosed(panes, right!.id);
    expect(rightGone.panes.kind).toBe("leaf");
    expect(shown(rightGone)).toEqual([["home", "tendy:moss", "tendy:fern"]]);
    const leftGone = paneClosed(panes, left!.id);
    expect(shown(leftGone)).toEqual([["tendy:fern"]]);
    expect(paneClosed(leftGone, leftGone.focus)).toBe(leftGone);
  });

  test("closing a pane's last tab closes the pane", () => {
    const panes = twoPanes();
    const right = leaves(panes.panes)[1]!;
    const withReed = opened(panes, REED);
    const closed = closedIn(closedIn(withReed, right.id, REED), right.id, FERN);
    expect(shown(closed)).toEqual([["home", "tendy:moss", "tendy:fern"]]);
  });

  test("a divider moves its split's share, never past the least, and a double press evens it", () => {
    const panes = twoPanes();
    const moved = adjusted(panes, [], 0, 0.5, 0.4);
    expect(ratios(moved)).toEqual([1.5, 0.5]);
    const held = adjusted(panes, [], 0, 5, 0.4);
    expect(ratios(held)).toEqual([1.6, 0.4]);
    expect(ratios(evened(moved, []))).toEqual([1, 1]);
  });
});

describe("drops", () => {
  test("a tab dropped on each edge of another pane splits that pane on that side and leaves where it came from", () => {
    const one = opened(opened(workspaceOf([HOME], HOME), MOSS), FERN);
    const id = one.focus;
    for (const [edge, direction, first] of [
      ["left", "row", true],
      ["right", "row", false],
      ["top", "column", true],
      ["bottom", "column", false],
    ] as const) {
      const done = splitDone(
        splitWith(one, id, edge, { tab: MOSS, from: id }, ROOMY),
      );
      expect(done.panes.kind === "split" && done.panes.direction).toBe(
        direction,
      );
      expect(shown(done)).toEqual(
        first
          ? [["tendy:moss"], ["home", "tendy:fern"]]
          : [["home", "tendy:fern"], ["tendy:moss"]],
      );
      expect(focus(done)).toBe("tendy:moss");
    }
  });

  test("a pane's only tab cannot split its own pane", () => {
    const panes = twoPanes();
    const right = leaves(panes.panes)[1]!;
    expect(
      splitWith(panes, right.id, "left", { tab: FERN, from: right.id }, ROOMY)
        .kind,
    ).toBe("narrow");
  });

  test("a tab dropped in the middle of another pane moves there, before the tab it was dropped on; its old pane closes when emptied", () => {
    const panes = opened(twoPanes(), REED);
    const [left, right] = leaves(panes.panes);
    const moved = movedInto(
      panes,
      { tab: MOSS, from: left!.id },
      right!.id,
      REED,
    );
    expect(shown(moved)).toEqual([
      ["home", "tendy:fern"],
      ["tendy:fern", "tendy:moss", "tendy:reed"],
    ]);
    expect(focus(moved)).toBe("tendy:moss");
    const emptied = movedInto(
      moved,
      { tab: FERN, from: right!.id },
      left!.id,
      null,
    );
    expect(shown(emptied)).toEqual([
      ["home", "tendy:fern"],
      ["tendy:moss", "tendy:reed"],
    ]);
    const gone = movedInto(
      movedInto(emptied, { tab: MOSS, from: right!.id }, left!.id, null),
      { tab: REED, from: right!.id },
      left!.id,
      null,
    );
    expect(gone.panes.kind).toBe("leaf");
  });

  test("a row from the tree dropped in a pane opens there without leaving anywhere", () => {
    const panes = twoPanes();
    const left = leaves(panes.panes)[0]!;
    expect(
      shown(movedInto(panes, { tab: REED, from: null }, left.id, null))[0],
    ).toEqual(["home", "tendy:moss", "tendy:fern", "tendy:reed"]);
  });

  test("open beside splits right with the tab; when too narrow it opens in the next pane, or here when there is no other", () => {
    const one = opened(workspaceOf([HOME], HOME), MOSS);
    const beside = besideFocused(one, FERN, ROOMY);
    expect(beside.kind).toBe("beside");
    expect(shown(beside.workspace)).toEqual([
      ["home", "tendy:moss"],
      ["tendy:fern"],
    ]);
    const moved = besideFocused(one, HOME, ROOMY);
    expect(shown(moved.workspace)).toEqual([["tendy:moss"], ["home"]]);
    const narrow = besideFocused(one, FERN, NARROW);
    expect(narrow.kind).toBe("narrow");
    expect(shown(narrow.workspace)).toEqual([
      ["home", "tendy:moss", "tendy:fern"],
    ]);
    const next = besideFocused(focusedAt(twoPanes(), 0), REED, NARROW);
    expect(next.kind).toBe("beside");
    expect(shown(next.workspace)[1]).toEqual(["tendy:fern", "tendy:reed"]);
  });
});

describe("back and forward", () => {
  test("walk the focused pane's trail across its tabs, reopening one that was closed, and each pane keeps its own", () => {
    const one = opened(
      opened(opened(workspaceOf([HOME], HOME), MOSS), FERN),
      SETTINGS,
    );
    const closed = closedIn(one, one.focus, FERN);
    const back = walked(closed, -1, always, "nothing");
    expect(focus(back)).toBe("tendy:fern");
    expect(shown(back)[0]).toContain("tendy:fern");
    expect(focus(walked(back, -1, always, "nothing"))).toBe("tendy:moss");
    expect(
      focus(walked(walked(back, -1, always, "nothing"), 1, always, "nothing")),
    ).toBe("tendy:fern");
    const panes = splitDone(split(back, "right", ROOMY));
    expect(walked(panes, -1, always, "nothing")).toBe(panes);
    expect(focus(walked(focusedAt(panes, 0), -1, always, "nothing"))).toBe(
      "tendy:moss",
    );
  });

  test("between gardens, back and forward step in place, the mirror of stepping in: no tab is added", () => {
    const into = steppedTo(steppedTo(workspaceOf([HOME], HOME), MOSS), FERN);
    expect(shown(into)).toEqual([["tendy:fern"]]);
    const back = walked(into, -1, always, "nothing");
    expect([shown(back), focus(back)]).toEqual([
      [["tendy:moss"]],
      "tendy:moss",
    ]);
    const home = walked(back, -1, always, "nothing");
    expect([shown(home), focus(home)]).toEqual([[["home"]], "home"]);
    const forward = walked(home, 1, always, "nothing");
    expect([shown(forward), focus(forward)]).toEqual([
      [["tendy:moss"]],
      "tendy:moss",
    ]);
  });

  test("on a phone, Back to Home from a full trail keeps the tab you were on, so Forward returns to it", () => {
    const ended = Array.from({ length: TRAIL_CAP - 1 }, (_, index) =>
      garden(`ended-${index}`),
    );
    const full = opened(
      ended
        .slice(1)
        .reduce(
          (held, each) => opened(held, each),
          workspaceOf([ended[0]!], ended[0]!),
        ),
      SETTINGS,
    );
    expect(focusedLeaf(full).trail.entries).toHaveLength(TRAIL_CAP);
    const live = (tab: Subject) => tab.kind !== "tendy";
    const home = walked(full, -1, live, "Home");
    expect(focus(home)).toBe("home");
    expect(focus(walked(home, 1, live, "Home"))).toBe("settings");
  });

  test("a Tendy that is gone is walked past", () => {
    const one = opened(
      opened(opened(workspaceOf([HOME], HOME), MOSS), FERN),
      REED,
    );
    const live = (tab: Subject) => !sameTab(tab, FERN);
    expect(focus(walked(one, -1, live, "nothing"))).toBe("tendy:moss");
  });

  test("the trail: a visit after back drops the forward entries, and it is capped", () => {
    const same = (a: string, b: string) => a === b;
    const trail = visited(
      visited(visited(EMPTY_TRAIL, "a", same), "b", same),
      "c",
      same,
    );
    expect(visited(trail, "c", same)).toBe(trail);
    const back = stepped(trail, -1, always)!;
    expect(back.entry).toBe("b");
    expect(visited(back.trail, "d", same)).toEqual({
      entries: ["a", "b", "d"],
      at: 2,
    });
    expect(
      stepped(stepped(back.trail, -1, always)!.trail, -1, always),
    ).toBeNull();
    const long = Array.from(
      { length: TRAIL_CAP + 5 },
      (_, index) => `t${index}`,
    ).reduce(
      (held, entry) => pushed(held, entry),
      EMPTY_TRAIL as { entries: readonly string[]; at: number },
    );
    expect(long.entries).toHaveLength(TRAIL_CAP);
    expect(
      parseTrail({ entries: ["a"], at: 3 }, (value) =>
        typeof value === "string" ? value : null,
      ),
    ).toBeNull();
  });
});

describe("kept across a reload", () => {
  test("the layout reads back as it was written, the settings, archive, health and kit tabs too", () => {
    const panes = adjusted(
      splitDone(split(twoPanes(), "bottom", ROOMY)),
      [],
      0,
      0.25,
      0.2,
    );
    expect(workspaceRead(workspaceText(panes))).toEqual(panes);
    const pages = opened(
      opened(
        opened(opened(workspaceOf([HOME], HOME), SETTINGS), {
          kind: "archive",
        }),
        { kind: "health" },
      ),
      { kind: "kit" },
    );
    expect(workspaceRead(workspaceText(pages))).toEqual(pages);
  });

  test("a layout an older Tend kept, which still holds whether the gardens tree was shown, reads as it did", () => {
    const panes = twoPanes();
    const kept = workspaceText(panes).replace(
      '"minted":2',
      '"minted":2,"tree":"hidden"',
    );
    expect([kept.includes('"tree":"hidden"'), workspaceRead(kept)]).toEqual([
      true,
      panes,
    ] as never);
  });

  test("a Tendy's terminal tab reads back as its own tab, beside that Tendy's board", () => {
    const terminal: Subject = {
      kind: "terminal",
      tendy: TendyId.spelled("fern"),
    };
    const both = opened(opened(workspaceOf([HOME], HOME), FERN), terminal);
    expect(tabsOf(both)).toEqual([HOME, FERN, terminal]);
    expect(workspaceRead(workspaceText(both))).toEqual(both);
    expect(
      workspaceRead(
        workspaceText(both).replace(
          '"kind":"terminal","tendy":"fern"',
          '"kind":"terminal","tendy":"no spaces"',
        ),
      ),
    ).toBeNull();
  });

  test("anything that is not a layout reads as nothing", () => {
    expect(workspaceRead("not json")).toBeNull();
    expect(workspaceRead("{}")).toBeNull();
    const text = workspaceText(twoPanes());
    expect(
      workspaceRead(text.replace('"tendy":"moss"', '"tendy":"no spaces"')),
    ).toBeNull();
    expect(workspaceRead(text.replace('"minted":2', '"minted":1'))).toBeNull();
  });

  test("a kept layout that names a Tendy that is gone drops its tabs, and the panes left empty", () => {
    const panes = twoPanes();
    const live = (tab: Subject) => !sameTab(tab, FERN);
    const kept = pruned(panes, live);
    expect(shown(kept)).toEqual([["home", "tendy:moss"]]);
    expect(focus(kept)).toBe("home");
    const own = workspaceOf([FERN], FERN);
    expect(shown(pruned(own, live))).toEqual([["home"]]);
  });
});
