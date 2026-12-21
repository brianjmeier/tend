import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { useState, type ReactNode } from "react";

import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  TendyId,
  type ModelOffer,
  type Pickable,
  OWN_SIGN_IN,
  type PickAccount,
  type PickedCredential,
  type PickEntry,
  type RecentModel,
  type LadderStep,
} from "../../../../packages/protocol/src/index";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
  visibleTextIn,
} from "../../test-support/drawn-style";
import { focusAskedWhile, noneScrolled } from "../../test-support/focus";
import {
  heldRecents,
  NEVER_ASKED,
  pickerHost,
  UNSAID,
} from "../../test-support/picker";
import {
  markBeside,
  markOf,
  PLAIN,
  THREE_KINDS,
} from "../../test-support/program-marks";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { Timed } from "../../test-support/descriptions/seen";
import { fromOpener, fromPress } from "./dropdown";
import {
  headsFor,
  modelMatches,
  NO_CARDS,
  NO_LADDER,
  NOT_STARTED,
  OPENS_ON_ROUTE,
  pickedWords,
  RoutePicker,
  type AskAgain,
  type Ladder,
  type LaddersOffered,
  type PickerOpens,
  type Picks,
  type RouteChoice,
  type RunsNow,
} from "./route-picker";
import { TimersContext } from "./timers";

afterEach(cleanup);

const timed = (clock: ManualClock) =>
  function Clocked({ children }: { readonly children: ReactNode }) {
    return (
      <TimersContext.Provider value={clock}>{children}</TimersContext.Provider>
    );
  };

const AT = "2026-11-18T09:00:00.000Z";

const offer = (
  id: string,
  name: string,
  efforts: readonly string[],
): ModelOffer => ({
  id: ModelId.spelled(id),
  name,
  efforts: efforts.map((one) => Effort.spelled(one)),
  defaultEffort: null,
  preferred: false,
  ...UNSAID,
});

const OPUS = offer("opus-x", "Opus X", ["low", "high"]);
const HAIKU = offer("haiku-x", "Haiku X", []);

const entry = (
  name: string,
  on: boolean,
  models: PickEntry["models"],
): PickEntry => ({
  name: ProgramName.spelled(name),
  kind: "pi",
  shown: name,
  on,
  models,
  accounts: [],
});

const listed = (models: readonly ModelOffer[]): PickEntry["models"] => ({
  listed: { models, at: AT },
  failed: null,
});

const card = (program: string, credential: PickedCredential) => ({
  program: ProgramName.spelled(program),
  credential,
});

const PICKS: Pickable = {
  entries: [
    entry("work-pi", true, listed([OPUS, HAIKU])),
    entry("spare", true, null),
    entry("old", false, listed([OPUS])),
  ],
  ladders: [LadderName.spelled("agents"), LadderName.spelled("solo")],
  maps: [
    {
      name: LadderName.spelled("agents"),
      cards: [
        card("work-pi", { kind: "home", name: "seat one" }),
        card("spare", OWN_SIGN_IN),
      ],
    },
    { name: LadderName.spelled("solo"), cards: [card("spare", OWN_SIGN_IN)] },
  ],
  banned: [],
};

type Around = {
  readonly recent: readonly RecentModel[];
  readonly now: RunsNow;
  readonly askAgain: AskAgain;
  readonly ladder: Ladder;
  readonly settles: boolean;
};

const QUIET: Around = {
  recent: [],
  now: NOT_STARTED,
  askAgain: NEVER_ASKED,
  ladder: NO_LADDER,
  settles: true,
};

const shownOn = (
  picks: Picks,
  chosen: RouteChoice | null,
  ladders: LaddersOffered,
  opens: PickerOpens,
  around: Around,
) => {
  const chose: RouteChoice[] = [];
  const settings: string[] = [];
  const closed: string[] = [];
  const noted: RecentModel[] = [];
  const clock = manualClock(0);
  const view = render(
    <RoutePicker
      title="Runs on"
      titleRow={around.now.kind === "runs" ? "said by its press" : "drawn"}
      from={fromOpener}
      open
      onOpenChange={(open) => (open ? undefined : closed.push("close"))}
      picks={picks}
      chosen={chosen}
      now={around.now}
      ladders={ladders}
      ladder={around.ladder}
      opens={opens}
      host={pickerHost(heldRecents(around.recent, noted), around.askAgain)}
      onModel={null}
      onChoose={(choice) => chose.push(choice)}
      onSettings={around.settles ? () => settings.push("settings") : null}
    />,
    { wrapper: timed(clock) },
  );
  const dialog = view.getByRole("dialog", { name: "Runs on" });
  const named = (one: Element): string =>
    one.getAttribute("aria-label") ?? one.textContent ?? "";
  const column = (name: string | RegExp) =>
    within(dialog).getByRole("listbox", { name });
  const options = (name: string | RegExp) =>
    within(column(name)).getAllByRole("option").map(named);
  const rail = () => options("Programs");
  const marked = () =>
    within(dialog)
      .getAllByRole("option")
      .filter((one) => one.getAttribute("data-chosen") !== null)
      .map(named);
  const under = () =>
    within(dialog).queryAllByRole("option", { selected: true }).map(named);
  const columns = () => within(dialog).getAllByRole("listbox").map(named);
  const press = (name: string | RegExp) =>
    fireEvent.click(within(dialog).getByRole("option", { name }));
  const key = (name: string) => fireEvent.keyDown(dialog, { key: name });
  return {
    view,
    dialog,
    column,
    options,
    rail,
    marked,
    under,
    columns,
    press,
    key,
    chose,
    settings,
    closed,
    noted,
    clock,
  };
};

const shown = (
  picks: Picks,
  chosen: RouteChoice | null,
  ladders: LaddersOffered,
) => shownOn(picks, chosen, ladders, OPENS_ON_ROUTE, QUIET);

const READ = (pickable: Pickable): Picks => ({
  kind: "read",
  pickable,
  readFor: new Map(),
});

const picked = (
  program: string,
  model: string | null,
  effort: string | null,
): RouteChoice => ({
  kind: "picked",
  picked: {
    program: ProgramName.spelled(program),
    credential: OWN_SIGN_IN,
    model: model === null ? null : ModelId.spelled(model),
    effort: effort === null ? null : Effort.spelled(effort),
  },
});

const runs = (
  program: string,
  credential: PickedCredential | null,
  held: string | null,
): RunsNow => runsOn(program, credential, held, null, null);

const runsOn = (
  program: string,
  credential: PickedCredential | null,
  held: string | null,
  model: string | null,
  effort: string | null,
  ran: string | null = null,
): RunsNow => {
  const now = {
    kind: "runs",
    program: ProgramName.spelled(program),
    credential,
    held,
    ran,
    model,
    effort,
  } as const;
  return now;
};

const pressWithMouse = (target: Element): void => {
  fireEvent.pointerDown(target, { pointerType: "mouse" });
  fireEvent.mouseDown(target);
  fireEvent.pointerUp(target, { pointerType: "mouse" });
  fireEvent.mouseUp(target);
  fireEvent.click(target, { detail: 1 });
};

const pointerOnto = (row: Element, x: number, y: number): void => {
  fireEvent.mouseEnter(row, { clientX: x - 4, clientY: y });
  fireEvent.mouseMove(row, { clientX: x, clientY: y });
};

const groups = (list: HTMLElement): readonly string[] =>
  within(list)
    .queryAllByRole("group")
    .map((one) => one.getAttribute("aria-label") ?? "");

const inGroup = (list: HTMLElement, name: string): readonly string[] =>
  within(within(list).getByRole("group", { name }))
    .getAllByRole("option")
    .map((one) => one.getAttribute("aria-label") ?? "");

const cardsIn = (dialog: HTMLElement, name: string): readonly string[] =>
  within(within(dialog).getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((one) => one.textContent ?? "");

const scrolledOnOpen = (open: () => void): readonly string[] => {
  const scrolled: string[] = [];
  const was = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(
      `${this.closest("[role=group]")?.getAttribute("aria-label") ?? ""} › ${this.getAttribute("aria-label") ?? ""}`,
    );
  };
  try {
    open();
  } finally {
    HTMLElement.prototype.scrollIntoView = was;
  }
  return scrolled;
};

describe("the route picker's three columns", () => {
  test("a rail of the programs that are on, the models of the program looked at with its own choice first, and the levels of the model picked with the model's own first", () => {
    const { rail, options, columns } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    expect(rail()).toEqual(["work-pi", "spare"]);
    expect(options("Models of work-pi")).toEqual(["Auto", "Opus X", "Haiku X"]);
    expect(options("Effort of Opus X")).toEqual([
      "the model's own",
      "low",
      "high",
    ]);
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
  });

  test("what the Tendy runs on is marked three times on one path: its program on the rail, its model, its level; nothing else is marked", () => {
    expect(
      shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each").marked(),
    ).toEqual(["work-pi", "Opus X", "high"]);
    cleanup();
    expect(
      shown(READ(PICKS), picked("work-pi", "haiku-x", null), "none").marked(),
    ).toEqual(["work-pi", "Haiku X"]);
    cleanup();
    expect(
      shown(READ(PICKS), picked("work-pi", null, null), "none").marked(),
    ).toEqual(["work-pi", "Auto"]);
  });

  test("looking at another program or model moves the columns and the cursor, never a mark", () => {
    const { press, marked, options, columns } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    press("spare");
    expect([marked(), columns()]).toEqual([
      ["work-pi"],
      ["Programs", "Models of spare"],
    ]);
    expect(options("Models of spare")).toEqual(["Auto"]);
  });

  test("a press on the rail or on a model with levels picks nothing; a level picks the program, the account, the model and that level", () => {
    const { press, chose, columns } = shown(READ(PICKS), null, "none");
    press("work-pi");
    press("Opus X");
    expect([chose, columns()]).toEqual([
      [],
      ["Programs", "Models of work-pi", "Effort of Opus X"],
    ]);
    press("low");
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")]);
  });

  test("a model with no levels and Auto are picked at once, and draw no levels column", () => {
    const { press, chose, columns } = shown(READ(PICKS), null, "none");
    press("Haiku X");
    expect(columns()).toEqual(["Programs", "Models of work-pi"]);
    press("Auto");
    expect(chose).toEqual([
      picked("work-pi", "haiku-x", null),
      picked("work-pi", null, null),
    ]);
  });

  test("pointing at a model shows its levels at once, with no press, and a level pressed then picks that model", () => {
    const { dialog, columns, chose, press } = shown(
      READ(PICKS),
      picked("work-pi", "haiku-x", null),
      "none",
    );
    expect(columns()).toEqual(["Programs", "Models of work-pi"]);
    expect(dialog.querySelector("[data-no-levels]")?.textContent).toBe(
      "Haiku X has no effort setting",
    );
    pointerOnto(
      within(dialog).getByRole("option", { name: "Opus X" }),
      200,
      100,
    );
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
    press("high");
    expect(chose).toEqual([picked("work-pi", "opus-x", "high")]);
  });

  test("pointing at another model while one with levels is shown moves the levels to it, never the check", () => {
    const { dialog, options, marked } = shown(
      READ({
        ...PICKS,
        entries: [
          entry(
            "work-pi",
            true,
            listed([OPUS, offer("sonnet-x", "Sonnet X", ["min", "max"])]),
          ),
        ],
      }),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    expect(options("Effort of Opus X")).toEqual([
      "the model's own",
      "low",
      "high",
    ]);
    pointerOnto(
      within(dialog).getByRole("option", { name: "Sonnet X" }),
      200,
      120,
    );
    expect([options("Effort of Sonnet X"), marked()]).toEqual([
      ["the model's own", "min", "max"],
      ["work-pi", "Opus X"],
    ]);
  });

  test("the levels column keeps its place while models without levels are pointed at, so the rows never move under the pointer", () => {
    const { dialog } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    fireEvent.mouseEnter(
      within(dialog).getByRole("option", { name: "Haiku X" }),
      { clientX: 200, clientY: 120 },
    );
    expect(dialog.querySelectorAll("[data-levels]")).toHaveLength(1);
    fireEvent.mouseEnter(within(dialog).getByRole("option", { name: "Auto" }), {
      clientX: 200,
      clientY: 60,
    });
    expect([
      dialog.querySelectorAll("[data-levels]").length,
      dialog.querySelector("[data-no-levels]")?.textContent,
    ]).toEqual([1, "The program picks its own effort"]);
  });

  test("a pointer heading for the levels across other rows is aiming: only a move into the column's left edge counts, and never one going left or down the list", () => {
    const box = { left: 400, top: 40, bottom: 440, width: 168 } as DOMRect;
    expect(headsFor({ x: 200, y: 100 }, { x: 240, y: 110 }, box)).toBe(true);
    expect(headsFor({ x: 200, y: 100 }, { x: 205, y: 160 }, box)).toBe(false);
    expect(headsFor({ x: 240, y: 110 }, { x: 200, y: 100 }, box)).toBe(false);
    expect(
      headsFor({ x: 200, y: 100 }, { x: 240, y: 110 }, {
        ...box,
        width: 0,
      } as DOMRect),
    ).toBe(false);
  });

  const SONNET_LEVELS = offer("sonnet-x", "Sonnet X", ["min", "max"]);
  const TWO_LEVELLED: Pickable = {
    ...PICKS,
    entries: [entry("work-pi", true, listed([OPUS, SONNET_LEVELS]))],
  };
  const LEVELS_BOX = {
    left: 400,
    right: 568,
    top: 40,
    bottom: 440,
    width: 168,
    height: 400,
    x: 400,
    y: 40,
  };

  const aimingFrom = (dialog: HTMLElement) => {
    const levels = dialog.querySelector<HTMLElement>("[data-levels]")!;
    levels.getBoundingClientRect = () =>
      ({ ...LEVELS_BOX, toJSON: () => LEVELS_BOX }) as DOMRect;
    fireEvent.mouseEnter(
      within(dialog).getByRole("option", { name: "Opus X" }),
      { clientX: 196, clientY: 100 },
    );
    fireEvent.mouseMove(
      within(dialog).getByRole("option", { name: "Opus X" }),
      { clientX: 200, clientY: 100 },
    );
    fireEvent.mouseEnter(
      within(dialog).getByRole("option", { name: "Sonnet X" }),
      { clientX: 240, clientY: 110 },
    );
  };

  test("a pointer crossing a model on its way to the levels keeps the model it left; resting there a moment shows that model's levels", () => {
    const { dialog, columns, clock } = shown(
      READ(TWO_LEVELLED),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    aimingFrom(dialog);
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
    act(() => clock.advance(199));
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
    act(() => clock.advance(1));
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Sonnet X",
    ]);
  });

  test("a level reached before that moment passes is a level of the model the pointer left", () => {
    const { dialog, columns, clock, chose } = shown(
      READ(TWO_LEVELLED),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    aimingFrom(dialog);
    fireEvent.mouseEnter(within(dialog).getByRole("option", { name: "low" }), {
      clientX: 410,
      clientY: 120,
    });
    act(() => clock.advance(500));
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
    fireEvent.click(within(dialog).getByRole("option", { name: "low" }));
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")]);
  });

  test("a model pressed while the pointer still aims keeps the cursor on that model's levels once the moment passes", () => {
    const { dialog, clock, under } = shown(
      READ(TWO_LEVELLED),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    aimingFrom(dialog);
    fireEvent.click(within(dialog).getByRole("option", { name: "Sonnet X" }));
    const pressed = under();
    act(() => clock.advance(500));
    expect(under()).toEqual(pressed);
  });

  test("a pointer that leaves the list drops the model it was crossing, and its next point only marks where it is", () => {
    const { dialog, columns, clock, under } = shown(
      READ(TWO_LEVELLED),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    aimingFrom(dialog);
    fireEvent.mouseLeave(dialog.querySelector("[data-picker-list]")!);
    act(() => clock.advance(500));
    expect(columns()).toEqual([
      "Programs",
      "Models of work-pi",
      "Effort of Opus X",
    ]);
    fireEvent.mouseEnter(within(dialog).getByRole("option", { name: "Auto" }), {
      clientX: 200,
      clientY: 100,
    });
    expect(under()).toEqual(["Opus X"]);
  });

  test("a key pressed while the pointer aims keeps the cursor where the keys put it, and the model the pointer crossed is not shown later", () => {
    const { dialog, columns, clock, under, key } = shown(
      READ(TWO_LEVELLED),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    aimingFrom(dialog);
    key("ArrowUp");
    act(() => clock.advance(500));
    expect([columns(), under()]).toEqual([
      ["Programs", "Models of work-pi"],
      ["Auto"],
    ]);
  });

  test("opened before what may be picked is read, it opens on what the Tendy runs on once the list arrives", () => {
    const props = {
      title: "Runs on",
      titleRow: "drawn",
      from: fromOpener,
      open: true,
      onOpenChange: () => {},
      chosen: picked("spare", null, null),
      now: NOT_STARTED,
      ladders: "each",
      ladder: NO_LADDER,
      opens: OPENS_ON_ROUTE,
      host: pickerHost(heldRecents([], []), NEVER_ASKED),
      onModel: null,
      onChoose: () => {},
      onSettings: () => {},
    } as const;
    const view = render(
      <RoutePicker {...props} picks={{ kind: "reading" }} />,
      { wrapper: Timed },
    );
    view.rerender(<RoutePicker {...props} picks={READ(PICKS)} />);
    const dialog = view.getByRole("dialog", { name: "Runs on" });
    const raised = within(
      within(dialog).getByRole("listbox", { name: "Programs" }),
    )
      .getAllByRole("option")
      .filter((one) => one.hasAttribute("data-checked"))
      .map((one) => one.getAttribute("aria-label"));
    expect([
      raised,
      within(dialog).getByRole("listbox", { name: "Models of spare" }) !== null,
    ]).toEqual([["spare"], true]);
  });

  test("a program never asked says so and still offers its own choice", () => {
    const { press, column, options, chose } = shown(READ(PICKS), null, "none");
    press("spare");
    expect(
      within(column("Models of spare").parentElement!).getByText(
        "spare has not been asked for its models yet.",
      ),
    ).toBeDefined();
    expect(options("Models of spare")).toEqual(["Auto"]);
    press("Auto");
    expect(chose).toEqual([picked("spare", null, null)]);
  });

  test("a program whose last ask failed says why in its words, and offers its last list when there is one", () => {
    const failed = (listing: PickEntry["models"]): Pickable => ({
      entries: [entry("work-pi", true, listing)],
      ladders: [],
      maps: [],
      banned: [],
    });
    const without = shown(
      READ(
        failed({
          listed: null,
          failed: { why: "signed out of the provider", at: AT },
        }),
      ),
      null,
      "none",
    );
    expect(
      within(without.dialog).getByText(
        "work-pi's last ask for its models failed: signed out of the provider",
      ),
    ).toBeDefined();
    expect(without.options("Models of work-pi")).toEqual(["Auto"]);
    cleanup();
    const withList = shown(
      READ(
        failed({
          listed: { models: [OPUS], at: AT },
          failed: { why: "timed out", at: AT },
        }),
      ),
      null,
      "none",
    );
    expect(
      within(withList.dialog).getByText(
        "work-pi's last ask for its models failed: timed out",
      ),
    ).toBeDefined();
    expect(withList.options("Models of work-pi")).toEqual(["Auto", "Opus X"]);
  });

  test("with no program on it says so; the footer's press opens the garden's settings", () => {
    const { dialog, settings } = shown(
      READ({
        entries: [entry("old", false, null)],
        ladders: [],
        maps: [],
        banned: [],
      }),
      null,
      "none",
    );
    expect(
      within(dialog).getByText("No program is on for this machine."),
    ).toBeDefined();
    const press = within(dialog).getByRole("button", {
      name: "Open the garden's settings",
    });
    expect(press.querySelector("svg")).not.toBeNull();
    fireEvent.click(press);
    expect(settings).toEqual(["settings"]);
  });

  test("while it is read it says so, and a refused read says why", () => {
    expect(
      shown({ kind: "reading" }, null, "each").dialog.textContent,
    ).toContain("Reading what may be picked…");
    cleanup();
    expect(
      within(
        shown(
          { kind: "refused", why: "the link to the shed is down" },
          null,
          "each",
        ).dialog,
      ).getByRole("alert").textContent,
    ).toBe("the link to the shed is down");
  });

  test("no row's words end in an ellipsis", () => {
    const { dialog } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "each",
    );
    const spans = within(dialog)
      .getAllByRole("option")
      .flatMap((one) => [...one.querySelectorAll("span")]);
    expect([
      spans.length > 0,
      spans.filter((one) => one.classList.contains("truncate")).length,
    ]).toEqual([true, 0]);
  });

  test("a press outside the picker closes it, and one inside does not", async () => {
    const { dialog, closed } = shown(READ(PICKS), null, "each");
    await act(async () => {});
    pressWithMouse(dialog);
    expect(closed).toEqual([]);
    pressWithMouse(document.body);
    expect(closed).toEqual(["close"]);
  });
});

describe("a dropdown from the press that opened it", () => {
  function Opened() {
    const [open, setOpen] = useState(true);
    const [pressed, setPressed] = useState(0);
    return (
      <>
        <button type="button" onClick={() => setPressed((was) => was + 1)}>
          {`Elsewhere, pressed ${String(pressed)}`}
        </button>
        <RoutePicker
          title="Runs on"
          titleRow="drawn"
          picks={READ(PICKS)}
          chosen={null}
          now={NOT_STARTED}
          ladders="each"
          ladder={NO_LADDER}
          opens={OPENS_ON_ROUTE}
          host={pickerHost(heldRecents([], []), NEVER_ASKED)}
          onModel={null}
          onChoose={() => setOpen(false)}
          onSettings={() => {}}
          from={fromPress(<button type="button">Runs on</button>)}
          open={open}
          onOpenChange={setOpen}
        />
      </>
    );
  }

  test("it is no modal: the page behind keeps its presses, and a press outside closes it", async () => {
    const view = render(<Opened />, { wrapper: Timed });
    await act(async () => {});
    expect(
      view.getByRole("dialog", { name: "Runs on" }).getAttribute("aria-modal"),
    ).not.toBe("true");
    const elsewhere = view.getByRole("button", { name: /^Elsewhere/ });
    pressWithMouse(elsewhere);
    expect([view.queryByRole("dialog"), elsewhere.textContent]).toEqual([
      null,
      "Elsewhere, pressed 1",
    ]);
  });

  test("its own press closes it and opens it again, one press each, wherever the browser moves the focus on the press", async () => {
    for (const focusOnPress of [true, false]) {
      const view = render(<Opened />, { wrapper: Timed });
      await act(async () => {});
      const press = view.getByRole("button", { name: "Runs on" });
      const pressLikeABrowser = async (): Promise<void> => {
        fireEvent.pointerDown(press, { pointerType: "mouse" });
        fireEvent.mouseDown(press);
        act(() =>
          focusOnPress
            ? press.focus()
            : (document.activeElement as HTMLElement | null)?.blur(),
        );
        fireEvent.pointerUp(press, { pointerType: "mouse" });
        fireEvent.mouseUp(press);
        fireEvent.click(press, { detail: 1 });
        await act(async () => {});
      };
      await pressLikeABrowser();
      expect([
        view.queryByRole("dialog"),
        press.getAttribute("aria-expanded"),
      ]).toEqual([null, "false"]);
      await pressLikeABrowser();
      expect([
        view.queryByRole("dialog") === null,
        press.getAttribute("aria-expanded"),
      ]).toEqual([false, "true"]);
      await pressLikeABrowser();
      expect(view.queryByRole("dialog")).toBeNull();
      cleanup();
    }
  });

  test("reopening measures a fresh popup before scrolling to the selected row", async () => {
    const view = render(<Opened />, { wrapper: Timed });
    const press = view.getByRole("button", { name: "Runs on" });
    await act(async () => {});
    const positioner = view.getByRole("dialog").parentElement!;
    pressWithMouse(press);
    expect(positioner.isConnected).toBe(false);
    pressWithMouse(press);
    await act(async () => {});
    expect(view.getByRole("dialog").parentElement).not.toBe(positioner);
  });

  test("its own press closes it once, and Escape closes it with the focus back on that press", () => {
    const view = render(<Opened />, { wrapper: Timed });
    const press = view.getByRole("button", { name: "Runs on" });
    pressWithMouse(press);
    expect([
      view.queryByRole("dialog"),
      press.getAttribute("aria-expanded"),
    ]).toEqual([null, "false"]);
    fireEvent.click(press);
    fireEvent.keyDown(view.getByRole("dialog", { name: "Runs on" }), {
      key: "Escape",
    });
    expect([
      view.queryByRole("dialog"),
      document.activeElement === press,
    ]).toEqual([null, true]);
  });

  test("a pick closes it and gives the focus back to its press", async () => {
    const view = render(<Opened />, { wrapper: Timed });
    await act(async () => {});
    const press = view.getByRole("button", { name: "Runs on" });
    const dialog = view.getByRole("dialog", { name: "Runs on" });
    fireEvent.click(within(dialog).getByRole("option", { name: "work-pi" }));
    fireEvent.click(within(dialog).getByRole("option", { name: "Haiku X" }));
    await act(async () => {});
    expect([
      view.queryByRole("dialog"),
      document.activeElement === press,
    ]).toEqual([null, true]);
  });

  test("a Tab past its last press closes it and moves on to what follows its press", async () => {
    const view = render(<Opened />, { wrapper: Timed });
    await act(async () => {});
    const press = view.getByRole("button", { name: "Runs on" });
    within(view.getByRole("dialog", { name: "Runs on" }))
      .getByRole("button", { name: "Open the garden's settings" })
      .focus();
    const guards = [
      ...document.querySelectorAll<HTMLElement>("[data-base-ui-focus-guard]"),
    ];
    act(() => guards.at(-1)!.focus());
    expect([
      view.queryByRole("dialog"),
      press.getAttribute("aria-expanded"),
      document.activeElement ===
        view.getByRole("button", { name: /^Elsewhere/ }),
    ]).toEqual([null, "false", true]);
  });

  test("Escape closes it wherever the focus sits while it is open, and gives the focus back to its press", async () => {
    const view = render(<Opened />, { wrapper: Timed });
    await act(async () => {});
    const press = view.getByRole("button", { name: "Runs on" });
    const elsewhere = view.getByRole("button", { name: /^Elsewhere/ });
    elsewhere.focus();
    fireEvent.keyDown(elsewhere, { key: "Escape" });
    expect([
      view.queryByRole("dialog"),
      document.activeElement === press,
    ]).toEqual([null, true]);
  });

  test("opened from a menu, it hangs from the element focused as it opens and gives the focus back to it", () => {
    function FromMenu() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Card menu
          </button>
          {open ? (
            <RoutePicker
              title="Runs on"
              titleRow="drawn"
              picks={READ(PICKS)}
              chosen={null}
              now={NOT_STARTED}
              ladders="none"
              ladder={NO_LADDER}
              opens={OPENS_ON_ROUTE}
              host={pickerHost(heldRecents([], []), NEVER_ASKED)}
              onModel={null}
              onChoose={() => {}}
              onSettings={() => {}}
              from={fromOpener}
              open
              onOpenChange={(next) => setOpen(next)}
            />
          ) : null}
        </>
      );
    }
    const menu = render(<FromMenu />, { wrapper: Timed });
    const card = menu.getByRole("button", { name: "Card menu" });
    card.focus();
    fireEvent.click(card);
    expect(document.activeElement === card).toBe(false);
    fireEvent.keyDown(menu.getByRole("dialog", { name: "Runs on" }), {
      key: "Escape",
    });
    expect([
      menu.queryByRole("dialog"),
      document.activeElement === card,
    ]).toEqual([null, true]);
  });
});

describe("following the fallbacks", () => {
  test("the fallbacks stand on top of the rail once, however many maps the garden offers, then one mark per program", () => {
    expect(shown(READ(PICKS), null, "each").rail()).toEqual([
      "Fallbacks",
      "work-pi",
      "spare",
    ]);
    cleanup();
    expect(
      shown(
        READ({ ...PICKS, ladders: [LadderName.spelled("agents")] }),
        null,
        "each",
      ).rail(),
    ).toEqual(["Fallbacks", "work-pi", "spare"]);
    cleanup();
    expect(shown(READ(PICKS), null, "garden").rail()).toEqual([
      "Fallbacks",
      "work-pi",
      "spare",
    ]);
    cleanup();
    expect(
      shown(
        READ({ ...PICKS, ladders: [], maps: [], banned: [] }),
        null,
        "garden",
      ).rail(),
    ).toEqual(["work-pi", "spare"]);
    cleanup();
    expect(shown(READ(PICKS), null, "none").rail()).toEqual([
      "work-pi",
      "spare",
    ]);
  });

  const ONE_MAP: Pickable = {
    ...PICKS,
    ladders: [LadderName.spelled("agents")],
  };
  const SEAT_ONE: PickedCredential = { kind: "home", name: "seat one" };

  test("following, the mark is on the fallbacks and the map followed, the picker opens with the cursor on that map, and its row lists its cards in order with the one the Tendy stands on marked now", () => {
    const now = runs("work-pi", SEAT_ONE, null);
    const { dialog, marked, columns, options, under } = shownOn(
      READ(ONE_MAP),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect([marked(), columns(), options("Fallbacks"), under()]).toEqual([
      ["Fallbacks", "agents"],
      ["Programs", "Fallbacks"],
      ["agents"],
      ["agents"],
    ]);
    expect(cardsIn(dialog, "agents")).toEqual([
      "work-pi · seat one · now",
      "spare · the machine's own sign-in",
    ]);
    expect(
      within(within(dialog).getByRole("list", { name: "agents" }))
        .getAllByRole("listitem")
        .map((one) => one.getAttribute("data-stands")),
    ).toEqual(["", null]);
  });

  test("held by a limit, the card it stands on says now and nothing more, for the footer says the limit", () => {
    const now = runs(
      "work-pi",
      SEAT_ONE,
      "seat one reached its 5h limit and is free again at 15:00.",
    );
    const { dialog } = shownOn(
      READ(ONE_MAP),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect(cardsIn(dialog, "agents")).toEqual([
      "work-pi · seat one · now",
      "spare · the machine's own sign-in",
    ]);
    expect(
      within(dialog).getAllByText(
        "seat one reached its 5h limit and is free again at 15:00.",
      ),
    ).toHaveLength(1);
  });

  test("among several maps, the garden's fallbacks lead as one row, then every map in order as a row of its own; a row pressed follows it", () => {
    const now = runs("spare", OWN_SIGN_IN, null);
    const { dialog, chose, options, marked, press } = shownOn(
      READ(PICKS),
      { kind: "ladder", ladder: LadderName.spelled("solo") },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect([options("Fallbacks"), marked()]).toEqual([
      ["The garden's fallbacks", "agents", "solo"],
      ["Fallbacks", "solo"],
    ]);
    expect([cardsIn(dialog, "agents"), cardsIn(dialog, "solo")]).toEqual([
      ["work-pi · seat one", "spare · the machine's own sign-in"],
      ["spare · the machine's own sign-in · now"],
    ]);
    press("agents");
    press("The garden's fallbacks");
    expect(chose).toEqual([
      { kind: "ladder", ladder: LadderName.spelled("agents") },
      { kind: "garden" },
    ]);
  });

  test("the row followed, pressed again, closes the picker and changes nothing", () => {
    const { press, chose, closed } = shown(
      READ(PICKS),
      { kind: "ladder", ladder: LadderName.spelled("solo") },
      "each",
    );
    press("solo");
    expect([chose, closed]).toEqual([[], ["close"]]);
  });

  test("the second map followed is the one checked, and now goes on its card, never on the first map that also holds the account", () => {
    const now = runs("spare", OWN_SIGN_IN, null);
    const { dialog, marked } = shownOn(
      READ(PICKS),
      { kind: "ladder", ladder: LadderName.spelled("solo") },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect([
      marked(),
      cardsIn(dialog, "agents").filter((one) => one.endsWith(" · now")),
    ]).toEqual([["Fallbacks", "solo"], []]);
  });

  test("following the garden among several maps, the window is not told which map serves, so the garden's row is checked and no card says now", () => {
    const now = runs("spare", OWN_SIGN_IN, null);
    const { dialog, marked } = shownOn(
      READ(PICKS),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect(marked()).toEqual(["Fallbacks", "The garden's fallbacks"]);
    expect(
      [...cardsIn(dialog, "agents"), ...cardsIn(dialog, "solo")].filter((one) =>
        one.endsWith(" · now"),
      ),
    ).toEqual([]);
  });

  test("offered the garden's fallbacks alone, its maps are shown and cannot be pressed", () => {
    const { dialog, chose, options } = shown(READ(PICKS), null, "garden");
    expect(options("Fallbacks")).toEqual([
      "The garden's fallbacks",
      "agents",
      "solo",
    ]);
    const agents = within(dialog).getByRole("option", { name: "agents" });
    expect(agents.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(agents);
    expect(chose).toEqual([]);
  });

  test("on a pick, a garden's one map is a row that follows the garden's fallbacks, and nothing is marked as stood on", () => {
    const now = runs("work-pi", SEAT_ONE, null);
    const { dialog, press, chose, marked, options } = shownOn(
      READ(ONE_MAP),
      picked("work-pi", "opus-x", "high"),
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    press("Fallbacks");
    expect([marked(), options("Fallbacks"), cardsIn(dialog, "agents")]).toEqual(
      [
        ["work-pi"],
        ["agents"],
        ["work-pi · seat one", "spare · the machine's own sign-in"],
      ],
    );
    press("agents");
    expect(chose).toEqual([{ kind: "garden" }]);
  });

  test("a map with no cards says so in its row", () => {
    const { dialog } = shown(
      READ({ ...PICKS, maps: [] }),
      { kind: "garden" },
      "each",
    );
    expect(
      within(within(dialog).getByRole("option", { name: "agents" })).getByText(
        NO_CARDS,
      ),
    ).toBeDefined();
  });

  test("the fallbacks are walked by keys like any list: right goes in, up and down move, Enter follows", () => {
    const { key, under, chose } = shown(READ(PICKS), null, "each");
    expect(under()).toEqual(["Fallbacks"]);
    key("ArrowRight");
    expect(under()).toEqual(["The garden's fallbacks"]);
    key("ArrowDown");
    key("ArrowDown");
    expect(under()).toEqual(["solo"]);
    key("Enter");
    expect(chose).toEqual([
      { kind: "ladder", ladder: LadderName.spelled("solo") },
    ]);
  });

  test("a pointer moving across the fallbacks takes the cursor, as it does across models", () => {
    const { dialog, under } = shown(READ(PICKS), null, "each");
    fireEvent.mouseMove(
      within(dialog).getByRole("option", { name: "agents" }),
      { clientX: 200, clientY: 100 },
    );
    fireEvent.mouseMove(
      within(dialog).getByRole("option", { name: "agents" }),
      { clientX: 204, clientY: 104 },
    );
    expect(under()).toEqual(["agents"]);
  });

  test("with the fallbacks looked at, the search field stays drawn above the first map's row, and typing still searches every model", () => {
    const { dialog } = shown(READ(ONE_MAP), { kind: "garden" }, "each");
    const field = within(dialog).getByRole("searchbox", {
      name: "Search models",
    });
    const row = within(dialog).getByRole("option", { name: "agents" });
    expect(
      field.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.change(field, { target: { value: "haiku" } });
    expect(
      within(dialog).getByRole("listbox", { name: "Models found" }),
    ).toBeDefined();
  });
});

describe("the fallback ladder", () => {
  const step = (
    program: string,
    credential: PickedCredential,
    model: string | null,
    modelShown: string | null,
    effort: string | null,
    state: LadderStep["state"],
    frees: string | null,
  ): LadderStep => ({
    program: ProgramName.spelled(program),
    credential,
    model: model === null ? null : ModelId.spelled(model),
    modelShown,
    effort: effort === null ? null : Effort.spelled(effort),
    state,
    frees,
  });
  const STEPS: readonly LadderStep[] = [
    step(
      "work-pi",
      { kind: "home", name: "seat one" },
      "opus-x",
      "Opus X",
      "high",
      "spent",
      "2026-11-18T16:30:00.000Z",
    ),
    step("spare", OWN_SIGN_IN, null, null, null, "now", null),
    step("work-pi", OWN_SIGN_IN, "haiku-x", "Haiku X", null, "free", null),
    step(
      "work-pi",
      { kind: "home", name: "seat two" },
      "opus-x",
      "Opus X",
      "low",
      "free",
      null,
    ),
    step(
      "spare",
      { kind: "home", name: "far seat" },
      null,
      null,
      null,
      "elsewhere",
      null,
    ),
  ];
  const LADDER: Ladder = { steps: STEPS, when: (at) => at.slice(11, 16) };
  const opened = (pickable: Pickable, chosen: RouteChoice | null) =>
    shownOn(READ(pickable), chosen, "each", OPENS_ON_ROUTE, {
      ...QUIET,
      now: runs("spare", OWN_SIGN_IN, null),
      ladder: LADDER,
    });
  const ONE_LADDER: Pickable = {
    ...PICKS,
    ladders: [LadderName.spelled("agents")],
  };
  const rungs = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll<HTMLElement>("[data-rung]")].map((one) => [
      one.dataset["rung"],
      one.getAttribute("aria-label"),
    ]);

  test("the press opens on the ladder: numbered steps in order, the one that runs now marked, a spent one with when it is back, the next one saying it takes over", () => {
    const { dialog, marked, under, options } = opened(ONE_LADDER, {
      kind: "garden",
    });
    expect(rungs(dialog)).toEqual([
      [
        "spent",
        "work-pi · Opus X · high · seat one. Spent; free again at 16:30.",
      ],
      ["now", "spare · Auto · the machine's own sign-in. Runs now."],
      ["next", "Switch to work-pi · Haiku X · the machine's own sign-in"],
      ["later", "Switch to work-pi · Opus X · low · seat two"],
      ["elsewhere", "spare · Auto · far seat. Runs on another machine."],
    ]);
    expect([
      dialog.querySelector('[data-rung="now"]')?.textContent,
      dialog.querySelector('[data-rung="spent"]')?.textContent,
      dialog.querySelector('[data-rung="next"]')?.textContent,
    ]).toEqual([
      "2Autothe machine's own sign-inruns now",
      "Opus Xhighseat onespent · back 16:30",
      "3Haiku Xthe machine's own sign-inif this one is spent",
    ]);
    expect([options("Fallbacks").slice(-2), marked(), under()]).toEqual([
      ["Another model or effort…", "Edit these fallbacks"],
      ["Fallbacks", "spare · Auto · the machine's own sign-in. Runs now."],
      ["spare · Auto · the machine's own sign-in. Runs now."],
    ]);
  });

  test("choosing a step pins that route; the step that runs now only closes, and a spent step or one on another machine cannot be chosen", () => {
    const { press, chose, closed } = opened(ONE_LADDER, { kind: "garden" });
    press(/^work-pi · Opus X · high · seat one\. Spent/);
    press(/^spare · Auto · far seat/);
    press(/Runs now\.$/);
    press("Switch to work-pi · Haiku X · the machine's own sign-in");
    expect([closed, chose]).toEqual([
      ["close"],
      [
        {
          kind: "picked",
          picked: {
            program: ProgramName.spelled("work-pi"),
            credential: OWN_SIGN_IN,
            model: ModelId.spelled("haiku-x"),
            effort: null,
          },
        },
      ],
    ]);
  });

  test("from the keyboard the arrows walk the steps that can be chosen and the two presses under them, and Enter chooses", () => {
    const { key, under, chose } = opened(ONE_LADDER, { kind: "garden" });
    key("ArrowDown");
    key("ArrowDown");
    const second = under();
    key("ArrowUp");
    key("Enter");
    expect([second, chose]).toEqual([
      ["Switch to work-pi · Opus X · low · seat two"],
      [
        {
          kind: "picked",
          picked: {
            program: ProgramName.spelled("work-pi"),
            credential: OWN_SIGN_IN,
            model: ModelId.spelled("haiku-x"),
            effort: null,
          },
        },
      ],
    ]);
    key("End");
    expect(under()).toEqual(["Edit these fallbacks"]);
  });

  test("Another model or effort… reaches the models of the program that runs, and Edit these fallbacks opens the garden's settings", () => {
    const { press, columns, settings } = opened(ONE_LADDER, { kind: "garden" });
    press("Another model or effort…");
    expect(columns()).toContain("Models of spare");
    press("Fallbacks");
    press("Edit these fallbacks");
    expect(settings).toEqual(["settings"]);
  });

  test("where the picker cannot open settings the ladder ends at Another model or effort…", () => {
    const { options } = shownOn(
      READ(ONE_LADDER),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      {
        ...QUIET,
        now: runs("spare", OWN_SIGN_IN, null),
        ladder: LADDER,
        settles: false,
      },
    );
    expect(options("Fallbacks").slice(-1)).toEqual([
      "Another model or effort…",
    ]);
  });

  test("with one ladder followed the ladder is all there is; with several, or a route pinned, the ladders to follow stay under it", () => {
    expect(
      opened(ONE_LADDER, { kind: "garden" })
        .options("Fallbacks")
        .filter((one) => one === "agents"),
    ).toEqual([]);
    cleanup();
    expect(
      opened(PICKS, { kind: "ladder", ladder: LadderName.spelled("agents") })
        .options("Fallbacks")
        .slice(-3),
    ).toEqual(["The garden's fallbacks", "agents", "solo"]);
  });
});

describe("where the Tendy runs now: its press says it, the footer does not repeat it", () => {
  test("with no limit there is no footer row, no title row, and the settings glyph ends the search row", () => {
    const now = runs("spare", null, null);
    const { dialog } = shownOn(
      READ(PICKS),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect([
      dialog.querySelector("[data-runs-now]"),
      within(dialog).queryByText("spare · Auto"),
      within(dialog).queryByText("Runs on"),
    ]).toEqual([null, null, null]);
    const row = within(dialog).getByRole("searchbox", { name: "Search models" })
      .parentElement as HTMLElement;
    expect(
      within(row).getByRole("button", { name: "Open the garden's settings" }),
    ).toBeDefined();
  });

  test("the whole search row is the field's press: the row is the field's label, its glyph included", () => {
    const { dialog } = shown(READ(PICKS), null, "each");
    const field = within(dialog).getByRole("searchbox", {
      name: "Search models",
    });
    const row = field.closest("label");
    expect([row === null, row?.querySelector("svg") === null]).toEqual([
      false,
      false,
    ]);
  });

  test("held by a limit, the footer says only the limit's sentence, and the press's words are not repeated", () => {
    const now = runs(
      "spare",
      null,
      "seat one reached its 5h limit and is free again at 15:00.",
    );
    const { dialog } = shownOn(
      READ(PICKS),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    expect(dialog.querySelector("[data-runs-now]")?.textContent).toBe(
      "seat one reached its 5h limit and is free again at 15:00.",
    );
    expect(within(dialog).queryByText("spare · Auto")).toBeNull();
  });

  test("a picker with no Tendy says nothing of where it runs and keeps its title", () => {
    const { dialog } = shown(READ(PICKS), null, "each");
    expect([
      dialog.querySelector("[data-runs-now]"),
      within(dialog).getByText("Runs on").textContent,
    ]).toEqual([null, "Runs on"]);
  });
});

describe("searching the models", () => {
  const SONNET = offer("lab/sonnet-x", "Sonnet X", []);
  const SEARCHED: Pickable = {
    entries: [
      entry("work-pi", true, listed([OPUS, HAIKU, SONNET])),
      entry("spare", true, listed([OPUS])),
    ],
    ladders: [LadderName.spelled("agents")],
    maps: [],
    banned: [],
  };
  const work = ProgramName.spelled("work-pi");
  const typed = (dialog: HTMLElement, words: string) =>
    fireEvent.change(
      within(dialog).getByRole("searchbox", { name: "Search models" }),
      { target: { value: words } },
    );

  test("taking focus on opening, and into the search field on a typed letter, never scrolls the window behind the picker", async () => {
    const asked = await focusAskedWhile(() =>
      shown(READ(SEARCHED), null, "each").key("o"),
    );
    expect([asked.map((one) => one.by), noneScrolled(asked)]).toEqual([
      ["Runs on", "Search models"],
      true,
    ]);
  });

  test("every word typed must be in the model's name, its id, or the program and id together, in any case", () => {
    expect([
      modelMatches(OPUS, work, ""),
      modelMatches(OPUS, work, "opus"),
      modelMatches(OPUS, work, "X OPUS"),
      modelMatches(OPUS, work, "opus-x"),
      modelMatches(OPUS, work, "work-pi/opus"),
      modelMatches(OPUS, work, "opus haiku"),
    ]).toEqual([true, true, true, true, true, false]);
    expect([
      modelMatches(SONNET, work, "lab/son"),
      modelMatches(SONNET, work, "pi/lab"),
      modelMatches(SONNET, work, "  sonnet   x "),
    ]).toEqual([true, true, true]);
  });

  test("typing hides the rail and finds the matching models of every program under its program's head, a row saying its model alone, with the cursor on the first and its levels beside it", () => {
    const { dialog, columns, column, under } = shown(
      READ(SEARCHED),
      null,
      "each",
    );
    typed(dialog, "x opus");
    expect([columns(), under()]).toEqual([
      ["Models found", "Effort of Opus X"],
      ["Opus X"],
    ]);
    expect([
      groups(column("Models found")),
      inGroup(column("Models found"), "work-pi"),
      inGroup(column("Models found"), "spare"),
    ]).toEqual([["work-pi", "spare"], ["Opus X"], ["Opus X"]]);
    expect(
      within(column("Models found"))
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["Opus X", "Opus X"]);
    expect(
      within(column("Models found")).getAllByRole("group").map(markBeside),
    ).toEqual([markOf("pi"), markOf("pi")]);
  });

  test("a search keeps the checks on what the Tendy runs on: its row found, and its level beside it", () => {
    const now = runsOn("spare", null, null, "opus-x", "high");
    const { dialog, marked, column } = shownOn(
      READ(SEARCHED),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    typed(dialog, "opus");
    expect(marked()).toEqual(["Opus X", "high"]);
    expect(
      within(
        within(column("Models found")).getByRole("group", { name: "spare" }),
      )
        .getByRole("option")
        .getAttribute("data-chosen"),
    ).toBe("");
  });

  test("a model found with levels shows them, and a level picks it on its own program", () => {
    const { dialog, press, chose } = shown(READ(SEARCHED), null, "none");
    typed(dialog, "opus");
    fireEvent.click(
      within(
        within(dialog).getByRole("listbox", { name: "Models found" }),
      ).getAllByRole("option")[1]!,
    );
    press("high");
    expect(chose).toEqual([picked("spare", "opus-x", "high")]);
  });

  test("nothing found reads No matching models", () => {
    const { dialog } = shown(READ(SEARCHED), null, "none");
    typed(dialog, "gemma");
    expect(within(dialog).getByText("No matching models")).toBeDefined();
  });

  test("the words clear when the picker opens again", () => {
    const { dialog, view } = shown(READ(SEARCHED), null, "none");
    typed(dialog, "opus");
    view.unmount();
    const again = shown(READ(SEARCHED), null, "none");
    expect(
      (
        within(again.dialog).getByRole("searchbox", {
          name: "Search models",
        }) as HTMLInputElement
      ).value,
    ).toBe("");
  });
});

describe("asking a program for its models again", () => {
  const WORK = ProgramName.spelled("work-pi");
  const OF = {
    kind: "garden",
    garden: TendyId.spelled("t-juniper"),
    machine: "mac",
  } as const;
  const ASKABLE: Picks = {
    kind: "read",
    pickable: PICKS,
    readFor: new Map([[WORK, OF]]),
  };
  const SONNET = offer("lab/sonnet-x", "Sonnet X", []);
  const press = (dialog: HTMLElement) =>
    within(dialog).getByRole("button", {
      name: "Ask work-pi for its models again",
    });

  test("the press asks the program looked at, on the machine its list came from, and shows the list it answers", async () => {
    const asked: string[] = [];
    const answered: Picks = {
      ...ASKABLE,
      pickable: {
        ...PICKS,
        entries: [
          entry("work-pi", true, {
            listed: {
              models: [OPUS, HAIKU, SONNET],
              at: "2026-11-18T10:00:00.000Z",
            },
            failed: null,
          }),
          ...PICKS.entries.slice(1),
        ],
      },
    };
    const askAgain: AskAgain = async (of, program) => {
      asked.push(`${JSON.stringify(of)} ${program}`);
      return { picks: answered, notice: null };
    };
    const { dialog, options } = shownOn(ASKABLE, null, "none", OPENS_ON_ROUTE, {
      ...QUIET,
      askAgain,
    });
    await act(async () => fireEvent.click(press(dialog)));
    expect([asked, options("Models of work-pi")]).toEqual([
      [`${JSON.stringify(OF)} work-pi`],
      ["Auto", "Opus X", "Haiku X", "Sonnet X"],
    ]);
  });

  test("a refused ask says why under the list and keeps the list it had", async () => {
    const askAgain: AskAgain = async () => ({
      picks: ASKABLE,
      notice: "work-pi is switched off",
    });
    const { dialog, options } = shownOn(ASKABLE, null, "none", OPENS_ON_ROUTE, {
      ...QUIET,
      askAgain,
    });
    await act(async () => fireEvent.click(press(dialog)));
    expect([
      within(dialog).getByText("work-pi is switched off") !== null,
      options("Models of work-pi"),
    ]).toEqual([true, ["Auto", "Opus X", "Haiku X"]]);
  });

  test("the answer replaces only the program asked: the other programs stay on the rail", async () => {
    const answered: Picks = {
      ...ASKABLE,
      pickable: {
        ...PICKS,
        entries: [
          entry("work-pi", true, {
            listed: { models: [SONNET], at: "2026-11-18T10:00:00.000Z" },
            failed: null,
          }),
        ],
      },
    };
    const askAgain: AskAgain = async () => ({ picks: answered, notice: null });
    const { dialog, options, rail } = shownOn(
      ASKABLE,
      null,
      "none",
      OPENS_ON_ROUTE,
      { ...QUIET, askAgain },
    );
    await act(async () => fireEvent.click(press(dialog)));
    expect([rail(), options("Models of work-pi")]).toEqual([
      ["work-pi", "spare"],
      ["Auto", "Sonnet X"],
    ]);
  });

  test("a notice says it under the program asked, not under the next one looked at", async () => {
    const askAgain: AskAgain = async () => ({
      picks: ASKABLE,
      notice: "work-pi is switched off",
    });
    const { dialog, press: pressOption } = shownOn(
      ASKABLE,
      null,
      "none",
      OPENS_ON_ROUTE,
      { ...QUIET, askAgain },
    );
    await act(async () => fireEvent.click(press(dialog)));
    pressOption("spare");
    expect(within(dialog).queryByText("work-pi is switched off")).toBeNull();
  });

  test("an ask that gets no answer says so and frees the press", async () => {
    const askAgain: AskAgain = async () => {
      throw new Error("the link dropped");
    };
    const { dialog } = shownOn(ASKABLE, null, "none", OPENS_ON_ROUTE, {
      ...QUIET,
      askAgain,
    });
    await act(async () => fireEvent.click(press(dialog)));
    expect([
      within(dialog).queryByText(
        "Asking work-pi for its models again got no answer.",
      ) !== null,
      (press(dialog) as HTMLButtonElement).disabled,
    ]).toEqual([true, false]);
  });

  test("a program whose list came from no ask it can repeat has no press", () => {
    const { dialog } = shown(READ(PICKS), null, "none");
    expect(
      within(dialog).queryByRole("button", { name: /for its models again/ }),
    ).toBeNull();
  });
});

describe("from the keyboard", () => {
  test("up and down move inside a column, right and left between them, Enter picks, Escape closes", () => {
    const { key, under, chose, closed, columns } = shown(
      READ(PICKS),
      null,
      "each",
    );
    expect(under()).toEqual(["Fallbacks"]);
    key("ArrowDown");
    expect(under()).toEqual(["work-pi"]);
    key("ArrowRight");
    expect(under()).toEqual(["Auto"]);
    key("ArrowDown");
    expect([under(), columns()]).toEqual([
      ["Opus X"],
      ["Programs", "Models of work-pi", "Effort of Opus X"],
    ]);
    key("ArrowRight");
    expect(under()).toEqual(["the model's own"]);
    key("ArrowDown");
    key("ArrowLeft");
    expect(under()).toEqual(["Opus X"]);
    key("ArrowRight");
    key("ArrowDown");
    key("Enter");
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")]);
    key("Escape");
    expect(closed).toEqual(["close"]);
  });

  test("the cursor opens on what is marked: the level picked, or the map followed", () => {
    expect(
      shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "each").under(),
    ).toEqual(["high"]);
    cleanup();
    expect(
      shown(
        READ(PICKS),
        { kind: "ladder", ladder: LadderName.spelled("solo") },
        "each",
      ).under(),
    ).toEqual(["solo"]);
  });

  test("the fill is the cursor only and the check the choice only: one fill in the whole dropdown, by keys or by pointer", () => {
    const { dialog, key } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    const filled = () =>
      within(dialog)
        .getAllByRole("option")
        .filter(
          (one) =>
            one.classList.contains("bg-hover") ||
            one.classList.contains("bg-selected"),
        )
        .map((one) => one.getAttribute("aria-label"));
    const checked = () =>
      within(dialog)
        .getAllByRole("option")
        .filter((one) => one.querySelector("[data-check]") !== null)
        .map((one) => one.getAttribute("aria-label"));
    expect([filled(), checked()]).toEqual([["high"], ["Opus X", "high"]]);
    key("ArrowUp");
    expect([filled(), checked()]).toEqual([["low"], ["Opus X", "high"]]);
    pointerOnto(
      within(dialog).getByRole("option", { name: "the model's own" }),
      500,
      60,
    );
    expect(filled()).toEqual(["the model's own"]);
    fireEvent.mouseEnter(
      within(dialog).getByRole("option", { name: "Haiku X" }),
      { clientX: 200, clientY: 120 },
    );
    expect([filled(), checked()]).toEqual([["Haiku X"], ["Opus X"]]);
    key("ArrowUp");
    expect(filled()).toEqual(["Opus X"]);
  });
  test("a pointer that has not moved never takes the cursor from the keys, as when the list scrolls under it", () => {
    const { dialog, key } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    const filled = () =>
      within(dialog)
        .getAllByRole("option")
        .filter((one) => one.classList.contains("bg-hover"))
        .map((one) => one.getAttribute("aria-label"));
    pointerOnto(
      within(dialog).getByRole("option", { name: "Haiku X" }),
      200,
      120,
    );
    key("ArrowUp");
    expect(filled()).toEqual(["Opus X"]);
    fireEvent.mouseEnter(within(dialog).getByRole("option", { name: "Auto" }), {
      clientX: 200,
      clientY: 120,
    });
    expect(filled()).toEqual(["Opus X"]);
  });

  test("a row that comes to rest under a pointer as the list opens never takes the cursor; the pointer moving does", () => {
    const { dialog, key } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    const filled = () =>
      within(dialog)
        .getAllByRole("option")
        .filter((one) => one.classList.contains("bg-hover"))
        .map((one) => one.getAttribute("aria-label"));
    key("ArrowUp");
    fireEvent.mouseEnter(
      within(dialog).getByRole("option", { name: "Haiku X" }),
      { clientX: 200, clientY: 120 },
    );
    expect(filled()).toEqual(["low"]);
    fireEvent.mouseMove(
      within(dialog).getByRole("option", { name: "Haiku X" }),
      { clientX: 204, clientY: 122 },
    );
    expect(filled()).toEqual(["Haiku X"]);
  });

  test("the rail shows which program's list is open as the kit's segment, raised, never with the cursor's fill", () => {
    const { dialog, press } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    const raised = () =>
      within(within(dialog).getByRole("listbox", { name: "Programs" }))
        .getAllByRole("option")
        .filter((one) => one.hasAttribute("data-checked"))
        .map((one) => one.getAttribute("aria-label"));
    expect(raised()).toEqual(["work-pi"]);
    press("spare");
    expect(raised()).toEqual(["spare"]);
  });

  test("the list opens with the row ticked on a row's edge, at the top under its account's head", () => {
    const blocks: string[] = [];
    const was = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (
      this: HTMLElement,
      how?: boolean | ScrollIntoViewOptions,
    ) {
      if (
        this.getAttribute("data-chosen") !== null &&
        this.closest("[data-picker-list]") !== null
      )
        blocks.push(typeof how === "object" ? String(how.block) : String(how));
    };
    try {
      shown(READ(PICKS), picked("work-pi", "opus-x", "high"), "none");
    } finally {
      HTMLElement.prototype.scrollIntoView = was;
    }
    expect(blocks[0]).toBe("start");
  });

  test("the row under the cursor is brought into view each time it moves", () => {
    const { dialog, key } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "none",
    );
    const scrolled: string[] = [];
    within(dialog)
      .getAllByRole("option")
      .forEach((row) => {
        row.scrollIntoView = () =>
          void scrolled.push(row.getAttribute("aria-label") ?? "");
      });
    key("ArrowUp");
    key("ArrowLeft");
    expect(scrolled).toEqual(["low", "Opus X"]);
  });
});

describe("the models picked lately lead", () => {
  const recent = (program: string, model: string): RecentModel => ({
    program: ProgramName.spelled(program),
    model: ModelId.spelled(model),
  });
  const SONNET = offer("lab/sonnet-x", "Sonnet X", []);
  const THREE: Pickable = {
    entries: [
      entry("work-pi", true, listed([OPUS, HAIKU, SONNET])),
      entry("spare", true, listed([OPUS, HAIKU])),
    ],
    ladders: [LadderName.spelled("agents")],
    maps: [],
    banned: [],
  };

  test("a program's recent models lead its list newest first, after its own choice, then the rest in the list's order; another program's recents and models it no longer lists are passed over", async () => {
    const around: Around = {
      ...QUIET,
      recent: [
        recent("spare", "opus-x"),
        recent("work-pi", "lab/sonnet-x"),
        recent("work-pi", "gone-x"),
        recent("work-pi", "haiku-x"),
      ],
    };
    const { options, press } = shownOn(
      READ(THREE),
      null,
      "none",
      OPENS_ON_ROUTE,
      around,
    );
    await act(async () => {});
    expect(options("Models of work-pi")).toEqual([
      "Auto",
      "Sonnet X",
      "Haiku X",
      "Opus X",
    ]);
    press("spare");
    expect(options("Models of spare")).toEqual(["Auto", "Opus X", "Haiku X"]);
  });

  test("a pick of a model is recorded with its program, whether chosen at once or through its level; Auto and following the fallbacks record nothing", () => {
    const { noted, chose, press } = shownOn(
      READ(THREE),
      picked("work-pi", null, null),
      "each",
      OPENS_ON_ROUTE,
      QUIET,
    );
    press("Haiku X");
    press("Auto");
    press("Fallbacks");
    press("agents");
    press("work-pi");
    press("Opus X");
    press("high");
    expect(noted).toEqual([
      recent("work-pi", "haiku-x"),
      recent("work-pi", "opus-x"),
    ]);
    expect(chose).toHaveLength(4);
  });
});

describe("a banned model in the list", () => {
  test("is hidden from the list altogether; non-banned models remain pickable", () => {
    const { dialog, press, chose } = shown(
      READ({
        entries: [entry("work-pi", true, listed([OPUS, HAIKU]))],
        ladders: [],
        maps: [],
        banned: [HAIKU.id],
      }),
      null,
      "none",
    );
    expect(
      within(dialog).queryByRole("option", { name: HAIKU.name }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("option", { name: OPUS.name }),
    ).toBeTruthy();
    press(OPUS.name);
    expect(chose).toEqual([]);
  });

  test("Auto flags when the program's preferred default is banned", () => {
    const { dialog } = shown(
      READ({
        entries: [
          entry("work-pi", true, listed([OPUS, { ...HAIKU, preferred: true }])),
        ],
        ladders: [],
        maps: [],
        banned: [HAIKU.id],
      }),
      null,
      "none",
    );
    expect(
      within(dialog).queryByRole("option", { name: HAIKU.name }),
    ).toBeNull();
    const flagged = ["Auto", OPUS.name].map(
      (name) =>
        within(dialog)
          .getByRole("option", { name })
          .querySelector("[data-row-banned]")?.textContent ?? null,
    );
    expect(flagged).toEqual(["Banned", null]);
  });
});

describe("what a row says of its model", () => {
  const WIDE: ModelOffer = {
    ...offer("router/lab/wide", "Wide", []),
    route: "router/lab",
    price: { input: 3, output: 15 },
    context: 200000,
    output: 64000,
    reasoning: true,
    images: true,
  };
  const PRICED: ModelOffer = {
    ...offer("local/small", "Small", []),
    price: { input: 0.8, output: 4 },
    reasoning: false,
    images: false,
  };
  const DETAILED: Pickable = {
    entries: [entry("work-pi", true, listed([WIDE, PRICED, HAIKU]))],
    ladders: [],
    maps: [],
    banned: [],
  };

  test("beside the name, dim, the route it goes through and its price per million tokens in and out, a part of a dollar in cents; on hover, its context, the most it writes, Reasoning and Images", () => {
    const { dialog } = shown(READ(DETAILED), null, "none");
    const wide = within(dialog).getByRole("option", { name: "Wide" });
    expect(
      [...wide.querySelectorAll("[data-row-facts]")].map(
        (one) => one.textContent,
      ),
    ).toEqual(["router/lab · $3 in · $15 out / 1M"]);
    expect(wide.getAttribute("title")).toBe(
      "Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images",
    );
    expect(wide.getAttribute("aria-description")).toBe(
      "router/lab · $3 in · $15 out / 1M · Context 200,000 tokens · Output up to 64,000 tokens · Reasoning · Images",
    );
    const small = within(dialog).getByRole("option", { name: "Small" });
    expect([
      [...small.querySelectorAll("[data-row-facts]")].map(
        (one) => one.textContent,
      ),
      small.getAttribute("title"),
    ]).toEqual([["$0.80 in · $4 out / 1M"], null]);
  });

  test("a row with nothing known is its name alone", () => {
    const { dialog } = shown(READ(DETAILED), null, "none");
    const haiku = within(dialog).getByRole("option", { name: "Haiku X" });
    expect([
      haiku.textContent,
      haiku.getAttribute("title"),
      haiku.getAttribute("aria-description"),
    ]).toEqual(["Haiku X", null, null]);
  });
});

describe("the route picker opened by /effort", () => {
  test("it opens on the levels of the model the Tendy runs on, whatever is pinned, with the level in use under the cursor, and a level pressed is chosen for that model", () => {
    const opens: PickerOpens = {
      kind: "effort",
      program: ProgramName.spelled("work-pi"),
      model: ModelId.spelled("opus-x"),
      effort: Effort.spelled("high"),
    };
    const { options, under, chose, key } = shownOn(
      READ(PICKS),
      { kind: "ladder", ladder: LadderName.spelled("agents") },
      "each",
      opens,
      QUIET,
    );
    expect(options("Effort of Opus X")).toEqual([
      "the model's own",
      "low",
      "high",
    ]);
    expect(under()).toEqual(["high"]);
    key("ArrowUp");
    key("Enter");
    expect(chose).toEqual([picked("work-pi", "opus-x", "low")]);
  });

  test("with no level in use the model's own is under the cursor", () => {
    const opens: PickerOpens = {
      kind: "effort",
      program: ProgramName.spelled("work-pi"),
      model: ModelId.spelled("opus-x"),
      effort: null,
    };
    expect(shownOn(READ(PICKS), null, "none", opens, QUIET).under()).toEqual([
      "the model's own",
    ]);
  });
});

describe("which account a pick runs on", () => {
  const ACCOUNTED: Pickable = {
    entries: [
      {
        ...entry("work-pi", true, listed([OPUS, HAIKU])),
        accounts: [
          { kind: "tag", name: "team" },
          { kind: "home", name: "night" },
        ],
      },
      entry("spare", true, null),
    ],
    ladders: [],
    maps: [],
    banned: [],
  };
  const onAccount = (
    program: string,
    credential: PickAccount,
    model: string | null,
    effort: string | null,
  ): RouteChoice => {
    const plain = picked(program, model, effort);
    return plain.kind === "picked"
      ? { kind: "picked", picked: { ...plain.picked, credential } }
      : plain;
  };

  const MODELS = ["Auto", "Opus X", "Haiku X"];

  test("a program with accounts stands on the rail once, with no badge; its models column is one headed section per account by its whole name, the machine's own sign-in first, and a model picked there runs on that account", () => {
    const { rail, column, press, chose, dialog } = shown(
      READ(ACCOUNTED),
      null,
      "none",
    );
    expect(rail()).toEqual(["work-pi", "spare"]);
    expect(dialog.querySelector("[data-account-badge]")).toBeNull();
    const list = column("Models of work-pi");
    expect(groups(list)).toEqual([
      "the machine's own sign-in",
      "key tag team",
      "night",
    ]);
    expect(
      ["the machine's own sign-in", "key tag team", "night"].map((name) =>
        inGroup(list, name),
      ),
    ).toEqual([MODELS, MODELS, MODELS]);
    expect(
      within(dialog)
        .queryAllByText("key tag team")
        .map((one) => one.closest("[role=group]")?.getAttribute("aria-label")),
    ).toEqual(["key tag team"]);
    fireEvent.click(
      within(
        within(list).getByRole("group", { name: "key tag team" }),
      ).getByRole("option", { name: "Haiku X" }),
    );
    expect(chose).toEqual([
      onAccount("work-pi", { kind: "tag", name: "team" }, "haiku-x", null),
    ]);
    press("spare");
    expect(groups(column("Models of spare"))).toEqual([]);
  });

  test("only the running account names its automatic model, and selecting it leaves the model unpinned", () => {
    const seat = { kind: "home", name: "night" } as const;
    const choice = onAccount("work-pi", seat, null, null);
    const { column, press, chose, noted } = shownOn(
      READ(ACCOUNTED),
      choice,
      "none",
      OPENS_ON_ROUTE,
      { ...QUIET, now: runsOn("work-pi", seat, null, null, null, "Opus X") },
    );
    const list = column("Models of work-pi");
    expect(inGroup(list, "night")).toEqual([
      "Opus X (auto)",
      "Opus X",
      "Haiku X",
    ]);
    expect(inGroup(list, "key tag team")).toEqual(MODELS);
    press("Opus X (auto)");
    expect([chose, noted]).toEqual([[choice], []]);
  });

  test("the list opens scrolled so the row the Tendy runs on is in view", () => {
    const now = runsOn(
      "work-pi",
      { kind: "home", name: "night" },
      null,
      "opus-x",
      "high",
    );
    const scrolled = scrolledOnOpen(() =>
      shownOn(
        READ(ACCOUNTED),
        onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"),
        "none",
        OPENS_ON_ROUTE,
        { ...QUIET, now },
      ),
    );
    expect(scrolled).toContain("night › Opus X");
  });

  test("a search covers every account of every program, each under its program and its account, a row saying its model alone", () => {
    const now = runs("work-pi", { kind: "home", name: "night" }, null);
    const { dialog, column } = shownOn(
      READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents")] }),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    fireEvent.change(
      within(dialog).getByRole("searchbox", { name: "Search models" }),
      { target: { value: "opus" } },
    );
    const found = column("Models found");
    expect(groups(found)).toEqual([
      "work-pi · the machine's own sign-in",
      "work-pi · key tag team",
      "work-pi · night",
    ]);
    expect(
      within(found)
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["Opus X", "Opus X", "Opus X"]);
    expect(within(found).getAllByText("work-pi")).toHaveLength(1);
  });

  test("a pick on an account marks its program, and its model and level in that account's section alone", () => {
    const { marked, column } = shown(
      READ(ACCOUNTED),
      onAccount("work-pi", { kind: "home", name: "night" }, "opus-x", "high"),
      "each",
    );
    expect(marked()).toEqual(["work-pi", "Opus X", "high"]);
    expect(
      within(
        within(column("Models of work-pi")).getByRole("group", {
          name: "night",
        }),
      )
        .getByRole("option", { name: "Opus X" })
        .getAttribute("data-chosen"),
    ).toBe("");
  });

  test("following, the row and level the Tendy runs on are checked in the program's list, the fallbacks keeping the rail's mark", () => {
    const now = runsOn(
      "work-pi",
      { kind: "tag", name: "team" },
      null,
      "opus-x",
      "low",
    );
    const { press, marked, column } = shownOn(
      READ({ ...ACCOUNTED, ladders: [LadderName.spelled("agents")] }),
      { kind: "garden" },
      "each",
      OPENS_ON_ROUTE,
      { ...QUIET, now },
    );
    press("work-pi");
    expect(marked()).toEqual(["Fallbacks", "Opus X", "low"]);
    expect(
      within(
        within(column("Models of work-pi")).getByRole("group", {
          name: "key tag team",
        }),
      )
        .getByRole("option", { name: "Opus X" })
        .getAttribute("data-chosen"),
    ).toBe("");
  });

  test("a pick on an account names it after the program; on the machine's own sign-in it names none", () => {
    const words = [
      onAccount("work-pi", { kind: "tag", name: "team" }, "opus-x", "high"),
      picked("work-pi", "opus-x", "high"),
    ].map((one) =>
      one.kind === "picked" ? pickedWords(one.picked, ACCOUNTED.entries) : "",
    );
    expect(words).toEqual([
      "work-pi · key tag team · Opus X · high",
      "work-pi · Opus X · high",
    ]);
  });
});

describe("the rail draws each program's mark", () => {
  const MARKED: Pickable = {
    entries: [
      {
        ...entry("claude-code-devbox", true, listed([OPUS])),
        kind: "claude-code",
      },
      { ...entry("pi", true, null), kind: "pi" },
      { ...entry("opencode", true, null), kind: "opencode" },
      { ...entry("my-own", true, null), kind: "my-own-agent" },
    ],
    ladders: [],
    maps: [],
    banned: [],
  };

  test("each program by the mark of its kind, the plain glyph for a kind Tend has no mark for, read and hovered by its name", () => {
    const { column } = shown(
      READ(MARKED),
      picked("claude-code-devbox", null, null),
      "none",
    );
    const rows = within(column("Programs")).getAllByRole("option");
    expect(rows.map(markBeside)).toEqual([...THREE_KINDS.map(markOf), PLAIN]);
    expect(rows.map((one) => one.getAttribute("title"))).toEqual([
      "claude-code-devbox",
      "pi",
      "opencode",
      "my-own",
    ]);
  });
});

describe("at phone width", () => {
  test("the rail shows program names above the list, the levels stay in a row below and every option is at least 44 pixels tall", () => {
    const { column, dialog } = shown(
      READ(PICKS),
      picked("work-pi", "opus-x", "high"),
      "each",
    );
    for (const name of ["Programs", "Effort of Opus X"]) {
      expect(
        computedStyleOf(column(name), PHONE_LIGHT).get("flex-direction"),
      ).toBe("row");
      expect(
        computedStyleOf(column(name), DESKTOP_LIGHT).get("flex-direction"),
      ).toBe("column");
    }
    const program = within(column("Programs")).getByRole("option", {
      name: "work-pi",
    });
    expect(visibleTextIn(program, PHONE_LIGHT)).toContain("work-pi");
    expect(visibleTextIn(program, DESKTOP_LIGHT)).not.toContain("work-pi");
    expect(
      within(dialog)
        .getAllByRole("option")
        .every((one) => boxHeightPx(one, PHONE_LIGHT) >= 44),
    ).toBe(true);
  });
});
