import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";

import files from "../../../../toolkits/files/index";
import messages from "../../../../toolkits/messages/index";
import {
  ABOUT_NOTHING,
  GIVE_CALL,
  longMessageFile,
  MAIL_CALL,
  TendyId,
  type OpenItem,
  type Row,
  type ToolOutcome,
  type TranscriptRow,
  type WholePart,
} from "../../../../packages/protocol/src/index";
import type { HistoryView } from "../conversation/live";
import {
  fakeScroll,
  reachEarlier,
  type FakeScroll,
} from "../../test-support/scroll";
import { ConversationDetail, type Detailed } from "./detail";
import { DetailContext } from "./detail-context";
import { WordsContext, type Words } from "./markdown";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { NO_TENDY_REFS } from "./tendy-refs";
import { Entry, Writing, type ProgramOf, type NameOf } from "./rows";
import { ScrollContext } from "./scroll";
import { NO_BACK, TranscriptView, type Paging } from "./transcript";
import {
  DETAIL_BYTES,
  WholesContext,
  type WholeRead,
  type Wholes,
} from "./wholes";
import { VisibilityContext } from "./visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { NO_ABOVE } from "../conversation/above";
import { NOWHERE } from "../shell/tabs";
import { RESTING } from "./work-stretch";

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

const VIEWER = { timeZone: "UTC", locale: "en-US" };

const NOW = Date.parse("2026-11-19T12:00:00.000Z");

const encoder = new TextEncoder();

const decoder = new TextDecoder();

type Asked = {
  readonly row: number;
  readonly part: WholePart;
  readonly from: number;
};

const segmented = (texts: ReadonlyMap<string, string>, size: number) => {
  const asked: Asked[] = [];
  const wholes: Wholes = {
    read: async (row, part, from) => {
      asked.push({ row, part, from });
      const text = texts.get(`${row}.${part}`);
      if (text === undefined)
        return {
          kind: "refused",
          why: `row ${row} has no ${part} that was cut`,
        };
      const bytes = encoder.encode(text);
      let end = Math.min(bytes.length, from + size);
      while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end -= 1;
      const read: WholeRead = {
        kind: "read",
        segment: {
          text: decoder.decode(bytes.slice(from, end)),
          next: end >= bytes.length ? null : end,
        },
      };
      return read;
    },
  };
  return { wholes, asked };
};

const NOTHING = segmented(new Map(), 64).wholes;

const opened: Detailed[] = [];

const givenIn =
  (words: Words) => (node: ReactNode, scroll: FakeScroll, wholes: Wholes) => (
    <TimersContext.Provider value={manualClock(0)}>
      <WordsContext.Provider value={words}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <WholesContext.Provider value={wholes}>
              <DetailContext.Provider
                value={(detailed) => void opened.push(detailed)}
              >
                {node}
              </DetailContext.Provider>
            </WholesContext.Provider>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </WordsContext.Provider>
    </TimersContext.Provider>
  );

const given = givenIn(WORDS);

const drawnRow = (n: number, row: TranscriptRow, wholes: Wholes = NOTHING) =>
  render(
    given(
      <Entry
        above={null}
        n={n}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      fakeScroll(),
      wholes,
    ),
  );

const AT = "2026-11-19T11:00:00.000Z";

const agent = (n: number): Row => ({
  n,
  at: AT,
  row: { kind: "agent", words: `row ${n}`, ended: { kind: "whole" } },
});

const rowsOf = (
  from: number,
  to: number,
  boundaries: ReadonlyMap<number, TranscriptRow> = new Map(),
): readonly Row[] =>
  Array.from({ length: to - from }, (_, at) => {
    const n = from + at;
    const boundary = boundaries.get(n);
    return boundary === undefined ? agent(n) : { n, at: AT, row: boundary };
  });

const QUIET: HistoryView = {
  earlier: false,
  gaps: [],
  loading: false,
  note: null,
};

type Pressed = {
  readonly earlier: number[];
  readonly gaps: number[];
  readonly pins: (readonly number[])[];
};

const paging = (history: HistoryView, pressed: Pressed): Paging => ({
  history,
  earlier: async () => void pressed.earlier.push(1),
  read: async (at) => void pressed.gaps.push(at.row),
  pin: (seen) => void pressed.pins.push(seen),
});

const fresh = (): Pressed => ({ earlier: [], gaps: [], pins: [] });

const view = (
  rows: readonly Row[],
  given_: Paging,
  open: readonly OpenItem[] = [],
) => (
  <TranscriptView
    working={RESTING}
    kept={NOWHERE}
    above={NO_ABOVE}
    label="Transcript with Moss"
    transcript={{ kind: "read", rows }}
    open={open}
    interrupted={false}
    mine={[]}
    nameOf={nameOf}
    programOf={NO_PROGRAMS}
    now={NOW}
    viewer={VIEWER}
    paging={given_}
    back={NO_BACK}
  />
);

const drawnLog = (
  rows: readonly Row[],
  history: HistoryView = QUIET,
  scroll: FakeScroll = fakeScroll(),
) => {
  const pressed = fresh();
  const shown = render(
    given(view(rows, paging(history, pressed)), scroll, NOTHING),
  );
  const rerender = (next: readonly Row[], nextHistory: HistoryView = history) =>
    shown.rerender(
      given(view(next, paging(nextHistory, pressed)), scroll, NOTHING),
    );
  return { shown, pressed, scroll, rerender };
};

const numbersIn = (container: HTMLElement): readonly number[] =>
  [...container.querySelectorAll("[data-entry-key]")].map((entry) =>
    Number(entry.getAttribute("data-entry-key")),
  );

const press = (container: HTMLElement, words: string) => {
  const found = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === words,
  );
  if (found === undefined) throw new Error(`no press reads ${words}`);
  fireEvent.click(found);
};

const pressWords = (container: HTMLElement): readonly string[] =>
  [...container.querySelectorAll("[data-divider-press]")].map(
    (button) => button.textContent ?? "",
  );

describe("a compacted context", () => {
  test("is a divider that opens to the summary the program said", () => {
    const shown = drawnRow(4, {
      kind: "compacted",
      summary: {
        kind: "said",
        words: "We **moved** the jam.",
        cut: { kind: "whole" },
      },
    });
    const divider = shown.getByRole("button", { name: "compacted context" });
    expect([
      divider.getAttribute("aria-expanded"),
      shown.container.querySelector("[data-summary]"),
    ]).toEqual(["false", null]);
    fireEvent.click(divider);
    expect([
      divider.getAttribute("aria-expanded"),
      shown.container.querySelector("[data-summary] strong")!.textContent,
    ]).toEqual(["true", "moved"]);
  });

  test("a long summary the row cut opens on its head and reads the rest whole through the summary's own read", async () => {
    const whole = `We moved the jam.\n${"and then the shelf. ".repeat(6)}`;
    const reads = segmented(new Map([["4.summary", whole]]), 64);
    const shown = drawnRow(
      4,
      {
        kind: "compacted",
        summary: {
          kind: "said",
          words: "We moved the jam.",
          cut: {
            kind: "cut",
            bytes: encoder.encode(whole).length - 17,
            lines: 3,
            rest: { kind: "kept", bytes: encoder.encode(whole).length },
          },
        },
      },
      reads.wholes,
    );
    fireEvent.click(shown.getByRole("button", { name: "compacted context" }));
    fireEvent.click(
      shown.getByRole("button", { name: "+3 lines — show the rest" }),
    );
    await waitFor(() =>
      expect(shown.container.querySelector("[data-cut]")).toBeNull(),
    );
    expect([
      shown.container
        .querySelector("[data-summary]")!
        .textContent!.includes("and then the shelf. and then the shelf."),
      [...new Set(reads.asked.map((one) => one.part))],
    ]).toEqual([true, ["summary"]]);
  });

  test("does not open when no summary was handed over", () => {
    const shown = drawnRow(4, {
      kind: "compacted",
      summary: { kind: "unsaid" },
    });
    expect([
      shown.queryByRole("button"),
      shown.container.querySelector("[data-divider='compacted']")!.textContent,
    ]).toEqual([null, "compacted context"]);
  });
});

describe("a start over", () => {
  test("is a divider of its own that nothing opens", () => {
    const shown = drawnRow(9, { kind: "startedOver" });
    expect([
      shown.queryByRole("button"),
      shown.container.querySelector("[data-divider='startedOver']")!
        .textContent,
    ]).toEqual([null, "started over"]);
  });
});

describe("mail a Tendy sent", () => {
  const sent = (
    tool: string,
    input: { readonly [field: string]: string },
  ): TranscriptRow => ({
    kind: "tool",
    tool,
    called: { kind: "tend" },
    input: { kind: "said", input },
    output: "Mailed Fern.",
    outcome: { kind: "done" },
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  test("the mail call is the messages tool's own mail action", () => {
    expect([`${messages.id}.mail`, "mail" in messages.tools]).toEqual([
      MAIL_CALL,
      true,
    ]);
  });

  test("reads as a message to the Tendy named, headed Message, folded on its first line, and opens to the whole body", () => {
    const shown = drawnRow(
      2,
      sent(MAIL_CALL, {
        to: FERN,
        body: "\nThe shelf is full.\nMove the **jam** first.",
      }),
    );
    const heading = shown.container.querySelector(
      "[data-turn='sent'] [aria-expanded]",
    )!;
    expect([
      heading.textContent,
      shown.container.querySelector("[data-trace='tool']"),
    ]).toEqual(["MessageFernThe shelf is full.", null]);
    fireEvent.click(heading);
    expect(
      shown.container.querySelector("[data-folded-body] strong")!.textContent,
    ).toBe("jam");
  });

  test("mail to a garden by its name, spaces and all, reads as a message to that name, as written", () => {
    const shown = drawnRow(
      2,
      sent(MAIL_CALL, {
        to: "One-off tickets",
        body: "Start a worker on the draft pull request.",
      }),
    );
    const heading = shown.container.querySelector(
      "[data-turn='sent'] [aria-expanded]",
    );
    expect(heading?.textContent).toBe(
      "MessageOne-off ticketsStart a worker on the draft pull request.",
    );
  });

  test("a refused mail says why under the message", () => {
    const shown = drawnRow(2, {
      ...sent(MAIL_CALL, { to: "Fern", body: "hello" }),
      outcome: { kind: "failed", why: "no Tendy is named Fern" },
    } as TranscriptRow);
    fireEvent.click(
      shown.container.querySelector("[data-turn='sent'] [aria-expanded]")!,
    );
    expect(shown.getByText("no Tendy is named Fern").className).toContain(
      "text-red",
    );
  });

  test("an ordinary tool with the same fields is left a tool row", () => {
    const shown = drawnRow(2, sent("shelf.put", { to: FERN, body: "jam" }));
    expect([
      shown.container.querySelector("[data-turn='sent']"),
      shown.container.querySelector("[data-trace='tool']") === null,
    ]).toEqual([null, false]);
  });

  test("reads as a message to the Tendy named while the mail call is still running", () => {
    const shown = render(
      given(
        <Writing
          open={{
            kind: "tool",
            item: "item-3",
            tool: MAIL_CALL,
            called: { kind: "tend" },
            input: {
              kind: "said",
              input: { to: FERN, body: "The shelf is full." },
            },
            output: "",
          }}
          nameOf={nameOf}
        />,
        fakeScroll(),
        NOTHING,
      ),
    );
    const heading = shown.container.querySelector(
      "[data-turn='sent'] [aria-expanded]",
    );
    expect([
      heading?.textContent,
      shown.container.querySelector("[data-trace='tool']"),
    ]).toEqual(["MessageFernThe shelf is full.running", null]);
  });

  test("its folded line wraps beside the chevron and icon, with the running word at the right edge of the first line", () => {
    const shown = render(
      given(
        <Writing
          open={{
            kind: "tool",
            item: "item-3",
            tool: MAIL_CALL,
            called: { kind: "tend" },
            input: {
              kind: "said",
              input: { to: FERN, body: "The shelf is full." },
            },
            output: "",
          }}
          nameOf={nameOf}
        />,
        fakeScroll(),
        NOTHING,
      ),
    );
    const heading = shown.container.querySelector(
      "[data-turn='sent'] [aria-expanded]",
    )!;
    const line = heading.querySelector("[data-folded-line]")!;
    const word = heading.querySelector("[data-trace-word]")!;
    expect([
      line.parentElement === heading,
      line.textContent,
      line.className.includes("flex-1"),
      word.parentElement === heading,
      word.className.includes("ml-auto"),
      heading.className.includes("items-start"),
    ]).toEqual([true, "MessageFernThe shelf is full.", true, true, true, true]);
  });

  test("its folded line reads the first line's words without the marks the open message draws, and is gone once the whole message shows", () => {
    const shown = drawnRow(
      2,
      sent(MAIL_CALL, {
        to: FERN,
        body: "## **Check** the `jam` on [the shelf](https://tend.dev/shelf) _now_, snake_case kept\nMore.",
      }),
    );
    const heading = shown.container.querySelector(
      "[data-turn='sent'] [aria-expanded]",
    )!;
    const folded = heading.querySelector("[data-folded-gist]")?.textContent;
    fireEvent.click(heading);
    expect([
      folded,
      heading.querySelector("[data-folded-gist]"),
      shown.container.querySelector("[data-folded-body] strong")?.textContent,
      shown.container
        .querySelector("[data-folded-body]")
        ?.textContent?.includes("_now_"),
    ]).toEqual([
      "Check the jam on the shelf _now_, snake_case kept",
      null,
      "Check",
      true,
    ]);
  });

  test("on a phone its folded line names only the verb and who sent it, and the words wait behind the fold", () => {
    const shown = drawnRow(
      2,
      sent(MAIL_CALL, { to: FERN, body: "The shelf is full." }),
    );
    const gist = shown.container.querySelector(
      "[data-turn='sent'] [data-folded-gist]",
    )!;
    expect([gist.textContent, gist.className.split(" ")]).toEqual([
      "The shelf is full.",
      expect.arrayContaining(["phone:hidden"]),
    ]);
  });

  const pressedParty = (row: TranscriptRow) => {
    const tendies: TendyId[] = [];
    const words: Words = {
      ...WORDS,
      tendies: { ...NO_TENDY_REFS, open: (tendy) => void tendies.push(tendy) },
    };
    const shown = render(
      givenIn(words)(
        <Entry
          above={null}
          n={2}
          row={row}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          edit={null}
          took={null}
        />,
        fakeScroll(),
        NOTHING,
      ),
    );
    fireEvent.click(shown.getByRole("button", { name: "Open Fern's garden" }));
    return [
      tendies,
      shown.container
        .querySelector("[aria-expanded]")!
        .getAttribute("aria-expanded"),
    ];
  };

  test("the Tendy it went to is a chip that opens that Tendy and leaves the message folded", () => {
    expect(
      pressedParty(sent(MAIL_CALL, { to: FERN, body: "The shelf is full." })),
    ).toEqual([[FERN], "false"]);
  });

  test("a key pressed on the Tendy's chip is the chip's own, and leaves the message folded", () => {
    const shown = drawnRow(
      2,
      sent(MAIL_CALL, { to: FERN, body: "The shelf is full." }),
    );
    const chip = shown.getByRole("button", { name: "Open Fern's garden" });
    const kept = ["Enter", " "].map((key) => fireEvent.keyDown(chip, { key }));
    expect([
      kept,
      shown.container
        .querySelector("[data-turn='sent'] [aria-expanded]")!
        .getAttribute("aria-expanded"),
    ]).toEqual([[true, true], "false"]);
  });

  test("a letter from a Tendy names it with the same chip", () => {
    expect(
      pressedParty({
        kind: "mail",
        from: { kind: "tendy", tendy: FERN },
        words: "The shelf is ready.",
        about: ABOUT_NOTHING,
      }),
    ).toEqual([[FERN], "false"]);
  });

  describe("sent from inside a program's code", () => {
    const CODE = `await tools.mcp__tend_0123456789abcdef__messages_mail({ to: "${FERN}", body: "The shelf is full." })`;
    const MAILED = [
      { to: FERN, body: "The shelf is full.\nMove the jam first." },
      { to: "One-off tickets", body: "Start a worker." },
    ];
    const program = (
      mailed: readonly { readonly to: string; readonly body: string }[],
      took:
        | { readonly kind: "running" }
        | { readonly kind: "took"; readonly ms: number },
    ) =>
      ({
        kind: "code",
        code: CODE,
        cut: { kind: "whole" },
        calls: [{ tool: "messages.mail", times: mailed.length }],
        took,
        mailed,
      }) as const;
    const coded = (
      mailed: readonly { readonly to: string; readonly body: string }[],
    ): TranscriptRow => ({
      kind: "tool",
      tool: "mcp__codemode__run",
      called: program(mailed, { kind: "took", ms: 40 }),
      input: { kind: "said", input: { code: CODE } },
      output: "done",
      outcome: { kind: "done" },
      cut: { kind: "whole" },
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    });
    const sentLines = (container: HTMLElement) =>
      [...container.querySelectorAll("[data-turn='sent'] [aria-expanded]")].map(
        (heading) => heading.textContent,
      );

    test("each mail the program sent reads as a message, above the program's own row", () => {
      const shown = drawnRow(2, coded(MAILED));
      expect([
        sentLines(shown.container),
        shown.container.querySelector("[data-trace='tool']") === null,
      ]).toEqual([
        [
          "MessageFernThe shelf is full.",
          "MessageOne-off ticketsStart a worker.",
        ],
        false,
      ]);
    });

    test("while the program runs its mail already reads as messages that are running", () => {
      const shown = render(
        given(
          <Writing
            open={{
              kind: "tool",
              item: "item-4",
              tool: "mcp__codemode__run",
              called: program(MAILED, { kind: "running" }),
              input: { kind: "said", input: { code: CODE } },
              output: "",
            }}
            nameOf={nameOf}
          />,
          fakeScroll(),
          NOTHING,
        ),
      );
      expect(sentLines(shown.container)).toEqual([
        "MessageFernThe shelf is full.running",
        "MessageOne-off ticketsStart a worker.running",
      ]);
    });

    test("a program whose code sent no mail it wrote out is left the program's own row", () => {
      const shown = drawnRow(2, coded([]));
      expect([
        sentLines(shown.container),
        shown.container.querySelector("[data-trace='tool']") === null,
      ]).toEqual([[], false]);
    });
  });
});

describe("an ask a Tendy raised, in the conversation", () => {
  const ASK_CALL = `${messages.id}.ask`;
  const asking = {
    key: "go-on",
    holdsUp: "the release",
    answerWithinMinutes: 60,
    context: "The person asked me to check first.",
    questions: [
      { question: "Go on?", options: [{ label: "Yes" }, { label: "No" }] },
      { question: "Which branch?", options: [] },
    ],
    wait: { kind: "blocks" },
  };
  const raised: TranscriptRow = {
    kind: "tool",
    tool: ASK_CALL,
    called: { kind: "tend" },
    input: { kind: "said", input: asking },
    output: "Asked.",
    outcome: { kind: "done" },
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  };
  const lineOf = (shown: ReturnType<typeof render>) => [
    shown.container.querySelector("[data-turn='asked']")?.textContent ?? null,
    shown.container.querySelector("[data-trace='tool']"),
    shown.container.textContent!.includes("{"),
  ];

  test("the ask call is the messages tool's own ask action", () => {
    expect("ask" in messages.tools).toBe(true);
  });

  test("reads as one line saying the Tendy asked and what, with no raw input, while it runs and once it is done", () => {
    const ended = drawnRow(2, raised);
    const done = lineOf(ended);
    cleanup();
    const running = lineOf(
      render(
        given(
          <Writing
            open={{
              kind: "tool",
              item: "item-1",
              tool: ASK_CALL,
              called: { kind: "tend" },
              input: { kind: "said", input: asking },
              output: "",
            }}
            nameOf={nameOf}
          />,
          fakeScroll(),
          NOTHING,
        ),
      ),
    );
    expect([done, running]).toEqual([
      ["Asked you: Go on?", null, false],
      ["Asked you: Go on?", null, false],
    ]);
  });

  test("a program's own question tool reads as the same one line, with no raw input and no command running", () => {
    const own = {
      questions: [
        {
          question: "Go on?",
          header: "Next",
          options: [{ label: "Yes" }, { label: "No" }],
          multiSelect: false,
        },
      ],
    };
    const ended = drawnRow(3, {
      ...raised,
      tool: "asked",
      input: { kind: "said", input: own },
      output: "",
    });
    const done = [
      ...lineOf(ended),
      ended.container.textContent!.includes("running"),
    ];
    cleanup();
    const shown = render(
      given(
        <Writing
          open={{
            kind: "tool",
            item: "item-2",
            tool: "asked",
            called: { kind: "asked" },
            input: { kind: "said", input: own },
            output: "",
          }}
          nameOf={nameOf}
        />,
        fakeScroll(),
        NOTHING,
      ),
    );
    const running = [
      ...lineOf(shown),
      shown.container.textContent!.includes("running"),
    ];
    expect([done, running]).toEqual([
      ["Asked you: Go on?", null, false, false],
      ["Asked you: Go on?", null, false, false],
    ]);
  });
});

describe("a long message the person sent as a file", () => {
  const sentAs = (message: string): TranscriptRow => {
    const folded = longMessageFile(message, "0f3a");
    return {
      kind: "person",
      words: folded.words,
      id: null,
      files: [
        {
          name: folded.name,
          mimeType: folded.mimeType,
          sizeBytes: folded.bytes.byteLength,
        },
      ],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
  };

  test("says in words that it was long and sent as a file, with its first line whole, and shows no file's name", () => {
    const shown = drawnRow(
      5,
      sentAs(
        `Rounding plan for the invoices\n${"Each line rounds half to even. ".repeat(700)}`,
      ),
    );
    const said = shown.container.textContent!;
    expect([said, said.includes("message-0f3a.txt")]).toEqual([
      "Your message was long, so it was sent as a file. It begins:\nRounding plan for the invoices",
      false,
    ]);
  });

  test("a first line longer than the row holds is not cut: the row says only that it was sent as a file", () => {
    const shown = drawnRow(
      6,
      sentAs("Each line rounds half to even. ".repeat(700)),
    );
    expect(shown.container.textContent).toBe(
      "Your message was long, so it was sent as a file.",
    );
  });
});

describe("a file a Tendy gave, in the conversation", () => {
  const RECEIPT = { id: "0a13cbcf", name: "sheet.csv", bytes: 2048 };
  const answered = JSON.stringify([
    { type: "text", text: JSON.stringify({ kind: "done", done: RECEIPT }) },
  ]);
  const gave = (outcome: ToolOutcome, output: string): TranscriptRow => ({
    kind: "tool",
    tool: GIVE_CALL,
    called: { kind: "tend" },
    input: { kind: "said", input: { path: "/work/sheet.csv" } },
    output,
    outcome,
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  test("the give call is the files tool's own give action", () => {
    expect([`${files.id}.give`, "give" in files.tools]).toEqual([
      GIVE_CALL,
      true,
    ]);
  });

  test("a give that is done and holds a receipt draws the file's card, not a tool row", () => {
    const shown = drawnRow(2, gave({ kind: "done" }, answered));
    expect([
      shown.container
        .querySelector("[data-download]")
        ?.getAttribute("data-download"),
      shown.container.querySelector("[data-trace='tool']"),
    ]).toEqual(["unknown", null]);
  });

  test("a refused or stopped give, or one whose output holds no receipt, stays a tool row", () => {
    const refused = drawnRow(
      2,
      gave(
        { kind: "failed", why: "No file at /work/sheet.csv" },
        "No file at /work/sheet.csv",
      ),
    );
    const bare = drawnRow(3, gave({ kind: "done" }, "given"));
    const stopped = drawnRow(4, gave({ kind: "stopped" }, answered));
    expect(
      [refused, bare, stopped].map((one) => [
        one.container.querySelector("[data-download]"),
        one.container.querySelector("[data-trace='tool']") === null,
      ]),
    ).toEqual([
      [null, false],
      [null, false],
      [null, false],
    ]);
  });
});

describe("a cut row", () => {
  const WHOLE_OUTPUT = `${"a".repeat(60)}é${"b".repeat(40)}`;

  const cutTool = (
    rest:
      | { readonly kind: "kept"; readonly bytes: number }
      | { readonly kind: "lost"; readonly why: string },
  ): TranscriptRow => ({
    kind: "tool",
    tool: "Read",
    called: {
      kind: "program",
      does: "read",
      title: "Read",
      gist: "",
      served: null,
    },
    input: { kind: "unsaid" },
    output: "a".repeat(20),
    outcome: { kind: "done" },
    cut: { kind: "cut", bytes: 82, lines: 3, rest },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  test("says how much more there is and reads the rest in segments to the last byte, a character on a segment's edge kept whole", async () => {
    const reads = segmented(new Map([["7.output", WHOLE_OUTPUT]]), 61);
    const shown = drawnRow(
      7,
      cutTool({ kind: "kept", bytes: encoder.encode(WHOLE_OUTPUT).length }),
      reads.wholes,
    );
    fireEvent.click(
      shown.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    const rest = shown.getByRole("button", {
      name: "+3 lines — show the rest",
    });
    fireEvent.click(rest);
    expect(rest.textContent).toBe("Reading…");
    await waitFor(() =>
      expect(shown.container.querySelector("[data-cut]")).toBeNull(),
    );
    expect([
      shown.container.textContent!.includes(WHOLE_OUTPUT),
      reads.asked.map((one) => one.from),
    ]).toEqual([true, [0, 60]]);
  });

  test("a rest past what a row may hold opens the full content instead", () => {
    const shown = drawnRow(
      7,
      cutTool({ kind: "kept", bytes: DETAIL_BYTES + 1 }),
    );
    fireEvent.click(
      shown.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    opened.length = 0;
    fireEvent.click(
      shown.getByRole("button", { name: "+3 lines — show the rest" }),
    );
    expect(shown.container.querySelector("[data-cut]")!.textContent).toBe(
      "8 MB is too much for this row — open the full content",
    );
    fireEvent.click(
      shown.getByRole("button", { name: "open the full content" }),
    );
    expect(opened).toEqual([
      { row: 7, part: "output", bytes: DETAIL_BYTES + 1 },
    ]);
  });

  test("a rest that was not kept says why and offers nothing to read", () => {
    const shown = drawnRow(
      7,
      cutTool({
        kind: "lost",
        why: "it was 17 MiB and more, past the 16 MiB Tend keeps of one text, so the rest was not kept",
      }),
    );
    fireEvent.click(
      shown.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    expect([
      shown.container.querySelector("[data-cut]")!.textContent,
      shown.queryByRole("button", { name: /show the rest/ }),
    ]).toEqual([
      "+3 lines not shown: it was 17 MiB and more, past the 16 MiB Tend keeps of one text, so the rest was not kept",
      null,
    ]);
  });

  test("a read the daemon refuses says why beside the press", async () => {
    const shown = drawnRow(7, cutTool({ kind: "kept", bytes: 101 }));
    fireEvent.click(
      shown.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    fireEvent.click(
      shown.getByRole("button", { name: "+3 lines — show the rest" }),
    );
    expect(
      (await shown.findByText("row 7 has no output that was cut")).className,
    ).toContain("text-red");
  });
});

describe("the full content", () => {
  test("pages through a text a segment at a time, back a segment, back to the first, and closes", async () => {
    const text = `${"x".repeat(10)}ü${"y".repeat(10)}`;
    const reads = segmented(new Map([["5.output", text]]), 11);
    const closed: string[] = [];
    const shown = render(
      <WholesContext.Provider value={reads.wholes}>
        <ConversationDetail
          detailed={{
            row: 5,
            part: "output",
            bytes: encoder.encode(text).length,
          }}
          onClose={() => closed.push("closed")}
        />
      </WholesContext.Provider>,
    );
    const textNow = () =>
      shown.baseElement.querySelector("[data-detail-text]")?.textContent;
    const span = () =>
      shown.baseElement.querySelector("[data-detail-span]")!.textContent;
    await waitFor(() => expect(textNow()).toBe("x".repeat(10)));
    expect([
      span(),
      (
        shown.getByRole("button", {
          name: "Previous segment",
        }) as HTMLButtonElement
      ).disabled,
    ]).toEqual(["0–10 of 22 bytes", true]);
    fireEvent.click(shown.getByRole("button", { name: "Next segment" }));
    await waitFor(() => expect(textNow()).toBe(`ü${"y".repeat(9)}`));
    fireEvent.click(shown.getByRole("button", { name: "Next segment" }));
    await waitFor(() => expect(textNow()).toBe("y"));
    expect([
      span(),
      (shown.getByRole("button", { name: "Next segment" }) as HTMLButtonElement)
        .disabled,
    ]).toEqual(["21–22 of 22 bytes", true]);
    fireEvent.click(shown.getByRole("button", { name: "Previous segment" }));
    await waitFor(() => expect(span()).toBe("10–21 of 22 bytes"));
    fireEvent.click(shown.getByRole("button", { name: "First segment" }));
    await waitFor(() => expect(span()).toBe("0–10 of 22 bytes"));
    fireEvent.keyDown(
      shown.getByRole("dialog", { name: "Full conversation content" }),
      { key: "Escape" },
    );
    fireEvent.click(shown.getByRole("button", { name: "Close" }));
    expect(closed).toEqual(["closed", "closed"]);
  });

  test("a refused read says why", async () => {
    const shown = render(
      <WholesContext.Provider value={NOTHING}>
        <ConversationDetail
          detailed={{ row: 5, part: "words", bytes: 100 }}
          onClose={() => {}}
        />
      </WholesContext.Provider>,
    );
    expect((await shown.findByRole("alert")).textContent).toBe(
      "row 5 has no words that was cut",
    );
  });
});

describe("a long conversation's window", () => {
  test("shows the last 200 rows, and starts no earlier than the last compaction", () => {
    const long = drawnLog(rowsOf(0, 450));
    expect([
      numbersIn(long.shown.container)[0],
      pressWords(long.shown.container),
    ]).toEqual([250, []]);
    cleanup();
    const compacted = drawnLog(
      rowsOf(
        0,
        150,
        new Map([[100, { kind: "compacted", summary: { kind: "unsaid" } }]]),
      ),
    );
    expect([
      numbersIn(compacted.shown.container)[0],
      pressWords(compacted.shown.container),
    ]).toEqual([100, []]);
  });

  test("a start over is a boundary as a compaction is", () => {
    const restarted = drawnLog(
      rowsOf(
        0,
        120,
        new Map([
          [30, { kind: "startedOver" }],
          [80, { kind: "startedOver" }],
        ]),
      ),
    );
    expect(numbersIn(restarted.shown.container)[0]).toBe(80);
  });

  test.each([
    { kind: "continuous", history: QUIET },
    { kind: "gapped", history: { ...QUIET, gaps: [398] } },
  ])(
    "streaming below the window does not revisit $kind history",
    ({ history }) => {
      const scroll = fakeScroll();
      let reads = 0;
      const middle = {
        ...agent(400),
        get n() {
          reads++;
          return 400;
        },
      };
      const rows = [
        ...rowsOf(0, history.gaps.length ? 399 : 400),
        middle,
        ...rowsOf(401, 800),
      ];
      const host = (words: string, pressed = fresh()) =>
        given(
          view(rows, paging(history, pressed), [
            { kind: "message", item: "reply", words },
          ]),
          scroll,
          NOTHING,
        );
      const shown = render(host("draft"));
      scroll.close = false;
      fireEvent.scroll(shown.getByRole("log"));
      act(() => reachEarlier(scroll));
      act(() => reachEarlier(scroll));
      expect(shown.getByText("row 400")).toBeDefined();
      reads = 0;
      const latest = fresh();
      shown.rerender(host("new words", latest));
      expect(shown.getByText("new words")).toBeDefined();
      expect(reads).toBe(0);
      if (history.gaps.length > 0) {
        press(shown.container, "Load messages in this gap");
        expect(latest.gaps).toEqual([398]);
      }
    },
  );

  test("scrolling up reveals one window at a time before asking for more history", () => {
    const long = drawnLog(rowsOf(50, 700), { ...QUIET, earlier: true });
    const first = () => numbersIn(long.shown.container)[0];
    const earlier = () => act(() => reachEarlier(long.scroll));
    long.scroll.close = false;
    fireEvent.scroll(long.shown.getByRole("log"));
    earlier();
    expect(first()).toBe(300);
    earlier();
    expect([
      first(),
      numbersIn(long.shown.container).length,
      pressWords(long.shown.container),
    ]).toEqual([100, 400, ["Show newer loaded messages", "Jump to latest"]]);
    earlier();
    expect([first(), long.pressed.earlier]).toEqual([50, []]);
    earlier();
    expect(long.pressed.earlier).toEqual([1]);
    press(long.shown.container, "Show newer loaded messages");
    expect(first()).toBe(250);
    earlier();
    const bottoms = long.scroll.bottoms.count;
    press(long.shown.container, "Jump to latest");
    expect([first(), long.scroll.bottoms.count > bottoms]).toEqual([500, true]);
  });

  test("scrolling to the top before its observer attaches reads one page and leaves the next edge out of view", () => {
    const scroll = fakeScroll();
    reachEarlier(scroll);
    const log = drawnLog(rowsOf(100, 150), { ...QUIET, earlier: true }, scroll);
    expect(log.pressed.earlier).toEqual([1]);
    log.rerender(rowsOf(50, 150));
    expect(log.pressed.earlier).toEqual([1]);
  });

  test("the top edge reads once per page, shows progress and stops at the beginning", () => {
    const long = drawnLog(rowsOf(100, 150), { ...QUIET, earlier: true });
    expect([pressWords(long.shown.container), long.pressed.earlier]).toEqual([
      [],
      [],
    ]);
    act(() => {
      reachEarlier(long.scroll);
      reachEarlier(long.scroll);
    });
    long.rerender(rowsOf(100, 150), { ...QUIET, earlier: true, loading: true });
    expect(long.shown.getByText("Loading earlier…").getAttribute("role")).toBe(
      "status",
    );
    act(() => reachEarlier(long.scroll));
    long.rerender(rowsOf(100, 150));
    act(() => reachEarlier(long.scroll));
    expect(long.pressed.earlier).toEqual([1]);
    long.rerender(rowsOf(50, 150));
    act(() => reachEarlier(long.scroll));
    expect(long.pressed.earlier).toEqual([1, 1]);
    long.rerender(rowsOf(0, 150), QUIET);
    act(() => reachEarlier(long.scroll));
    expect([
      numbersIn(long.shown.container)[0],
      long.shown.container.querySelector("[data-earlier]"),
      long.pressed.earlier,
    ]).toEqual([0, null, [1, 1]]);
  });

  test("a full window shows an arriving page without another scroll or observer callback", () => {
    const long = drawnLog(rowsOf(50, 250), { ...QUIET, earlier: true });
    long.scroll.close = false;
    long.scroll.at = { row: 51, offset: -3 };
    fireEvent.scroll(long.shown.getByRole("log"));
    act(() => reachEarlier(long.scroll));
    long.rerender(rowsOf(0, 250), QUIET);
    expect([
      long.pressed.earlier,
      numbersIn(long.shown.container)[0],
      long.scroll.held.at(-1),
    ]).toEqual([[1], 0, long.scroll.at]);
  });

  test("asks for the messages in a gap after the row it follows", () => {
    const long = drawnLog([...rowsOf(0, 10), ...rowsOf(40, 50)], {
      ...QUIET,
      gaps: [9],
    });
    const after = long.shown.container.querySelector(
      "[data-entry-key='9']",
    )!.parentElement!;
    expect(after.querySelector("[data-divider-press]")!.textContent).toBe(
      "Load messages in this gap",
    );
    press(long.shown.container, "Load messages in this gap");
    expect(long.pressed.gaps).toEqual([9]);
  });

  test("a note about reading earlier messages is said above the rows", () => {
    const long = drawnLog(rowsOf(100, 150), {
      ...QUIET,
      earlier: true,
      note: "Earlier messages could not be read: the link to devbox is down",
    });
    expect(
      long.shown.container.querySelector("[data-history-note]")!.textContent,
    ).toBe("Earlier messages could not be read: the link to devbox is down");
    act(() => reachEarlier(long.scroll));
    expect(long.pressed.earlier).toEqual([]);
    press(long.shown.container, "Try again");
    expect(long.pressed.earlier).toEqual([1]);
  });
});

describe("your place in a long conversation", () => {
  test("prefetching earlier rows in a short compacted chat keeps following the reply", () => {
    const scroll = fakeScroll();
    const rows = rowsOf(
      0,
      3,
      new Map([[1, { kind: "compacted", summary: { kind: "unsaid" } }]]),
    );
    const host = (words: string) =>
      given(
        view(rows, paging(QUIET, fresh()), [
          { kind: "message", item: "answer", words },
        ]),
        scroll,
        NOTHING,
      );
    const shown = render(host("first words"));
    expect(shown.queryByText("row 0")).toBeNull();
    // Both the earlier marker and the newest words fit without scrolling.
    act(() => reachEarlier(scroll));
    expect(shown.getByText("row 0")).toBeDefined();
    const before = scroll.bottoms.count;
    scroll.foot = 160;
    shown.rerender(host("an answer that has grown past the viewport"));
    expect(scroll.bottoms.count).toBeGreaterThan(before);
  });

  test("a delayed scroll event from following the end does not detach after the reply grows", () => {
    const scroll = fakeScroll();
    scroll.top = scroll.foot = 400;
    const chat = drawnLog(rowsOf(0, 10), QUIET, scroll);
    const log = chat.shown.getByRole("log");
    const before = scroll.bottoms.count;
    // The browser delivers the scroll from bottom() before the resize observer.
    scroll.foot += 160;
    fireEvent.scroll(log);
    act(() =>
      scroll.resizeWhere((element) => element.hasAttribute("data-column")),
    );
    expect(scroll.bottoms.count).toBeGreaterThan(before);
    const after = scroll.bottoms.count;
    chat.rerender(rowsOf(0, 11));
    expect(scroll.bottoms.count).toBeGreaterThan(after);
  });

  test("a resizing reply does not swallow an upward scroll before its event arrives", () => {
    const scroll = fakeScroll();
    scroll.top = scroll.foot = 400;
    const chat = drawnLog(rowsOf(0, 10), QUIET, scroll);
    const before = scroll.bottoms.count;
    scroll.top -= 12;
    scroll.foot += 160;
    act(() =>
      scroll.resizeWhere((element) => element.hasAttribute("data-column")),
    );
    fireEvent.scroll(chat.shown.getByRole("log"));
    chat.rerender(rowsOf(0, 11));
    expect(scroll.bottoms.count).toBe(before);
  });

  test("is kept on the row you were reading when rows come in above it", () => {
    const scroll = fakeScroll();
    const long = drawnLog(
      rowsOf(100, 150),
      { ...QUIET, earlier: true },
      scroll,
    );
    scroll.close = false;
    scroll.at = { row: 104, offset: -12 };
    fireEvent.scroll(long.shown.getByRole("log"));
    const bottoms = scroll.bottoms.count;
    long.rerender(rowsOf(50, 150));
    expect([scroll.held[scroll.held.length - 1], scroll.bottoms.count]).toEqual(
      [{ row: 104, offset: -12 }, bottoms],
    );
  });

  test("follows the newest row again once you are back at the bottom", () => {
    const scroll = fakeScroll();
    const long = drawnLog(rowsOf(0, 20), QUIET, scroll);
    scroll.close = false;
    fireEvent.scroll(long.shown.getByRole("log"));
    scroll.close = true;
    fireEvent.scroll(long.shown.getByRole("log"));
    const bottoms = scroll.bottoms.count;
    long.rerender(rowsOf(0, 21));
    expect(scroll.bottoms.count).toBeGreaterThan(bottoms);
  });

  test("the rows on screen are told to the history, so it keeps them", () => {
    const scroll = fakeScroll();
    scroll.shown = [12, 13];
    const long = drawnLog(rowsOf(0, 20), QUIET, scroll);
    fireEvent.scroll(long.shown.getByRole("log"));
    expect(long.pressed.pins[long.pressed.pins.length - 1]).toEqual([12, 13]);
  });
});
