import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";

import {
  GIVE_CALL,
  ProgramName,
  TendyId,
  type Called,
  type Edits,
  type OpenItem,
  type Row,
  type ToolOutcome,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { NO_ABOVE } from "../conversation/above";
import { TimersContext } from "../kit/timers";
import { NOWHERE } from "../shell/tabs";
import { fakeScroll } from "../../test-support/scroll";
import { fakeVisibility } from "../../test-support/visibility";
import { stretchesOf, type Drawn } from "./calls";
import { DetailContext } from "./detail-context";
import { WordsContext, type Words } from "./markdown";
import type { NameOf, ProgramOf } from "./rows";
import { ScrollContext } from "./scroll";
import { NO_TENDY_REFS } from "./tendy-refs";
import { NO_BACK, TranscriptView, type Paging } from "./transcript";
import { VisibilityContext } from "./visibility";
import { WholesContext, type Wholes } from "./wholes";
import { RESTING, type Working } from "./work-stretch";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const nameOf: NameOf = (hand) => (hand.tendy === FERN ? "Fern" : hand.tendy);

const NO_PROGRAMS: ProgramOf = () => null;

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const NOTHING_KEPT: Wholes = {
  read: async () => ({ kind: "refused", why: "nothing is kept" }),
};

const PAGING: Paging = {
  history: { earlier: false, gaps: [], loading: false, note: null },
  earlier: async () => {},
  read: async () => {},
  pin: () => {},
};

const DONE: ToolOutcome = { kind: "done" };

const NO_EDITS: Edits = {
  files: [],
  cut: { kind: "whole" },
  added: 0,
  removed: 0,
};

const TEND: Called = { kind: "tend" };

const shell = (line: string): Called => ({
  kind: "program",
  does: "shell",
  title: "Bash",
  gist: line,
  served: null,
});

const call = (
  tool: string,
  called: Called,
  line: string,
  outcome: ToolOutcome,
): TranscriptRow => ({
  kind: "tool",
  tool,
  called,
  input: { kind: "said", input: { line } },
  output: `${line}: ok`,
  outcome,
  cut: { kind: "whole" },
  edits: NO_EDITS,
});

const command = (line: string): TranscriptRow =>
  call("Bash", shell(line), line, DONE);

const read = (path: string): TranscriptRow =>
  call(
    "Read",
    { kind: "program", does: "read", title: "Read", gist: path, served: null },
    path,
    DONE,
  );

const mail: TranscriptRow = {
  kind: "tool",
  tool: "messages.mail",
  called: TEND,
  input: { kind: "said", input: { to: FERN, body: "The shelf is up." } },
  output: "",
  outcome: DONE,
  cut: { kind: "whole" },
  edits: NO_EDITS,
};

const thinking = (words: string): TranscriptRow => ({
  kind: "thinking",
  words,
  cut: { kind: "whole" },
});

const asked: TranscriptRow = {
  kind: "person",
  words: "put the jam up",
  id: null,
  files: [],
  pointed: [],
  how: { kind: "typed", from: "here" },
};

const said = (words: string): TranscriptRow => ({
  kind: "agent",
  words,
  ended: { kind: "whole" },
});

const START = Date.parse("2026-11-11T11:30:00.000Z");

const timed = (
  rows: readonly (readonly [number, TranscriptRow])[],
): readonly Row[] =>
  rows.map(([seconds, row], n): Row => ({
    n,
    at: new Date(START + seconds * 1000).toISOString(),
    row,
  }));

const evenly = (rows: readonly TranscriptRow[]): readonly Row[] =>
  timed(rows.map((row, at) => [at, row] as const));

const RUNNING: OpenItem = {
  kind: "tool",
  item: "i-running",
  tool: "Bash",
  called: shell("bun test"),
  input: { kind: "said", input: { line: "bun test" } },
  output: "",
};

const shapeOf = (drawn: readonly Drawn[]): readonly string[] =>
  drawn.map((one) => {
    if (one.kind === "row") return one.row.row.kind;
    if (one.kind === "said") return "said";
    return `stretch ${one.stretch.rows.map((row) => row.n).join(",")} / ${one.stretch.steps.map((step) => (step.kind === "row" ? step.row.n : step.open.item)).join(",")}`;
  });

describe("a stretch of work", () => {
  test("is the thinking, calls and mail between what was said, each break drawn on its own", () => {
    const rows = evenly([
      asked,
      thinking("Where is the jam?"),
      command("ls jars"),
      mail,
      said("Found it."),
      read("shelf.md"),
      {
        kind: "mail",
        from: { kind: "tendy", tendy: FERN },
        words: "Thanks",
        about: { kind: "nothing" },
      },
      command("pwd"),
      { kind: "note", words: "Stopped.", detail: null },
      command("whoami"),
      {
        kind: "switched",
        from: {
          program: ProgramName.spelled("a"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
        to: {
          program: ProgramName.spelled("b"),
          credential: null,
          model: null,
          modelShown: null,
          effort: null,
        },
        why: "pinned",
        frees: null,
        said: null,
        handed: null,
        caveats: [],
      },
      command("date"),
    ]);
    expect(shapeOf(stretchesOf(rows, [], [], false))).toEqual([
      "person",
      "stretch 1,2,3 / 1,2,3",
      "agent",
      "stretch 5 / 5",
      "mail",
      "stretch 7 / 7",
      "note",
      "stretch 9 / 9",
      "switched",
      "stretch 11 / 11",
    ]);
  });

  test("folds thinking in as a step, and thinking with no words in as a row with no step", () => {
    const rows = evenly([
      asked,
      thinking("Reading the ask"),
      command("ls"),
      thinking(" "),
      command("pwd"),
    ]);
    expect(shapeOf(stretchesOf(rows, [], [], false))).toEqual([
      "person",
      "stretch 1,2,3,4 / 1,2,4",
    ]);
  });

  test("of a single call is still one stretch", () => {
    expect(
      shapeOf(
        stretchesOf(
          evenly([asked, command("ls"), said("Done.")]),
          [],
          [],
          false,
        ),
      ),
    ).toEqual(["person", "stretch 1 / 1", "agent"]);
  });

  test("ends at a gap in the history", () => {
    expect(
      shapeOf(
        stretchesOf(
          evenly([command("ls"), command("pwd"), command("whoami")]),
          [1],
          [],
          false,
        ),
      ),
    ).toEqual(["stretch 0,1 / 0,1", "stretch 2 / 2"]);
  });

  test.each([
    [
      "a drawing",
      {
        kind: "tool",
        tool: "board.draw",
        called: TEND,
        input: { kind: "said", input: { region: "shelf" } },
        output: "",
        outcome: DONE,
        cut: { kind: "whole" },
        edits: NO_EDITS,
      },
    ],
    [
      "a question",
      {
        kind: "tool",
        tool: "messages.ask",
        called: TEND,
        input: {
          kind: "said",
          input: { questions: [{ question: "Which shelf?" }] },
        },
        output: "",
        outcome: DONE,
        cut: { kind: "whole" },
        edits: NO_EDITS,
      },
    ],
    [
      "a given file",
      {
        kind: "tool",
        tool: GIVE_CALL,
        called: TEND,
        input: { kind: "said", input: { path: "/work/sheet.csv" } },
        output: JSON.stringify({
          kind: "done",
          done: { id: "0a13cbcf", name: "sheet.csv", bytes: 2048 },
        }),
        outcome: DONE,
        cut: { kind: "whole" },
        edits: NO_EDITS,
      },
    ],
  ] as const)("ends at %s, which draws on its own", (_, breaker) => {
    expect(
      shapeOf(
        stretchesOf(
          evenly([command("ls"), breaker as TranscriptRow, command("pwd")]),
          [],
          [],
          false,
        ),
      ),
    ).toEqual(["stretch 0 / 0", "tool", "stretch 2 / 2"]);
  });

  test("keeps failed and blocked calls as steps", () => {
    expect(
      shapeOf(
        stretchesOf(
          evenly([
            command("ls"),
            call("Bash", shell("rm -r jars"), "rm -r jars", {
              kind: "blocked",
              why: "Safety said no",
            }),
            call("Bash", shell("bun build"), "bun build", {
              kind: "failed",
              why: "broke",
            }),
          ]),
          [],
          [],
          false,
        ),
      ),
    ).toEqual(["stretch 0,1,2 / 0,1,2"]);
  });

  test("takes the open thinking and calls as its last steps, and open words close it", () => {
    const open: readonly OpenItem[] = [
      { kind: "thinking", item: "i-think", words: "Testing next" },
      RUNNING,
      { kind: "message", item: "i-words", words: "Jam is" },
      { kind: "thinking", item: "i-after", words: "Then the lids" },
    ];
    expect(
      shapeOf(stretchesOf(evenly([asked, command("ls")]), [], open, false)),
    ).toEqual([
      "person",
      "stretch 1 / 1,i-think,i-running",
      "said",
      "stretch  / i-after",
    ]);
  });

  test("of open calls alone starts when the last row was written", () => {
    const [drawn] = stretchesOf(
      timed([
        [0, asked],
        [3, said("On it.")],
      ]),
      [],
      [RUNNING],
      false,
    ).slice(-1);
    expect(
      drawn?.kind === "stretch"
        ? [drawn.stretch.from, drawn.stretch.to, drawn.stretch.key]
        : null,
    ).toEqual([START + 3000, null, "after-1"]);
  });

  test("runs from the row before it to its last row, each step taking the time since the row before it", () => {
    const [, drawn] = stretchesOf(
      timed([
        [0, asked],
        [4, thinking("Find the jam")],
        [6.5, command("ls")],
        [78, mail],
      ]),
      [],
      [],
      false,
    );
    expect(
      drawn?.kind === "stretch"
        ? [
            drawn.stretch.from,
            drawn.stretch.to,
            drawn.stretch.steps.map((step) =>
              step.kind === "row" ? step.took : null,
            ),
          ]
        : null,
    ).toEqual([START, START + 78_000, [4000, 2500, 71_500]]);
  });
});

const LEAVES = { random: () => 0, still: () => true };

const WORKING: Working = { kind: "working", leaves: LEAVES };

const page = (
  clock: ManualClock,
  rows: readonly Row[],
  open: readonly OpenItem[],
  working: Working,
): ReactNode => (
  <TimersContext.Provider value={clock}>
    <WordsContext.Provider value={WORDS}>
      <ScrollContext.Provider value={fakeScroll()}>
        <VisibilityContext.Provider value={fakeVisibility()}>
          <WholesContext.Provider value={NOTHING_KEPT}>
            <DetailContext.Provider value={() => {}}>
              <TranscriptView
                kept={NOWHERE}
                above={NO_ABOVE}
                label="Transcript with Moss"
                transcript={{ kind: "read", rows }}
                open={open}
                working={working}
                interrupted={false}
                mine={[]}
                nameOf={nameOf}
                programOf={NO_PROGRAMS}
                now={clock.now()}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                paging={PAGING}
                back={NO_BACK}
              />
            </DetailContext.Provider>
          </WholesContext.Provider>
        </VisibilityContext.Provider>
      </ScrollContext.Provider>
    </WordsContext.Provider>
  </TimersContext.Provider>
);

const headOf = (container: HTMLElement, at = 0): HTMLElement =>
  container.querySelectorAll<HTMLElement>(
    "[data-work-stretch] > [data-trace] > [aria-expanded]",
  )[at]!;

const titleOf = (container: HTMLElement, at = 0): string =>
  headOf(container, at).querySelector("[data-stretch-title]")!.textContent ??
  "";

const quietOf = (container: HTMLElement, at = 0): string | null =>
  headOf(container, at).querySelector("[data-stretch-quiet]")?.textContent ??
  null;

const DONE_ROWS = timed([
  [0, asked],
  [4, thinking("They want the dashboard")],
  [5, read("package.json")],
  [8, command("bun run dev")],
  [20, call("garden.peers", TEND, "peers", DONE)],
  [40, thinking("Only one is building")],
  [60, command("ls")],
  [72, mail],
  [74, said("Fern is starting it.")],
]);

describe("a stretch once the work is done", () => {
  test("is one closed row saying it tended for how long, how many steps and who it messaged", () => {
    const view = render(
      page(manualClock(START + 600_000), DONE_ROWS, [], RESTING),
    );
    expect([
      view.container.querySelectorAll("[data-work-stretch='done']").length,
      titleOf(view.container),
      quietOf(view.container),
      headOf(view.container).getAttribute("aria-expanded"),
      view.container.querySelector("[data-work-steps]"),
    ]).toEqual([
      1,
      "Tended for 1m 12s",
      "4 steps · messaged Fern",
      "false",
      null,
    ]);
  });

  test("opens to a quiet list of its steps, thinking among them, each with its time on the right and still opening on its own", () => {
    const view = render(
      page(manualClock(START + 600_000), DONE_ROWS, [], RESTING),
    );
    fireEvent.click(headOf(view.container));
    const steps = [
      ...view.container.querySelectorAll("[data-work-steps] [aria-expanded]"),
    ];
    expect(steps.map((step) => step.textContent)).toEqual([
      "ThinkingThey want the dashboard4 s",
      "Readpackage.json1 s",
      "Shellbun run dev3 s",
      "Tendgarden.peers12 s",
      "ThinkingOnly one is building20 s",
      "Shellls20 s",
      "MessageFernThe shelf is up.12 s",
    ]);
    expect(steps.map((step) => step.getAttribute("aria-expanded"))).toEqual([
      "false",
      "false",
      "false",
      "false",
      "false",
      "false",
      "false",
    ]);
    fireEvent.click(steps[2]!);
    expect(
      view.container.querySelector("[data-work-steps]")!.textContent,
    ).toContain("bun run dev: ok");
  });

  test("of a single plain call is still a group", () => {
    const view = render(
      page(
        manualClock(START + 600_000),
        timed([
          [0, asked],
          [2, command("ls")],
          [3, said("Done.")],
        ]),
        [],
        RESTING,
      ),
    );
    expect([titleOf(view.container), quietOf(view.container)]).toEqual([
      "Tended for 2s",
      "1 step",
    ]);
  });

  test("of mail alone says only who it messaged", () => {
    const view = render(
      page(
        manualClock(START + 600_000),
        timed([
          [0, asked],
          [2, mail],
        ]),
        [],
        RESTING,
      ),
    );
    expect(quietOf(view.container)).toBe("messaged Fern");
  });

  test("of thinking with no words draws nothing", () => {
    const view = render(
      page(
        manualClock(START + 600_000),
        timed([
          [0, asked],
          [2, thinking("")],
          [3, said("Done.")],
        ]),
        [],
        RESTING,
      ),
    );
    expect(view.container.querySelector("[data-work-stretch]")).toBeNull();
  });

  test("grows in place as the next call ends, staying open when it was opened", () => {
    const clock = manualClock(START + 600_000);
    const four = timed([
      [0, command("ls")],
      [1, command("pwd")],
      [2, command("whoami")],
      [3, command("bun test")],
    ]);
    const view = render(page(clock, four.slice(0, 3), [], RESTING));
    fireEvent.click(headOf(view.container));
    view.rerender(page(clock, four, [], RESTING));
    expect([
      view.container.querySelectorAll("[data-work-stretch]").length,
      headOf(view.container).getAttribute("aria-expanded"),
      view.container.querySelectorAll("[data-work-steps] [aria-expanded]")
        .length,
    ]).toEqual([1, "true", 4]);
  });
});

describe("the stretch the Tendy is working in", () => {
  const SO_FAR = timed([
    [0, asked],
    [4, thinking("Find the jam")],
    [10, command("bun run dev")],
  ]);

  test("is titled with the leaf's phrase and how long it has worked, ticking each second on the clock handed in, beside its latest step", () => {
    const clock = manualClock(START + 42_000);
    const view = render(page(clock, SO_FAR, [], WORKING));
    expect([
      view.container
        .querySelector("[data-work-stretch]")!
        .getAttribute("data-work-stretch"),
      titleOf(view.container),
      quietOf(view.container),
    ]).toEqual(["running", "Tending for 42s", "Shell bun run dev"]);
    act(() => clock.advance(1000));
    expect(titleOf(view.container)).toBe("Tending for 43s");
    act(() => clock.advance(30_000));
    expect(titleOf(view.container)).toBe("Tending for 1m 13s");
  });

  test("takes the running call as its latest step", () => {
    const view = render(
      page(manualClock(START + 42_000), SO_FAR, [RUNNING], WORKING),
    );
    expect(quietOf(view.container)).toBe("Shell bun test");
  });

  test("before any step is the stretch the Tendy has just begun, from the last row", () => {
    const view = render(
      page(manualClock(START + 3_000), timed([[0, asked]]), [], WORKING),
    );
    expect([
      view.container.querySelectorAll("[data-work-stretch='running']").length,
      titleOf(view.container),
      quietOf(view.container),
    ]).toEqual([1, "Tending for 3s", null]);
  });

  test("stays the same open group when its running call lands as a row", () => {
    const clock = manualClock(START + 42_000);
    const view = render(page(clock, timed([[0, asked]]), [RUNNING], WORKING));
    const group = view.container.querySelector("[data-work-stretch]");
    fireEvent.click(headOf(view.container));
    view.rerender(
      page(
        clock,
        timed([
          [0, asked],
          [40, command("bun test")],
        ]),
        [],
        WORKING,
      ),
    );
    expect([
      view.container.querySelector("[data-work-stretch]") === group,
      headOf(view.container).getAttribute("aria-expanded"),
    ]).toEqual([true, "true"]);
  });

  test("before any step is the same group its first row lands in", () => {
    const clock = manualClock(START + 3_000);
    const view = render(page(clock, timed([[0, asked]]), [], WORKING));
    const group = view.container.querySelector("[data-work-stretch]");
    view.rerender(
      page(
        clock,
        timed([
          [0, asked],
          [2, command("ls")],
        ]),
        [],
        WORKING,
      ),
    );
    expect([
      group === null,
      view.container.querySelector("[data-work-stretch]") === group,
    ]).toEqual([false, true]);
  });

  test("is only the last stretch: the ones above it are done", () => {
    const view = render(
      page(
        manualClock(START + 42_000),
        timed([
          [0, asked],
          [2, command("ls")],
          [3, said("Next.")],
          [5, command("pwd")],
        ]),
        [],
        WORKING,
      ),
    );
    expect(
      [...view.container.querySelectorAll("[data-work-stretch]")].map((one) =>
        one.getAttribute("data-work-stretch"),
      ),
    ).toEqual(["done", "running"]);
  });
});
