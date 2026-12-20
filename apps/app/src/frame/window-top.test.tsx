import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { fixture } from "../../../../packages/view/src/fake";
import { PALETTE_TITLE } from "../../../../packages/view/src/palette";
import { shellDragsFrom } from "../../test-support/drag-region";
import { frameShown, pageAt, pageOn } from "../../test-support/page";
import { fakeScroll, stripsUnlaid } from "../../test-support/scroll";
import { TendyId } from "../../../../packages/protocol/src/index";
import { openingOf } from "../shell/tabs";
import { LIGHTS } from "../screen/lights";
import { HOME_OPENING } from "../garden-app";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const page = () => within(document.body);

const shell = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell]")!;

const sideNav = (): HTMLElement =>
  page().getByRole("navigation", { name: "Gardens" });

const pane = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-pane]")!;

const band = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-shell-top]")!;

const edge = (): HTMLElement | null =>
  document.querySelector<HTMLElement>("[data-side-edge]");

const dim = (): HTMLElement | null =>
  document.querySelector<HTMLElement>("[data-side-dim]");

const collapsePress = (): HTMLElement =>
  within(sideNav()).getByRole("button", { name: "Collapse the sidebar" });

const opened = async () => {
  const mount = pageOn(fixture(), {});
  await frameShown();
  await waitFor(() =>
    within(sideNav()).getByRole("treeitem", { name: /^Moss/ }),
  );
  return mount;
};

const collapsed = async () => {
  const mount = await opened();
  await act(async () => void fireEvent.click(collapsePress()));
  await act(async () => void fireEvent.transitionEnd(sideNav()));
  return mount;
};

const travelled = () => act(async () => void fireEvent.pointerMove(pane()));

const pressed = (name: RegExp): HTMLElement | null =>
  page().queryByRole("button", { name });

const hoveredIn = async (mount: Awaited<ReturnType<typeof collapsed>>) => {
  await travelled();
  await act(async () => void fireEvent.pointerOver(edge()!));
  await act(async () => mount.clock.advance(120));
};

const classesOf = (element: Element | null): readonly string[] =>
  element?.className.split(" ") ?? [];

test("collapsed, nothing stands above the canvas: the band is gone at desktop width, its Gardens press and Jump field shown nowhere while collapsed, and the canvas keeps its top", async () => {
  await opened();
  const paneOpen = pane().className;
  await act(async () => void fireEvent.click(collapsePress()));
  const top = band();
  const folded = within(top)
    .getByRole("button", { name: /^Gardens/ })
    .closest("[data-side-folded]");
  expect([
    shell().querySelector("[data-side]")!.getAttribute("data-side"),
    classesOf(top).includes("hidden"),
    classesOf(folded).includes("@max-[720px]/shell:hidden"),
    folded?.contains(within(top).getByRole("button", { name: /^Jump/ })),
    pane().className === paneOpen,
  ]).toEqual(["turned", true, true, true, true]);
});

test("at desktop width no press reads Gardens or Hide: Gardens stands only in the band that shows below 720px, and the collapse press is the sidebar glyph alone with its name and keybind", async () => {
  await opened();
  const press = collapsePress();
  const gardens = pressed(/^Gardens$/);
  expect([
    pressed(/^Hide/),
    gardens?.closest("[data-shell-top]") === band(),
    classesOf(gardens?.closest("[data-side-folded]") ?? null).includes(
      "hidden",
    ),
    press.textContent!.trim(),
    press.querySelector("[data-glyph]")!.getAttribute("data-glyph"),
  ]).toEqual([null, true, true, "", "tree"]);
});

test("back and forward are a matched pair: inert at the ends, live between, each the same box", async () => {
  await opened();
  const arrows = (): readonly HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>("[data-pane-steps] button"),
  ];
  const live = (): readonly string[] =>
    arrows().map((one) => one.getAttribute("aria-disabled")!);
  const atStart = live();
  await act(
    async () =>
      void fireEvent.click(
        within(sideNav()).getByRole("treeitem", { name: /^Moss/ }),
      ),
  );
  const walked = live();
  await act(async () => void fireEvent.click(arrows()[0]!));
  const back = live();
  expect([
    atStart,
    walked,
    back,
    arrows()
      .map((one) => one.className)
      .every((name) => name === arrows()[0]!.className),
    arrows()[0]!.className.includes("size-7"),
    arrows()[0]!.className.includes("touch:size-11"),
  ]).toEqual([
    ["true", "true"],
    ["false", "true"],
    ["true", "false"],
    true,
    true,
    true,
  ]);
});

test("collapsed, the pointer at the left edge brings the sidebar in over the canvas after 120 ms with nothing dimmed, since a peek blocks nothing, and it leaves 300 ms after the pointer leaves it", async () => {
  const mount = await collapsed();
  const paneBefore = pane().className;
  await travelled();
  await act(async () => void fireEvent.pointerOver(edge()!));
  await act(async () => mount.clock.advance(119));
  const early = [sideNav().dataset.peek, dim()];
  await act(async () => mount.clock.advance(1));
  const shown = [
    sideNav().dataset.peek,
    dim() === null,
    pane().className === paneBefore,
  ];
  await act(
    async () =>
      void fireEvent.pointerOut(sideNav(), { relatedTarget: document.body }),
  );
  await act(async () => mount.clock.advance(299));
  const lingering = sideNav().dataset.peek;
  await act(async () => mount.clock.advance(1));
  expect([early, shown, lingering, sideNav().dataset.peek, dim()]).toEqual([
    ["out", null],
    ["in", true, true],
    "in",
    "out",
    null,
  ]);
});

test("after a fold by the press the sidebar does not come in for a pointer that reached the edge while it slid out: it comes in once the pointer has left the edge and come back", async () => {
  const mount = await opened();
  await act(async () => void fireEvent.click(collapsePress()));
  await act(async () => void fireEvent.pointerOver(edge()!));
  await act(async () => void fireEvent.transitionEnd(sideNav()));
  await act(async () => mount.clock.advance(120));
  await act(async () => void fireEvent.pointerMove(edge()!));
  await act(async () => mount.clock.advance(120));
  const stayed = sideNav().dataset.peek;
  await act(
    async () => void fireEvent.pointerOut(edge()!, { relatedTarget: pane() }),
  );
  await act(
    async () => void fireEvent.pointerOut(pane(), { relatedTarget: edge() }),
  );
  await act(async () => mount.clock.advance(120));
  expect([stayed, sideNav().dataset.peek]).toEqual(["out", "in"]);
});

test("the edge is there only while collapsed", async () => {
  await opened();
  const open = edge();
  await act(async () => void fireEvent.click(collapsePress()));
  expect([open, edge() !== null]).toEqual([null, true]);
});

test("the sidebar that comes in carries back and forward beside its glyph, live as the pane's, and they walk the focused pane", async () => {
  const mount = await opened();
  const steppedIn = (): readonly string[] =>
    [
      ...sideNav().querySelectorAll<HTMLElement>("[data-pane-steps] button"),
    ].map((one) => one.getAttribute("aria-label")!);
  const pinned = steppedIn();
  await act(
    async () =>
      void fireEvent.click(
        within(sideNav()).getByRole("treeitem", { name: /^Moss/ }),
      ),
  );
  await act(async () => void fireEvent.click(collapsePress()));
  await act(async () => void fireEvent.transitionEnd(sideNav()));
  const away = steppedIn();
  await hoveredIn(mount);
  const peeked = steppedIn();
  await act(
    async () =>
      void fireEvent.click(
        sideNav().querySelector<HTMLElement>("[data-pane-steps] button")!,
      ),
  );
  expect([pinned, away, peeked, steppedIn()]).toEqual([
    [],
    [],
    ["Back to Home", "Nothing to go forward to"],
    ["Nothing to go back to", "Forward to Moss"],
  ]);
});

test("the collapse glyph inside the sidebar that came in pins it open", async () => {
  const mount = await collapsed();
  await hoveredIn(mount);
  await act(
    async () =>
      void fireEvent.click(
        within(sideNav()).getByRole("button", {
          name: "Keep the sidebar open",
        }),
      ),
  );
  expect([
    shell().querySelector("[data-side]")!.getAttribute("data-side"),
    sideNav().dataset.peek,
    edge(),
    dim(),
    within(sideNav()).getByRole("button", { name: "Collapse the sidebar" }) !==
      null,
  ]).toEqual(["by width", "out", null, null, true]);
});

test("the crumb row is the title bar: its empty part drags and zooms through the shell's drag region, and its presses press", async () => {
  await opened();
  const row = document.querySelector<HTMLElement>("[data-pane-top]")!;
  const arrow = row.querySelector<HTMLElement>("[data-pane-steps] button")!;
  const head = document.querySelector<HTMLElement>("[data-beside-steps]")!;
  const name = within(head).getAllByRole("button")[0]!;
  expect([
    shellDragsFrom(row),
    shellDragsFrom(row.querySelector("[data-pane-steps]")!),
    shellDragsFrom(arrow),
    shellDragsFrom(arrow.querySelector("svg")!),
    shellDragsFrom(head),
    shellDragsFrom(name),
  ]).toEqual([true, true, false, false, true, false]);
});

test("with tabs, the row of tabs drags from its empty part and never from a tab or a press", async () => {
  pageAt(
    "panes",
    openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS }),
    fixture(),
    fakeScroll(),
    {},
  );
  const row = await waitFor(() =>
    document
      .querySelector<HTMLElement>("[data-pane-strip]")!
      .closest<HTMLElement>("[data-pane-top]")!,
  );
  const tab = within(row).getAllByRole("tab")[0]!;
  const press = within(row).getAllByRole("button").at(-1)!;
  expect([
    shellDragsFrom(row),
    shellDragsFrom(row.querySelector("[data-pane-strip]")!),
    shellDragsFrom(row.querySelector('[role="tablist"]')!),
    shellDragsFrom(tab),
    shellDragsFrom(tab.firstElementChild ?? tab),
    shellDragsFrom(press),
  ]).toEqual([true, true, true, false, false, false]);
});

test("collapsed, the keybind opens Jump", async () => {
  await collapsed();
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
  );
  expect(page().getByRole("combobox", { name: PALETTE_TITLE })).not.toBeNull();
});

test("with one tab the crumbs are lifted into the top row beside the arrows, so their middle is the row's middle and nothing hangs below it", async () => {
  const scroll = fakeScroll();
  scroll.boxOf = (element) => {
    if (element.matches("[data-pane-steps]"))
      return { x: 14, y: 6, width: 58, height: 28 };
    if (element.matches("h1, [data-page-title]"))
      return {
        x: 120,
        y:
          33 -
          (parseFloat(
            element
              .closest<HTMLElement>("[data-garden-strip], [data-page-header]")
              ?.style.getPropertyValue("--head-lift") ?? "",
          ) || 0),
        width: 40,
        height: 14,
      };
    return { x: 0, y: 26, width: 900, height: 28 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(() =>
    document.querySelector<HTMLElement>("[data-beside-steps]")!,
  );
  const row = document.querySelector<HTMLElement>("[data-pane-top]")!;
  expect([
    head.style.getPropertyValue("--head-lift"),
    row.style.getPropertyValue("--steps-drop"),
    row.className.includes("translate-y"),
  ]).toEqual(["20px", "", false]);
});

test("a head whose name stands on a second line, as on a tablet, rises only until its own top meets the pane's top, so the crumbs, Out and More above the name stay in view", async () => {
  const scroll = fakeScroll();
  const liftOf = (element: Element): number =>
    parseFloat(
      element
        .closest<HTMLElement>("[data-garden-strip], [data-page-header]")
        ?.style.getPropertyValue("--head-lift") ?? "",
    ) || 0;
  scroll.boxOf = (element) => {
    if (element.matches("[data-pane-steps]"))
      return { x: 14, y: 6, width: 58, height: 32 };
    if (element.matches("h1, [data-page-title]"))
      return { x: 120, y: 80 - liftOf(element), width: 200, height: 14 };
    if (element.matches("[data-garden-strip], [data-page-header]"))
      return { x: 0, y: 20 - liftOf(element), width: 760, height: 120 };
    return { x: 0, y: 0, width: 820, height: 1040 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(() =>
    document.querySelector<HTMLElement>("[data-beside-steps]")!,
  );
  await act(async () => void head.appendChild(document.createElement("span")));
  expect([
    head.style.getPropertyValue("--head-lift"),
    scroll.boxOf(head).y,
  ]).toEqual(["20px", 0]);
});

test("a head whose name is its first line still rises all the way to stand its name beside the arrows", async () => {
  const scroll = fakeScroll();
  const liftOf = (element: Element): number =>
    parseFloat(
      element
        .closest<HTMLElement>("[data-garden-strip], [data-page-header]")
        ?.style.getPropertyValue("--head-lift") ?? "",
    ) || 0;
  scroll.boxOf = (element) => {
    if (element.matches("[data-pane-steps]"))
      return { x: 14, y: 6, width: 58, height: 32 };
    if (element.matches("h1, [data-page-title]"))
      return { x: 120, y: 29 - liftOf(element), width: 200, height: 14 };
    if (element.matches("[data-garden-strip], [data-page-header]"))
      return { x: 0, y: 26 - liftOf(element), width: 760, height: 22 };
    return { x: 0, y: 0, width: 1180, height: 820 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(() =>
    document.querySelector<HTMLElement>("[data-beside-steps]")!,
  );
  await act(async () => void head.appendChild(document.createElement("span")));
  expect(head.style.getPropertyValue("--head-lift")).toBe("14px");
});

test("typing on the page leaves the lifted head where it stands, though the browser rounds what it measures to whole pixels", async () => {
  const scroll = fakeScroll();
  const liftOf = (element: Element): number =>
    parseFloat(
      element
        .closest<HTMLElement>("[data-garden-strip], [data-page-header]")
        ?.style.getPropertyValue("--head-lift") ?? "",
    ) || 0;
  scroll.boxOf = (element) => {
    if (element.matches("[data-pane-steps]"))
      return { x: 14, y: 6, width: 58, height: 32 };
    if (element.matches("h1, [data-page-title]"))
      return {
        x: 120,
        y: Math.round(28.5 - liftOf(element)),
        width: 200,
        height: 23,
      };
    if (element.matches("[data-garden-strip], [data-page-header]"))
      return { x: 0, y: 26 - liftOf(element), width: 760, height: 28 };
    return { x: 0, y: 0, width: 1180, height: 820 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(() =>
    document.querySelector<HTMLElement>("[data-beside-steps]")!,
  );
  const lifts: string[] = [];
  for (const _ of [1, 2, 3]) {
    await act(
      async () => void head.appendChild(document.createElement("span")),
    );
    lifts.push(head.style.getPropertyValue("--head-lift"));
  }
  expect(lifts).toEqual(["19px", "19px", "19px"]);
});

test("typing a message or a comment never measures the head again", async () => {
  const scroll = fakeScroll();
  const measured = { head: 0 };
  scroll.boxOf = (element) => {
    if (element.matches("h1, [data-page-title]")) measured.head += 1;
    return { x: 0, y: 0, width: 100, height: 20 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(
    () =>
      document.querySelector<HTMLElement>("[data-beside-steps]") ??
      Promise.reject(new Error("no lifted head")),
  );
  const composer = document.createElement("div");
  composer.setAttribute("data-composer", "");
  const comment = document.createElement("textarea");
  await act(async () => void head.parentElement!.append(composer, comment));
  const before = measured.head;
  for (const words of ["h", "he", "hello"]) {
    await act(async () => {
      composer.replaceChildren(document.createElement("span"));
      comment.textContent = words;
    });
  }
  expect(measured.head - before).toBe(0);
});

const stylesheet = await Bun.file(
  new URL("../design-system.css", import.meta.url),
).text();

const PANE_DOWN = 6;

const ROW_HIGH = 40;

const TAB_HIGH_PX = 32;

const TAB_OVERHANG = 1;

const TABS_LINE = PANE_DOWN + ROW_HIGH + TAB_OVERHANG - TAB_HIGH_PX / 2;

test("the window buttons stand on the tabs' line: the pane starts 6 px down, its row is 40 px tall and a 32 px tab hangs 1 px past its foot", () => {
  expect(LIGHTS.middle).toBe(TABS_LINE);
});

test("the sidebar's head on the desktop window is twice the tabs' line tall, so its mark, its glyph and the buttons in it stand on that line with the window buttons shown or in full screen", async () => {
  await opened();
  const head = sideNav().querySelector<HTMLElement>("[data-side-head]")!;
  expect([
    head.className.split(" ").includes("min-h-window-head"),
    stylesheet.match(/--spacing-window-head: (\d+)px;/)?.[1],
  ]).toEqual([true, `${TABS_LINE * 2}`]);
});

test("the sidebar that comes in stands on the window's left edge at its full height, rounded on its right corners only, with its head on the window buttons' line and no lift", async () => {
  const mount = await collapsed();
  await hoveredIn(mount);
  const classes = sideNav().className.split(" ");
  expect({
    edges: ["inset-y-0", "left-0", "rounded-r-pane"].map((one) =>
      classes.includes(one),
    ),
    inset: [
      "inset-y-2",
      "left-2",
      "rounded-pane",
      "[&_[data-side-head]]:-mt-2",
    ].map((one) => classes.includes(one)),
  }).toEqual({
    edges: [true, true, true],
    inset: [false, false, false, false],
  });
});

const standsLikeATab = (element: Element, rowItem = element): boolean =>
  element.classList.contains("h-8") &&
  element.classList.contains("items-center") &&
  rowItem.classList.contains("-mb-px");

test("the arrows and the pane's presses stand in a box of a tab's height on the row's foot, so their middle is the tabs' middle", async () => {
  const scroll = fakeScroll();
  scroll.sizeOf = stripsUnlaid;
  pageAt(
    "panes",
    openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS }),
    fixture(),
    scroll,
    {},
  );
  await waitFor(() =>
    document.querySelector<HTMLElement>("[data-pane-strip]")!,
  );
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: "\\", metaKey: true }),
  );
  const close = await waitFor(() =>
    within(
      document.querySelectorAll<HTMLElement>("[data-pane-strip]")[0]!,
    ).getByRole("button", { name: "Close pane" }),
  );
  const row = close.closest<HTMLElement>("[data-pane-top]")!;
  const tab = within(row).getAllByRole("tab")[0]!;
  expect([
    standsLikeATab(tab, tab.parentElement!),
    standsLikeATab(row.querySelector("[data-pane-steps]")!),
    standsLikeATab(close.parentElement!),
    row.className.includes("items-end"),
  ]).toEqual([true, true, true, true]);
});

const SYSTEM_LIGHTS_ACROSS = 54;

const GROUPS_APART = 12;

test("the buttons, the arrows and the tabs stand one gap of 12 px apart, and the two arrows 2 px apart inside their group", async () => {
  const scroll = fakeScroll();
  scroll.sizeOf = stripsUnlaid;
  pageAt(
    "panes",
    openingOf([{ kind: "tendy", tendy: MOSS }], { kind: "tendy", tendy: MOSS }),
    fixture(),
    scroll,
    {},
  );
  const row = await waitFor(() =>
    document
      .querySelector<HTMLElement>("[data-pane-strip]")!
      .closest<HTMLElement>("[data-pane-top]")!,
  );
  const classes = (element: Element): readonly string[] =>
    element.className.split(" ");
  expect([
    LIGHTS.clear - LIGHTS.left - SYSTEM_LIGHTS_ACROSS,
    classes(row).includes("gap-x-3"),
    classes(row.querySelector("[data-pane-steps]")!).includes("gap-0.5"),
  ]).toEqual([GROUPS_APART, true, true]);
});

test("with one tab the crumbs stand the same 12 px after the arrows as the tabs do", async () => {
  const scroll = fakeScroll();
  scroll.boxOf = (element) => {
    if (element.matches("[data-pane-steps]"))
      return { x: 14, y: 15, width: 58, height: 32 };
    if (element.matches("h1, [data-page-title]"))
      return { x: 120, y: 33, width: 40, height: 14 };
    return { x: 0, y: 26, width: 900, height: 28 };
  };
  pageAt("panes", HOME_OPENING, fixture(), scroll, {});
  await frameShown();
  const head = await waitFor(() =>
    document.querySelector<HTMLElement>("[data-beside-steps]")!,
  );
  expect(head.style.getPropertyValue("--steps-room")).toBe(
    `${14 + 58 + GROUPS_APART}px`,
  );
});
