import { frame, openMenu } from "../../../../test-support/dom";

import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  questionsOf,
  withQuestions,
  CallId,
  TendyId,
  type WorkState,
} from "../../../../../../packages/protocol/src/index";
import {
  backyardsFixture,
  FIXTURE_AT,
  FIXTURE_NOW,
  fixture,
  snoozedFixture,
} from "../../../../../../packages/view/src/fake";
import { PHONE_CALLS } from "../../../../../../packages/protocol/src/phone";
import { offeredBy } from "../../../../../../packages/view/src/offered";
import { windOf } from "../../../kit/leaf";
import { WINDOW_REACH } from "../../../kit/offered";
import { GARDEN_IN_VIEW } from "../../live";
import {
  portsFor,
  UNSCRIPTED,
  drawnWith,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import { windowOf } from "../../window";
import {
  drawnLive,
  drawnLiveAt,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

const GARDENS = 'root = Stack("stack", [Gardens("Gardens")])';

type View = ReturnType<typeof drawnLive>["view"];

const tree = (view: View) =>
  within(view.getByRole("tree", { name: "Gardens" }));

const levels = (view: View) =>
  tree(view)
    .getAllByRole("treeitem")
    .map((item) => [item.dataset.garden, item.getAttribute("aria-level")]);

test("a new Home exposes no empty garden tree to keyboard and screen-reader users", () => {
  const data = fixture();
  const { view } = drawnLive(GARDENS, {
    ...data,
    tendies: data.tendies.filter((tendy) => tendy.parent === null),
  });
  expect(view.queryByRole("tree", { name: "Gardens" })).toBeNull();
});

test("Gardens is a tree of what grows under Home, with no row for Home: each garden directly under Home a heading with what grows inside it beneath, and a press steps in", () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  expect(
    tree(view)
      .getByRole("treeitem", { name: "Moss" })
      .querySelector("[data-garden-role]")?.textContent,
  ).toBe("Builder");
  expect(levels(view)).toEqual([
    ["t-moss", "1"],
    ["t-tidal-wren", "2"],
    ["t-quiet-heron", "2"],
    ["t-calm-moth", "3"],
    ["t-dusk-otter", "2"],
    ["t-reed", "2"],
    ["t-fern", "1"],
    ["t-ember", "2"],
  ]);
  expect(
    tree(view)
      .getAllByRole("treeitem")
      .filter((one) => one.hasAttribute("aria-current")),
  ).toEqual([]);
  expect(
    tree(view)
      .getAllByRole("treeitem")
      .filter((one) => one.hasAttribute("data-group"))
      .map((one) => one.dataset.garden),
  ).toEqual(["t-moss", "t-fern"]);
  fireEvent.click(tree(view).getByRole("treeitem", { name: /^Fern/ }));
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-fern") } },
  ]);
});

test("a garden row with nothing to fold shows the sprout that stands for a Tendy", () => {
  const { view } = drawnLive(GARDENS, fixture());
  const glyph = (name: RegExp | string) =>
    tree(view)
      .getByRole("treeitem", { name })
      .querySelector<HTMLElement>("[data-leaf]")!.dataset.leaf;
  expect([glyph(/^Linden/), glyph(/^Maple/)]).toEqual(["sprout", "sprout"]);
});

test("the garden in view is the one row marked", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-quiet-heron"));
  expect(
    tree(view)
      .getAllByRole("treeitem")
      .filter((one) => one.getAttribute("aria-current") === "page")
      .map((one) => one.dataset.garden),
  ).toEqual(["t-quiet-heron"]);
});

const leafOf = (view: View, id: string) => {
  const row = view.container.querySelector<HTMLElement>(
    `[data-garden="${id}"]`,
  )!;
  return {
    look: row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look,
    told: row.getAttribute("aria-description"),
    ground: [...row.classList]
      .filter((name) => name.startsWith("bg-"))
      .join(" "),
  };
};

test("each row's leaf says what its Tendy is doing: working, waiting on you, not moving, or resting, and nothing else marks the row: it keeps the sidebar's own ground", () => {
  const { view } = drawnLive(GARDENS, fixture());
  expect([
    leafOf(view, "t-moss"),
    leafOf(view, "t-tidal-wren"),
    leafOf(view, "t-ember"),
    leafOf(view, "t-dusk-otter"),
  ]).toEqual([
    { look: "working", told: "working", ground: "" },
    { look: "waits", told: "waits on you", ground: "" },
    {
      look: "stuck",
      told: "not moving, interrupted by a restart",
      ground: "",
    },
    { look: "resting", told: "idle 10m", ground: "" },
  ]);
  expect(
    [...view.container.querySelectorAll(".bg-waits")].filter(
      (one) => !one.matches('[data-leaf] > [data-mark="waits"]'),
    ),
  ).toEqual([]);
});

test("a row at rest says beside its role what it waits for, or how long it has had nothing to wait for; one at work or waiting on you says neither", () => {
  const { view } = drawnLive(GARDENS, fixture());
  const restIn = (tendy: string) => {
    const row = view.container.querySelector(`[data-garden="${tendy}"]`)!;
    const rest = row.querySelector<HTMLElement>("[data-row-rest]");
    return rest === null ? null : [rest.dataset.rowRest, rest.textContent];
  };
  expect(
    ["t-quiet-heron", "t-dusk-otter", "t-moss", "t-tidal-wren"].map(restIn),
  ).toEqual([
    ["reason", "waits for spec"],
    ["nothing", "idle 10m"],
    null,
    null,
  ]);
});

test("each row's sprout takes its rhythm and its lead from its own Tendy, so the rows do not all sway together", () => {
  const { view } = drawnLive(GARDENS, fixture());
  const rows = [
    ...view.container.querySelectorAll<HTMLElement>("[data-garden]"),
  ].filter((row) => row.querySelector('[data-leaf="sprout"]') !== null);
  const drawn = rows.map((row) => {
    const leaf = row.querySelector<HTMLElement>("[data-leaf]")!;
    return `${leaf.dataset.wind} ${leaf.style.getPropertyValue("--wind-lead")}`;
  });
  expect([drawn, new Set(drawn).size > 1]).toEqual([
    rows.map((row) => {
      const wind = windOf(row.dataset.garden!);
      return `${wind.rhythm} -${wind.leadMs}ms`;
    }),
    true,
  ]);
});

test("the current garden alone blows in the gusts and every row changes its highlight immediately", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-moss"));
  const rows = tree(view).getAllByRole("treeitem");
  expect(
    rows.filter((row) => row.classList.contains("transition-colors")),
  ).toHaveLength(0);
  expect(
    rows
      .filter((row) => row.querySelector("[data-blowing]"))
      .map((row) => row.dataset.garden),
  ).toEqual(["t-moss"]);
  expect(leafOf(view, "t-fern")).toEqual({
    look: "working",
    told: "working",
    ground: "",
  });
});

test("a garden whose helper is at work is working, though the garden itself has gone silent", () => {
  expect(leafOf(drawnLive(GARDENS, fixture()).view, "t-fern")).toEqual({
    look: "working",
    told: "working",
    ground: "",
  });
});

test("a folded garden says for what it hides who waits on you inside, and an open one leaves that to the rows it shows", () => {
  const { view } = drawnLive(GARDENS, fixture());
  expect(leafOf(view, "t-quiet-heron")).toEqual({
    look: "resting",
    told: "waits for spec",
    ground: "",
  });
  fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Rowan" }), {
    key: "ArrowLeft",
  });
  expect(leafOf(view, "t-quiet-heron")).toEqual({
    look: "waits",
    told: "inside, waits on you: Maple, waits for spec",
    ground: "",
  });
});

test("a folded garden says what it does itself and what is under it, so a screen reader hears both", () => {
  const MAPLE = TendyId.spelled("t-calm-moth");
  const ROWAN = TendyId.spelled("t-quiet-heron");
  const base = fixture();
  const foldedRowan = (data: typeof base) => {
    const { view } = drawnLive(GARDENS, data);
    fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Rowan" }), {
      key: "ArrowLeft",
    });
    const told = leafOf(view, "t-quiet-heron").told;
    cleanup();
    return told;
  };
  const quiet = (state: WorkState) => ({
    ...base,
    asks: base.asks.filter((ask) => ask.from !== MAPLE),
    tendies: base.tendies.map((tendy) =>
      tendy.id === MAPLE ? { ...tendy, state } : tendy,
    ),
  });
  const gate = base.asks.find((ask) => ask.from === MAPLE)!;
  expect([
    foldedRowan({
      ...base,
      asks: [
        ...base.asks,
        { ...gate, id: CallId.spelled("ask-rowan"), from: ROWAN },
      ],
    }),
    foldedRowan(quiet({ kind: "working", verb: "reading", silentFor: null })),
    foldedRowan(
      quiet({ kind: "working", verb: "working", silentFor: 18 * 60_000 }),
    ),
    foldedRowan(quiet({ kind: "held", until: { kind: "checking" } })),
  ]).toEqual([
    "waits on you, and inside: Maple",
    "working inside, waits for spec",
    "working inside, waits for spec",
    "not moving inside, waits for spec",
  ]);
});

test("the garden in view shows its leaf standing up when it waits on you, on the selected ground", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-tidal-wren"));
  expect(leafOf(view, "t-tidal-wren")).toEqual({
    look: "waits",
    told: "waits on you",
    ground: "bg-selected",
  });
});

test("a parent row's leaf is its fold press, and a caret beside it points down while open and right once folded", () => {
  const { view } = drawnLive(GARDENS, fixture());
  const moss = () => tree(view).getByRole("treeitem", { name: "Moss" });
  const caret = () =>
    moss().querySelector<HTMLElement>('[data-glyph^="chevron"]')!.dataset.glyph;
  expect([
    within(moss())
      .getByRole("button", { name: "Fold Moss" })
      .querySelector("[data-leaf]") !== null,
    caret(),
  ]).toEqual([true, "chevron_d"]);
  fireEvent.keyDown(moss(), { key: "ArrowLeft" });
  expect(caret()).toBe("chevron_r");
});

test("the arrow and sprout toggle the same garden without opening it", () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  const row = tree(view).getByRole("treeitem", { name: "Moss" });
  const arrow = () => row.querySelector('[data-glyph^="chevron"]')!;
  fireEvent.click(arrow());
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(tree(view).queryByRole("treeitem", { name: /^Willow/ })).toBeNull();
  fireEvent.click(arrow());
  expect(row.getAttribute("aria-expanded")).toBe("true");
  expect(arrow().closest("button")).toBe(
    within(row).getByRole("button", { name: "Fold Moss" }),
  );
  fireEvent.click(row.querySelector("[data-leaf]")!);
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(seen.acts).toEqual([]);
});

test("the tree's keys: one stop, on the first garden while Home is in view; arrows walk it, left folds a garden or steps out to the one it grows in, right unfolds it, and Enter steps in", () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  const item = (name: RegExp | string) =>
    tree(view).getByRole("treeitem", { name });
  expect(
    tree(view)
      .getAllByRole("treeitem")
      .filter((one) => one.tabIndex === 0),
  ).toEqual([item("Moss")]);
  act(() => item("Moss").focus());
  fireEvent.keyDown(item("Moss"), { key: "ArrowDown" });
  expect(document.activeElement).toBe(item(/^Linden/));
  fireEvent.keyDown(item(/^Linden/), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(item("Moss"));
  fireEvent.keyDown(item("Moss"), { key: "ArrowLeft" });
  expect(item("Moss").getAttribute("aria-expanded")).toBe("false");
  expect(tree(view).queryByRole("treeitem", { name: /^Willow/ })).toBeNull();
  fireEvent.keyDown(item("Moss"), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(item("Moss"));
  fireEvent.keyDown(item("Moss"), { key: "ArrowRight" });
  expect(tree(view).getByRole("treeitem", { name: /^Willow/ })).toBeTruthy();
  fireEvent.keyDown(item("Moss"), { key: "Enter" });
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-moss") } },
  ]);
});

test("going into a garden under folded ones shows only the path down to it, folds nothing open by hand, and the path closes again when the person leaves", () => {
  const { view, wentTo } = drawnLive(GARDENS, fixture());
  const row = (id: string) =>
    view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`);
  const shown = () =>
    tree(view)
      .getAllByRole("treeitem")
      .map((one) => one.dataset.garden);
  fireEvent.keyDown(row("t-quiet-heron")!, { key: "ArrowLeft" });
  fireEvent.keyDown(tree(view).getByRole("treeitem", { name: "Moss" }), {
    key: "ArrowLeft",
  });
  expect(shown()).toEqual(["t-moss", "t-fern", "t-ember"]);
  wentTo(at("t-calm-moth"));
  expect(shown()).toEqual([
    "t-moss",
    "t-quiet-heron",
    "t-calm-moth",
    "t-fern",
    "t-ember",
  ]);
  expect([
    row("t-moss")?.getAttribute("aria-expanded"),
    row("t-quiet-heron")?.getAttribute("aria-expanded"),
    row("t-calm-moth")?.getAttribute("aria-current"),
  ]).toEqual(["false", "false", "page"]);
  wentTo(at("t-ember"));
  expect(shown()).toEqual(["t-moss", "t-fern", "t-ember"]);
  fireEvent.keyDown(row("t-moss")!, { key: "ArrowRight" });
  wentTo(at("t-calm-moth"));
  expect(shown()).toEqual([
    "t-moss",
    "t-tidal-wren",
    "t-quiet-heron",
    "t-calm-moth",
    "t-dusk-otter",
    "t-reed",
    "t-fern",
    "t-ember",
  ]);
});

test("going into a garden leaves it folded: only a press of its own unfolds it", () => {
  const MAPLE = TendyId.spelled("t-calm-moth");
  const base = fixture();
  const data = {
    ...base,
    asks: base.asks.filter((ask) => ask.from !== MAPLE),
    tendies: base.tendies.map((tendy) =>
      tendy.id === MAPLE
        ? { ...tendy, state: { kind: "idle" as const } }
        : tendy,
    ),
  };
  const { view, wentTo } = drawnLive(GARDENS, data);
  wentTo(at("t-quiet-heron"));
  const heron = view.container.querySelector<HTMLElement>(
    '[data-garden="t-quiet-heron"]',
  )!;
  expect([
    heron.getAttribute("aria-current"),
    heron.getAttribute("aria-expanded"),
    view.container.querySelector('[data-garden="t-calm-moth"]'),
  ]).toEqual(["page", "false", null]);
});

test("going into a garden keeps every fold made by hand elsewhere, and a garden unfolded by hand stays open after the person leaves it", () => {
  const MAPLE = TendyId.spelled("t-calm-moth");
  const base = fixture();
  const data = {
    ...base,
    asks: base.asks.filter((ask) => ask.from !== MAPLE),
    tendies: base.tendies.map((tendy) =>
      tendy.id === MAPLE
        ? { ...tendy, state: { kind: "idle" as const } }
        : tendy,
    ),
  };
  const { view, wentTo } = drawnLive(GARDENS, data);
  const row = (id: string) =>
    view.container.querySelector<HTMLElement>(`[data-garden="${id}"]`)!;
  expect(row("t-quiet-heron").getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(row("t-quiet-heron"), { key: "ArrowRight" });
  fireEvent.keyDown(row("t-fern"), { key: "ArrowLeft" });
  wentTo(MAPLE);
  wentTo(at("t-reed"));
  expect([
    row("t-quiet-heron").getAttribute("aria-expanded"),
    row("t-fern").getAttribute("aria-expanded"),
  ]).toEqual(["true", "false"]);
});

test("going into a garden brings its row into the sidebar's view", () => {
  const { wentTo, scroll } = drawnLive(GARDENS, fixture());
  scroll.revealed.length = 0;
  wentTo(at("t-calm-moth"));
  expect(
    scroll.revealed.map(({ element, way }) => [element.dataset.garden, way]),
  ).toEqual([["t-calm-moth", "nearest"]]);
});

test("showing more siblings doesn't inspect the last garden for every row's moves", async () => {
  const readsWhileClosed = async (count: number) => {
    const data = fixture();
    const moss = data.tendies.find((one) => one.id === at("t-moss"))!;
    const id = at("t-last");
    let reads = 0;
    const last = {
      ...moss,
      get id() {
        reads++;
        return id;
      },
      name: "Last",
    };
    const siblings = Array.from({ length: count }, (_, n) => ({
      ...moss,
      id: at(`t-next-${n}`),
      name: `Next ${n}`,
    }));
    const shown = { ...data, tendies: [...data.tendies, ...siblings, last] };
    const { view, movedTo } = drawnLive(GARDENS, shown);
    const mounted = reads;
    movedTo({ ...shown }, FIXTURE_NOW);
    const refreshed = reads - mounted;
    const before = reads;
    await act(async () =>
      openMenu(view.getByRole("button", { name: "More: Moss" })),
    );
    expect(reads).toBeGreaterThan(before);
    expect(view.getByRole("menuitem", { name: "Move down" })).toBeDefined();
    view.unmount();
    return { mounted, refreshed };
  };
  expect(await readsWhileClosed(20)).toEqual(await readsWhileClosed(2));
});

test("a garden's ⋯ menu offers what the app's tree offers, and acts through the page", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  const moss = tree(view).getByRole("treeitem", { name: "Moss" });
  await act(async () =>
    openMenu(within(moss).getByRole("button", { name: "More: Moss" })),
  );
  expect(view.getAllByRole("menuitem").map((one) => one.textContent)).toEqual([
    "Open terminal",
    "RenameR",
    "Board layout",
    expect.stringMatching(/^Role/),
    expect.stringMatching(/^Grows in/),
    "Move down",
    "Snooze",
    "Start over",
    "Archive",
  ]);
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Rename" })),
  );
  expect(seen.acts).toEqual([
    { kind: "rename", tendy: at("t-moss"), spot: "side:t-moss" },
  ]);
});

test("Grows in opens a picker of the gardens in the tree's order and depth, the current one checked and not pickable; typing narrows it and Enter asks why before the move", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  const linden = tree(view).getByRole("treeitem", { name: /^Linden/ });
  await act(async () =>
    openMenu(within(linden).getByRole("button", { name: /^More: / })),
  );
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: /^Grows in/ })),
  );
  const picker = view.getByRole("dialog", { name: "Move Linden into…" });
  const options = () => within(picker).getAllByRole("option");
  expect(
    options().map((one) => [
      one.textContent,
      one.style.paddingLeft,
      one.getAttribute("aria-disabled"),
    ]),
  ).toEqual([
    ["Home", "12px", null],
    ["Moss", "28px", "true"],
    ["Rowan", "44px", null],
    ["Maple", "60px", null],
    ["Willow", "44px", null],
    ["Thistle", "44px", null],
    ["Fern", "28px", null],
  ]);
  await act(async () =>
    fireEvent.click(within(picker).getByRole("option", { name: "Moss" })),
  );
  expect(view.getByRole("dialog", { name: "Move Linden into…" })).toBe(picker);
  const find = within(picker).getByRole("combobox", {
    name: "Move Linden into…",
  });
  fireEvent.change(find, { target: { value: "th" } });
  expect(options().map((one) => one.textContent)).toEqual(["Thistle"]);
  await act(async () => fireEvent.keyDown(find, { key: "Enter" }));
  const why = view.getByRole("alertdialog", {
    name: "Move Linden into Thistle?",
  });
  fireEvent.change(within(why).getByRole("textbox", { name: "Why" }), {
    target: { value: "the review work sits there" },
  });
  await act(async () => fireEvent.submit(why));
  expect(seen.acts).toEqual([
    {
      kind: "move",
      tendy: at("t-tidal-wren"),
      parent: at("t-reed"),
      why: "the review work sits there",
    },
  ]);
});

test("a garden with calls held for a link says how many, and never says waiting", () => {
  const { view } = drawnLive(GARDENS, fixture());
  expect(
    tree(view)
      .getByRole("treeitem", { name: /^Thistle/ })
      .querySelector("[data-row-held]")?.textContent,
  ).toBe("1 call held");
});

test("no row of the tree keeps space of its own above it, so each garden under Home sits as evenly apart as every other row", () => {
  const { view } = drawnLive(GARDENS, fixture());
  expect(
    tree(view)
      .getAllByRole("treeitem")
      .filter((one) => /(^|\s)(mt|my|m)-/.test(one.className))
      .map((one) => one.dataset.garden),
  ).toEqual([]);
});

test("an ask Safety raised on a garden's own Tendy stands that garden's leaf up as waiting on you, as any ask does, and keeps the sidebar's own ground", () => {
  const data = fixture();
  const refused = {
    ...data.asks[1]!,
    from: at("t-moss"),
    context:
      "Moss made a call, and Safety refused it: Its reviewer did not answer within 40 s, so the call is refused.",
    wants: withQuestions(data.asks[1]!.wants, [
      {
        ...questionsOf(data.asks[1]!)[0]!,
        question: 'Safety refused "echo sowing": let it run?',
      },
    ]),
  };
  const safety = { ...data, asks: [refused], waiting: [] };
  expect(
    leafOf(drawnLiveAt(GARDENS, safety, at("t-fern")).view, "t-moss"),
  ).toEqual({ look: "waits", told: "waits on you", ground: "" });
  cleanup();
  expect(
    leafOf(drawnLiveAt(GARDENS, safety, at("t-moss")).view, "t-moss"),
  ).toEqual({ look: "waits", told: "waits on you", ground: "bg-selected" });
});

test("a Tendy's Safety reviewer has no row, and with the reviewer open the Tendy it reviews is the row chosen", () => {
  const { view } = drawnLiveAt(GARDENS, fixture(), at("t-still-sedge"));
  const items = tree(view).getAllByRole("treeitem");
  expect([
    items.some(
      (one) =>
        one.dataset.garden === "t-still-sedge" ||
        one.dataset.garden === "t-pale-rush",
    ),
    items
      .filter((one) => one.getAttribute("aria-current") === "page")
      .map((one) => one.dataset.garden),
  ]).toEqual([false, ["t-fern"]]);
});

const ROW_HEIGHT = 32;

const BOXES = "[data-home-press], [data-garden], [data-shelf]";

const slotOf = (element: Element): number =>
  [...document.querySelectorAll(BOXES)].indexOf(element);

const laidOut = () => {
  const real = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (!this.matches(BOXES)) return real.call(this);
    const at = slotOf(this);
    const box = {
      left: 0,
      top: at * ROW_HEIGHT,
      width: 240,
      height: ROW_HEIGHT,
    };
    return {
      ...box,
      x: 0,
      y: box.top,
      right: 240,
      bottom: box.top + ROW_HEIGHT,
      toJSON: () => box,
    } as DOMRect;
  };
  return () => {
    HTMLElement.prototype.getBoundingClientRect = real;
  };
};

let restored = () => {};

beforeEach(() => {
  restored = laidOut();
});

afterEach(() => restored());

type Onto = RegExp | string | HTMLElement;

const rowAt = (view: View, onto: Onto): number => slotOf(rowOf(view, onto));

const heldFrom = async (
  from: HTMLElement,
  onto: HTMLElement,
  part: number,
): Promise<number> => {
  const y = (slotOf(onto) + part) * ROW_HEIGHT;
  await act(
    async () =>
      void fireEvent.pointerDown(from, {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: 40,
        clientY: slotOf(from) * ROW_HEIGHT + 16,
      }),
  );
  await act(
    async () =>
      void fireEvent.pointerMove(window, {
        pointerId: 1,
        clientX: 40,
        clientY: y,
      }),
  );
  return y;
};

const rowOf = (view: View, onto: Onto): HTMLElement =>
  onto instanceof HTMLElement
    ? onto
    : tree(view).getByRole("treeitem", { name: onto });

const held = (
  view: View,
  from: RegExp | string,
  onto: Onto,
  part: number,
): Promise<number> => heldFrom(rowOf(view, from), rowOf(view, onto), part);

const draggedFrom = async (
  from: HTMLElement,
  onto: HTMLElement,
  part: number,
) => {
  const y = await heldFrom(from, onto, part);
  await act(
    async () =>
      void fireEvent.pointerUp(window, {
        pointerId: 1,
        clientX: 40,
        clientY: y,
      }),
  );
};

const dragged = (view: View, from: RegExp | string, onto: Onto, part: number) =>
  draggedFrom(rowOf(view, from), rowOf(view, onto), part);

const TOP = 0.1;

const MIDDLE = 0.5;

const BOTTOM = 0.9;

const answered = async (
  view: View,
  title: string,
  words: string,
  verb: string,
) => {
  const dialog = view.getByRole("alertdialog", { name: title });
  await act(async () => {
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), {
      target: { value: words },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: verb }));
  });
};

test("a row dragged onto another garden asks why, and asks the move with the reason given", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Willow/, "Fern", MIDDLE);
  expect(seen.acts).toEqual([]);
  await answered(
    view,
    "Move Willow into Fern?",
    "the billing work lives in Fern",
    "Ask to move",
  );
  expect(seen.acts).toEqual([
    {
      kind: "move",
      tendy: at("t-dusk-otter"),
      parent: at("t-fern"),
      why: "the billing work lives in Fern",
    },
  ]);
  expect(view.queryByRole("alertdialog")).toBeNull();
});

test("a row dragged into a garden nested deeper asks to grow there, and Escape asks nothing", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Maple/, "Fern", MIDDLE);
  await act(
    async () =>
      void fireEvent.keyDown(view.getByRole("textbox", { name: "Why" }), {
        key: "Escape",
      }),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
  await dragged(view, "Fern", /^Linden/, MIDDLE);
  await answered(
    view,
    "Move Fern into Linden?",
    "Linden now runs the planting",
    "Ask to move",
  );
  expect(seen.acts).toEqual([
    {
      kind: "move",
      tendy: at("t-fern"),
      parent: at("t-tidal-wren"),
      why: "Linden now runs the planting",
    },
  ]);
});

const UNDER_HOME =
  'root = Stack("stack", [Sidebar("Gardens", [Home("Home"), Gardens("Gardens")])])';

test("a row held over Home at the sidebar's head marks it as where the row lands, and dropped there it asks to grow at the top level", async () => {
  const { view, seen } = drawnLive(UNDER_HOME, fixture());
  const home = view.container.querySelector<HTMLElement>("[data-home-press]")!;
  const y = await held(view, /^Maple/, home, MIDDLE);
  expect(home.className).toContain("ring-accent");
  await act(
    async () =>
      void fireEvent.pointerUp(window, {
        pointerId: 1,
        clientX: 40,
        clientY: y,
      }),
  );
  expect(home.className).not.toContain("ring-accent");
  await answered(
    view,
    "Move Maple into Home?",
    "it stands on its own now",
    "Ask to move",
  );
  await dragged(view, "Moss", home, MIDDLE);
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([
    [
      {
        kind: "move",
        tendy: at("t-calm-moth"),
        parent: at("t-juniper"),
        why: "it stands on its own now",
      },
    ],
    null,
  ]);
});

test("a row dragged to the top or bottom edge of a row beside it is placed there, with nobody asked", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Willow/, /^Linden/, TOP);
  await dragged(view, /^Willow/, /^Thistle/, BOTTOM);
  await dragged(view, "Moss", "Fern", BOTTOM);
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-dusk-otter"), after: "first" },
    { kind: "order", tendy: at("t-dusk-otter"), after: at("t-reed") },
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
  ]);
  expect(view.queryByRole("alertdialog")).toBeNull();
});

test("a row dropped where it already grows, where it already stands, or inside its own garden asks and places nothing", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Willow/, "Moss", MIDDLE);
  await dragged(view, /^Willow/, /^Rowan/, BOTTOM);
  await dragged(view, /^Rowan/, /^Maple/, MIDDLE);
  await dragged(view, /^Rowan/, /^Rowan/, MIDDLE);
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([[], null]);
});

test("a row held below an open garden shows where it lands: after everything inside that garden, at that garden's depth", async () => {
  const { view } = drawnLive(GARDENS, fixture());
  await held(view, /^Thistle/, /^Rowan/, BOTTOM);
  const line = document.querySelector<HTMLElement>("[data-drop-line]")!;
  const rowan = tree(view).getByRole("treeitem", { name: /^Rowan/ });
  expect([line.style.top, line.style.left]).toEqual([
    `${(rowAt(view, /^Maple/) + 1) * ROW_HEIGHT - 1}px`,
    rowan.style.paddingLeft,
  ]);
});

test("a reason is asked before a move is: Ask to move and Refuse stay off while Why is blank", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Willow/, "Fern", MIDDLE);
  const dialog = view.getByRole("alertdialog", {
    name: "Move Willow into Fern?",
  });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Why" }), {
    target: { value: "  " },
  });
  fireEvent.submit(dialog);
  expect([
    within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Ask to move",
    }).disabled,
    seen.acts,
    view.queryByRole("alertdialog") === null,
  ]).toEqual([true, [], false]);
});

test("a drag is never a press: the row dropped is not opened", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  await dragged(view, /^Willow/, /^Linden/, TOP);
  fireEvent.click(tree(view).getByRole("treeitem", { name: /^Willow/ }));
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-dusk-otter"), after: "first" },
  ]);
});

test("Move up and Move down in a row's menu place it among the rows beside it, and the first offers no Move up", async () => {
  const { view, seen } = drawnLive(GARDENS, fixture());
  const menu = async (name: RegExp | string) => {
    await act(async () =>
      openMenu(
        within(tree(view).getByRole("treeitem", { name })).getByRole("button", {
          name: /^More: /,
        }),
      ),
    );
    return view.getAllByRole("menuitem").map((one) => one.textContent);
  };
  expect(await menu("Moss")).not.toContain("Move up");
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Move down" })),
  );
  await menu(/^Willow/);
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Move up" })),
  );
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
    { kind: "order", tendy: at("t-dusk-otter"), after: at("t-tidal-wren") },
  ]);
});

test("Move down in an open menu follows a new sibling that arrives beside it", async () => {
  const data = fixture();
  const { view, movedTo, seen } = drawnLive(GARDENS, data);
  await act(async () =>
    openMenu(view.getByRole("button", { name: "More: Moss" })),
  );
  movedTo(
    {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === at("t-dusk-otter")
          ? { ...one, parent: at("t-juniper") }
          : one,
      ),
    },
    FIXTURE_NOW,
  );
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Move down" })),
  );
  expect(seen.acts).toEqual([
    { kind: "order", tendy: at("t-moss"), after: at("t-dusk-otter") },
  ]);
});

test("a Gardener reads what a move changes before it agrees", () => {
  const data = waitingOnBoth();
  const safety = {
    id: "gate.safety",
    label: "Safety",
    critical: true,
    was: "reviewing",
    becomes: "yolo",
  };
  const { view } = drawnLive(GARDENS, {
    ...data,
    moves: data.moves.map((move) => ({ ...move, changes: [safety] })),
  });
  expect(
    tree(view).getByRole("group", { name: "Take Willow in from Moss?" })
      .textContent,
  ).toContain("Safety (critical): reviewing, then yolo");
});

const waitingOnBoth = () => {
  const data = fixture();
  const move = {
    id: "move-1",
    by: { kind: "person" as const },
    asker: "the person",
    tendy: at("t-dusk-otter"),
    name: "Willow",
    from: at("t-moss"),
    to: at("t-fern"),
    about: "",
    why: "the work belongs there",
    at: FIXTURE_AT,
    changes: [],
    above: { from: [], to: [] },
    due: FIXTURE_AT,
    waiting: [at("t-moss"), at("t-fern")],
  };
  return { ...data, moves: [move] };
};

test("a move waiting on its Gardeners reads on the moved row, and under each Gardener's row it is asked from that side with Agree and Refuse", async () => {
  const { view, seen } = drawnLive(GARDENS, waitingOnBoth());
  expect(
    tree(view).getByRole("treeitem", { name: /^Willow/ }).textContent,
  ).toContain("moving into Fern, waiting on Moss and Fern");
  const asked = (question: string) =>
    tree(view).getByRole("group", { name: question });
  expect([
    asked("Let Willow go to Fern?").textContent,
    asked("Take Willow in from Moss?").textContent,
  ]).toEqual([
    "Let Willow go to Fern?The person: the work belongs there",
    "Take Willow in from Moss?The person: the work belongs there",
  ]);
  fireEvent.click(
    within(asked("Let Willow go to Fern?")).getByRole("button", {
      name: "Agree to move Willow from Moss into Fern",
    }),
  );
  fireEvent.click(
    within(asked("Take Willow in from Moss?")).getByRole("button", {
      name: "Refuse moving Willow from Moss into Fern…",
    }),
  );
  expect(seen.acts).toEqual([
    {
      kind: "answerMove",
      tendy: at("t-dusk-otter"),
      head: at("t-moss"),
      answer: "agree",
      words: "",
    },
  ]);
  await answered(
    view,
    "Refuse moving Willow from Moss into Fern?",
    "Fern is full this week",
    "Refuse",
  );
  expect(seen.acts).toEqual([
    {
      kind: "answerMove",
      tendy: at("t-dusk-otter"),
      head: at("t-moss"),
      answer: "agree",
      words: "",
    },
    {
      kind: "answerMove",
      tendy: at("t-dusk-otter"),
      head: at("t-fern"),
      answer: "refuse",
      words: "Fern is full this week",
    },
  ]);
});

test("a move asked of a Gardener stands apart from its row: pressing its words opens nothing, and the row's name stays its own", () => {
  const { view, seen } = drawnLive(GARDENS, waitingOnBoth());
  const fern = tree(view).getByRole("treeitem", { name: "Fern" });
  const asked = tree(view).getByRole("group", {
    name: "Take Willow in from Moss?",
  });
  fireEvent.click(
    within(asked).getByText("The person: the work belongs there"),
  );
  expect([
    fern.contains(asked),
    fern.textContent?.includes("Willow"),
    seen.acts,
  ]).toEqual([false, false, []]);
});

test("a pointer drawn across a name being typed selects its words and drags no garden", async () => {
  const { presses, seen } = recordedPresses(UNSCRIPTED);
  const moss = at("t-moss");
  const view = drawnWith(GARDENS, {
    ...portsFor(
      {
        data: fixture(),
        now: FIXTURE_NOW,
        here: at("t-juniper"),
        inView: GARDEN_IN_VIEW,
      },
      presses,
      () => {},
    ),
    renaming: { tendy: moss, spot: "side:t-moss", refusal: null },
  });
  const field = within(view.getByRole("tree", { name: "Gardens" })).getByRole(
    "textbox",
    { name: "Tendy name" },
  );
  await act(
    async () =>
      void fireEvent.pointerDown(field, {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: 40,
        clientY: ROW_HEIGHT + 16,
      }),
  );
  await act(
    async () =>
      void fireEvent.pointerMove(window, {
        pointerId: 1,
        clientX: 40,
        clientY: 7 * ROW_HEIGHT + 16,
      }),
  );
  await act(
    async () =>
      void fireEvent.pointerUp(window, {
        pointerId: 1,
        clientX: 40,
        clientY: 7 * ROW_HEIGHT + 16,
      }),
  );
  expect([
    seen.filter(
      (one) => "kind" in one && (one.kind === "order" || one.kind === "move"),
    ),
    view.queryByRole("alertdialog"),
    document.querySelector("[data-drop-line]"),
  ]).toEqual([[], null, null]);
});

test("a garden row's fold arrow and its More press each say their whole name in the app's tip on keyboard focus, with no browser title, and More names its garden", async () => {
  const { view } = drawnLive(GARDENS, fixture());
  const moss = tree(view).getByRole("treeitem", { name: "Moss" });
  const fold = within(moss).getByRole("button", {
    name: /^(Fold|Unfold) Moss$/,
  });
  const more = within(moss).getByRole("button", { name: "More: Moss" });
  const tips: (string | null)[] = [];
  for (const press of [fold, more]) {
    await act(async () => void fireEvent.focus(press));
    tips.push((await view.findByRole("tooltip")).textContent);
    await act(async () => void fireEvent.blur(press));
  }
  expect([
    tips,
    [fold, more].map((press) => press.hasAttribute("title")),
    more.querySelector("svg")?.getAttribute("width"),
  ]).toEqual([
    [fold.getAttribute("aria-label"), "More: Moss"],
    [false, false],
    "14",
  ]);
});

const shelfOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-shelf]")!;

const shelfHead = (view: View) =>
  within(shelfOf(view)).getByRole("button", { name: "Backyard" });

const asleep = (view: View) =>
  within(view.getByRole("tree", { name: "Backyard" }));

const asleepRows = (view: View) =>
  asleep(view)
    .getAllByRole("treeitem")
    .map((item) => [
      item.dataset.garden,
      item.getAttribute("aria-level"),
      item.querySelector("[data-row-wakes]")?.textContent ?? null,
    ]);

const unfolded = (view: View, ...names: readonly (RegExp | string)[]) => {
  for (const name of names)
    fireEvent.keyDown(asleep(view).getByRole("treeitem", { name }), {
      key: "ArrowRight",
    });
};

test("every machine's Backyard is one shelf after the tree and no row of it: a header that says how many gardens are asleep, open at first, holding them soonest wake first whichever machine they sleep on, with no time on a garden snoozed inside another", () => {
  const { view } = drawnLive(GARDENS, backyardsFixture());
  expect(levels(view)).toEqual([
    ["t-moss", "1"],
    ["t-tidal-wren", "2"],
    ["t-dusk-otter", "2"],
    ["t-reed", "2"],
  ]);
  const head = shelfHead(view);
  expect([
    view.container.querySelectorAll(
      '[data-garden="t-backyard"], [data-garden="t-backyard-devbox"]',
    ).length,
    (view
      .getByRole("tree", { name: "Gardens" })
      .compareDocumentPosition(shelfOf(view)) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
      0,
    head.getAttribute("aria-expanded"),
    head.querySelector("[data-shelf-count]")?.textContent,
    head.getAttribute("aria-description"),
  ]).toEqual([0, true, "true", "3", "3 gardens asleep"]);
  unfolded(view, /^Rowan/);
  expect(asleepRows(view)).toEqual([
    ["t-quiet-heron", "1", "Fri 9:00"],
    ["t-calm-moth", "2", null],
    ["t-fern", "1", "25 Nov 9:00"],
    ["t-ember", "1", "27 Nov 9:00"],
  ]);
  expect(
    asleep(view)
      .getByRole("treeitem", { name: /^Rowan/ })
      .getAttribute("aria-label"),
  ).toBe("Rowan, wakes Fri 9:00");
});

test("with no Backyard on any machine there is no shelf", () => {
  const { view } = drawnLive(GARDENS, fixture());
  expect(view.container.querySelector("[data-shelf]")).toBeNull();
});

test("a snoozed garden's wake time stands on its own line under the name, so a long name never shares the row with it", () => {
  const { view } = drawnLive(GARDENS, backyardsFixture());
  const row = asleep(view)
    .getAllByRole("treeitem")
    .find((item) => item.dataset.garden === "t-quiet-heron");
  const wakes = row?.querySelector<HTMLElement>("[data-row-wakes]");
  expect([
    wakes?.textContent,
    wakes?.parentElement?.contains(
      row?.querySelector("[data-garden-role]") ?? null,
    ),
    wakes?.classList.contains("basis-full"),
  ]).toEqual(["Fri 9:00", true, true]);
});

const memoryStashes = () => {
  const kept = new Map<string, string>();
  return (key: string) => ({
    read: () => kept.get(key) ?? null,
    write: (text: string) => void kept.set(key, text),
  });
};

test("the shelf folds on a press of its header and stays folded when the sidebar is drawn again, and unfolded it stays open", () => {
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    stashes: memoryStashes(),
  });
  const drawnAgain = () =>
    drawnWith(GARDENS, {
      ...portsFor(
        {
          data: backyardsFixture(),
          now: FIXTURE_NOW,
          here: at("t-juniper"),
          inView: GARDEN_IN_VIEW,
        },
        recordedPresses(UNSCRIPTED).presses,
        () => {},
      ),
      window,
    });
  const shown = (view: View) => [
    shelfHead(view).getAttribute("aria-expanded"),
    view.queryByRole("tree", { name: "Backyard" }) !== null,
  ];
  const first = drawnAgain();
  fireEvent.click(shelfHead(first));
  expect(shown(first)).toEqual(["false", false]);
  first.unmount();
  const second = drawnAgain();
  expect(shown(second)).toEqual(["false", false]);
  fireEvent.click(shelfHead(second));
  second.unmount();
  expect(shown(drawnAgain())).toEqual(["true", true]);
});

test("drawn with a garden asleep in view, the shelf is open though it was kept folded", () => {
  const stashes = memoryStashes();
  stashes("tend.side.backyard").write(JSON.stringify("folded"));
  const window = windowOf({ ...windowFactsOn(UNSCRIPTED, []), stashes });
  const drawnAt = (here: string) =>
    drawnWith(GARDENS, {
      ...portsFor(
        {
          data: backyardsFixture(),
          now: FIXTURE_NOW,
          here: at(here),
          inView: GARDEN_IN_VIEW,
        },
        recordedPresses(UNSCRIPTED).presses,
        () => {},
      ),
      window,
    });
  const atHome = drawnAt("t-juniper");
  expect(shelfHead(atHome).getAttribute("aria-expanded")).toBe("false");
  atHome.unmount();
  const asleepInView = drawnAt("t-fern");
  expect(
    asleep(asleepInView)
      .getByRole("treeitem", { name: /^Fern/ })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("the shelf's header says when a Backyard's own Tendy waits on the person, and is marked while a Backyard is the garden in view", () => {
  const data = backyardsFixture();
  const asking = {
    ...data,
    asks: [
      ...data.asks,
      {
        ...data.asks[1]!,
        id: CallId.spelled("ask-backyard"),
        from: at("t-backyard"),
      },
    ],
  };
  const quiet = shelfHead(drawnLive(GARDENS, data).view);
  const seen = [
    quiet.querySelector('[data-state="needs"]'),
    quiet.getAttribute("aria-description"),
    quiet.getAttribute("aria-current"),
  ];
  cleanup();
  const called = shelfHead(drawnLiveAt(GARDENS, asking, at("t-backyard")).view);
  expect([
    seen,
    called.querySelector('[data-state="needs"]') !== null,
    called.getAttribute("aria-description"),
    called.getAttribute("aria-current"),
  ]).toEqual([
    [null, "3 gardens asleep", null],
    true,
    "3 gardens asleep, waits on you: Backyard",
    "page",
  ]);
});

test("going into a garden asleep on a folded shelf unfolds the shelf, so the garden in view shows", () => {
  const { view, wentTo } = drawnLive(GARDENS, backyardsFixture());
  fireEvent.click(shelfHead(view));
  expect(view.queryByRole("tree", { name: "Backyard" })).toBeNull();
  wentTo(at("t-fern"));
  expect(
    asleep(view)
      .getByRole("treeitem", { name: /^Fern/ })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("the shelf's gardens are a tree of their own with its own stop: down from the last garden of the tree stays there, and on the shelf right unfolds a garden and steps into it and Enter opens it", () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  const thistle = tree(view).getByRole("treeitem", { name: /^Thistle/ });
  const item = (name: RegExp | string) =>
    asleep(view).getByRole("treeitem", { name });
  act(() => thistle.focus());
  fireEvent.keyDown(thistle, { key: "ArrowDown" });
  expect(document.activeElement).toBe(thistle);
  expect(
    asleep(view)
      .getAllByRole("treeitem")
      .filter((one) => one.tabIndex === 0),
  ).toEqual([item(/^Rowan/)]);
  act(() => item(/^Rowan/).focus());
  fireEvent.keyDown(item(/^Rowan/), { key: "ArrowRight" });
  fireEvent.keyDown(item(/^Rowan/), { key: "ArrowRight" });
  expect(document.activeElement).toBe(item(/^Maple/));
  fireEvent.keyDown(item(/^Maple/), { key: "Enter" });
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-calm-moth") } },
  ]);
});

test("the shelf stands outside the order of the gardens: a row dropped on its edge is snoozed, never placed after it, and Move down passes it by", async () => {
  const { view, seen } = drawnLive(GARDENS, snoozedFixture());
  await dragged(view, "Fern", shelfOf(view), BOTTOM);
  expect([
    seen.acts,
    view.getByRole("alertdialog", { name: "Snooze Fern until…" }) !== null,
  ]).toEqual([[], true]);
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Cancel" })),
  );
  const menu = async (name: RegExp | string) => {
    await act(async () =>
      openMenu(
        within(tree(view).getByRole("treeitem", { name })).getByRole("button", {
          name: /^More: /,
        }),
      ),
    );
    return view.getAllByRole("menuitem").map((one) => one.textContent);
  };
  expect(await menu("Fern")).not.toContain("Move down");
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Start over" })),
  );
  await menu("Moss");
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Move down" })),
  );
  expect(seen.acts).toEqual([
    { kind: "restart", tendy: at("t-fern") },
    { kind: "order", tendy: at("t-moss"), after: at("t-fern") },
  ]);
});

const opened = async (
  view: View,
  row: RegExp | string,
  item: RegExp | string,
) => {
  await act(async () => {
    openMenu(
      within(view.getByRole("treeitem", { name: row })).getByRole("button", {
        name: /^More: /,
      }),
    );
    await frame();
  });
  await act(async () => {
    fireEvent.click(view.getByRole("menuitem", { name: item }));
    await frame();
    await frame();
  });
};

test("a garden's menu snoozes it until a preset, each with the time it lands on, and the press sends the preset, not a time", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  await opened(view, "Moss", "Snooze");
  const presets = within(
    view.getByRole("menu", { name: "Snooze" }),
  ).getAllByRole("menuitem");
  expect(presets.map((one) => one.textContent)).toEqual([
    "Later today18:00",
    "Tomorrow morningThu 9:00",
    "Next MondayMon 9:00",
    "In a week18 Nov 11:30",
    "Pick a date…",
  ]);
  await act(async () => fireEvent.click(presets[1]!));
  expect(seen.acts).toEqual([
    {
      kind: "snooze",
      tendy: at("t-moss"),
      until: { kind: "preset", preset: "tomorrowMorning" },
    },
  ]);
});

test("a snoozed garden's menu wakes it now or sets a new end", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  await opened(view, /^Fern/, "Wake now");
  await opened(view, /^Fern/, "Snooze until");
  await act(async () =>
    fireEvent.click(
      within(view.getByRole("menu", { name: "Snooze until" })).getByRole(
        "menuitem",
        { name: /^In a week/ },
      ),
    ),
  );
  expect(seen.acts).toEqual([
    { kind: "snooze", tendy: at("t-fern"), until: { kind: "awake" } },
    {
      kind: "snooze",
      tendy: at("t-fern"),
      until: { kind: "preset", preset: "inAWeek" },
    },
  ]);
});

const shelfMenu = async (view: View) => {
  await act(async () => {
    openMenu(
      within(shelfOf(view)).getByRole("button", { name: "More: Backyard" }),
    );
    await frame();
  });
};

test("the shelf's menu holds what a Backyard offers: opening it, its terminal and starting it over, and nothing that moves, renames, snoozes or ends it", async () => {
  const { view, seen } = drawnLive(GARDENS, snoozedFixture());
  await shelfMenu(view);
  expect(view.getAllByRole("menuitem").map((one) => one.textContent)).toEqual([
    "Open Backyard",
    "Open terminal",
    "Start over",
  ]);
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Open Backyard" })),
  );
  await shelfMenu(view);
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: "Start over" })),
  );
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-backyard") } },
    { kind: "restart", tendy: at("t-backyard") },
  ]);
});

test("where opening a Backyard is all that is offered, as on the phone, the shelf's one offer is a press of its own and no menu of one", () => {
  const recorded = recordedPresses(UNSCRIPTED);
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    granted: {
      ...WINDOW_REACH,
      offered: offeredBy((name) => PHONE_CALLS.has(name)),
    },
  });
  const view = drawnWith(GARDENS, {
    ...portsFor(
      {
        data: snoozedFixture(),
        now: FIXTURE_NOW,
        here: at("t-juniper"),
        inView: GARDEN_IN_VIEW,
      },
      recorded.presses,
      () => {},
    ),
    window,
  });
  const shelf = within(shelfOf(view));
  expect(shelf.queryByRole("button", { name: "More: Backyard" })).toBeNull();
  fireEvent.click(shelf.getByRole("button", { name: "Open Backyard" }));
  expect(recorded.seen).toEqual([
    { kind: "open", subject: { kind: "tendy", tendy: at("t-backyard") } },
  ]);
});

test("with a Backyard on more than one machine the shelf's menu holds each under its own name", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  await shelfMenu(view);
  expect(
    view.getAllByRole("group").map((group) => [
      group.getAttribute("aria-labelledby") === null
        ? null
        : document.getElementById(group.getAttribute("aria-labelledby")!)
            ?.textContent,
      within(group)
        .getAllByRole("menuitem")
        .map((one) => one.textContent),
    ]),
  ).toEqual([
    ["Backyard", ["Open Backyard", "Open terminal", "Start over"]],
    [
      "Backyard · devbox",
      ["Open Backyard · devbox", "Open terminal", "Start over"],
    ],
  ]);
  await act(async () =>
    fireEvent.click(
      view.getByRole("menuitem", { name: "Open Backyard · devbox" }),
    ),
  );
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: at("t-backyard-devbox") },
    },
  ]);
});

test("Pick a date opens a moment in the person's zone, and Snooze stays off until one is picked", async () => {
  const recorded = recordedPresses(UNSCRIPTED);
  const seen = { acts: recorded.seen };
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    viewer: { timeZone: "America/New_York", locale: "en-US" },
  });
  const data = backyardsFixture();
  const view = drawnWith(GARDENS, {
    ...portsFor(
      { data, now: FIXTURE_NOW, here: at("t-juniper"), inView: GARDEN_IN_VIEW },
      recorded.presses,
      () => {},
    ),
    window,
  });
  await opened(view, "Moss", "Snooze");
  await act(async () =>
    fireEvent.click(
      within(view.getByRole("menu", { name: "Snooze" })).getByRole("menuitem", {
        name: "Pick a date…",
      }),
    ),
  );
  const dialog = view.getByRole("alertdialog", { name: "Snooze Moss until…" });
  const snooze = within(dialog).getByRole<HTMLButtonElement>("button", {
    name: "Snooze",
  });
  expect(snooze.disabled).toBe(true);
  fireEvent.change(
    within(dialog).getByLabelText("Pick a date", { selector: "input" }),
    { target: { value: "2026-12-01T08:30" } },
  );
  await act(async () => fireEvent.click(snooze));
  expect(seen.acts).toEqual([
    {
      kind: "snooze",
      tendy: at("t-moss"),
      until: { kind: "at", at: "2026-12-01T13:30:00.000Z" },
    },
  ]);
});

test("a garden held over the shelf marks its header as where it lands; dropped there it is offered the presets in place of a reason, and one press snoozes it", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  const y = await held(view, "Moss", shelfOf(view), MIDDLE);
  const head = shelfOf(view).querySelector<HTMLElement>("[data-shelf-head]")!;
  expect(head.className).toContain("ring-accent");
  await act(
    async () =>
      void fireEvent.pointerUp(window, {
        pointerId: 1,
        clientX: 40,
        clientY: y,
      }),
  );
  expect(head.className).not.toContain("ring-accent");
  const dialog = view.getByRole("alertdialog", { name: "Snooze Moss until…" });
  await act(async () =>
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Next Monday/ }),
    ),
  );
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([
    [
      {
        kind: "snooze",
        tendy: at("t-moss"),
        until: { kind: "preset", preset: "nextMonday" },
      },
    ],
    null,
  ]);
});

test("the shelf takes a garden only into its own machine's Backyard: one whose machine keeps none, and one already asleep, are asked nothing there", async () => {
  const data = backyardsFixture();
  const { view, seen } = drawnLive(GARDENS, {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === at("t-moss") ? { ...one, machine: "laptop" } : one,
    ),
  });
  await dragged(view, /^Moss/, shelfOf(view), MIDDLE);
  await draggedFrom(
    asleep(view).getByRole("treeitem", { name: /^Fern/ }),
    shelfOf(view),
    MIDDLE,
  );
  expect([seen.acts, view.queryByRole("alertdialog")]).toEqual([[], null]);
});

test("a snoozed garden dragged off the shelf onto Home at the sidebar's head wakes it and asks why it moves to the top level", async () => {
  const { view, seen } = drawnLive(UNDER_HOME, backyardsFixture());
  await draggedFrom(
    asleep(view).getByRole("treeitem", { name: /^Rowan/ }),
    view.container.querySelector<HTMLElement>("[data-home-press]")!,
    MIDDLE,
  );
  await answered(
    view,
    "Wake Rowan and move it into Home?",
    "it stands on its own now",
    "Wake and move",
  );
  expect(seen.acts).toEqual([
    {
      kind: "wakeInto",
      tendy: at("t-quiet-heron"),
      parent: at("t-juniper"),
      why: "it stands on its own now",
    },
  ]);
});

test("a snoozed garden dragged off the shelf onto a garden wakes it and asks why it moves there; dropped on a garden asleep it is asked nothing", async () => {
  const { view, seen } = drawnLive(GARDENS, backyardsFixture());
  unfolded(view, /^Rowan/);
  const fern = asleep(view).getByRole("treeitem", { name: /^Fern/ });
  const maple = asleep(view).getByRole("treeitem", { name: /^Maple/ });
  await draggedFrom(fern, maple, MIDDLE);
  expect(view.queryByRole("alertdialog")).toBeNull();
  await draggedFrom(
    fern,
    tree(view).getByRole("treeitem", { name: "Moss" }),
    MIDDLE,
  );
  await answered(
    view,
    "Wake Fern and move it into Moss?",
    "the rounding work is back",
    "Wake and move",
  );
  expect(seen.acts).toEqual([
    {
      kind: "wakeInto",
      tendy: at("t-fern"),
      parent: at("t-moss"),
      why: "the rounding work is back",
    },
  ]);
});

test("Grows in offers no Backyard and no garden asleep in one, and a garden snoozed inside another offers no move at all", async () => {
  const { view } = drawnLive(GARDENS, backyardsFixture());
  await opened(view, /^Linden/, /^Grows in/);
  expect(
    within(view.getByRole("dialog", { name: "Move Linden into…" }))
      .getAllByRole("option")
      .map((one) => one.textContent),
  ).toEqual(["Home", "Moss", "Willow", "Thistle"]);
  await act(async () =>
    fireEvent.keyDown(within(view.getByRole("dialog")).getByRole("combobox"), {
      key: "Escape",
    }),
  );
  unfolded(view, /^Rowan/);
  await act(async () =>
    openMenu(
      within(asleep(view).getByRole("treeitem", { name: /^Maple/ })).getByRole(
        "button",
        { name: /^More: / },
      ),
    ),
  );
  expect(
    view
      .getAllByRole("menuitem")
      .map((one) => one.textContent)
      .filter((one) => /^(Grows in|Move)/.test(one ?? "")),
  ).toEqual([]);
});

const growsInOfLinden = async (view: View) => {
  const linden = tree(view).getByRole("treeitem", { name: /^Linden/ });
  await act(async () =>
    openMenu(within(linden).getByRole("button", { name: /^More: / })),
  );
  await act(async () =>
    fireEvent.click(view.getByRole("menuitem", { name: /^Grows in/ })),
  );
  return within(view.getByRole("dialog", { name: "Move Linden into…" }))
    .getAllByRole("option")
    .map((one) => [one.textContent, one.style.paddingLeft]);
};

test("a garden renamed while another row holds the tree's stop is named so in that row's Grows in", async () => {
  const data = fixture();
  const { view, movedTo } = drawnLive(GARDENS, data);
  fireEvent.focus(tree(view).getByRole("treeitem", { name: /^Linden/ }));
  movedTo(
    {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === at("t-fern") ? { ...one, name: "Bracken" } : one,
      ),
    },
    FIXTURE_NOW,
  );
  expect((await growsInOfLinden(view)).at(-1)).toEqual(["Bracken", "28px"]);
});

test("a garden moved deeper while another row holds the tree's stop stands at its new depth in that row's Grows in", async () => {
  const data = fixture();
  const { view, movedTo } = drawnLive(GARDENS, data);
  fireEvent.focus(tree(view).getByRole("treeitem", { name: /^Linden/ }));
  movedTo(
    {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === at("t-fern") ? { ...one, parent: at("t-moss") } : one,
      ),
    },
    FIXTURE_NOW,
  );
  expect(await growsInOfLinden(view)).toEqual([
    ["Home", "12px"],
    ["Moss", "28px"],
    ["Rowan", "44px"],
    ["Maple", "60px"],
    ["Willow", "44px"],
    ["Fern", "44px"],
    ["Thistle", "44px"],
  ]);
});
