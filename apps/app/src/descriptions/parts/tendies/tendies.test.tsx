import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { done } from "../../../../../../packages/tend/src/answers";
import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  CallId,
  TendyId,
  type Answer,
  type WaitingCall,
} from "../../../../../../packages/protocol/src/index";
import {
  BACKYARD,
  backyardsFixture,
  draftsIn,
  fixture,
  FIXTURE_NOW,
  SNOOZED_DESCRIPTION,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { GARDEN_IN_VIEW } from "../../live";
import { cardsOn } from "../../outlined";
import {
  drawnLiveAt,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import {
  drawnWith,
  portsFor,
} from "../../../../test-support/descriptions/ports";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const columns = (view: ReturnType<typeof drawnLiveAt>["view"]) =>
  [...view.container.querySelectorAll("[data-column]")].map((column) => [
    column.getAttribute("data-column"),
    [...column.querySelectorAll("article h3")].map((name) => name.textContent),
  ]);

test("Tendies sets each Tendy working directly inside the garden in view in the column of its state, one that waits on the person or holds something that does first", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  expect(view.getByRole("heading", { name: "Working here" })).toBeTruthy();
  expect(columns(view)).toEqual([
    ["needs", ["Linden", "Rowan", "Thistle"]],
    ["idle", ["Willow"]],
  ]);
  expect(
    within(
      view.container.querySelector('[data-column="needs"]') as HTMLElement,
    ).getByRole("heading", { name: "Needs you 3" }),
  ).toBeTruthy();
});

test("a card that holds a question from a Tendy inside it carries it in a need box saying who asks, which opens where it arose, with no Step in beside it", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const heron = within(view.getAllByRole("article")[1]!);
  const need = heron
    .getByText("Maple asks: Let Maple run bun install?")
    .closest("[data-need]") as HTMLElement;
  expect(heron.queryByRole("button", { name: "Step in" })).toBeNull();
  fireEvent.click(heron.getByRole("button", { name: "Rowan" }));
  seen.acts.splice(0);
  expect(need).toBe(
    heron.getByRole("button", {
      name: "Maple asks: Let Maple run bun install?",
    }),
  );
  fireEvent.click(need);
  expect(seen.acts).toEqual([
    {
      kind: "ask",
      tendy: TendyId.spelled("t-calm-moth"),
      ask: CallId.spelled("ask-gate"),
    },
  ]);
});

test("a card with nothing waiting is itself the press into its garden, named by its Tendy, with no Step in row", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const otter = within(view.getAllByRole("article")[3]!);
  expect(otter.queryByRole("button", { name: "Step in" })).toBeNull();
  fireEvent.click(otter.getByRole("button", { name: "Willow" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-dusk-otter") },
    },
  ]);
});

test("a card's own question is the box's whole text, without its own name again; a call that waits is a box too", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const boxes = (at: number) =>
    [...view.getAllByRole("article")[at]!.querySelectorAll("[data-need]")].map(
      (box) => box.textContent,
    );
  expect([boxes(0), boxes(2)]).toEqual([
    ["Cap per endpoint, or per plan?"],
    [
      "Rename Thistle was refused on devbox: Thistle has ended on devbox",
      "Words to Thistle waits for the link to devbox",
    ],
  ]);
});

test("a card's line is its Tendy's own state, short and quiet, without its column's word", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const line = (at: number) =>
    view.getAllByRole("article")[at]!.querySelector("p")!;
  expect([
    line(0).textContent,
    line(1).textContent,
    line(3).textContent,
  ]).toEqual(["1 question 10m", "Waits for spec 1 question 10m", "10m"]);
  expect(line(0).className.split(" ")).toContain("text-muted");
});

test("a card counts a look apart from its questions and says who shows it, not who asks", () => {
  const data = fixture();
  const cap = data.asks.find(
    (one) => one.from === TendyId.spelled("t-tidal-wren"),
  )!;
  const look = {
    ...cap,
    id: CallId.spelled("ask-demo"),
    key: "demo",
    wants: {
      kind: "look" as const,
      what: "The refunds page with the new copy",
      at: { kind: "none" as const },
    },
  };
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    { ...data, asks: [...data.asks, look] },
    MOSS,
  );
  const linden = view.getAllByRole("article")[0]!;
  expect([
    linden.querySelector("p")!.textContent,
    [...linden.querySelectorAll("[data-need]")].map((box) => box.textContent),
  ]).toEqual([
    "1 question 1 to look at 10m",
    ["Cap per endpoint, or per plan?", "The refunds page with the new copy"],
  ]);
});

test("a garden with no Tendy working in it draws nothing", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    TendyId.spelled("t-reed"),
  );
  expect([
    view.queryByRole("region", { name: "Working here" }),
    view.container.textContent,
  ]).toEqual([null, ""]);
});

test("a card's need box carries the alert glyph, not a small dot", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const box = view.getAllByRole("article")[0]!.querySelector("[data-need]")!;
  expect([
    box.querySelector("[data-alert-mark]") !== null,
    box.querySelector("[data-state]"),
  ]).toEqual([true, null]);
});

test("each state's Tendies are laid on the plots' own grid, so each card is a plot wide and they sit at the left, not stretched across the paper", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const grids = [...view.container.querySelectorAll("[data-column]")].map(
    (column) =>
      column.querySelector("article")!.parentElement!.className.split(" "),
  );
  expect(
    grids.map((grid) => [
      grid.includes(
        "grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))]",
      ),
      grid.some((name) => name.includes("auto-cols-fr")),
    ]),
  ).toEqual([
    [true, false],
    [true, false],
  ]);
});

describe("drafts", () => {
  const KANBAN = 'root = Stack("stack", [Tendies("Working here")])';
  const drawnWithBegin = (answer: Answer) => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendies.begin": () => answered(answer) },
    });
    const recorded = recordedPresses(client.call);
    const view = drawnWith(
      KANBAN,
      portsFor(
        {
          data: draftsIn(fixture()),
          now: FIXTURE_NOW,
          here: MOSS,
          inView: GARDEN_IN_VIEW,
        },
        recorded.presses,
        () => {},
      ),
    );
    return { client, view };
  };

  test("one stands last, in a column of its own, as a card that waits to begin; one that also has a question for the person stands with those that need them; each has a press that begins it, and no other card has one", () => {
    const { view } = drawnLiveAt(KANBAN, draftsIn(fixture()), MOSS);
    const drawn = columns(view);
    const begins = view.getAllByRole("button", { name: /^Begin / });
    expect([drawn.at(-1), drawn[0]?.[0]]).toEqual([
      ["new", ["Willow"]],
      "needs",
    ]);
    expect(drawn[0]?.[1]).toContain("Thistle");
    expect(begins.map((one) => one.getAttribute("aria-label")).sort()).toEqual([
      "Begin Thistle",
      "Begin Willow",
    ]);
    expect(
      view.getByRole("button", { name: "Begin Willow" }).closest("article")
        ?.textContent,
    ).toContain("Waits to begin");
  });

  test("the press begins it on what its cards say, once", async () => {
    const { client, view } = drawnWithBegin(done("begun", "t-reed"));
    const press = view.getByRole("button", { name: "Begin Thistle" });
    await act(async () => {
      fireEvent.click(press);
      fireEvent.click(press);
    });
    expect(
      client.calls
        .filter((call) => call.name === "tendies.begin")
        .map((call) => call.input),
    ).toEqual([{ tendy: "t-reed", brief: "" }]);
  });

  test("one whose begin waits for a link has its press off until nothing waits any more, and the others keep theirs", () => {
    const data = draftsIn(fixture());
    const kept = { ...data.waiting[0]!, id: "call-9" };
    const offOn = (over: Partial<WaitingCall>) => {
      const { view } = drawnLiveAt(
        KANBAN,
        { ...data, waiting: [{ ...kept, ...over }] },
        MOSS,
      );
      const off = view
        .getAllByRole("button", { name: /^Begin / })
        .filter((one) => (one as HTMLButtonElement).disabled)
        .map((one) => one.getAttribute("aria-label"));
      view.unmount();
      return off;
    };
    const begin = { procedure: "tendies.begin" } as const;
    expect([
      offOn(begin),
      offOn({}),
      offOn({ ...begin, refused: { kind: { kind: "invalid" }, why: "No." } }),
    ]).toEqual([["Begin Thistle"], [], []]);
  });

  test("one that cannot begin says why on its card, and the press is there to try again", async () => {
    const why =
      "Thistle has nothing to go on: write what it is for on its board first";
    const { view } = drawnWithBegin({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why },
    });
    const press = view.getByRole("button", {
      name: "Begin Thistle",
    }) as HTMLButtonElement;
    await act(async () => void fireEvent.click(press));
    expect(view.getByText(why).closest("article")?.textContent).toContain(
      "Thistle",
    );
    expect(press.disabled).toBe(false);
  });
});

test("a card that changes column while its Say… field is open keeps the field, its words and the id they go under, and Enter sends them once", async () => {
  const WILLOW = TendyId.spelled("t-dusk-otter");
  const KANBAN = 'root = Stack("stack", [Tendies("Working here")])';
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendies.say": () =>
        answered({ kind: "done", done: { delivered: true } }),
    },
  });
  const recorded = recordedPresses(client.call);
  const at = (data: Data) =>
    portsFor(
      { data, now: FIXTURE_NOW, here: MOSS, inView: GARDEN_IN_VIEW },
      recorded.presses,
      () => {},
    );
  const view = drawnWith(KANBAN, at(fixture()));
  const willow = () =>
    within(
      view
        .getByRole("heading", { name: "Willow" })
        .closest("[data-stop]") as HTMLElement,
    );
  fireEvent.click(willow().getByRole("button", { name: "Say…" }));
  fireEvent.change(willow().getByRole("textbox", { name: "Say to Willow" }), {
    target: { value: "wrap it up" },
  });
  const working: Data = {
    ...fixture(),
    tendies: fixture().tendies.map((one) =>
      one.id === WILLOW
        ? {
            ...one,
            state: { kind: "working", verb: "wrapping up", silentFor: null },
          }
        : one,
    ),
  };
  act(() => view.redraw(KANBAN, at(working)));
  const field = willow().getByRole("textbox", {
    name: "Say to Willow",
  }) as HTMLInputElement;
  expect([
    field.closest("[data-column]")?.getAttribute("data-column"),
    field.value,
  ]).toEqual(["working", "wrap it up"]);
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
  await waitFor(() =>
    expect(
      client.calls
        .filter((call) => call.name === "tendies.say")
        .map((call) => call.input),
    ).toEqual([
      {
        tendy: WILLOW,
        words: "wrap it up",
        id: "id-2",
        goes: "now",
        files: [],
        pointed: [],
      },
    ]),
  );
});

test("a card whose Tendy changes column right after a line is sent to it still says the line was sent", async () => {
  const WILLOW = TendyId.spelled("t-dusk-otter");
  const KANBAN = 'root = Stack("stack", [Tendies("Working here")])';
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "tendies.say": () =>
        answered({ kind: "done", done: { delivered: true } }),
    },
  });
  const recorded = recordedPresses(client.call);
  const at = (data: Data) =>
    portsFor(
      { data, now: FIXTURE_NOW, here: MOSS, inView: GARDEN_IN_VIEW },
      recorded.presses,
      () => {},
    );
  const view = drawnWith(KANBAN, at(fixture()));
  const willow = () =>
    within(
      view
        .getByRole("heading", { name: "Willow" })
        .closest("[data-stop]") as HTMLElement,
    );
  fireEvent.click(willow().getByRole("button", { name: "Say…" }));
  fireEvent.change(willow().getByRole("textbox", { name: "Say to Willow" }), {
    target: { value: "wrap it up" },
  });
  await act(
    async () =>
      void fireEvent.keyDown(
        willow().getByRole("textbox", { name: "Say to Willow" }),
        { key: "Enter" },
      ),
  );
  await waitFor(() =>
    expect(willow().getByRole("status").textContent).toBe("Sent to Willow."),
  );
  const working: Data = {
    ...fixture(),
    tendies: fixture().tendies.map((one) =>
      one.id === WILLOW
        ? {
            ...one,
            state: { kind: "working", verb: "wrapping up", silentFor: null },
          }
        : one,
    ),
  };
  act(() => view.redraw(KANBAN, at(working)));
  expect([
    willow()
      .getByRole("status")
      .closest("[data-column]")
      ?.getAttribute("data-column"),
    willow().getByRole("status").textContent,
  ]).toEqual(["working", "Sent to Willow."]);
});

test("on a touch screen a card's line saying how many more wait inside is at least 40 px tall", () => {
  const data = fixture();
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    {
      ...data,
      waiting: [...data.waiting, { ...data.waiting[0]!, id: "call-9" }],
    },
    MOSS,
  );
  const more = view.getByRole("button", { name: "and 1 more inside" });
  expect(boxHeightPx(more, PHONE_LIGHT) >= 40).toBe(true);
});

test("Working here lays the Tendies of each state side by side in one grid, as Home lays the gardens growing in it", () => {
  const laidIn = (element: Element): Element =>
    ["grid", "flex"].includes(
      computedStyleOf(element.parentElement!, DESKTOP_LIGHT).get("display") ??
        "",
    )
      ? element.parentElement!
      : laidIn(element.parentElement!);
  const layoutOf = (view: ReturnType<typeof drawnLiveAt>["view"]) => {
    const cards = view.getAllByRole("article");
    const holder = laidIn(cards[0]!);
    return [
      computedStyleOf(holder, DESKTOP_LIGHT).get("display"),
      holder.className === laidIn(cards[1]!).className &&
        holder === laidIn(cards[1]!),
      holder.className,
    ];
  };
  const working = layoutOf(
    drawnLiveAt(
      'root = Stack("stack", [Tendies("Working here")])',
      fixture(),
      MOSS,
    ).view,
  );
  cleanup();
  const growing = layoutOf(
    drawnLiveAt(
      'root = Stack("stack", [Plots("Growing here", "cards")])',
      fixture(),
      TendyId.spelled("t-juniper"),
    ).view,
  );
  expect(working).toEqual(growing);
});

test("a garden's card says how many questions wait in it, first on its state line, and the Needs you band still counts the gardens", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const lines = view
    .getAllByRole("article")
    .map((card) => [
      card.querySelector("h3")!.textContent,
      [...card.querySelectorAll("p")]
        .map((line) => line.textContent)
        .join(" / "),
    ]);
  expect([
    lines,
    view.container.querySelector('[data-column="needs"] h4')!.textContent,
  ]).toEqual([
    [
      ["Linden", "1 question 10m"],
      ["Rowan", "Waits for spec 1 question 10m"],
      ["Thistle", "1 question 10m"],
      ["Willow", "10m"],
    ],
    "Needs you3",
  ]);
});

test("Working here holds its heading and the Needs you band in its card, and the other bands follow it in their own part, so a note can stand between them", () => {
  const bandsIn = (element: Element | null) =>
    element === null
      ? null
      : [...element.querySelectorAll("[data-column]")].map((band) =>
          band.getAttribute("data-column"),
        );
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const card = view.container.querySelector("[data-tendies]")!;
  const more = view.container.querySelector("[data-tendies-more]");
  const split = [
    bandsIn(card),
    card.querySelector("h3")?.textContent,
    bandsIn(more),
    card.nextElementSibling === more,
    more?.getAttribute("data-card-rest"),
  ];
  cleanup();
  const idle: Data = {
    ...fixture(),
    asks: [],
    waiting: [],
    tendies: fixture().tendies.map((one) => ({
      ...one,
      state: { kind: "idle" },
    })),
  };
  const whole = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    idle,
    MOSS,
  ).view;
  expect([
    split,
    [
      bandsIn(whole.container.querySelector("[data-tendies]")),
      whole.container.querySelector("[data-tendies-more]"),
    ],
  ]).toEqual([
    [["needs"], "Working here", ["idle"], true, "Working here"],
    [["idle"], null],
  ]);
});

test("on a board of sleeping gardens each question waits once, in the questions above, and a sleeping card says how many wait in it and when it wakes", () => {
  const { view } = drawnLiveAt(
    SNOOZED_DESCRIPTION,
    backyardsFixture(),
    BACKYARD,
  );
  const rowan = within(
    view
      .getByRole("heading", { name: "Rowan" })
      .closest("article") as HTMLElement,
  );
  const fern = within(
    view
      .getByRole("heading", { name: "Fern" })
      .closest("article") as HTMLElement,
  );
  expect([
    view.getAllByText(/Ship the notes with the release/).length,
    view.getAllByText(/Let Maple run bun install\?/).length,
    view.container.querySelectorAll("article [data-need]").length,
    rowan.getByText(/2 questions/).closest("p")!.textContent,
    fern.getByText(/wakes/).closest("p")!.textContent,
  ]).toEqual([
    1,
    1,
    0,
    "Waits for the wake 2 questions wakes Fri 9:00 10m",
    "Working · quiet 18 min wakes 25 Nov 9:00",
  ]);
});

test("a sleeping card is the press into its garden, where its questions wait", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Snoozed here")])',
    backyardsFixture(),
    BACKYARD,
  );
  fireEvent.click(view.getByRole("button", { name: "Rowan" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-quiet-heron") },
    },
  ]);
});

test("the rest of Working here is a card of its own for seen marks, so seeing it never marks the Needs you card above it as seen", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    fixture(),
    MOSS,
  );
  const keys = cardsOn(view.container).map((one) => one.region);
  expect([keys.length, new Set(keys).size, keys[0]]).toEqual([
    2,
    2,
    "Working here",
  ]);
});
