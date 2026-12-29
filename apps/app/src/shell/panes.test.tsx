import { connectedProgram, providerReply } from "../../test-support/providers";
import { heard, seen } from "../../test-support/logo";
import { frame, openMenu, tipSaid } from "../../test-support/dom";
import { WINDOW_REACH } from "../kit/offered";
import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import { NO_PALETTE_HISTORY } from "../../../../packages/view/src/palette-history";
import { TendyId, type Subject } from "../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { manualClock, seqIds } from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { DESK_SCREENS } from "../../test-support/screens";
import { answersBodies } from "../../test-support/pages";
import { GardenApp } from "../garden-app";
import { KeyboardSection } from "../settings/keyboard-section";
import { JumpPalette } from "../palette/palette";
import { paletteView } from "../../../../packages/view/src/palette";
import { homeOf } from "../../../../packages/view/src/index";
import { KEY_GROUPS, KEY_ROWS, SHORTCUTS } from "./keys";
import {
  HOME,
  opened,
  split,
  workspaceOf,
  workspaceText,
  type Workspace,
} from "./layout";
import {
  boardOfQuery,
  boardWindowAddress,
  MAIN_PLACE,
  ownWindowOpening,
} from "./own-window";
import { NOWHERE, type Opening } from "./tabs";
import {
  fakeScroll,
  stripsUnlaid,
  type FakeScroll,
} from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { revealInBrowser } from "../files/downloads";
import { NO_ALERTS } from "../asks/alerts";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const FERN = TendyId.spelled("t-fern");
const DUSK_OTTER = TendyId.spelled("t-dusk-otter");
const GONE = TendyId.spelled("t-gone");
const JUNIPER = TendyId.spelled("t-juniper");
const MOSS_TAB: Subject = { kind: "tendy", tendy: MOSS };
const FERN_TAB: Subject = { kind: "tendy", tendy: FERN };
const WILLOW_TAB: Subject = { kind: "tendy", tendy: DUSK_OTTER };
const SETTINGS_TAB: Subject = { kind: "settings" };

const NO_TRANSCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
};

type Outside = {
  readonly written: string[];
  readonly windows: Subject[];
  readonly titles: string[];
  readonly reloads: number[];
};

const sizedBy = (sizeOf: FakeScroll["sizeOf"]): FakeScroll => {
  const scroll = fakeScroll();
  scroll.sizeOf = sizeOf;
  return scroll;
};

const mounted = (stored: string | null) =>
  mountedOn(fixture(), stored, null, NO_TRANSCRIPT, sizedBy(stripsUnlaid));

const mountedOn = (
  data: Data,
  stored: string | null,
  windowRefusal: string | null,
  script: Script,
  scroll: FakeScroll,
) => {
  const outside: Outside = {
    written: [],
    windows: [],
    titles: [],
    reloads: [],
  };
  const opening: Opening = {
    start: workspaceOf([HOME], HOME),
    place: {
      read: () => stored,
      write: (text) => void outside.written.push(text),
    },
    windows: {
      open: (tab, title) => {
        outside.windows.push(tab);
        outside.titles.push(title);
        return Promise.resolve(windowRefusal);
      },
    },
    reload: () => void outside.reloads.push(1),
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [data],
  });
  const view = render(
    <GardenApp
      practice={null}
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={scroll}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null}
      overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
      platform="other"
    />,
  );
  return { view, client, outside };
};

const withTabs = (...tabs: readonly Subject[]): string =>
  workspaceText(opened(tabs.reduce(opened, workspaceOf([HOME], HOME)), HOME));

const body = () => within(document.body);
const panes = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-pane]"),
];
const shownIn = (pane: HTMLElement): string => pane.getAttribute("aria-label")!;
const tabsIn = (pane: HTMLElement): string[] =>
  pane.querySelector("[data-pane-strip]") === null
    ? [shownIn(pane)]
    : [...pane.querySelectorAll('[data-pane-strip] [role="tab"]')].map((tab) =>
        tab.textContent!.trim(),
      );
const focusedPane = (): HTMLElement =>
  document.querySelector("[data-pane-focused]") as HTMLElement;
const nameOf = (id: TendyId): string =>
  fixture().tendies.find((one) => one.id === id)!.name;
const gardenLine = (id: TendyId): HTMLElement => {
  const trees = body().queryAllByRole("tree", { name: "Gardens" });
  const inPane = trees.filter((tree) => focusedPane()?.contains(tree) === true);
  return ([...inPane, ...trees]
    .map((tree) =>
      within(tree).queryByRole("treeitem", {
        name: new RegExp(`^${nameOf(id)}`),
      }),
    )
    .find((line) => line !== null) ?? null) as HTMLElement;
};
const key = (
  target: Element,
  key: string,
  mods: { readonly metaKey?: boolean; readonly shiftKey?: boolean } = {},
) => act(async () => void fireEvent.keyDown(target, { key, ...mods }));
const cmd = (key: string, shiftKey = false) => ({
  key,
  metaKey: true,
  shiftKey,
});
const press = (
  target: Element,
  chord: {
    readonly key: string;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
  },
) => act(async () => void fireEvent.keyDown(target, chord));
const ready = () => waitFor(() => gardenLine(MOSS));
const calls = (client: ReturnType<typeof fakeClient>, name: string) =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);

describe("every key of the table, answered in the app", () => {
  test("⌘\\ splits right and ⌘⇧\\ splits down; ⌘1 and ⌘2 focus a pane by number; ⌘W closes the focused tab and then the pane it emptied", async () => {
    mounted(withTabs(MOSS_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    await press(document.body, cmd("\\"));
    expect(panes().map(tabsIn)).toEqual([["Home", "Moss"], ["Moss"]]);
    expect(focusedPane()).toBe(panes()[1]!);
    await press(document.body, cmd("\\", true));
    expect(panes()).toHaveLength(3);
    expect(document.querySelector("[data-split] [data-split]")).not.toBeNull();
    await press(document.body, cmd("1"));
    expect(focusedPane()).toBe(panes()[0]!);
    await press(document.body, cmd("3"));
    expect(focusedPane()).toBe(panes()[2]!);
    await press(document.body, cmd("w"));
    expect(panes()).toHaveLength(2);
    await press(document.body, cmd("w"));
    expect(panes()).toHaveLength(1);
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Moss"]);
  });

  test("⌘⇧] and ⌘⇧[ step through the focused pane's tabs; ⌘[ and ⌘] walk back and forward", async () => {
    mounted(withTabs(MOSS_TAB, FERN_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    fireEvent.click(body().getByRole("tab", { name: /Home/ }));
    fireEvent.click(gardenLine(FERN));
    expect(shownIn(panes()[0]!)).toBe("Fern");
    await press(document.body, cmd("["));
    expect(shownIn(panes()[0]!)).toBe("Home");
    await press(document.body, cmd("["));
    expect(shownIn(panes()[0]!)).toBe("Moss");
    await press(document.body, cmd("]"));
    expect(shownIn(panes()[0]!)).toBe("Home");
    await press(document.body, cmd("]", true));
    expect(shownIn(panes()[0]!)).toBe("Moss");
    await press(document.body, cmd("]", true));
    expect(shownIn(panes()[0]!)).toBe("Fern");
    await press(document.body, cmd("[", true));
    expect(shownIn(panes()[0]!)).toBe("Moss");
  });

  test("⌘, opens Settings from anywhere, a dialog too; ⌘⇧R reloads through the port", async () => {
    const { outside } = mounted(null);
    await ready();
    await press(document.body, cmd(","));
    expect(shownIn(panes()[0]!)).toBe("Settings");
    await press(document.body, cmd("r", true));
    expect(outside.reloads).toEqual([1]);
  });

  test("R renames the focused row's Tendy, ⌘E and ⌫ archive it, ⌘↵ opens it beside", async () => {
    const { client } = mounted(null);
    await ready();
    gardenLine(MOSS).focus();
    await key(gardenLine(MOSS), "r");
    expect(
      (
        within(gardenLine(MOSS)).getByRole("textbox", {
          name: "Tendy name",
        }) as HTMLInputElement
      ).value,
    ).toBe("Moss");
    await key(
      within(gardenLine(MOSS)).getByRole("textbox", { name: "Tendy name" }),
      "Escape",
    );
    await press(gardenLine(FERN), cmd("e"));
    await key(gardenLine(MOSS), "Backspace");
    expect(
      calls(client, "tendies.end").map(
        (input) => (input as { tendy: string }).tendy,
      ),
    ).toEqual([FERN, MOSS]);
    await press(gardenLine(MOSS), cmd("Enter"));
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Moss"]]);
  });

  test("the same keys act on a garden focused in the sidebar's tree", async () => {
    const { client } = mounted(null);
    await ready();
    const side = (id: TendyId) =>
      document.querySelector(
        `nav[aria-label="Gardens"] [data-garden="${id}"]`,
      ) as HTMLElement;
    await waitFor(() => side(MOSS));
    side(MOSS).focus();
    await key(side(MOSS), "r");
    expect(
      (
        within(side(MOSS)).getByRole("textbox", {
          name: "Tendy name",
        }) as HTMLInputElement
      ).value,
    ).toBe("Moss");
    await key(
      within(side(MOSS)).getByRole("textbox", { name: "Tendy name" }),
      "Escape",
    );
    await key(side(FERN), "Backspace");
    expect(
      calls(client, "tendies.end").map(
        (input) => (input as { tendy: string }).tendy,
      ),
    ).toEqual([FERN]);
    await press(side(MOSS), cmd("Enter"));
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Moss"]]);
  });

  test("R and ⌘E act on the garden in the focused pane when no row holds focus, R on its name in the strip even when its description names no head; Home is never archived", async () => {
    const { client } = mountedOn(
      {
        ...fixture(),
        descriptions: fixture().descriptions.map((one) =>
          one.tendy === MOSS
            ? {
                ...one,
                text: 'root = Stack("stack", [regions])\nregions = Regions()',
              }
            : one,
        ),
      },
      null,
      null,
      NO_TRANSCRIPT,
      sizedBy(stripsUnlaid),
    );
    await ready();
    await press(document.body, cmd("e"));
    expect(calls(client, "tendies.end")).toEqual([]);
    fireEvent.click(gardenLine(MOSS));
    await key(document.body, "r");
    expect(
      (
        within(
          document.querySelector<HTMLElement>("[data-garden-strip]")!,
        ).getByRole("textbox", { name: "Tendy name" }) as HTMLInputElement
      ).value,
    ).toBe("Moss");
  });

  test("Tab reaches the name in the strip; pressing it from the keyboard renames, and after Escape or Enter focus is back on the name", async () => {
    mounted(withTabs(MOSS_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    const strip = () =>
      within(document.querySelector<HTMLElement>("[data-garden-strip]")!);
    const name = () => strip().getByRole("button", { name: "Rename Moss" });
    const keyPress = () =>
      act(async () => void fireEvent.click(name(), { detail: 0 }));
    name().focus();
    await keyPress();
    await key(strip().getByRole("textbox", { name: "Tendy name" }), "Escape");
    await waitFor(() => expect(document.activeElement).toBe(name()));
    await keyPress();
    await key(strip().getByRole("textbox", { name: "Tendy name" }), "Enter");
    await waitFor(() => expect(document.activeElement).toBe(name()));
  });

  test("Home is never archived, even from a tab that names its Tendy", async () => {
    const homeTab: Subject = { kind: "tendy", tendy: JUNIPER };
    const { client } = mounted(
      workspaceText(opened(workspaceOf([HOME], HOME), homeTab)),
    );
    await waitFor(() => expect(shownIn(panes()[0]!)).not.toBe(""));
    await press(document.body, cmd("e"));
    expect(calls(client, "tendies.end")).toEqual([]);
  });

  test("a text box and an ask own the bare letters; a dialog owns the ⌘ chords but ⌘, and ⌘K's own toggle", async () => {
    mounted(null);
    await ready();
    const box = document.createElement("input");
    const ask = document.createElement("div");
    ask.dataset.ask = "a1";
    const card = document.createElement("button");
    ask.append(card);
    document.body.append(box, ask);
    await key(box, "r");
    await key(card, "r");
    expect(body().queryByRole("textbox", { name: "Tendy name" })).toBeNull();
    await press(box, cmd("\\"));
    expect(panes()).toHaveLength(2);
    await key(document.body, "c");
    const dialog = await body().findByRole("region", { name: /^New Tendy in/ });
    await press(dialog, cmd("\\"));
    expect(panes()).toHaveLength(2);
    await press(dialog, cmd("w"));
    expect(body().queryByRole("region", { name: /^New Tendy in/ })).toBeNull();
    await press(document.body, cmd(","));
    expect(shownIn(focusedPane())).toBe("Settings");
    box.remove();
    ask.remove();
  });
});

describe("one table, read three times", () => {
  test("the shortcuts fold behind one closed row saying how many there are, and pressing it shows them grouped under their names", () => {
    render(<KeyboardSection overlay={null} />);
    const fold = document.querySelector<HTMLDetailsElement>(
      "details[data-key-shortcuts]",
    )!;
    const summary = fold.querySelector("summary")!;
    const closed = [
      fold.open,
      summary.textContent,
      [...document.querySelectorAll("[data-key-row]")].every(
        (row) => row.closest("details") === fold,
      ),
    ];
    fireEvent.click(summary);
    expect([
      closed,
      fold.open,
      [...fold.querySelectorAll("[data-card-divider]")].map(
        (one) => one.textContent,
      ),
    ]).toEqual([
      [false, `Keyboard shortcuts${KEY_ROWS.length}`, true],
      true,
      [...KEY_GROUPS],
    ]);
  });

  test("the Keyboard section lists every row of the table, grouped, in the table's order", () => {
    render(<KeyboardSection overlay={null} />);
    for (const group of KEY_GROUPS) {
      const listed = [
        ...document.querySelectorAll(
          `[data-key-group="${group}"] [data-key-row]`,
        ),
      ].map((row) => [
        row.getAttribute("data-key-row"),
        heard(row.firstElementChild!),
      ]);
      expect(listed).toEqual(
        KEY_ROWS.filter((each) => each.group === group).map((each) => [
          each.keys.printed,
          each.words,
        ]),
      );
    }
    expect(document.querySelectorAll("[data-key-row]")).toHaveLength(
      KEY_ROWS.length,
    );
    expect(seen(document.querySelector('[data-key-row="T"]')!)).toBe(
      "[sprout]end[sprout]",
    );
  });

  test("⇧↵ New line and / Commands are listed under Composer, and neither is offered in the palette nor answered by any key handler", () => {
    render(<KeyboardSection overlay={null} />);
    const composer = [
      ...document.querySelectorAll(
        '[data-key-group="Composer"] [data-key-row]',
      ),
    ].map((row) => [
      row.getAttribute("data-key-row"),
      heard(row.firstElementChild!),
    ]);
    expect(composer.slice(-2)).toEqual([
      ["⇧↵", "New line"],
      ["/", "Commands"],
    ]);
    expect(
      SHORTCUTS.filter((each) => ["New line", "Commands"].includes(each.words)),
    ).toEqual([]);
  });

  test("the palette offers the table's pane and tab actions under Shell, printing the same keys, and runs them; one its Actions already hold is not listed twice", async () => {
    const data = fixture();
    const home = homeOf(data)!;
    const ran: string[] = [];
    const view = (query: string) =>
      paletteView(query, {
        data,
        home,
        onScreen: home.id,
        history: { rows: [], picks: [] },
        archived: [],
        now: FIXTURE_NOW,
        offered: WINDOW_REACH.offered,
        arrange: { split: true, window: true },
        moves: null,
        settings: [],
      });
    const drawn = render(
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={view("> split")}
        query="> split"
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={(command) => ran.push(JSON.stringify(command))}
        onClose={() => {}}
      />,
    );
    const shell = drawn.getByRole("group", { name: "Shell" });
    const rows = [...shell.querySelectorAll('[role="option"]')].map((row) => [
      row.querySelector("span:nth-child(2)")!.textContent,
      row.querySelector("[data-row-keys]")!.textContent,
    ]);
    expect(rows).toEqual(
      SHORTCUTS.filter((each) => each.words === "Split down").map((each) => [
        each.words,
        each.keys.printed,
      ]),
    );
    expect(
      within(drawn.getByRole("group", { name: "Actions" }))
        .getAllByRole("option")
        .map((row) => row.textContent),
    ).toEqual(["Split rightHome"]);
    fireEvent.click(within(shell).getAllByRole("option")[0]!);
    expect(ran).toEqual([JSON.stringify({ kind: "split", edge: "bottom" })]);
  });

  test("each of the composer's keys is listed on the Keyboard page, and all but the marks on a selection are offered in the palette and run as a composer command", () => {
    render(<KeyboardSection overlay={null} />);
    const composerRows = [
      ...document.querySelectorAll(
        '[data-key-group="Composer"] [data-key-row]',
      ),
    ].map((row) => row.getAttribute("data-key-row"));
    expect(composerRows).toEqual([
      "↵",
      "⌘↵",
      "Tab",
      "⌘S",
      "↑",
      "↓",
      "⌥↑",
      "⌥↓",
      "⌘B",
      "⌘I",
      "⌘E",
      "⌘K",
      "Esc",
      "⇧↵",
      "/",
    ]);
    cleanup();
    const data = fixture();
    const home = homeOf(data)!;
    const ran: string[] = [];
    const view = (query: string) =>
      paletteView(query, {
        data,
        home,
        onScreen: home.id,
        history: { rows: [], picks: [] },
        archived: [],
        now: FIXTURE_NOW,
        offered: WINDOW_REACH.offered,
        arrange: { split: true, window: true },
        moves: null,
        settings: [],
      });
    const drawn = render(
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={view("> effort")}
        query="> effort"
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={(command) => ran.push(JSON.stringify(command))}
        onClose={() => {}}
      />,
    );
    const shell = drawn.getByRole("group", { name: "Shell" });
    const rows = [...shell.querySelectorAll('[role="option"]')].map((row) => [
      row.querySelector("span:nth-child(2)")!.textContent,
      row.querySelector("[data-row-keys]")!.textContent,
    ]);
    expect(rows).toEqual([
      ["Raise the effort", "⌥↑"],
      ["Lower the effort", "⌥↓"],
    ]);
    fireEvent.click(within(shell).getAllByRole("option")[0]!);
    expect(ran).toEqual([
      JSON.stringify({
        kind: "composer",
        command: { kind: "effort", delta: 1 },
      }),
    ]);
    cleanup();
    const marks = render(
      <JumpPalette
        find={null}
        layout="panes"
        offered={offeredBy(EVERY_CALL)}
        draftingGarden={false}
        platform="other"
        view={view("> selection")}
        query="> selection"
        onQuery={() => {}}
        onRun={() => {}}
        onCommand={() => {}}
        onClose={() => {}}
      />,
    );
    expect(
      marks.queryAllByRole("option").map((row) => row.textContent),
    ).toEqual([]);
  });

  test("a Tendy's row in the palette opens beside on ⌘↵ and on ↵ in place of the garden in view", async () => {
    mounted(null);
    await ready();
    await press(document.body, cmd("k"));
    const field = body().getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    await act(
      async () => void fireEvent.change(field, { target: { value: "Fern" } }),
    );
    await press(field, cmd("Enter"));
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Fern"]]);
    await press(document.body, cmd("k"));
    const again = body().getByRole("combobox", {
      name: "Jump to a garden, a Tendy or a setting",
    });
    await act(
      async () => void fireEvent.change(again, { target: { value: "Moss" } }),
    );
    await key(again, "Enter");
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Moss"]]);
  });
});

describe("the layout, kept across a reload", () => {
  const twoPanes = (): Workspace => {
    const splitting = split(
      opened(opened(workspaceOf([HOME], HOME), MOSS_TAB), FERN_TAB),
      "right",
      { width: 0, height: 0 },
    );
    if (splitting.kind !== "split") throw new Error("the split was refused");
    return splitting.workspace;
  };

  test("a kept layout comes back as it was, and every change is written back", async () => {
    const { outside } = mounted(workspaceText(twoPanes()));
    await ready();
    expect(panes().map(tabsIn)).toEqual([["Home", "Moss", "Fern"], ["Fern"]]);
    await press(document.body, cmd("w"));
    expect(panes().map(tabsIn)).toEqual([["Home", "Moss", "Fern"]]);
    expect(outside.written.at(-1)).toContain('"kind":"leaf"');
    expect(outside.written.at(-1)).not.toContain('"kind":"split"');
  });

  test("a kept layout that names a Tendy that is gone drops its tab and the pane it emptied", async () => {
    const kept = split(
      opened(workspaceOf([HOME], HOME), { kind: "tendy", tendy: GONE }),
      "right",
      { width: 0, height: 0 },
    );
    if (kept.kind !== "split") throw new Error("the split was refused");
    mounted(workspaceText(kept.workspace));
    await ready();
    await waitFor(() => expect(panes()).toHaveLength(1));
    expect(tabsIn(panes()[0]!)).toEqual(["Home"]);
  });

  test("a reload reopens the pane on the garden it was showing, not on Home", async () => {
    mounted(
      workspaceText(
        opened(opened(workspaceOf([HOME], HOME), FERN_TAB), MOSS_TAB),
      ),
    );
    await ready();
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Fern", "Moss"]);
    await waitFor(() => expect(shownIn(panes()[0]!)).toBe("Moss"));
  });

  test("what is kept but is not a layout is not read", async () => {
    mounted("{ not a layout");
    await ready();
    expect(panes().map(tabsIn)).toEqual([["Home"]]);
  });
});

describe("a tab's menu", () => {
  const menuOf = async (tab: HTMLElement): Promise<HTMLElement> => {
    await act(async () => void fireEvent.contextMenu(tab));
    return await waitFor(() => body().getByRole("menu"));
  };
  const rows = (menu: HTMLElement): string[] =>
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent!.trim());
  const offRows = (menu: HTMLElement): string[] =>
    within(menu)
      .getAllByRole("menuitem")
      .filter((item) => item.getAttribute("aria-disabled") === "true")
      .map((item) => item.textContent!.trim());
  const pick = async (menu: HTMLElement, name: RegExp) =>
    act(
      async () =>
        void fireEvent.click(within(menu).getByRole("menuitem", { name })),
    );
  const wide = workspaceOf(
    [HOME, MOSS_TAB, FERN_TAB, { kind: "tendy", tendy: JUNIPER }],
    HOME,
  );
  const tabNamed = (pane: HTMLElement, name: string): HTMLElement =>
    within(pane).getByRole("tab", { name: new RegExp(`^${name}`) });

  test("a right-click opens Close tab with ⌘W, Close others, Close to the right and Close all; Close to the right keeps the clicked tab and those before it, and shows it when the shown tab closed", async () => {
    mounted(workspaceText(wide));
    await ready();
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Moss", "Fern", "Juniper"]);
    fireEvent.click(tabNamed(panes()[0]!, "Juniper"));
    const menu = await menuOf(tabNamed(panes()[0]!, "Moss"));
    expect(rows(menu)).toEqual([
      "Close tab⌘W",
      "Close others",
      "Close to the right",
      "Close all",
    ]);
    expect(offRows(menu)).toEqual([]);
    await pick(menu, /Close to the right/);
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Moss"]);
    expect(shownIn(panes()[0]!)).toBe("Moss");
  });

  test("Close tab closes the tab it was opened on, not the one shown; Close others keeps only the clicked tab and shows it", async () => {
    mounted(workspaceText(wide));
    await ready();
    await pick(await menuOf(tabNamed(panes()[0]!, "Moss")), /^Close tab/);
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Fern", "Juniper"]);
    expect(shownIn(panes()[0]!)).toBe("Home");
    fireEvent.click(tabNamed(panes()[0]!, "Juniper"));
    await pick(await menuOf(tabNamed(panes()[0]!, "Fern")), /Close others/);
    expect(tabsIn(panes()[0]!)).toEqual(["Fern"]);
    expect(shownIn(panes()[0]!)).toBe("Fern");
  });

  test("no tab is permanent: Home alone draws no strip to close it from, Close others closes Home too, and Close all leaves one tab showing Home", async () => {
    mounted(null);
    await ready();
    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    cleanup();
    mounted(withTabs(MOSS_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    const menu = await menuOf(tabNamed(panes()[0]!, "Moss"));
    expect(offRows(menu)).toEqual(["Close to the right"]);
    await pick(menu, /Close all/);
    expect(tabsIn(panes()[0]!)).toEqual(["Home"]);
  });

  test("Close all in one of two panes closes that pane and what it held", async () => {
    mounted(withTabs(MOSS_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    await press(document.body, cmd("\\"));
    expect(panes().map(tabsIn)).toEqual([["Home", "Moss"], ["Moss"]]);
    const lone = await menuOf(tabNamed(panes()[1]!, "Moss"));
    expect(offRows(lone)).toEqual([
      "Close others",
      "Close to the right",
      "Close all",
    ]);
    await key(document.body, "Escape");
    await pick(await menuOf(tabNamed(panes()[0]!, "Home")), /Close all/);
    expect(panes().map(tabsIn)).toEqual([["Moss"]]);
  });
});

describe("a board in a window of its own", () => {
  test("the jump's Open in its own window opens the shown board through the port, titled by the tab; a refusal says why", async () => {
    const { outside } = mountedOn(
      fixture(),
      withTabs(MOSS_TAB),
      "The browser refused to open the window.",
      {
        ...NO_TRANSCRIPT,
        "palette.history": () => answered(NO_PALETTE_HISTORY),
        "palette.record": (run) => answered({ recorded: run.row }),
      },
      sizedBy(stripsUnlaid),
    );
    await ready();
    fireEvent.click(gardenLine(MOSS));
    await press(document.body, cmd("k"));
    fireEvent.click(
      body().getByRole("option", { name: /Open in its own window/ }),
    );
    expect(outside.windows).toEqual([MOSS_TAB]);
    expect(outside.titles).toEqual(["Moss"]);
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("The browser refused to open the window."),
    );
    expect(panes().map(tabsIn)).toEqual([["Home", "Moss"]]);
  });

  test("once its window has opened, the tab leaves the pane it came from; Home's tab stays, and with the strip gone the jump's Open in its own window does the same", async () => {
    const { outside } = mounted(withTabs(MOSS_TAB));
    await ready();
    fireEvent.click(gardenLine(MOSS));
    await press(document.body, cmd("k"));
    fireEvent.click(
      body().getByRole("option", { name: /Open in its own window/ }),
    );
    expect(outside.windows).toEqual([MOSS_TAB]);
    await waitFor(() => expect(panes().map(tabsIn)).toEqual([["Home"]]));
    expect(shownIn(panes()[0]!)).toBe("Home");
    await press(document.body, cmd("k"));
    fireEvent.click(
      body().getByRole("option", { name: /Open in its own window/ }),
    );
    expect(outside.windows).toEqual([MOSS_TAB, HOME]);
    await act(async () => {});
    expect(panes().map(tabsIn)).toEqual([["Home"]]);
  });

  test("Split right from Jump sets a draft aside and splits the revealed workspace", async () => {
    mounted(null);
    await ready();
    fireEvent.click(
      within(body().getByRole("navigation", { name: "Gardens" })).getByRole(
        "button",
        { name: "New Tendy" },
      ),
    );
    const field = body().getByRole("textbox", { name: "What it is for" });
    fireEvent.input(field, { target: { value: "Check totals" } });
    await press(field, cmd("k"));
    fireEvent.click(body().getByRole("option", { name: /Split right/ }));
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Home"]]);
    expect(body().getByRole("button", { name: /^Resume / })).toBeDefined();
  });

  test("with one tab and no strip, the jump's Split right splits the pane, as ⌘\\ does", async () => {
    mounted(null);
    await ready();
    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    await press(document.body, cmd("k"));
    fireEvent.click(body().getByRole("option", { name: /Split right/ }));
    expect(panes().map(tabsIn)).toEqual([["Home"], ["Home"]]);
  });

  test("Settings and the Archive have no window of their own, on the strip or in the jump", async () => {
    mounted(null);
    await ready();
    await press(document.body, cmd(","));
    expect(
      within(panes()[0]!).queryByRole("button", {
        name: "Open in its own window",
      }),
    ).toBeNull();
    await press(document.body, cmd("k"));
    expect(
      body().queryByRole("option", { name: /Open in its own window/ }),
    ).toBeNull();
  });

  test("a window's address names its board, and the window opens on that board alone, kept apart from the main window's layout", () => {
    const address = boardWindowAddress(MOSS_TAB);
    expect(boardOfQuery(`?${address.query}`)).toEqual(MOSS_TAB);
    expect(boardOfQuery("?board=home")).toEqual(HOME);
    expect(boardOfQuery("?board=tendy%3Ano%20spaces")).toBeNull();
    expect(boardOfQuery("")).toBeNull();
    const keys: string[] = [];
    const world = {
      keptAt: (at: string) => (keys.push(at), NOWHERE),
      windows: { open: async () => null },
      reload: () => {},
    };
    const own = ownWindowOpening(`?${address.query}`, world);
    expect(own.start).toEqual(workspaceOf([MOSS_TAB], MOSS_TAB));
    const main = ownWindowOpening("", world);
    expect(main.start).toEqual(workspaceOf([HOME], HOME));
    expect(keys).toEqual([`${MAIN_PLACE}.tendy:t-moss`, MAIN_PLACE]);
  });
});

type Box = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

const laidOut = (boxOf: (element: HTMLElement) => Box | null) => {
  const real = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const box = boxOf(this);
    if (box === null) return real.call(this);
    return {
      ...box,
      x: box.left,
      y: box.top,
      right: box.left + box.width,
      bottom: box.top + box.height,
      toJSON: () => box,
    } as DOMRect;
  };
  return () => {
    HTMLElement.prototype.getBoundingClientRect = real;
  };
};

const PANE: Box = { left: 0, top: 0, width: 1000, height: 740 };

const onePaneGeometry = (element: HTMLElement): Box | null => {
  if (element.dataset.pane !== undefined) return PANE;
  if (element.dataset.paneStrip !== undefined)
    return { left: 0, top: 0, width: 1000, height: 40 };
  const tab = element.dataset.tabId;
  if (tab === undefined) return null;
  const at = [
    ...element.closest('[role="tablist"]')!.querySelectorAll("[data-tab-id]"),
  ].indexOf(element);
  return { left: 14 + at * 120, top: 4, width: 110, height: 32 };
};

const twoPaneGeometry = (element: HTMLElement): Box | null => {
  const pane = element.closest<HTMLElement>("[data-pane]");
  if (pane === null) return null;
  const width = 1000 / panes().length;
  const left = panes().indexOf(pane) * width;
  if (element.dataset.pane !== undefined)
    return { left, top: 0, width, height: 740 };
  if (element.dataset.paneStrip !== undefined)
    return { left, top: 0, width, height: 40 };
  const tab = element.dataset.tabId;
  if (tab === undefined) return null;
  const at = [
    ...element.closest('[role="tablist"]')!.querySelectorAll("[data-tab-id]"),
  ].indexOf(element);
  return { left: left + 14 + at * 120, top: 4, width: 110, height: 32 };
};

const drag = async (
  from: Element,
  to: { readonly x: number; readonly y: number },
) => {
  await act(
    async () =>
      void fireEvent.pointerDown(from, {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: 60,
        clientY: 20,
      }),
  );
  await act(
    async () =>
      void fireEvent.pointerMove(window, {
        pointerId: 1,
        clientX: to.x,
        clientY: to.y,
      }),
  );
};

const release = (to: { readonly x: number; readonly y: number }) =>
  act(
    async () =>
      void fireEvent.pointerUp(window, {
        pointerId: 1,
        clientX: to.x,
        clientY: to.y,
      }),
  );

describe("dragging a tab or a row into a pane", () => {
  const EDGES = [
    {
      edge: "right",
      at: { x: 990, y: 400 },
      order: [["Home", "Fern"], ["Moss"]],
    },
    {
      edge: "left",
      at: { x: 10, y: 400 },
      order: [["Moss"], ["Home", "Fern"]],
    },
    { edge: "top", at: { x: 500, y: 50 }, order: [["Moss"], ["Home", "Fern"]] },
    {
      edge: "bottom",
      at: { x: 500, y: 730 },
      order: [["Home", "Fern"], ["Moss"]],
    },
  ] as const;

  for (const { edge, at, order } of EDGES) {
    test(`a tab dropped on the ${edge} edge splits the pane there, washing that half while it is held`, async () => {
      const restore = laidOut(onePaneGeometry);
      try {
        mounted(withTabs(MOSS_TAB, FERN_TAB));
        await ready();
        fireEvent.click(gardenLine(MOSS));
        fireEvent.click(body().getByRole("tab", { name: /Home/ }));
        fireEvent.click(gardenLine(FERN));
        await drag(body().getByRole("tab", { name: /Moss/ }), at);
        expect(
          document
            .querySelector("[data-drop-target]")!
            .getAttribute("data-drop-target"),
        ).toBe(edge);
        expect(document.querySelector("[data-drag-ghost]")!.textContent).toBe(
          "Moss",
        );
        await release(at);
        expect(document.querySelector("[data-drop-target]")).toBeNull();
        expect(panes().map(tabsIn)).toEqual(order.map((each) => [...each]));
      } finally {
        restore();
      }
    });
  }

  test("a tab dropped in the middle of its own pane stays; a row from the tree dropped in the middle opens there", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      mounted(withTabs(MOSS_TAB));
      await ready();
      fireEvent.click(gardenLine(MOSS));
      fireEvent.click(body().getByRole("tab", { name: /Home/ }));
      await drag(body().getByRole("tab", { name: /Moss/ }), { x: 500, y: 400 });
      expect(
        document
          .querySelector("[data-drop-target]")!
          .getAttribute("data-drop-target"),
      ).toBe("into");
      await release({ x: 500, y: 400 });
      expect(panes().map(tabsIn)).toEqual([["Home", "Moss"]]);
      fireEvent.pointerDown(body().getByRole("tab", { name: /Home/ }), {
        button: 0,
        pointerId: 2,
      });
      fireEvent.pointerUp(window, { pointerId: 2 });
      fireEvent.click(body().getByRole("tab", { name: /Home/ }));
      await drag(gardenLine(FERN), { x: 500, y: 400 });
      await release({ x: 500, y: 400 });
      expect(panes().map(tabsIn)).toEqual([["Home", "Moss", "Fern"]]);
      expect(shownIn(panes()[0]!)).toBe("Fern");
    } finally {
      restore();
    }
  });

  test("a row from the tree dropped on an edge opens beside, and the press that ends a drag opens nothing", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      mounted(null);
      await ready();
      const row = gardenLine(FERN);
      await drag(row, { x: 990, y: 400 });
      await release({ x: 990, y: 400 });
      fireEvent.click(row);
      expect(panes().map(tabsIn)).toEqual([["Home"], ["Fern"]]);
    } finally {
      restore();
    }
  });

  test("a garden dragged from the sidebar opens beside on an edge, and the press that ends the drag opens nothing", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      mounted(null);
      await ready();
      const row = await waitFor(
        () =>
          document.querySelector(
            `nav[aria-label="Gardens"] [data-garden="${FERN}"]`,
          ) as HTMLElement,
      );
      await drag(row, { x: 990, y: 400 });
      expect(document.querySelector("[data-drag-ghost]")!.textContent).toBe(
        "Fern",
      );
      await release({ x: 990, y: 400 });
      fireEvent.click(row);
      expect(panes().map(tabsIn)).toEqual([["Home"], ["Fern"]]);
    } finally {
      restore();
    }
  });

  test("a pane's only tab never splits its own pane: every edge of it reads as dropping it back", async () => {
    const restore = laidOut(twoPaneGeometry);
    try {
      mounted(withTabs(MOSS_TAB));
      await ready();
      fireEvent.click(gardenLine(MOSS));
      await press(document.body, cmd("\\"));
      expect(panes().map(tabsIn)).toEqual([["Home", "Moss"], ["Moss"]]);
      await drag(within(panes()[1]!).getByRole("tab", { name: /Moss/ }), {
        x: 990,
        y: 400,
      });
      expect(
        document
          .querySelector("[data-drop-target]")!
          .getAttribute("data-drop-target"),
      ).toBe("into");
      await release({ x: 990, y: 400 });
      expect(panes()).toHaveLength(2);
    } finally {
      restore();
    }
  });

  test("a row let go outside the window opens nothing, and the press it ends does not open it either", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      const { outside } = mounted(null);
      await ready();
      const row = gardenLine(MOSS);
      await drag(row, { x: 500, y: 400 });
      await release({ x: 5000, y: 400 });
      fireEvent.click(row);
      expect(outside.windows).toEqual([]);
      expect(panes().map(tabsIn)).toEqual([["Home"]]);
    } finally {
      restore();
    }
  });

  test("a tab let go outside the window opens its board in a window of its own and leaves the main window", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      const { outside } = mounted(withTabs(MOSS_TAB));
      await ready();
      fireEvent.click(gardenLine(MOSS));
      await drag(body().getByRole("tab", { name: /Moss/ }), { x: 500, y: 400 });
      await release({ x: 5000, y: 400 });
      expect(outside.windows).toEqual([MOSS_TAB]);
      await waitFor(() => expect(panes().map(tabsIn)).toEqual([["Home"]]));
    } finally {
      restore();
    }
  });

  test("Escape lets go of a drag without dropping it", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      mounted(withTabs(MOSS_TAB));
      await ready();
      fireEvent.click(gardenLine(MOSS));
      await drag(body().getByRole("tab", { name: /Moss/ }), { x: 990, y: 400 });
      await key(document.body, "Escape");
      await release({ x: 990, y: 400 });
      expect(panes()).toHaveLength(1);
    } finally {
      restore();
    }
  });

  test("a pane too narrow to halve refuses the split and says so", async () => {
    const restore = laidOut((element) =>
      element.dataset.pane !== undefined
        ? { left: 0, top: 0, width: 700, height: 500 }
        : null,
    );
    try {
      mounted(null);
      await ready();
      await press(document.body, cmd("\\"));
      expect(panes()).toHaveLength(1);
      expect(
        document.querySelector("[data-board-refusal]")!.textContent,
      ).toContain("This pane is too narrow to split.");
    } finally {
      restore();
    }
  });
});

describe("closing and the dividers", () => {
  test("a pane's close press gives its room back; the divider between two panes drags their shares and a double press evens them", async () => {
    mounted(null);
    await ready();
    await press(document.body, cmd("\\"));
    const divider = body().getByRole("separator");
    (divider.parentElement as HTMLElement).getBoundingClientRect = () =>
      ({ width: 2000, height: 700 }) as DOMRect;
    fireEvent.pointerDown(divider, {
      button: 0,
      pointerId: 7,
      clientX: 500,
      clientY: 300,
    });
    expect(divider.hasAttribute("data-held")).toBe(true);
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 550, clientY: 300 });
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 550, clientY: 300 });
    const parts = () =>
      [...divider.parentElement!.children]
        .filter((child) => child !== divider)
        .map((child) => (child as HTMLElement).style.flexGrow);
    expect(parts()).toEqual(["1.05", "0.95"]);
    fireEvent.doubleClick(divider);
    expect(parts()).toEqual(["1", "1"]);
    fireEvent.click(
      within(panes()[1]!).getByRole("button", { name: "Close pane" }),
    );
    expect(panes()).toHaveLength(1);
    expect(body().queryByRole("separator")).toBeNull();
  });
});

describe("after archive", () => {
  const END_SCRIPT: Script = {
    ...NO_TRANSCRIPT,
    "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
  };

  test("archiving Willow opens its parent Moss, keeps Settings and offers Restore", async () => {
    mountedOn(
      fixture(),
      workspaceText(
        opened(workspaceOf([WILLOW_TAB], WILLOW_TAB), SETTINGS_TAB),
      ),
      null,
      END_SCRIPT,
      sizedBy(stripsUnlaid),
    );
    await waitFor(() =>
      expect(tabsIn(panes()[0]!)).toEqual(["Willow", "Settings"]),
    );
    fireEvent.click(body().getByRole("tab", { name: /Willow/ }));
    await waitFor(() => expect(shownIn(panes()[0]!)).toBe("Willow"));
    await press(document.body, cmd("e"));
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("Willow is archived."),
    );
    expect(tabsIn(panes()[0]!)).toEqual(["Moss", "Settings"]);
    expect(shownIn(panes()[0]!)).toBe("Moss");
    expect(body().getByRole("button", { name: "Restore" })).toBeDefined();
  });

  test("archiving Moss opens Home and keeps Settings", async () => {
    mountedOn(
      fixture(),
      workspaceText(opened(workspaceOf([MOSS_TAB], MOSS_TAB), SETTINGS_TAB)),
      null,
      END_SCRIPT,
      sizedBy(stripsUnlaid),
    );
    await waitFor(() =>
      expect(tabsIn(panes()[0]!)).toEqual(["Moss", "Settings"]),
    );
    fireEvent.click(body().getByRole("tab", { name: /Moss/ }));
    await waitFor(() => expect(shownIn(panes()[0]!)).toBe("Moss"));
    await press(document.body, cmd("e"));
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("Moss is archived."),
    );
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Settings"]);
    expect(shownIn(panes()[0]!)).toBe("Home");
  });

  test("closing Moss by hand selects the next Settings tab", async () => {
    mountedOn(
      fixture(),
      workspaceText(opened(workspaceOf([MOSS_TAB], MOSS_TAB), SETTINGS_TAB)),
      null,
      END_SCRIPT,
      sizedBy(stripsUnlaid),
    );
    await waitFor(() =>
      expect(tabsIn(panes()[0]!)).toEqual(["Moss", "Settings"]),
    );
    fireEvent.click(body().getByRole("tab", { name: /Moss/ }));
    await waitFor(() => expect(shownIn(panes()[0]!)).toBe("Moss"));
    fireEvent.click(body().getByRole("button", { name: "Close Moss" }));
    expect(tabsIn(panes()[0]!)).toEqual(["Settings"]);
    expect(shownIn(panes()[0]!)).toBe("Settings");
  });

  test("after Archive the keyboard is on what the pane now shows: the shown tab in the strip, or the garden's panel when there is no strip", async () => {
    mountedOn(
      fixture(),
      workspaceText(
        opened(workspaceOf([WILLOW_TAB], WILLOW_TAB), SETTINGS_TAB),
      ),
      null,
      END_SCRIPT,
      sizedBy(stripsUnlaid),
    );
    await waitFor(() =>
      expect(tabsIn(panes()[0]!)).toEqual(["Willow", "Settings"]),
    );
    fireEvent.click(body().getByRole("tab", { name: /Willow/ }));
    await press(document.body, cmd("e"));
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("Willow is archived."),
    );
    expect(document.activeElement).toBe(
      within(panes()[0]!).getByRole("tab", { name: /Moss/ }),
    );

    cleanup();
    mountedOn(
      fixture(),
      workspaceText(workspaceOf([MOSS_TAB], MOSS_TAB)),
      null,
      END_SCRIPT,
      sizedBy(stripsUnlaid),
    );
    await waitFor(() => expect(shownIn(panes()[0]!)).toBe("Moss"));
    expect(panes()[0]!.querySelector("[data-pane-strip]")).toBeNull();
    await press(document.body, cmd("e"));
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("Moss is archived."),
    );
    expect(document.activeElement).toBe(
      within(panes()[0]!).getByRole("tabpanel", { name: "Home" }),
    );
  });
});

describe("narrow pane presses in More", () => {
  type Room = {
    stripWidth: number;
    readonly tabWidth: number;
    readonly pressesWidth: number;
  };

  const sizedIn =
    (room: Room) =>
    (element: HTMLElement): Box | null => {
      if (element.dataset.paneStrip !== undefined)
        return { left: 0, top: 0, width: room.stripWidth, height: 40 };
      if (element.dataset.tabId !== undefined)
        return { left: 0, top: 4, width: room.tabWidth, height: 32 };
      if (
        element.tagName === "SPAN" &&
        element.parentElement?.dataset.paneStrip !== undefined &&
        element.querySelector("button") !== null &&
        !element.hasAttribute("data-pane-more")
      ) {
        return { left: 0, top: 6, width: room.pressesWidth, height: 28 };
      }
      return null;
    };

  const measuredAs = (room: Room) => ({
    restore: laidOut((element) =>
      element.dataset.pane === undefined
        ? null
        : { left: 0, top: 0, width: room.stripWidth, height: 740 },
    ),
    scroll: sizedBy(sizedIn(room)),
  });

  const openMore = async (trigger: HTMLElement) => {
    await act(async () => {
      openMenu(trigger);
      await frame();
    });
  };

  const chooseItem = async (name: RegExp) => {
    await act(async () => {
      fireEvent.click(body().getByRole("menuitem", { name }));
      await frame();
    });
  };

  test("the pane offers neither Split right nor Open in its own window: not beside the tabs of one pane or of two, not in More at a narrow pane, and Close pane stays", async () => {
    const GONE = [/^Split right/, /^Open in its own window/];
    const offered = (): readonly string[] =>
      [
        ...document.querySelectorAll(
          '[data-pane-strip] button, [role="menuitem"]',
        ),
      ]
        .map((one) => one.textContent ?? "")
        .filter((words) => GONE.some((gone) => gone.test(words)));
    const one = measuredAs({
      stripWidth: 1100,
      tabWidth: 120,
      pressesWidth: 370,
    });
    try {
      mountedOn(
        fixture(),
        withTabs(MOSS_TAB, FERN_TAB),
        null,
        NO_TRANSCRIPT,
        one.scroll,
      );
      await ready();
      expect(offered()).toEqual([]);
    } finally {
      one.restore();
    }

    cleanup();
    const wide = measuredAs({
      stripWidth: 1100,
      tabWidth: 120,
      pressesWidth: 370,
    });
    try {
      const twoPanes = split(
        opened(workspaceOf([HOME], HOME), MOSS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(opened(twoPanes.workspace, FERN_TAB)),
        null,
        NO_TRANSCRIPT,
        wide.scroll,
      );
      await ready();
      expect([
        offered(),
        within(
          focusedPane().querySelector<HTMLElement>("[data-pane-strip]")!,
        ).queryByRole("button", { name: "Close pane" }) !== null,
      ]).toEqual([[], true]);
    } finally {
      wide.restore();
    }

    cleanup();
    const narrow = measuredAs({
      stripWidth: 400,
      tabWidth: 140,
      pressesWidth: 120,
    });
    try {
      const twoPanes = split(
        opened(workspaceOf([HOME], HOME), MOSS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(opened(twoPanes.workspace, FERN_TAB)),
        null,
        NO_TRANSCRIPT,
        narrow.scroll,
      );
      await ready();
      await openMore(
        within(focusedPane()).getByRole("button", { name: /^More for Fern/ }),
      );
      expect([
        offered(),
        body().queryByRole("menuitem", { name: /^Close pane/ }) !== null,
      ]).toEqual([[], true]);
    } finally {
      narrow.restore();
    }
  });

  test("at a wide pane, Close pane sits beside the tabs; at a narrow pane it moves into the garden head's More and acts", async () => {
    const wide = measuredAs({
      stripWidth: 1100,
      tabWidth: 120,
      pressesWidth: 120,
    });
    try {
      const twoPanes = split(
        opened(workspaceOf([HOME], HOME), MOSS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(opened(twoPanes.workspace, FERN_TAB)),
        null,
        NO_TRANSCRIPT,
        wide.scroll,
      );
      await ready();
      const pane = focusedPane();
      const strip = pane.querySelector<HTMLElement>("[data-pane-strip]")!;
      expect(
        within(strip).getByRole("button", { name: "Close pane" }),
      ).toBeDefined();
      expect(
        within(strip).queryByRole("button", { name: "More for this pane" }),
      ).toBeNull();
      await openMore(within(pane).getByRole("button", { name: /^More for / }));
      expect(
        body().queryByRole("menuitem", { name: /^Close pane/ }),
      ).toBeNull();
    } finally {
      wide.restore();
    }

    cleanup();
    const narrowTwo = measuredAs({
      stripWidth: 400,
      tabWidth: 140,
      pressesWidth: 120,
    });
    try {
      const twoPanes = split(
        opened(workspaceOf([HOME], HOME), MOSS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(opened(twoPanes.workspace, FERN_TAB)),
        null,
        NO_TRANSCRIPT,
        narrowTwo.scroll,
      );
      await ready();
      const pane = focusedPane();
      const strip = pane.querySelector<HTMLElement>("[data-pane-strip]")!;
      expect(strip.className.split(" ")).toContain("flex-nowrap");
      expect(
        within(strip).queryByRole("button", { name: "Close pane" }),
      ).toBeNull();
      expect(
        within(strip).queryByRole("button", { name: "More for this pane" }),
      ).toBeNull();

      await openMore(
        within(pane).getByRole("button", { name: /^More for Fern/ }),
      );
      expect(
        body().getByRole("menu").querySelector('[role="separator"]'),
      ).not.toBeNull();
      expect(
        body()
          .getByRole("menuitem", { name: /^Close pane/ })
          .querySelector("svg"),
      ).not.toBeNull();
      await chooseItem(/^Close pane/);
      expect(panes()).toHaveLength(1);
    } finally {
      narrowTwo.restore();
    }
  });

  test("at a narrow pane showing Settings or a terminal, More sits at the tab row's end and holds the pane's presses", async () => {
    const narrow = measuredAs({
      stripWidth: 640,
      tabWidth: 140,
      pressesWidth: 220,
    });
    try {
      const twoPanes = split(
        opened(opened(workspaceOf([HOME], HOME), MOSS_TAB), SETTINGS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(
          opened(
            opened(opened(twoPanes.workspace, MOSS_TAB), FERN_TAB),
            SETTINGS_TAB,
          ),
        ),
        null,
        NO_TRANSCRIPT,
        narrow.scroll,
      );
      await ready();
      const pane = focusedPane();
      const strip = pane.querySelector<HTMLElement>("[data-pane-strip]")!;
      expect(strip.className.split(" ")).toContain("flex-nowrap");
      expect(
        within(strip).queryByRole("button", { name: "Close pane" }),
      ).toBeNull();
      const more = within(strip).getByRole("button", {
        name: "More for this pane",
      });
      expect(more.hasAttribute("title")).toBe(false);
      await openMore(more);
      expect(
        body()
          .getByRole("menuitem", { name: /^Close pane/ })
          .querySelector("svg"),
      ).not.toBeNull();
      await chooseItem(/^Close pane/);
      expect(panes()).toHaveLength(1);
    } finally {
      narrow.restore();
    }
  });

  test("the pane reads its width through the window's port again when it is resized: presses that no longer fit move into More, and come back when the room does", async () => {
    const room: Room = { stripWidth: 1100, tabWidth: 120, pressesWidth: 120 };
    const measured = measuredAs(room);
    try {
      const twoPanes = split(
        opened(workspaceOf([HOME], HOME), MOSS_TAB),
        "right",
        { width: 1600, height: 1000 },
      );
      if (twoPanes.kind !== "split") throw new Error("expected split");
      mountedOn(
        fixture(),
        workspaceText(opened(twoPanes.workspace, FERN_TAB)),
        null,
        NO_TRANSCRIPT,
        measured.scroll,
      );
      await ready();
      const strip = () =>
        focusedPane().querySelector<HTMLElement>("[data-pane-strip]")!;
      expect(
        within(strip()).getByRole("button", { name: "Close pane" }),
      ).toBeDefined();
      room.stripWidth = 300;
      act(() => measured.scroll.resize());
      expect(
        within(strip()).queryByRole("button", { name: "Close pane" }),
      ).toBeNull();
      expect(strip().className.split(" ")).toContain("flex-nowrap");
      room.stripWidth = 1100;
      act(() => measured.scroll.resize());
      expect(
        within(strip()).getByRole("button", { name: "Close pane" }),
      ).toBeDefined();
    } finally {
      measured.restore();
    }
  });
});

describe("a pane's tab row and the tab it shows", () => {
  test("the row brings the selected tab wholly into view when it is drawn, when another tab is selected and when the row's width changes", async () => {
    const scroll = sizedBy(stripsUnlaid);
    mountedOn(
      fixture(),
      withTabs(MOSS_TAB, FERN_TAB),
      null,
      NO_TRANSCRIPT,
      scroll,
    );
    await ready();
    const row = within(focusedPane()).getByRole("tablist");
    const broughtIn = (): readonly string[] => {
      const tabs = scroll.revealedAcross
        .filter((one) => one.row === row)
        .map((one) => one.element.textContent!.trim());
      scroll.revealedAcross.length = 0;
      return [...new Set(tabs)];
    };
    expect(broughtIn()).toEqual(["Home"]);
    await act(async () => {
      fireEvent.click(within(row).getByRole("tab", { name: /Moss/ }));
      await frame();
    });
    expect(broughtIn()).toEqual(["Moss"]);
    act(() => scroll.resize());
    expect(broughtIn()).toEqual(["Moss"]);
  });
});

describe("dragging a tab to reorder, split, or open outside", () => {
  test("dragging a tab over the tab row marks the insertion spot with a solid line, carries its tab glyph, and drops into the new order", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      mounted(withTabs(MOSS_TAB, SETTINGS_TAB));
      await ready();
      await drag(body().getByRole("tab", { name: /Settings/ }), {
        x: 140,
        y: 20,
      });
      const mark = document.querySelector<HTMLElement>("[data-drop-target]")!;
      expect(mark.getAttribute("data-drop-target")).toBe("tab");
      expect(mark.className).not.toMatch(/border-dashed|border-dotted/);
      expect(
        document
          .querySelector("[data-drag-ghost] svg")!
          .getAttribute("data-glyph"),
      ).toBe("settings");
      await release({ x: 140, y: 20 });
      expect(panes().map(tabsIn)).toEqual([["Home", "Settings", "Moss"]]);

      await drag(
        within(
          document.querySelector<HTMLElement>("[data-pane-strip]")!,
        ).getByRole("tab", { name: /Home/ }),
        { x: 450, y: 20 },
      );
      expect(
        document
          .querySelector("[data-drop-target]")!
          .getAttribute("data-drop-target"),
      ).toBe("tab");
      await release({ x: 450, y: 20 });
      expect(panes().map(tabsIn)).toEqual([["Settings", "Moss", "Home"]]);

      await drag(body().getByRole("tab", { name: /Moss/ }), { x: 190, y: 20 });
      await release({ x: 190, y: 20 });
      expect(panes().map(tabsIn)).toEqual([["Settings", "Moss", "Home"]]);
    } finally {
      restore();
    }
  });

  test("dragging Settings to a pane's left edge splits it there, while dropping Settings outside does not ask for a window of its own and a narrow pane does not offer to split", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      const { outside } = mounted(withTabs(MOSS_TAB, SETTINGS_TAB));
      await ready();
      await drag(body().getByRole("tab", { name: /Settings/ }), {
        x: 500,
        y: 400,
      });
      await release({ x: 5000, y: 400 });
      expect(outside.windows).toEqual([]);
      expect(panes().map(tabsIn)).toEqual([["Home", "Moss", "Settings"]]);

      await drag(body().getByRole("tab", { name: /Settings/ }), {
        x: 10,
        y: 400,
      });
      expect(
        document
          .querySelector("[data-drop-target]")!
          .getAttribute("data-drop-target"),
      ).toBe("left");
      await release({ x: 10, y: 400 });
      expect(panes().map(tabsIn)).toEqual([["Settings"], ["Home", "Moss"]]);
    } finally {
      restore();
    }

    cleanup();
    const narrow = laidOut((element) => {
      if (element.dataset.pane !== undefined)
        return { left: 0, top: 0, width: 640, height: 740 };
      if (element.dataset.paneStrip !== undefined)
        return { left: 0, top: 0, width: 640, height: 40 };
      if (element.dataset.tabId === undefined) return null;
      const at = [
        ...element
          .closest('[role="tablist"]')!
          .querySelectorAll("[data-tab-id]"),
      ].indexOf(element);
      return { left: 14 + at * 120, top: 4, width: 110, height: 32 };
    });
    try {
      mounted(withTabs(MOSS_TAB));
      await ready();
      await drag(body().getByRole("tab", { name: /Moss/ }), { x: 630, y: 400 });
      expect(
        document
          .querySelector("[data-drop-target]")!
          .getAttribute("data-drop-target"),
      ).toBe("into");
      await release({ x: 630, y: 400 });
      expect(panes()).toHaveLength(1);
    } finally {
      narrow();
    }
  });

  const EDGE = { x: 990, y: 400 };

  const WAYS_OUT = [
    { way: "Escape", out: (_tab: HTMLElement) => key(document.body, "Escape") },
    {
      way: "a pointer cancel",
      out: (_tab: HTMLElement) =>
        act(async () => void fireEvent.pointerCancel(window, { pointerId: 1 })),
    },
    {
      way: "a lost hold",
      out: (tab: HTMLElement) =>
        act(
          async () => void fireEvent.lostPointerCapture(tab, { pointerId: 1 }),
        ),
    },
  ] as const;

  for (const { way, out } of WAYS_OUT) {
    test(`a tab holds the pointer once it is dragged, not when it is pressed, and ${way} lets go of it so that a later release drops nothing`, async () => {
      const restore = laidOut(onePaneGeometry);
      try {
        mounted(withTabs(MOSS_TAB));
        await ready();
        fireEvent.click(gardenLine(MOSS));
        const tab = body().getByRole("tab", { name: /Moss/ });
        await act(
          async () =>
            void fireEvent.pointerDown(tab, {
              button: 0,
              pointerId: 1,
              pointerType: "mouse",
              clientX: 60,
              clientY: 20,
            }),
        );
        expect(tab.hasPointerCapture(1)).toBe(false);
        await act(
          async () =>
            void fireEvent.pointerMove(window, {
              pointerId: 1,
              clientX: EDGE.x,
              clientY: EDGE.y,
            }),
        );
        expect(tab.hasPointerCapture(1)).toBe(true);
        await out(tab);
        expect(tab.hasPointerCapture(1)).toBe(false);
        expect(document.querySelector("[data-drag-ghost]")).toBeNull();
        await release(EDGE);
        expect(panes()).toHaveLength(1);
      } finally {
        restore();
      }
    });
  }

  for (const pointerType of ["touch", "pen"] as const) {
    test(`a ${pointerType} on a garden's row or on a tab never starts a drag: a tap with a small wobble opens the garden`, async () => {
      const restore = laidOut(onePaneGeometry);
      try {
        mounted(withTabs(MOSS_TAB));
        await ready();
        const tap = async (target: HTMLElement) => {
          await act(
            async () =>
              void fireEvent.pointerDown(target, {
                button: 0,
                pointerId: 2,
                pointerType,
                clientX: 60,
                clientY: 20,
              }),
          );
          await act(
            async () =>
              void fireEvent.pointerMove(window, {
                pointerId: 2,
                pointerType,
                clientX: 70,
                clientY: 24,
              }),
          );
          expect(document.querySelector("[data-drag-ghost]")).toBeNull();
          expect(target.hasPointerCapture(2)).toBe(false);
          await act(
            async () =>
              void fireEvent.pointerUp(window, {
                pointerId: 2,
                pointerType,
                clientX: 70,
                clientY: 24,
              }),
          );
          fireEvent.click(target);
        };
        await tap(gardenLine(FERN));
        expect(shownIn(focusedPane())).toBe("Fern");
        await tap(body().getByRole("tab", { name: /Moss/ }));
        expect(shownIn(focusedPane())).toBe("Moss");
      } finally {
        restore();
      }
    });
  }

  test("a tab let go outside the window's box asks for its own window exactly once, though the hold is lost after the release", async () => {
    const restore = laidOut(onePaneGeometry);
    try {
      const { outside } = mounted(withTabs(MOSS_TAB));
      await ready();
      fireEvent.click(gardenLine(MOSS));
      const tab = body().getByRole("tab", { name: /Moss/ });
      await drag(tab, { x: 500, y: 400 });
      expect(tab.hasPointerCapture(1)).toBe(true);
      await release({ x: 5000, y: 400 });
      await act(
        async () => void fireEvent.lostPointerCapture(tab, { pointerId: 1 }),
      );
      await release({ x: 5000, y: 400 });
      expect(outside.windows).toEqual([MOSS_TAB]);
    } finally {
      restore();
    }
  });
});

const stepsOf = (pane: HTMLElement): HTMLElement =>
  pane.querySelector<HTMLElement>("[data-pane-steps]")!;
const arrowsOf = (pane: HTMLElement): readonly HTMLElement[] =>
  within(stepsOf(pane)).getAllByRole("button");
const saidBy = (
  pane: HTMLElement,
): readonly (readonly [string | null, boolean, boolean])[] =>
  arrowsOf(pane).map(
    (arrow) =>
      [
        arrow.getAttribute("aria-label"),
        arrow.getAttribute("aria-disabled") === "true",
        arrow.querySelector("svg") !== null,
      ] as const,
  );
const pressArrow = (pane: HTMLElement, which: 0 | 1) =>
  act(async () => void fireEvent.click(arrowsOf(pane)[which]!));
const END_SCRIPT_FOR_ARROWS: Script = {
  ...NO_TRANSCRIPT,
  "tendies.end": () => answered({ kind: "done", done: { ended: true } }),
};
const withoutMoss = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.filter((one) => one.id !== MOSS),
  descriptions: data.descriptions.filter((one) => one.tendy !== MOSS),
});

describe("the back and forward arrows", () => {
  test("a pane with one tab and no strip still shows both arrows; at the trail's start both are there, unable, and say so with their key", async () => {
    mounted(null);
    await ready();

    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    expect(saidBy(panes()[0]!)).toEqual([
      ["Nothing to go back to", true, true],
      ["Nothing to go forward to", true, true],
    ]);
    await pressArrow(panes()[0]!, 0);
    expect(shownIn(panes()[0]!)).toBe("Home");
  });

  test("each arrow names where it lands by its tab's name, and a press lands there as its key does: start, middle and end of the trail", async () => {
    mounted(null);
    await ready();
    fireEvent.click(gardenLine(MOSS));
    fireEvent.click(gardenLine(FERN));
    expect(shownIn(panes()[0]!)).toBe("Fern");
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Moss", false],
      ["Nothing to go forward to", true],
    ]);

    await pressArrow(panes()[0]!, 0);
    expect(shownIn(panes()[0]!)).toBe("Moss");
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Home", false],
      ["Forward to Fern", false],
    ]);

    await pressArrow(panes()[0]!, 0);
    expect(shownIn(panes()[0]!)).toBe("Home");
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Nothing to go back to", true],
      ["Forward to Moss", false],
    ]);

    await pressArrow(panes()[0]!, 1);
    const forwardByPress = shownIn(panes()[0]!);
    await press(document.body, cmd("["));
    await press(document.body, cmd("]"));
    const forwardByKey = shownIn(panes()[0]!);
    await pressArrow(panes()[0]!, 0);
    const backByPress = shownIn(panes()[0]!);
    await press(document.body, cmd("]"));
    await press(document.body, cmd("["));
    const backByKey = shownIn(panes()[0]!);
    expect([forwardByPress, forwardByKey, backByPress, backByKey]).toEqual([
      "Moss",
      "Moss",
      "Home",
      "Home",
    ]);
  });

  test("an arrow says its whole sentence in the app's own tip on keyboard focus, and carries no system tip", async () => {
    mounted(null);
    await ready();
    fireEvent.click(gardenLine(MOSS));
    const back = arrowsOf(panes()[0]!)[0]!;
    fireEvent.focus(back);
    expect([
      tipSaid(await body().findByRole("tooltip")),
      back.hasAttribute("title"),
    ]).toEqual([["Back to Home", "⌘["], false]);
  });

  test("two panes each walk their own trail, and an arrow in the pane not focused walks that pane", async () => {
    mounted(null);
    await ready();
    fireEvent.click(gardenLine(MOSS));
    await press(document.body, cmd("\\"));
    expect(panes().map(shownIn)).toEqual(["Moss", "Moss"]);
    fireEvent.click(gardenLine(FERN));
    expect(panes().map(shownIn)).toEqual(["Moss", "Fern"]);

    expect(saidBy(panes()[0]!).map(([label]) => label)).toEqual([
      "Back to Home",
      "Nothing to go forward to",
    ]);
    expect(saidBy(panes()[1]!).map(([label]) => label)).toEqual([
      "Back to Moss",
      "Nothing to go forward to",
    ]);

    await pressArrow(panes()[0]!, 0);
    expect(panes().map(shownIn)).toEqual(["Home", "Fern"]);
    expect(focusedPane()).toBe(panes()[0]!);
  });

  test("a step over a Tendy that has ended is skipped, and the arrow names where it really lands", async () => {
    const { client } = mounted(null);
    await ready();
    fireEvent.click(gardenLine(MOSS));
    fireEvent.click(gardenLine(FERN));
    await act(async () => {
      client.show(withoutMoss(fixture()));
      await frame();
    });

    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Home", false],
      ["Nothing to go forward to", true],
    ]);
    await pressArrow(panes()[0]!, 0);
    expect(shownIn(panes()[0]!)).toBe("Home");
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Nothing to go back to", true],
      ["Forward to Fern", false],
    ]);
  });

  test("a tab closed since it was shown is still in the trail: the arrow names it, and a press opens it again", async () => {
    mounted(withTabs(MOSS_TAB, FERN_TAB));
    await ready();
    fireEvent.click(body().getByRole("tab", { name: /Fern/ }));
    fireEvent.click(body().getByRole("tab", { name: /Home/ }));
    fireEvent.click(body().getByRole("button", { name: "Close Fern" }));
    expect(tabsIn(panes()[0]!)).toEqual(["Home", "Moss"]);
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Fern", false],
      ["Nothing to go forward to", true],
    ]);
    await pressArrow(panes()[0]!, 0);
    expect([shownIn(panes()[0]!), tabsIn(panes()[0]!)]).toEqual([
      "Fern",
      ["Fern", "Moss"],
    ]);
  });

  test("a garden archived since it was shown is skipped, and no arrow names it", async () => {
    mountedOn(
      fixture(),
      null,
      null,
      END_SCRIPT_FOR_ARROWS,
      sizedBy(stripsUnlaid),
    );
    await ready();
    fireEvent.click(gardenLine(MOSS));
    fireEvent.click(gardenLine(FERN));
    await press(document.body, cmd("e"));
    await waitFor(() =>
      expect(
        document.querySelector("[data-board-refusal]")?.textContent,
      ).toContain("Fern is archived."),
    );
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Moss", false],
      ["Nothing to go forward to", true],
    ]);
    await pressArrow(panes()[0]!, 0);
    expect(shownIn(panes()[0]!)).toBe("Moss");
    expect(saidBy(panes()[0]!).map(([label]) => label)).toEqual([
      "Back to Home",
      "Forward to Home",
    ]);
  });

  test("after a restart the trail is where it was left: the arrows name the same tabs, and a press lands there", async () => {
    const { outside } = mounted(null);
    await ready();
    fireEvent.click(gardenLine(MOSS));
    fireEvent.click(gardenLine(FERN));
    await pressArrow(panes()[0]!, 0);
    const left = outside.written.at(-1)!;
    cleanup();

    mounted(left);
    await ready();
    expect(shownIn(panes()[0]!)).toBe("Moss");
    expect(
      saidBy(panes()[0]!).map(([label, unable]) => [label, unable]),
    ).toEqual([
      ["Back to Home", false],
      ["Forward to Fern", false],
    ]);
    await pressArrow(panes()[0]!, 1);
    expect(shownIn(panes()[0]!)).toBe("Fern");
  });
});
