import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { lines } from "../../../../packages/kit/src/part";
import {
  RegionId,
  TendyId,
  type Subject,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { frame } from "../../test-support/dom";
import { shellDragsFrom } from "../../test-support/drag-region";
import { pageAt } from "../../test-support/page";
import { MAC } from "../../test-support/screens";
import { fakeScroll, stripsUnlaid } from "../../test-support/scroll";
import {
  CANVAS_IN_PX,
  firstCamera,
  reachOf,
} from "../descriptions/parts/conversation/camera";
import { openingOf, type OpenTab } from "./tabs";

afterEach(cleanup);

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const DUSK_OTTER = TendyId.spelled("t-dusk-otter");

const MOSS_TAB: OpenTab = { kind: "tendy", tendy: MOSS };

const REGIONS_ONLY = lines(
  'root = Stack("stack", [regions])',
  "regions = Regions()",
);

const describedAs = (data: Data, tendy: TendyId, text: string): Data => ({
  ...data,
  descriptions: data.descriptions.map((one) =>
    one.tendy === tendy ? { ...one, text } : one,
  ),
});

const withoutMoss = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.filter((one) => one.id !== MOSS),
  descriptions: data.descriptions.filter((one) => one.tendy !== MOSS),
});

const TENDIES_REGION = {
  id: RegionId.spelled("tendies"),
  title: "Tendies",
  component: "tendies",
  source: { name: "garden.tendies", params: {} },
};

const withTendies = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === MOSS
      ? {
          ...one,
          board: {
            ...one.board,
            template: {
              ...one.board.template,
              regions: [...one.board.template.regions, TENDIES_REGION],
            },
          },
        }
      : one,
  ),
});

const renamed = (data: Data, name: string): Data => ({
  ...data,
  tendies: data.tendies.map((one) =>
    one.id === MOSS ? { ...one, name } : one,
  ),
});

const shell = async (tabs: readonly OpenTab[], active: Subject, data: Data) => {
  const scroll = fakeScroll();
  scroll.sizeOf = stripsUnlaid;
  const mount = pageAt("panes", openingOf(tabs, active), data, scroll, {});
  await act(async () => frame());
  await act(async () => frame());
  return { ...mount, view: within(document.body) };
};

const shown = async (data: Data) => {
  const { client } = await shell([MOSS_TAB], MOSS_TAB, fixture());
  await act(async () => {
    client.show(data);
    await frame();
  });
};

const pane = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-pane]")!;
const tabNames = (): string[] =>
  [
    ...document.querySelectorAll(
      '[role="tablist"][aria-label="Gardens and Tendies"] [role="tab"]',
    ),
  ].map((tab) => tab.textContent!.trim());
const selected = (): string =>
  document
    .querySelector('[role="tab"][aria-selected="true"]')
    ?.textContent?.trim() ?? pane().getAttribute("aria-label")!;
const boardShown = (name: string): HTMLElement =>
  within(document.body).getByRole("tabpanel", { name });
const growing = (name: string): HTMLElement =>
  within(
    within(document.body).getByRole("region", { name: "Growing here" }),
  ).getByRole("button", { name });

describe("the garden shell", () => {
  test("arrow keys and the next-tab shortcut keep the selected tab and keyboard focus together", async () => {
    const { view } = await shell([MOSS_TAB], { kind: "home" }, fixture());
    const home = view.getByRole("tab", { name: "Home" });
    const moss = view.getByRole("tab", { name: "Moss" });
    home.focus();
    for (const [key, destination] of [
      ["ArrowRight", moss],
      ["ArrowRight", home],
      ["ArrowLeft", moss],
      ["Home", home],
      ["End", moss],
    ] as const) {
      await act(
        async () => void fireEvent.keyDown(document.activeElement!, { key }),
      );
      expect(document.activeElement).toBe(destination);
      expect(destination.getAttribute("aria-selected")).toBe("true");
    }
    await act(
      async () =>
        void fireEvent.keyDown(moss, {
          key: "]",
          metaKey: true,
          shiftKey: true,
        }),
    );
    expect(selected()).toBe("Home");
    expect(document.activeElement).toBe(home);
  });

  test("Enter and Space on an inactive tab's Close use native button activation without selecting the tab", async () => {
    const { view } = await shell(
      [MOSS_TAB, { kind: "settings" }],
      { kind: "home" },
      fixture(),
    );
    const close = view.getByRole("button", { name: "Close Moss" });
    await act(async () => close.focus());
    for (const key of ["Enter", " "])
      expect(fireEvent.keyDown(close, { key })).toBe(true);
    expect(selected()).toBe("Home");
    await act(async () => void fireEvent.click(close));
    expect(tabNames()).toEqual(["Home", "Settings"]);
    expect(document.activeElement).toBe(
      view.getByRole("tab", { name: "Home" }),
    );
  });
  test("opens on Home alone: with one tab and no split there is no strip, so the garden's head is the first thing in the paper", async () => {
    await shell([], { kind: "home" }, fixture());

    expect(document.querySelector("[data-pane-strip]")).toBeNull();
    expect(tabNames()).toEqual([]);
    expect(
      within(boardShown("Home")).getByRole("heading", { name: "Home" }),
    ).toBeDefined();
    for (const doubled of [
      /Jump to a garden, a Tendy or a setting/,
      /^Settings$/,
      /^New Tendy$/,
      /^Split right$/,
    ])
      expect(
        within(pane()).queryByRole("button", { name: doubled }),
      ).toBeNull();
    expect(pane().querySelector("nav, aside")).toBeNull();
  });

  test("a second tab brings the strip: the tabs alone, with no press beside them in one pane; nothing the frame already holds", async () => {
    await shell([MOSS_TAB], MOSS_TAB, fixture());
    const strip = document.querySelector<HTMLElement>("[data-pane-strip]")!;

    expect(tabNames()).toEqual(["Home", "Moss"]);
    const presses = within(strip)
      .getAllByRole("button")
      .filter(
        (press) =>
          press.getAttribute("role") !== "tab" &&
          press.closest('[role="tablist"]') === null,
      );
    expect(presses).toEqual([]);
    for (const doubled of [
      /Jump to a garden, a Tendy or a setting/,
      /^Settings$/,
      /^New Tendy$/,
    ])
      expect(
        within(pane()).queryByRole("button", { name: doubled }),
      ).toBeNull();
  });

  test("pressing a Tendy's row on Home steps into its garden in place, with no strip; with its tab already open it goes back to that tab, not a second one", async () => {
    await shell([], { kind: "home" }, fixture());

    fireEvent.click(growing("Moss"));
    await act(async () => frame());
    expect([tabNames(), selected()]).toEqual([[], "Moss"]);
    expect(
      within(boardShown("Moss")).getByRole("heading", { name: "Moss" }),
    ).toBeDefined();
    cleanup();

    await shell([MOSS_TAB], { kind: "home" }, fixture());
    expect(boardShown("Home")).toBeDefined();
    fireEvent.click(growing("Moss"));
    await act(async () => frame());
    expect(tabNames()).toEqual(["Home", "Moss"]);
    expect(selected()).toBe("Moss");
  });

  test("the gardens list keeps its place across tabs: a garden folded stays folded, and the garden you were last in is marked until its tab closes, on its own line or on the folded garden that holds it", async () => {
    const { view } = await shell(
      [{ kind: "tendy", tendy: DUSK_OTTER }],
      { kind: "home" },
      describedAs(fixture(), JUNIPER, REGIONS_ONLY),
    );
    const line = (id: TendyId) =>
      document.querySelector(
        `[data-region-part="gardens"] [data-garden="${id}"]`,
      ) as HTMLElement | null;
    const marked = () =>
      [
        ...document.querySelectorAll(
          '[data-region-part="gardens"] [aria-current="true"]',
        ),
      ].map((each) => each.getAttribute("data-garden"));

    expect(marked()).toEqual([]);
    fireEvent.click(line(DUSK_OTTER)!);
    await act(async () => frame());
    expect(selected()).toBe("Willow");

    fireEvent.click(view.getByRole("tab", { name: /Home/ }));
    await act(async () => frame());
    expect(marked()).toEqual([DUSK_OTTER]);

    fireEvent.click(within(line(MOSS)!).getByRole("button", { name: "Fold" }));
    expect(marked()).toEqual([MOSS]);
    fireEvent.click(view.getByRole("tab", { name: /Willow/ }));
    fireEvent.click(view.getByRole("tab", { name: /Home/ }));
    await act(async () => frame());
    expect(line(DUSK_OTTER)).toBeNull();
    expect(marked()).toEqual([MOSS]);

    fireEvent.click(view.getByRole("button", { name: "Close Willow" }));
    await act(async () => frame());
    expect(marked()).toEqual([]);
  });

  test("pressing a Tendy's row opens that Tendy's garden in place of the garden in view", async () => {
    await shell(
      [MOSS_TAB],
      MOSS_TAB,
      describedAs(withTendies(fixture()), MOSS, REGIONS_ONLY),
    );

    fireEvent.click(
      document.querySelector(
        `[data-region-part="tendies"] [data-tendy-mark="${DUSK_OTTER}"]`,
      )!,
    );
    await act(async () => frame());
    expect(tabNames()).toEqual(["Home", "Willow"]);
    expect(selected()).toBe("Willow");
    expect(
      within(boardShown("Willow")).getByRole("heading", { name: "Willow" }),
    ).toBeDefined();
  });

  test("a tab for a Tendy the data does not hold yet says it has no board yet", async () => {
    const sprout: OpenTab = { kind: "tendy", tendy: TendyId.spelled("sprout") };
    const { view } = await shell([sprout], sprout, fixture());

    expect(selected()).toBe("A Tendy");
    expect(
      within(view.getByRole("tabpanel")).getByText("A Tendy has no board yet."),
    ).toBeDefined();
  });

  test("Settings opens in a tab of its own, drawn by what the shell is given, and closes back to Home", async () => {
    const { view } = await shell(
      [{ kind: "settings" }],
      { kind: "settings" },
      fixture(),
    );

    expect(tabNames()).toEqual(["Home", "Settings"]);
    expect(selected()).toBe("Settings");
    expect(
      boardShown("Settings").querySelector("[data-settings]"),
    ).not.toBeNull();
    expect(document.querySelector("[data-described]")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Close Settings" }));
    await act(async () => frame());
    expect(tabNames()).toEqual([]);
    expect(document.querySelector("[data-settings]")).toBeNull();
  });

  test("a Tendy's terminal opens in a tab of its own named for the Tendy, with the terminal glyph, drawn by what the shell is given, and has no board", async () => {
    const terminal: OpenTab = { kind: "terminal", tendy: MOSS };
    const { view } = await shell([MOSS_TAB, terminal], terminal, fixture());

    expect(tabNames()).toEqual(["Home", "Moss", "Terminal · Moss"]);
    expect(selected()).toBe("Terminal · Moss");
    expect(
      boardShown("Terminal · Moss").querySelector(
        `[data-terminal-seat="${MOSS}"]`,
      ),
    ).not.toBeNull();
    expect(document.querySelector("[data-described]")).toBeNull();
    expect(
      document
        .querySelector('[role="tab"][aria-selected="true"] svg')
        ?.classList.contains("lucide-terminal"),
    ).toBe(true);

    fireEvent.click(
      view.getByRole("button", { name: "Close Terminal · Moss" }),
    );
    await act(async () => frame());
    expect(tabNames()).toEqual(["Home", "Moss"]);
  });

  test("closing the open tab goes back to Home", async () => {
    const { view } = await shell([MOSS_TAB], MOSS_TAB, fixture());

    fireEvent.click(view.getByRole("button", { name: "Close Moss" }));
    await act(async () => frame());
    expect(tabNames()).toEqual([]);
    expect(boardShown("Home")).toBeDefined();
  });

  test("a tab reads its Tendy's name as the data has it now, not the name it was opened with", async () => {
    await shown(renamed(fixture(), "Moss, take two"));

    expect(tabNames()).toEqual(["Home", "Moss, take two"]);
    expect(boardShown("Moss, take two")).toBeDefined();
  });

  test("a tab whose Tendy has left says so in plain words", async () => {
    await shown(withoutMoss(fixture()));
    const panel = await waitFor(() =>
      within(document.body).getByRole("tabpanel"),
    );

    expect(panel.textContent).toContain(
      "Moss is no longer here. It may have been archived.",
    );
    expect(panel.textContent).not.toContain("has no board yet");
  });

  test("a tab whose Tendy has left offers the Archive, which opens in a tab of its own, drawn by what the shell is given", async () => {
    await shown(withoutMoss(fixture()));
    const open = await waitFor(() =>
      within(within(document.body).getByRole("tabpanel")).getByRole("button", {
        name: "Open the Archive",
      }),
    );
    expect(open.querySelector("svg")).not.toBeNull();

    fireEvent.click(open);
    await act(async () => frame());
    expect(tabNames()).toEqual(["Home", "Moss", "Archive"]);
    expect(selected()).toBe("Archive");
    expect(
      boardShown("Archive").querySelector("[data-page-header]"),
    ).not.toBeNull();
    fireEvent.click(
      within(document.body).getByRole("button", { name: "Close Archive" }),
    );
    await act(async () => frame());
    expect(tabNames()).toEqual(["Home", "Moss"]);
  });
});

describe("the frame's top strip in the desktop window", () => {
  const sideNav = (): HTMLElement =>
    within(document.body).getByRole("navigation", { name: "Gardens" });
  const columnBox = (
    scroll: ReturnType<typeof fakeScroll>,
    open: { readonly x: number; readonly y: number },
    folded: { readonly x: number; readonly y: number },
  ) => {
    scroll.boxOf = (element) => {
      const side =
        document.querySelector<HTMLElement>("[data-side]")?.dataset.side;
      const at =
        element.matches("[data-shell-pane]") && side === "turned"
          ? folded
          : open;
      return { ...at, width: 100, height: 100 };
    };
  };

  test("the open sidebar's head and the folded frame's top band are where the window is dragged by, and each keeps the stoplights' room at its start and their height", async () => {
    await shell([MOSS_TAB], MOSS_TAB, fixture());
    const head = sideNav().querySelector<HTMLElement>("[data-side-head]")!;
    const band = document.querySelector<HTMLElement>("[data-shell-top]")!;
    for (const strip of [head, band]) {
      expect(strip.dataset.tauriDragRegion).toBe("deep");
      expect(strip.className).toContain("var(--lights-across");
    }
    expect([
      head.className.split(" ").includes("min-h-window-head"),
      band.className.includes("var(--lights-down"),
    ]).toEqual([true, true]);
  });

  const sideOf = (): string =>
    document.querySelector<HTMLElement>("[data-side]")!.dataset.side!;
  const band = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-shell-top]")!;
  const COLLAPSE = "Collapse the sidebar";
  const PIN = "Keep the sidebar open";
  const press = (name: string) =>
    act(
      async () =>
        void fireEvent.click(within(sideNav()).getByRole("button", { name })),
    );
  const folding = async (wide: number) => {
    const scroll = fakeScroll();
    scroll.wide = wide;
    scroll.sizeOf = stripsUnlaid;
    columnBox(scroll, { x: 248, y: 6 }, { x: 6, y: 6 });
    const { clock } = pageAt(
      "panes",
      openingOf([MOSS_TAB], MOSS_TAB),
      fixture(),
      scroll,
      {},
    );
    await act(async () => frame());
    const peeked = async () => {
      await act(async () => void fireEvent.transitionEnd(sideNav()));
      await act(
        async () =>
          void fireEvent.pointerMove(
            document.querySelector<HTMLElement>("[data-shell-pane]")!,
          ),
      );
      await act(
        async () =>
          void fireEvent.pointerOver(
            document.querySelector<HTMLElement>("[data-side-edge]")!,
          ),
      );
      await act(async () => clock.advance(120));
    };
    return { peeked };
  };
  const pressedNow = (name: string) =>
    act(
      () =>
        void fireEvent.click(within(sideNav()).getByRole("button", { name })),
    );
  const column = (): HTMLElement =>
    document.querySelector<HTMLElement>("[data-shell-column]")!;
  const floatsWhole = (): readonly boolean[] =>
    ["absolute", "z-[6]", "w-[248px]", "peeks"].map((name) =>
      sideNav().classList.contains(name),
    );

  test("a press on the collapse glyph folds the frame in one step: the board takes its folded room at once and does not move, while the sidebar floats above it at its whole width and slides out as one piece", async () => {
    await folding(MAC.width);
    pressedNow(COLLAPSE);
    expect([
      sideOf(),
      ...floatsWhole(),
      sideNav().dataset.peek,
      column().style.transform,
      band().classList.contains("hidden"),
    ]).toEqual(["turned", true, true, true, true, "out", "", true]);
  });

  test("a window exactly 720 px wide is wide, as the layout reads it: the collapse glyph floats the sidebar with its edge to bring it back, and no dim covers the board", async () => {
    await folding(720);
    pressedNow(COLLAPSE);
    expect([
      sideOf(),
      ...floatsWhole(),
      document.querySelector("[data-side-edge]") !== null,
      document.querySelector("[data-side-dim]") !== null,
    ]).toEqual(["turned", true, true, true, true, true, false]);
  });

  test("the floating Mac sidebar leaves room for the sprout and the rest of Tend beside all three controls", async () => {
    const { peeked } = await folding(MAC.width);
    pressedNow(COLLAPSE);
    await peeked();
    const head = sideNav().querySelector<HTMLElement>("[data-side-head]")!;
    const controls = head.querySelector<HTMLElement>("[data-side-hide]")!;
    expect(controls.querySelectorAll("button")).toHaveLength(3);
    expect(head.querySelector("[data-wordmark] .sr-only")?.textContent).toBe(
      "Tend",
    );
    expect(head.classList.contains("gap-0")).toBe(true);
    expect(controls.classList.contains("gap-1")).toBe(true);
  });

  test("pinning the sidebar that came in keeps it where it stands and gives the board its open room in one step, with nothing gliding under it, and a key turns the sidebar without moving anything", async () => {
    const { peeked } = await folding(MAC.width);
    await press(COLLAPSE);
    await peeked();
    pressedNow(PIN);
    expect([
      sideOf(),
      sideNav().classList.contains("absolute"),
      sideNav().classList.contains("peeks"),
      column().style.transform,
    ]).toEqual(["by width", false, false, ""]);
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "b", metaKey: true }),
    );
    expect([sideOf(), ...floatsWhole(), column().style.transform]).toEqual([
      "turned",
      true,
      true,
      true,
      true,
      "",
    ]);
  });

  test("the empty part of each pane's tab row and the frame's gaps around its panes drag the window, while a tab, a press and the pane's page never do", async () => {
    await shell([MOSS_TAB], MOSS_TAB, fixture());
    const row = document.querySelector<HTMLElement>("[data-pane-strip]")!;
    const list = within(row).getByRole("tablist");
    const column = document.querySelector<HTMLElement>("[data-shell-column]")!;
    expect([row, list, column].map(shellDragsFrom)).toEqual([true, true, true]);
    const never = [
      ...within(row).getAllByRole("tab"),
      ...within(row).getAllByRole("button"),
      document.querySelector<HTMLElement>("[data-shell-pane]")!,
    ];
    expect(never.filter(shellDragsFrom)).toEqual([]);
  });

  test("the sidebar's head and the folded frame's top band are painted by the frame's own colour token, never a written colour", async () => {
    await shell([MOSS_TAB], MOSS_TAB, fixture());
    const paintOf = (element: HTMLElement): readonly string[] => {
      const painted = element.closest<HTMLElement>("[class*='bg-']")!;
      return [...painted.classList].filter((name) => name.startsWith("bg-"));
    };
    const written = (element: HTMLElement): boolean =>
      /(bg|text|border)-\[|#[0-9a-f]{3,8}\b|rgb\(/i.test(element.className);
    const head = sideNav().querySelector<HTMLElement>("[data-side-head]")!;
    expect([
      paintOf(head),
      paintOf(band()),
      written(head),
      written(band()),
    ]).toEqual([["bg-chrome"], ["bg-chrome"], false, false]);
  });
});

describe("the garden's head and the regions drawn below the canvas", () => {
  test("start at the canvas's own inset, one token across widths, so they line up with the cards drawn inside it", async () => {
    await shell(
      [MOSS_TAB],
      MOSS_TAB,
      describedAs(
        fixture(),
        MOSS,
        lines(
          'root = Stack("stack", [notes])',
          'notes = Card([Title("Notes")])',
        ),
      ),
    );
    const body = document
      .querySelector("[data-conversation]")!
      .closest<HTMLElement>("[class*='has-[[data-conversation]]']")!;
    const insets = body.className
      .split(" ")
      .filter(
        (one) =>
          one.includes("[data-regions-part]") ||
          one.includes("[data-garden-strip]"),
      );
    const stylesheet = await Bun.file(
      new URL("../design-system.css", import.meta.url),
    ).text();
    expect([
      insets,
      stylesheet.match(/--spacing-canvas-in: (\d+)px;/)?.[1],
      firstCamera(reachOf({ width: 720, height: 0 }, []), {
        width: 720 + 2 * CANVAS_IN_PX,
        height: 600,
      }).x,
    ]).toEqual([
      [
        "has-[[data-conversation]]:[&_[data-garden-strip]]:mx-canvas-in",
        "has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:mx-canvas-in",
        "has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:mt-canvas-in",
        "has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:max-w-reading",
      ],
      `${CANVAS_IN_PX}`,
      CANVAS_IN_PX,
    ]);
  });
});
