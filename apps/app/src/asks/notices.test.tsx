import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  CallId,
  TendyId,
  type Call,
  type Question,
  type Wait,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/tip";
import { SUGGESTION_LEAVE_MS, SUGGESTION_MS } from "../kit/suggestion";
import type { AskNote, AskNotifier, WindowFocus } from "./alerts";
import { AskNotices, NOTE_LINE_AT_MOST } from "./notices";

afterEach(cleanup);

const FIXER = TendyId.spelled("t-fixer");
const REVIEWER = TendyId.spelled("t-reviewer");
const LEAD = TendyId.spelled("t-lead");

const NAMES: Readonly<Record<string, string>> = {
  [FIXER]: "Fixer",
  [REVIEWER]: "Reviewer",
  [LEAD]: "Backlog lead",
};

const WHICH_BRANCH: readonly Question[] = [
  {
    question: "Which branch?\nThe release one or the next one.",
    options: [],
    several: false,
    ownWords: "shown",
    settings: null,
  },
];

type Change = Partial<Omit<Call, "wants">> & {
  readonly questions?: readonly Question[];
  readonly wait?: Wait;
  readonly holdsUp?: string | null;
  readonly overdue?: boolean;
};

const ask = (
  id: string,
  from: TendyId,
  {
    questions = WHICH_BRANCH,
    wait = { kind: "blocks" },
    holdsUp = null,
    overdue = false,
    ...change
  }: Change = {},
): Call => ({
  id: CallId.spelled(id),
  from,
  askedBy: "tendy",
  key: null,
  version: 1,
  changes: [],
  context: "Fixing the build",
  wants: {
    kind: "answer",
    questions,
    wait,
    holdsUp,
    overdue,
    argument: { kind: "none" },
    answerBy: "2026-10-26T12:00:00Z",
  },
  raisedAt: "2026-10-26T09:00:00Z",
  ...change,
});

const assumes = { wait: { kind: "assumption", assumption: "main" } } as const;

const asking = (words: string) => ({
  questions: [
    {
      question: words,
      options: [],
      several: false,
      ownWords: "shown" as const,
      settings: null,
    },
  ],
});

type World = {
  readonly notes: AskNote[];
  readonly opened: TendyId[];
  all: number;
  focused: boolean;
  readonly notifier: AskNotifier;
  readonly focus: WindowFocus;
};

const worldOf = (): World => {
  const world: World = {
    notes: [],
    opened: [],
    all: 0,
    focused: true,
    notifier: { notify: async (note) => void world.notes.push(note) },
    focus: { focused: () => world.focused },
  };
  return world;
};

const clock = manualClock(0);

type Shown = {
  readonly asks: readonly Call[];
  readonly connected: boolean;
  readonly inView: readonly TendyId[];
  readonly asleep: ReadonlySet<TendyId>;
  readonly inSettings: readonly TendyId[];
};

const cardOf = (one: Call): string => one.map?.name ?? one.id;

const shown = (
  world: World,
  { asks, connected, inView, asleep, inSettings }: Shown,
) => (
  <TimersContext.Provider value={clock}>
    <AskNotices
      asks={asks}
      quiet={(one) => asleep.has(one.from)}
      cardOf={cardOf}
      connected={connected}
      nameOf={(tendy) => NAMES[tendy] ?? tendy}
      inView={new Set(inView)}
      inSettings={inSettings}
      notifier={world.notifier}
      focus={world.focus}
      still={false}
      onOpenTendy={(tendy) => world.opened.push(tendy)}
      onOpenAll={() => {
        world.all += 1;
      }}
    />
  </TimersContext.Provider>
);

const mount = (
  world: World,
  first: readonly Call[],
  inView: readonly TendyId[] = [],
  inSettings: readonly TendyId[] = [],
) => {
  let asleep: ReadonlySet<TendyId> = new Set();
  const view = render(
    shown(world, { asks: first, connected: true, inView, asleep, inSettings }),
  );
  const frame = async (asks: readonly Call[], connected = true) => {
    await act(async () => {
      view.rerender(
        shown(world, { asks, connected, inView, asleep, inSettings }),
      );
    });
  };
  const sleeping = (tendies: readonly TendyId[]): void => {
    asleep = new Set(tendies);
  };
  return { view, frame, sleeping };
};

const notices = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-ask-notice]"),
];

const only = (): HTMLElement => {
  const all = notices();
  expect(all).toHaveLength(1);
  return all[0]!;
};

const comeBack = async (world: World) => {
  world.focused = true;
  await act(async () => void fireEvent.focus(window));
};

test("an explicit dismissal takes effect before the next question, even within the leave animation", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const a = ask("ask-1", FIXER);
  const b = ask("ask-2", REVIEWER);
  await frame([a]);
  fireEvent.click(within(only()).getByRole("button", { name: "Dismiss" }));
  expect(notices()).toHaveLength(0);
  act(() => clock.advance(SUGGESTION_LEAVE_MS / 2));
  await frame([a, b]);
  act(() => clock.advance(SUGGESTION_LEAVE_MS));
  expect(only().textContent).toContain("Reviewer");
  fireEvent.click(within(only()).getByRole("button", { name: "Open" }));
  expect([world.opened, world.all]).toEqual([[REVIEWER], 0]);
});

test("a question arriving during automatic exit does not bring back the expired question", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const a = ask("ask-1", FIXER, assumes);
  const b = ask("ask-2", REVIEWER);
  await frame([a]);
  act(() => clock.advance(SUGGESTION_MS - SUGGESTION_LEAVE_MS / 2));
  expect(within(only()).getByRole("status").dataset.phase).toBe("leaving");
  await frame([a, b]);
  act(() => clock.advance(SUGGESTION_LEAVE_MS));
  expect(only().textContent).toContain("Reviewer");
  fireEvent.click(within(only()).getByRole("button", { name: "Open" }));
  expect([world.opened, world.all]).toEqual([[REVIEWER], 0]);
});

test("a resolved question cannot pass its focused Open action to another agent", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const a = ask("ask-1", FIXER);
  const b = ask("ask-2", REVIEWER);
  await frame([a]);
  const open = within(only()).getByRole("button", { name: "Open" });
  act(() => open.focus());
  await frame([a, b]);
  await frame([b]);
  expect(only().textContent).toContain("Reviewer");
  const next = within(only()).getByRole("button", { name: "Open" });
  expect(document.activeElement).not.toBe(next);
  expect(world.opened).toEqual([]);
});

test("a second question preserves the focused Open button and its destination, leaving the second question available", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const a = ask("ask-1", FIXER);
  const b = ask("ask-2", REVIEWER);
  await frame([a]);
  const open = within(only()).getByRole("button", { name: "Open" });
  act(() => open.focus());
  await frame([a, b]);
  expect(document.activeElement).toBe(open);
  expect(only().textContent).toContain("1 more pending");
  fireEvent.click(open);
  expect([world.opened, world.all]).toEqual([[FIXER], 0]);
  expect(only().textContent).toContain("Reviewer");
});

test("reconnect removes resolved notices without raising the new backlog", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, []);
  const a = ask("ask-1", FIXER);
  await frame([a]);
  await frame([a], false);
  await frame([ask("ask-2", REVIEWER)], true);
  expect(notices()).toHaveLength(0);
  expect(world.notes.map((n) => n.title)).toEqual(["Fixer"]);
});

test("a timed question pauses on keyboard focus, then resumes with its remaining time", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER, assumes)]);
  const open = within(only()).getByRole("button", { name: "Open" });
  act(() => clock.advance(3000));
  act(() => open.focus());
  act(() => clock.advance(15000));
  expect(document.activeElement).toBe(open);
  expect(within(only()).getByRole("progressbar").dataset.timeLeft).toBe(
    "paused",
  );
  act(() => open.blur());
  act(() => clock.advance(SUGGESTION_MS - 3001));
  expect(notices()).toHaveLength(1);
  fireEvent.click(open);
  expect(world.opened).toEqual([]);
  act(() => clock.advance(1));
  expect(notices()).toHaveLength(0);
});

test("a new question from a Tendy out of view raises one notice with who asks, the first line and that it waits, and Open goes there", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  expect(notices()).toHaveLength(0);
  await frame([ask("ask-1", FIXER)]);
  const notice = only();
  expect(within(notice).getByText("Fixer").className).toContain("font-medium");
  expect(within(notice).getByText("Which branch?")).toBeDefined();
  expect(within(notice).getByText("waiting")).toBeDefined();
  expect(notice.textContent).not.toContain("The release one");
  fireEvent.click(within(notice).getByRole("button", { name: "Open" }));
  expect(world.opened).toEqual([FIXER]);
  expect(notices()).toHaveLength(0);
});

test("a question that does not wait carries no waiting chip and leaves after its time; one that waits never times out", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER, assumes)]);
  expect(within(only()).queryByText("waiting")).toBeNull();
  expect(
    within(only()).getByRole("progressbar", { name: "Time left" }),
  ).toBeDefined();
  await act(async () => clock.advance(SUGGESTION_MS));
  expect(notices()).toHaveLength(0);

  await frame([ask("ask-1", FIXER, assumes), ask("ask-2", FIXER)]);
  expect(
    within(only()).queryByRole("progressbar", { name: "Time left" }),
  ).toBeNull();
  await act(async () => clock.advance(SUGGESTION_MS * 10));
  expect(notices()).toHaveLength(1);
});

test("a question whose options changed notifies again, once; one that changed only what it holds up does not", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER)]);
  const holdsMore = ask("ask-1", FIXER, {
    version: 2,
    holdsUp: "the release and its notes",
    changes: [
      {
        at: "2026-10-26T09:10:00Z",
        why: "the notes wait on it too",
        options: "kept",
      },
    ],
  });
  await frame([holdsMore]);
  const newOptions = ask("ask-1", FIXER, {
    version: 3,
    changes: [
      ...holdsMore.changes,
      {
        at: "2026-10-26T09:20:00Z",
        why: "the next branch was cut, so it is one of the two now",
        options: "changed",
      },
    ],
  });
  await frame([newOptions]);
  await frame([newOptions]);
  expect(world.notes.map((note) => note.title)).toEqual(["Fixer", "Fixer"]);
});

test("a question past its time posts one notification saying so, whether or not the first was seen, and never again", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, [ask("ask-1", FIXER)], [FIXER]);
  const overdue = ask("ask-1", FIXER, { overdue: true });
  await frame([overdue]);
  await frame([overdue]);
  await comeBack(world);
  await frame([overdue]);
  expect(world.notes).toEqual([
    { title: "Fixer", body: "Past its time, still waiting: Which branch?" },
  ]);
});

test("a question already past its time when the app starts posts nothing", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, [ask("ask-1", FIXER, { overdue: true })]);
  await frame([ask("ask-1", FIXER, { overdue: true })]);
  expect(world.notes).toEqual([]);
});

test("a question that went past its time while the daemon was lost posts one notification once it is back, and never again", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, [
    ask("ask-1", FIXER),
    ask("ask-2", FIXER, { overdue: true }),
  ]);
  await frame(
    [ask("ask-1", FIXER), ask("ask-2", FIXER, { overdue: true })],
    false,
  );
  const both = [
    ask("ask-1", FIXER, { overdue: true }),
    ask("ask-2", FIXER, { overdue: true }),
  ];
  await frame(both, true);
  await frame(both, false);
  await frame(both, true);
  expect(world.notes).toEqual([
    { title: "Fixer", body: "Past its time, still waiting: Which branch?" },
  ]);
});

test("a new question from the Tendy in view raises nothing", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, [], [FIXER]);
  await frame([ask("ask-1", FIXER)]);
  expect(notices()).toHaveLength(0);
  expect(world.notes).toEqual([]);
});

test("a standing notice leaves once its Tendy's garden opens in a pane, where its card says it, and does not come back when that garden closes", async () => {
  const world = worldOf();
  const view = render(
    shown(world, {
      asks: [],
      connected: true,
      inView: [],
      asleep: new Set(),
      inSettings: [],
    }),
  );
  const frame = async (inView: readonly TendyId[]) => {
    await act(async () => {
      view.rerender(
        shown(world, {
          asks: [ask("ask-1", FIXER)],
          connected: true,
          inView,
          asleep: new Set(),
          inSettings: [],
        }),
      );
    });
  };
  await frame([]);
  expect(notices()).toHaveLength(1);
  await frame([FIXER]);
  expect(notices()).toHaveLength(0);
  await frame([]);
  expect(notices()).toHaveLength(0);
});

test("the first data and the first data after the daemon was lost and is back raise nothing", async () => {
  const world = worldOf();
  const { frame } = mount(world, [ask("ask-1", FIXER)]);
  expect(notices()).toHaveLength(0);

  await frame([ask("ask-1", FIXER)], false);
  await frame([ask("ask-1", FIXER), ask("ask-2", FIXER)], true);
  expect(notices()).toHaveLength(0);

  await frame([ask("ask-1", FIXER), ask("ask-2", FIXER), ask("ask-3", FIXER)]);
  expect(notices()).toHaveLength(1);
});

test("three questions in one frame raise one notice that opens the place where every question stands", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([
    ask("ask-1", FIXER),
    ask("ask-2", FIXER),
    ask("ask-3", REVIEWER),
  ]);
  const notice = only();
  expect(notice.textContent).toContain("3 new questions");
  fireEvent.click(within(notice).getByRole("button", { name: "Open" }));
  expect([world.all, world.opened]).toEqual([1, []]);
});

test("with the window away each new question goes to the system once; with it in front none does", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER)]);
  expect(notices()).toHaveLength(1);
  expect(world.notes).toEqual([]);

  world.focused = false;
  const later = [
    ask("ask-1", FIXER),
    ask("ask-2", FIXER, assumes),
    ask("ask-3", REVIEWER, asking("Merge now?")),
  ];
  await frame(later);
  expect(world.notes).toEqual([
    { title: "Fixer", body: "Which branch?" },
    { title: "Reviewer", body: "Waiting: Merge now?" },
  ]);
  await frame([...later]);
  expect(world.notes).toHaveLength(2);
});

test("a look a Tendy raises goes to the system as Look: and what it shows, never as waiting", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  world.focused = false;
  await frame([
    {
      ...ask("ask-look", FIXER, { context: "" }),
      wants: {
        kind: "look",
        what: "The release notes are drafted\nOn the plan page",
        at: { kind: "none" },
      },
    },
  ]);
  expect(world.notes).toEqual([
    { title: "Fixer", body: "Look: The release notes are drafted" },
  ]);
});

test("returning after one or several system notices keeps the active tab and leaves Open to the user", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER)]);
  expect(world.notes).toHaveLength(1);
  await comeBack(world);
  expect([world.opened, world.all]).toEqual([[], 0]);
  expect(only().textContent).toContain("Fixer");
  await comeBack(world);
  fireEvent.click(within(only()).getByRole("button", { name: "Open" }));
  expect(world.opened).toEqual([FIXER]);
  expect(notices()).toHaveLength(0);

  world.focused = false;
  await frame([
    ask("ask-1", FIXER),
    ask("ask-2", REVIEWER),
    ask("ask-3", LEAD),
  ]);
  expect(world.notes).toHaveLength(3);
  await comeBack(world);
  expect([world.opened, world.all]).toEqual([[FIXER], 0]);
  expect(only().textContent).toContain("2 new questions");
  fireEvent.click(within(only()).getByRole("button", { name: "Open" }));
  expect([world.opened, world.all, notices().length]).toEqual([[FIXER], 1, 0]);
});

test("questions arriving across frames stand as one notice that counts them all, and the one left once the other closes is named", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const fixer = ask("ask-1", FIXER, assumes);
  const reviewer = ask("ask-2", REVIEWER, asking("Merge now?"));
  await frame([fixer]);
  expect(notices()).toHaveLength(1);
  await frame([fixer, reviewer]);
  expect(only().textContent).toContain("2 new questions");
  await frame([reviewer]);
  expect(only().textContent).toContain("Merge now?");
  expect(only().textContent).not.toContain("new questions");
});

test("a waiting question merged into a standing notice keeps it from timing out", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const fixer = ask("ask-1", FIXER, assumes);
  await frame([fixer]);
  expect(
    within(only()).queryByRole("progressbar", { name: "Time left" }),
  ).not.toBeNull();
  await frame([fixer, ask("ask-2", REVIEWER, asking("Merge now?"))]);
  expect(only().textContent).toContain("2 new questions");
  expect(within(only()).getByText("waiting")).toBeDefined();
  expect(
    within(only()).queryByRole("progressbar", { name: "Time left" }),
  ).toBeNull();
});

test("a question closed or already raised, shown again when a linked machine's listing comes back, notifies nothing; a new one notifies once", async () => {
  const world = worldOf();
  world.focused = false;
  const first = ask("ask-1", LEAD);
  const second = ask("ask-2", LEAD);
  const { frame } = mount(world, [first, second]);
  await frame([second]);
  await frame([]);
  await frame([first, second]);
  await frame([], false);
  await frame([], true);
  await frame([first, second]);
  expect(world.notes).toEqual([]);

  await frame([first, second, ask("ask-3", LEAD, asking("Fresh?"))]);
  await frame([first, second, ask("ask-3", LEAD, asking("Fresh?"))]);
  expect(world.notes).toEqual([
    { title: "Backlog lead", body: "Waiting: Fresh?" },
  ]);
});

test("a program's question is told by what it asks, not its title, and a first line too long for the system is cut", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame } = mount(world, []);
  const long = "x".repeat(NOTE_LINE_AT_MOST + 5);
  await frame([
    ask("ask-1", FIXER, {
      askedBy: "program",
      context: "Pi asks",
      ...asking("Go on?"),
    }),
    ask("ask-2", REVIEWER, { ...asking(long), ...assumes }),
  ]);
  expect(world.notes.map((note) => note.body)).toEqual([
    "Waiting: Go on?",
    `${"x".repeat(NOTE_LINE_AT_MOST - 1)}…`,
  ]);
});

test("the corner notice for a program's question shows what it asks, not its title", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([
    ask("ask-1", FIXER, {
      askedBy: "program",
      context: "Pi asks",
      ...asking("Go on?"),
    }),
  ]);
  expect(within(only()).getByText("Go on?")).toBeDefined();
  expect(only().textContent).not.toContain("Pi asks");
});

test("a long question in the corner notice is shown whole, wrapping at any width rather than cut", async () => {
  const question =
    "Ship the shelf tonight with the new border, or hold it until someone has looked at the phone layout and the dark theme of every board?";
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER, asking(question))]);
  const notice = only();
  const line = within(notice).getByText(question);
  const around = (at: HTMLElement): readonly HTMLElement[] =>
    at === notice || at.parentElement === null
      ? [at]
      : [at, ...around(at.parentElement)];
  const cuts = around(line)
    .flatMap((one) => one.className.split(" "))
    .filter(
      (one) =>
        one === "truncate" ||
        one.includes("nowrap") ||
        one.includes("line-clamp") ||
        one.includes("ellipsis"),
    );
  expect([line.textContent, cuts]).toEqual([question, []]);
});

test("a long question in the corner notice scrolls in a part of its own the keyboard reaches, while the name and the presses stay outside it", async () => {
  const question = Array.from(
    { length: 8 },
    () =>
      "Ship the shelf tonight with the new border, or hold it until someone has looked at the phone layout?",
  ).join(" ");
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER, asking(question))]);
  const notice = only();
  const scrolling = within(notice)
    .getByText(question)
    .closest<HTMLElement>("[data-suggestion-body]");
  const outside = (one: HTMLElement): boolean =>
    scrolling === null || !scrolling.contains(one);
  const presses = within(notice).getAllByRole("button");
  expect([
    scrolling?.textContent ?? null,
    scrolling?.tabIndex ?? null,
    outside(within(notice).getByText("Fixer")),
    presses.map((one) => one.getAttribute("aria-label") ?? one.textContent),
    presses.every(outside),
  ]).toEqual([question, 0, true, ["Open", "Dismiss"], true]);
});

test("an error posting to the system is swallowed and the corner notice still stands", async () => {
  const world = worldOf();
  world.focused = false;
  const failing: World = {
    ...world,
    notifier: {
      notify: async () => Promise.reject(new Error("no permission")),
    },
  };
  const { frame } = mount(failing, []);
  await frame([ask("ask-1", FIXER)]);
  expect(notices()).toHaveLength(1);
});

test("the toast holds its time while the pointer rests on it, and leaves through its leave animation", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  await frame([ask("ask-1", FIXER, assumes)]);
  const toast = within(only()).getByRole("status");
  fireEvent.mouseEnter(toast);
  expect(
    within(toast).getByRole("progressbar", { name: "Time left" }).dataset
      .timeLeft,
  ).toBe("paused");
  await act(async () => clock.advance(SUGGESTION_MS * 3));
  expect(notices()).toHaveLength(1);
  fireEvent.mouseLeave(toast);
  await act(async () => clock.advance(SUGGESTION_MS - SUGGESTION_LEAVE_MS));
  expect(within(only()).getByRole("status").dataset.phase).toBe("leaving");
  await act(async () => clock.advance(SUGGESTION_LEAVE_MS));
  expect(notices()).toHaveLength(0);
});

test("a question from a snoozed Tendy raises no notice and no notification, fresh or past its time, and none when its garden wakes", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame, sleeping } = mount(world, [ask("ask-1", FIXER)]);
  sleeping([FIXER]);
  await frame([ask("ask-1", FIXER), ask("ask-2", FIXER, assumes)]);
  await frame([
    ask("ask-1", FIXER, { overdue: true }),
    ask("ask-2", FIXER, assumes),
  ]);
  const quietly = [notices().length, world.notes.length];
  sleeping([]);
  await frame([
    ask("ask-1", FIXER, { overdue: true }),
    ask("ask-2", FIXER, assumes),
  ]);
  expect([quietly, notices().length, world.notes]).toEqual([[0, 0], 0, []]);
});

test("a standing notice leaves when its Tendy's garden is snoozed, and a new question from an awake Tendy still notifies", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame, sleeping } = mount(world, []);
  await frame([ask("ask-1", FIXER)]);
  const standing = notices().length;
  sleeping([FIXER]);
  await frame([ask("ask-1", FIXER), ask("ask-2", REVIEWER)]);
  expect([
    standing,
    within(only()).getByText("Reviewer").textContent,
    world.notes.map((note) => note.title),
  ]).toEqual([1, "Reviewer", ["Fixer", "Reviewer"]]);
});

test("after returning only the awake Tendy's notice remains available to open", async () => {
  const world = worldOf();
  world.focused = false;
  const { frame, sleeping } = mount(world, []);
  await frame([ask("ask-1", FIXER)]);
  sleeping([FIXER]);
  await frame([ask("ask-1", FIXER)]);
  await comeBack(world);
  expect([world.opened, notices().length]).toEqual([[], 0]);
  world.focused = false;
  await frame([ask("ask-1", FIXER), ask("ask-2", REVIEWER)]);
  await comeBack(world);
  expect([world.opened, world.all]).toEqual([[], 0]);
  fireEvent.click(within(only()).getByRole("button", { name: "Open" }));
  expect(world.opened).toEqual([REVIEWER]);
});

const LIMITS = {
  map: { garden: LEAD, name: "Limits", after: null },
} as const;

test("a map two Tendies share raises one notice, tells the system once, and stands until both parts are answered", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  world.focused = false;
  const both = [ask("ask-1", FIXER, LIMITS), ask("ask-2", REVIEWER, LIMITS)];
  await frame(both);
  expect(world.notes).toHaveLength(1);
  expect(only().textContent).toContain("Fixer");
  expect(only().textContent).not.toContain("new questions");
  await frame([both[1]!, ask("ask-3", LEAD)]);
  expect(only().textContent).toContain("2 new questions");
  await frame([both[1]!]);
  expect(only().textContent).toContain("Reviewer");
  await frame([]);
  expect(notices()).toHaveLength(0);
});

test("dismissing the notice of a shared map puts away all of it, and one that already shows on an open garden or in Settings raises none", async () => {
  const world = worldOf();
  const both = [ask("ask-1", FIXER, LIMITS), ask("ask-2", REVIEWER, LIMITS)];
  const { frame } = mount(world, []);
  await frame(both);
  await act(async () =>
    within(only()).getByRole("button", { name: "Dismiss" }).click(),
  );
  await act(async () => clock.advance(SUGGESTION_LEAVE_MS));
  expect(notices()).toHaveLength(0);
  cleanup();
  for (const [inView, inSettings] of [
    [[FIXER], []],
    [[], [FIXER]],
  ] as const) {
    const beside = mount(worldOf(), [], inView, inSettings);
    await beside.frame(both);
    expect(notices()).toHaveLength(0);
    cleanup();
  }
});

test("a shared map whose parts go past their time together tells the system once", async () => {
  const world = worldOf();
  const parts = (overdue: boolean) => [
    ask("ask-1", FIXER, { ...LIMITS, overdue }),
    ask("ask-2", REVIEWER, { ...LIMITS, overdue }),
  ];
  const { frame } = mount(world, parts(false));
  await frame(parts(true));
  await frame(parts(true));
  expect(world.notes.map((note) => note.title)).toEqual(["Fixer"]);
});

test("the notice of a shared map keeps the focus on its Open press while a part of it is answered, and then opens at the Tendy that still asks", async () => {
  const world = worldOf();
  const { frame } = mount(world, []);
  const both = [ask("ask-1", FIXER, LIMITS), ask("ask-2", REVIEWER, LIMITS)];
  await frame(both);
  const open = within(only()).getByRole("button", { name: "Open" });
  act(() => open.focus());
  await frame([both[1]!]);
  expect(document.activeElement).toBe(open);
  fireEvent.click(open);
  expect(world.opened).toEqual([REVIEWER]);
});
