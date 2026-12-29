import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";

import {
  linesChanged,
  TendyId,
  type Called,
  type FileEdit,
  type Json,
  type Row,
  type ToolOutcome,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { WordsContext, type Words } from "./markdown";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { NO_TENDY_REFS } from "./tendy-refs";
import { Entry, Writing, type ProgramOf, type NameOf } from "./rows";
import type { Transcript } from "../conversation/transcript";
import { NO_BACK, TranscriptView, type Mine } from "./transcript";
import { voicesOf } from "../../test-support/voices";
import { fakeScroll, type FakeScroll } from "../../test-support/scroll";
import { ScrollContext } from "./scroll";
import { VisibilityContext } from "./visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { WholesContext, type Wholes } from "./wholes";
import { DetailContext } from "./detail-context";
import type { Detailed } from "./detail";
import type { Paging } from "./transcript";
import { NO_ABOVE } from "../conversation/above";
import { NOWHERE } from "../shell/tabs";
import { RESTING } from "./work-stretch";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const nameOf: NameOf = (hand) => (hand.tendy === FERN ? "Fern" : hand.tendy);
const NO_PROGRAMS: ProgramOf = () => null;

const opened: string[] = [];

const WORDS: Words = {
  open: (href) => void opened.push(href),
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

const details: Detailed[] = [];

const SEEN = fakeVisibility();

const held = (node: ReactNode, scroll: FakeScroll, wholes: Wholes) => (
  <TimersContext.Provider value={manualClock(0)}>
    <WordsContext.Provider value={WORDS}>
      <ScrollContext.Provider value={scroll}>
        <VisibilityContext.Provider value={SEEN}>
          <WholesContext.Provider value={wholes}>
            <DetailContext.Provider
              value={(detailed) => void details.push(detailed)}
            >
              {node}
            </DetailContext.Provider>
          </WholesContext.Provider>
        </VisibilityContext.Provider>
      </ScrollContext.Provider>
    </WordsContext.Provider>
  </TimersContext.Provider>
);

const wrapped = (
  node: ReactNode,
  scroll: FakeScroll = fakeScroll(),
  wholes: Wholes = NOTHING_KEPT,
) => render(held(node, scroll, wholes));

const VIEWER = { timeZone: "UTC", locale: "en-US" };

const NOW = Date.parse("2026-11-11T12:00:00.000Z");

const page = (rows: readonly TranscriptRow[]): Transcript => ({
  kind: "read",
  rows: rows.map((row, n): Row => ({
    n,
    at: `2026-11-11T11:${String(30 + n).padStart(2, "0")}:00.000Z`,
    row,
  })),
});

const drawn = (transcript: Transcript, mine: readonly Mine[]) =>
  wrapped(
    <TranscriptView
      working={RESTING}
      kept={NOWHERE}
      above={NO_ABOVE}
      label="Transcript with Moss"
      transcript={transcript}
      open={[]}
      interrupted={false}
      mine={mine}
      nameOf={nameOf}
      programOf={NO_PROGRAMS}
      now={NOW}
      viewer={VIEWER}
      paging={PAGING}
      back={NO_BACK}
    />,
  );

describe("a system note", () => {
  test("prints as Tend's own muted line, whole — never as the program's words", () => {
    const sentence =
      "Stopped. The turn running when you stopped it ended there, and what was said to it waits for you to resume it.";
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{ kind: "note", words: sentence, detail: null }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const note = view.container.querySelector(
      "[data-note='system']",
    ) as HTMLElement;
    expect(note.textContent).toBe(sentence);
    expect(note.classList.contains("text-muted")).toBe(true);
    expect(note.classList.contains("text-red")).toBe(false);
    expect(view.container.querySelector("[data-turn='agent']")).toBeNull();
  });
});

describe("the person's own words", () => {
  test("link a pasted address and draw the rest as Markdown, as the agent's words are", () => {
    opened.length = 0;
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "person",
          words:
            "look at https://linear.app/example-org/issue/EX-5077 — **bold**",
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(
      fireEvent.click(
        view.getByRole("link", {
          name: "https://linear.app/example-org/issue/EX-5077",
        }),
      ),
    ).toBe(false);
    expect(opened).toEqual(["https://linear.app/example-org/issue/EX-5077"]);
    expect([
      view.container.querySelector("strong")?.textContent,
      view.container.textContent?.includes("**"),
    ]).toEqual(["bold", false]);
  });

  test("sit in a right-aligned turn-coloured bubble that cannot grow its column", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "person",
          words: "put jam on the shelf ".repeat(40),
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const bubble = view.container.querySelector("div.rounded-pane")!;
    expect(bubble.className).toContain("bg-turn");
    expect(bubble.className).toContain("max-w-full");
    expect(bubble.className).toContain("[overflow-wrap:anywhere]");
    expect(bubble.parentElement!.className).toContain("max-w-[88%]");
    expect(bubble.parentElement!.parentElement!.className).toContain(
      "justify-end",
    );
  });

  test("an option they picked on an ask is drawn under its question as their pick, and offers no going back to it", () => {
    const how = {
      kind: "answered" as const,
      from: "here" as const,
      ask: "ask-five" as never,
      context: "starting the project gardens",
      question: "Start these five project gardens, with these words?",
      options: [
        { label: "Yes, start all five", consequence: "the five gardens start" },
      ],
      picked: ["Yes, start all five"],
      words: "",
      page: { kind: "none" as const },
    };
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "person",
          words: "Yes, start all five",
          id: null,
          files: [],
          pointed: [],
          how,
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={() => {}}
        took={null}
      />,
    );
    expect([
      view.container.textContent,
      view.container
        .querySelector('[data-turn="answered"] svg')
        ?.getAttribute("data-glyph"),
    ]).toEqual([
      "You answeredStart these five project gardens, with these words?Yes, start all five",
      "comment",
    ]);
    expect(view.queryByRole("button", { name: "Edit message" })).toBeNull();
  });

  test("an answer to a three-question ask is one card with each question, its pick and the words under it, and the letter Tend sent with it draws no row of its own", () => {
    const how = (question: string, label: string, words: string) => ({
      kind: "answered" as const,
      from: "here" as const,
      ask: "ask-three" as never,
      context: "laying the shelf",
      question,
      options: [{ label, consequence: "" }],
      picked: [label],
      words,
      page: { kind: "none" as const },
    });
    const answer: TranscriptRow = {
      kind: "answer",
      picks: [
        { line: "Oak", how: how("Which wood?", "Oak", "the pale one") },
        { line: "Two", how: how("How many shelves?", "Two", "") },
        { line: "Moss", how: how("Who fits it?", "Moss", "after lunch") },
      ],
    };
    const letter: TranscriptRow = {
      kind: "mail",
      from: { kind: "tend" },
      words: "[tend answer] ask-three",
      about: { kind: "answer" },
    };
    const view = drawn(page([answer, letter]), []);
    const cards = view.container.querySelectorAll("[data-answer]");
    expect([
      cards.length,
      [...cards[0]!.querySelectorAll("li")].map((one) => one.textContent),
      view.container.textContent?.includes("[tend answer]"),
    ]).toEqual([
      1,
      [
        "Which wood?Oakthe pale one",
        "How many shelves?Two",
        "Who fits it?Mossafter lunch",
      ],
      false,
    ]);
  });

  test("a pick drawn right under its question says only the pick, and a pick far from it keeps the question", () => {
    const question = "Start these five project gardens, with these words?";
    const how = {
      kind: "answered" as const,
      from: "here" as const,
      ask: "ask-five" as never,
      context: "starting the project gardens",
      question,
      options: [
        { label: "Yes, start all five", consequence: "the five gardens start" },
      ],
      picked: ["Yes, start all five"],
      words: "",
      page: { kind: "none" as const },
    };
    const pick: TranscriptRow = {
      kind: "person",
      words: "Yes, start all five",
      id: null,
      files: [],
      pointed: [],
      how,
    };
    const asked: TranscriptRow = {
      kind: "tool",
      tool: "messages.ask",
      called: { kind: "tend" },
      input: { kind: "said", input: { questions: [{ question }] } },
      output: "",
      outcome: { kind: "done" },
      cut: WHOLE,
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    };
    const times = (text: string): number => text.split(question).length - 1;
    const under = drawn(page([asked, pick]), []);
    expect(times(under.container.textContent ?? "")).toBe(1);
    expect(under.container.textContent).toContain(
      "You answeredYes, start all five",
    );
    cleanup();
    const far = drawn(
      page([
        asked,
        {
          kind: "agent",
          words: "Starting them now.",
          ended: { kind: "whole" },
        },
        pick,
      ]),
      [],
    );
    expect(times(far.container.textContent ?? "")).toBe(2);
  });

  test("mail the person sent is their own bubble, not a letter", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "mail",
          from: { kind: "person" },
          words: "typed into the board",
          about: { kind: "nothing" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.container.querySelector("div.rounded-pane")!.textContent).toBe(
      "typed into the board",
    );
    expect(view.container.querySelector("[data-turn='said']")).toBeNull();
  });
});

describe("an agent's answer", () => {
  const summary =
    'Background command "Wait 130s without changes" completed (exit 0)';
  const task = (status: string, description: string) =>
    [
      "<task-notification>",
      "<task-id>task-123</task-id>",
      `<status>${status}</status>`,
      `<summary>${description}</summary>`,
      "</task-notification>",
    ].join("\n");
  const notification = task("completed", summary);

  test("shows a background command's summary between paragraphs without its task markup", () => {
    const view = drawn(
      page([
        {
          kind: "agent",
          words: `Waiting on **step 1**.\n\n${notification}\nBack to \`work\`.`,
          ended: { kind: "whole" },
        },
      ]),
      [],
    );
    const turn = view.container.querySelector("[data-turn='agent']")!;
    expect(turn.querySelector("strong")?.textContent).toBe("step 1");
    expect(turn.querySelector("code")?.textContent).toBe("work");
    expect([...turn.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "Waiting on step 1.",
      summary,
      "Back to work.",
    ]);
    expect(view.getByText(summary).closest("p")?.className).toContain(
      "text-muted",
    );
  });

  test("keeps notification fields out of a streaming reply and shows a failure once complete", () => {
    const failed = task("failed", 'Background command "Build" failed (exit 1)');
    const writing = (words: string) => (
      <Writing open={{ kind: "message", item: "m", words }} nameOf={nameOf} />
    );
    const view = wrapped(writing(`${notification}\n<task-noti`));
    expect(view.container.textContent).toBe(summary);
    const update = (next: string) =>
      view.rerender(
        held(writing(`${notification}\n${next}`), fakeScroll(), NOTHING_KEPT),
      );
    update(failed.slice(0, -10));
    expect(view.container.textContent).toBe(summary);
    update(failed);
    expect(
      [...view.container.querySelectorAll("p")].map((p) => p.textContent),
    ).toEqual([summary, 'Background command "Build" failed (exit 1)']);
    expect(view.getByRole("img", { name: "failed" }).className).toContain(
      "text-red",
    );
  });

  test("leaves task markup in pasted text, code and incomplete saved examples alone", () => {
    const incomplete = notification.split("\n</task-notification>")[0]!;
    const view = drawn(
      page([
        {
          kind: "person",
          words: notification,
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
        {
          kind: "agent",
          words: `\`\`\`xml\n${notification}\n\`\`\`\n\n${incomplete}`,
          ended: { kind: "whole" },
        },
      ]),
      [],
    );
    expect(view.container.querySelector(".bg-turn")?.textContent).toContain(
      notification,
    );
    expect(view.container.querySelector("pre code")?.textContent).toBe(
      notification,
    );
    expect(
      view.container.querySelector("[data-turn='agent'] p")?.textContent,
    ).toBe(incomplete.replaceAll("\n", " "));
  });

  test("formats a single-line stopped task and keeps an inline code example literal", () => {
    const description = 'Background command "Build" stopped';
    const stopped = task("stopped", description).replaceAll("\n", "");
    const view = drawn(
      page([
        {
          kind: "agent",
          words: `\`${stopped}\`\n\n${stopped}`,
          ended: { kind: "whole" },
        },
      ]),
      [],
    );
    expect(view.container.querySelector("code")?.textContent).toBe(stopped);
    expect(
      view.getByRole("img", { name: "stopped" }).closest("p")?.textContent,
    ).toBe(description);
  });

  test("is markdown on the page's own side, with no bubble", () => {
    const view = drawn(
      page([
        {
          kind: "agent",
          words:
            "## Shelf\n\n- jam\n- bread\n\n```sh\nshelf ls\n```\n\nSee https://example.com/shelf",
          ended: { kind: "whole" },
        },
      ]),
      [],
    );
    const turn = view.container.querySelector("[data-turn='agent']")!;
    expect(turn.querySelector("h4")!.textContent).toBe("Shelf");
    expect(turn.querySelector("ul")!.textContent).toBe("jambread");
    expect(turn.querySelector("pre code")!.textContent).toBe("shelf ls");
    expect(turn.querySelector("a")!.getAttribute("href")).toBe(
      "https://example.com/shelf",
    );
    expect(turn.querySelector(".rounded-pane")).toBeNull();
  });

  test("draws every heading level at the row's one size", () => {
    const view = drawn(
      page([
        {
          kind: "agent",
          words: ["# One", "## Two", "### Three", "###### Six"].join("\n\n"),
          ended: { kind: "whole" },
        },
      ]),
      [],
    );
    const turn = view.container.querySelector("[data-turn='agent']")!;
    expect(
      [...turn.querySelectorAll("h4")].map((heading) => heading.textContent),
    ).toEqual(["One", "Two", "Three", "Six"]);
    expect(voicesOf(turn)).toEqual([
      "text-row-title",
      "text-row-title",
      "text-row-title",
      "text-row-title",
    ]);
  });
});

describe("the transcript's page", () => {
  test("stamps a turn where it opens, on the side its turn sits, in the viewer's clock", () => {
    const view = drawn(
      page([
        {
          kind: "person",
          words: "put jam on the shelf",
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        },
        {
          kind: "tool",
          tool: "shelf.put",
          called: { kind: "tend" },
          input: { kind: "unsaid" },
          output: "",
          outcome: { kind: "done" },
          cut: { kind: "whole" },
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        },
        {
          kind: "agent",
          words: "Jam is on the shelf.",
          ended: { kind: "whole" },
        },
        {
          kind: "mail",
          from: { kind: "tendy", tendy: FERN },
          words: "the shelf is full",
          about: { kind: "nothing" },
        },
        { kind: "agent", words: "Noted.", ended: { kind: "whole" } },
      ]),
      [],
    );
    const times = [...view.container.querySelectorAll("time")];
    expect(times.map((time) => time.textContent)).toEqual([
      "11:30 AM",
      "11:31 AM",
      "11:33 AM",
      "11:34 AM",
    ]);
    expect(times[0]!.className).toContain("text-right");
    expect(times[1]!.className).not.toContain("text-right");
  });

  test("sits in an 800px column, and shows the leaf while the page is read and why when it cannot be", () => {
    const reading = drawn({ kind: "reading" }, []);
    expect(
      reading.container.querySelector("[data-column]")!.className,
    ).toContain("max-w-[800px]");
    expect(reading.getByRole("status", { name: "Loading" })).toBeTruthy();
    cleanup();
    expect(
      drawn({ kind: "refused", why: "Thistle has ended" }, []).getByRole(
        "alert",
      ).textContent,
    ).toBe("The transcript could not be read: Thistle has ended");
  });

  test("keeps the newest row in view while the reader is near the bottom, and lets them read back", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const three: TranscriptRow = {
      kind: "agent",
      words: "three",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    const followed = scroll.bottoms.count;
    expect([followed > 0, scroll.held]).toEqual([true, []]);
    scroll.close = false;
    scroll.at = { row: 1, offset: -100 };
    fireEvent.scroll(log);
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two, three])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held[scroll.held.length - 1]]).toEqual(
      [followed, { row: 1, offset: -100 }],
    );
    scroll.close = true;
    fireEvent.scroll(log);
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one])}
          mine={[
            {
              kind: "words",
              key: "say-4",
              words: "four",
              carried: { kind: "sent", files: [] },
              pointed: [],
              caption: { kind: "steering" },
            },
          ]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect(scroll.bottoms.count).toBeGreaterThan(followed);
  });

  test("a message the person sends brings the page to its end though they read back and came back short of it, and the answer after it is followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const sent: Mine = {
      kind: "words",
      key: "say-3",
      words: "three",
      carried: { kind: "sent", files: [] },
      pointed: [],
      caption: { kind: "sending" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one, two])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.close = false;
    scroll.at = { row: 0, offset: -60 };
    fireEvent.scroll(log);
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    const reading = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[sent]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    const sending = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([
            one,
            two,
            {
              kind: "person",
              words: "three",
              id: null,
              files: [],
              pointed: [],
              how: { kind: "typed", from: "here" },
            },
            { kind: "agent", words: "four", ended: { kind: "whole" } },
          ])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([sending > reading, scroll.bottoms.count > sending]).toEqual([
      true,
      true,
    ]);
  });

  test("a scroll up the page has not been told of yet when an answer arrives is read where the log sits, and the answer does not pull it down", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const following = scroll.bottoms.count;
    scroll.top = -240;
    scroll.close = false;
    scroll.at = { row: 0, offset: -30 };
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      following,
      { row: 0, offset: -30 },
    ]);
  });

  test("a scroll back to the end the page has not been told of yet when an answer arrives is read where the log sits, and the answer is followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.close = false;
    scroll.at = { row: 0, offset: -30 };
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    scroll.top = 240;
    scroll.close = true;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect(scroll.bottoms.count).toBeGreaterThan(reading);
  });

  test("words the person sent from another window, waiting in the queue, leave this page where they read back", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const elsewhere: Mine = {
      kind: "words",
      key: "say-7",
      words: "from the phone",
      carried: { kind: "sent", files: [] },
      pointed: [],
      caption: { kind: "queued", onSteer: null, onTakeBack: null },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -240;
    scroll.close = false;
    scroll.at = { row: 0, offset: -30 };
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one])}
          mine={[elsewhere]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      reading,
      { row: 0, offset: -30 },
    ]);
  });

  test("a queued message that becomes held is not a new message: a reader scrolled up stays where they are", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const queued: Mine = {
      kind: "words",
      key: "say-8",
      words: "and then",
      carried: { kind: "sent", files: [] },
      pointed: [],
      caption: { kind: "queued", onSteer: null, onTakeBack: null },
    };
    const holding: Mine = {
      ...queued,
      caption: {
        kind: "held",
        holds: {
          kind: "waits",
          waitsFor: "Crocus to start as a fork of Moss's conversation",
        },
        onTakeBack: null,
      },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[queued]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -240;
    scroll.close = false;
    scroll.at = { row: 0, offset: -30 };
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one])}
          mine={[holding]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      reading,
      { row: 0, offset: -30 },
    ]);
  });

  test("a nudge up of a few pixels while an answer streams stops following, and the next words do not pull it back", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -20;
    scroll.at = { row: 0, offset: -20 };
    fireEvent.scroll(log);
    const nudged = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      nudged,
      { row: 0, offset: -20 },
    ]);
  });

  test("a log that grows at its end, as a composer that shrinks after a send makes it, is pulled back to the end by the page, not scrolled by the person, and the answer after it is followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const three: TranscriptRow = {
      kind: "agent",
      words: "three",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -60;
    scroll.foot = -60;
    scroll.at = { row: 0, offset: -20 };
    fireEvent.scroll(log);
    const grown = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    const answered = scroll.bottoms.count;
    scroll.top = -120;
    scroll.foot = -120;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two, three])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([
      answered > grown,
      scroll.bottoms.count > answered,
      scroll.held,
    ]).toEqual([true, true, []]);
  });

  test("a log pulled back to its end at a zoom other than 100 %, where the page reports a fraction of a pixel short of the end, is still followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -60.5;
    scroll.foot = -60;
    scroll.at = { row: 0, offset: -20 };
    fireEvent.scroll(log);
    const pulled = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count > pulled, scroll.held]).toEqual([true, []]);
  });

  test("a nudge up of a few pixels the page has not been told of yet when an answer arrives stops following", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const following = scroll.bottoms.count;
    scroll.top = -20;
    scroll.at = { row: 0, offset: -20 };
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      following,
      { row: 0, offset: -20 },
    ]);
  });

  test("a scroll down to the end as an answer taller than the reach lands is read against the end it reached, and the answer is followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "two",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.top = -240;
    scroll.close = false;
    scroll.at = { row: 0, offset: -30 };
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    scroll.top = 0;
    scroll.foot = 200;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect(scroll.bottoms.count).toBeGreaterThan(reading);
  });

  test("a page hidden while it followed the newest row goes back to the bottom when shown, though a scroll that came on the way back read as reading back, and follows what arrives after", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "said while away",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    act(() => SEEN.hide());
    scroll.close = false;
    fireEvent.scroll(log);
    const away = scroll.bottoms.count;
    act(() => SEEN.show());
    const shown = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([shown > away, scroll.bottoms.count > shown, scroll.held]).toEqual([
      true,
      true,
      [],
    ]);
  });

  test("a scroll taken while away that reaches the page only after it is shown is read where the page is drawn then, at the bottom, and what arrives after is followed", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "said while away",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    act(() => SEEN.hide());
    const away = scroll.bottoms.count;
    act(() => SEEN.show());
    scroll.close = scroll.bottoms.count > away;
    fireEvent.scroll(log);
    const read = scroll.bottoms.count;
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.close, scroll.bottoms.count > read, scroll.held]).toEqual([
      true,
      true,
      [],
    ]);
  });

  test("words drawn as the window is shown again are followed, also where drawing them lowered the scroll position", () => {
    const scroll = fakeScroll();
    const writing = (words: string) => (
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[{ kind: "message", item: "m", words }]}
        interrupted={false}
        transcript={page([])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />
    );
    scroll.top = 1_000;
    scroll.foot = 1_000;
    const view = wrapped(writing("one"), scroll);
    act(() => SEEN.hide());
    act(() => SEEN.show());
    const shown = scroll.bottoms.count;
    scroll.top = 954;
    scroll.foot = 1_217;
    view.rerender(held(writing("one\n\ntwo"), scroll, NOTHING_KEPT));
    expect(scroll.bottoms.count).toBeGreaterThan(shown);
  });

  test("a page or window hidden while the person read back is left where they put it when shown, and what arrives after does not move it", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const two: TranscriptRow = {
      kind: "agent",
      words: "said while away",
      ended: { kind: "whole" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    scroll.close = false;
    scroll.at = { row: 0, offset: -40 };
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    act(() => SEEN.hide());
    act(() => SEEN.show());
    view.rerender(
      held(
        <TranscriptView
          working={RESTING}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          open={[]}
          interrupted={false}
          transcript={page([one, two])}
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
        scroll,
        NOTHING_KEPT,
      ),
    );
    expect([scroll.bottoms.count, scroll.held.at(-1)]).toEqual([
      reading,
      { row: 0, offset: -40 },
    ]);
    view.unmount();
    expect(SEEN.watched()).toBe(0);
  });

  test("when the log is made shorter, as a phone's keyboard does, the newest row stays in view for a reader at the bottom, and not for one reading back", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    const before = scroll.bottoms.count;
    scroll.resizeWhere((element) => element === log);
    expect(scroll.bottoms.count).toBe(before + 1);
    scroll.close = false;
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    scroll.resizeWhere((element) => element === log);
    expect(scroll.bottoms.count).toBe(reading);
    view.unmount();
    expect(scroll.watched()).toBe(0);
  });

  test("an answer that grows taller below the reader keeps its newest line in view at the bottom, and leaves a reader reading back where they are", () => {
    const scroll = fakeScroll();
    const one: TranscriptRow = {
      kind: "person",
      words: "one",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    };
    const view = wrapped(
      <TranscriptView
        working={RESTING}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        open={[]}
        interrupted={false}
        transcript={page([one])}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
      scroll,
    );
    const log = view.getByRole("log", { name: "Transcript with Moss" });
    const grows = (): void =>
      scroll.resizeWhere((element) => log.contains(element) && element !== log);
    const before = scroll.bottoms.count;
    grows();
    const following = scroll.bottoms.count - before;
    scroll.close = false;
    fireEvent.scroll(log);
    const reading = scroll.bottoms.count;
    grows();
    expect([following, scroll.bottoms.count - reading]).toEqual([1, 0]);
  });
});

const WHOLE = { kind: "whole" } as const;

describe("a tool row", () => {
  test("of Tend's own heads with Tend, then the tool's name and done, closed, with nothing to open when it kept nothing", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool: "shelf.put",
          called: { kind: "tend" },
          input: { kind: "unsaid" },
          output: "",
          outcome: { kind: "done" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const row = view.container.querySelector("[data-trace='tool'] > div")!;
    expect(row.textContent).toBe("Tendshelf.putdone");
    expect(row.getAttribute("role")).toBeNull();
    expect(row.querySelector("svg")).not.toBeNull();
    expect(row.className).toContain("h-6");
    expect(row.querySelector(".font-mono")!.className).toContain("text-faint");
  });

  test("a closed call opens to its arguments and its result, the result read into a JSON block", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool: "shelf.put",
          called: { kind: "tend" },
          input: { kind: "said", input: { item: "jam" } },
          output: '{"kind":"done","done":{"items":["jam"]}}',
          outcome: { kind: "done" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const heading = view.container.querySelector(
      "[data-trace='tool'] [aria-expanded]",
    )!;
    expect([
      heading.textContent,
      heading.getAttribute("aria-expanded"),
      view.container.querySelector("[data-tool-body]"),
    ]).toEqual(["Tendshelf.putdone", "false", null]);
    fireEvent.click(heading);
    const body = view.container.querySelector("[data-tool-body]")!;
    expect(
      [...body.querySelectorAll("p.text-faint")].map(
        (label) => label.textContent,
      ),
    ).toEqual(["Arguments", "Result"]);
    expect(
      [...body.querySelectorAll("[data-tool-output] [aria-label='Code']")].map(
        (code) => code.textContent,
      ),
    ).toEqual([
      '{  "item": "jam"}',
      '{  "kind": "done",  "done": {    "items": [      "jam"    ]  }}',
    ]);
  });

  test("a blocked call says so in red and is open on why, once", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool: "shelf.drop",
          called: { kind: "tend" },
          input: { kind: "unsaid" },
          output: "",
          outcome: { kind: "blocked", why: "the gate refused it" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const word = view.getByText("blocked");
    expect([
      word.className.includes("text-red"),
      word.className.includes("font-mono"),
    ]).toEqual([true, true]);
    expect(view.container.querySelector("[data-why]")!.textContent).toBe(
      "the gate refused it",
    );
  });

  test("a call that ran and failed says failed in red and is open on its output in red, which already says why", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool: "Bash",
          called: {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: "false",
            served: null,
          },
          input: { kind: "said", input: { command: "false" } },
          output: "Exit code 1\n",
          outcome: { kind: "failed", why: "Exit code 1\n" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.getByText("failed").className).toContain("text-red");
    expect(
      view.container
        .querySelector("[data-trace='tool'] [aria-expanded]")!
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(view.getByText("Exit code 1").className).toContain("text-red");
    expect(view.container.querySelector("[data-why]")).toBeNull();
  });

  const shownLines = (container: HTMLElement) =>
    container.querySelector("[data-tool-output] p")!.textContent!.split("\n");
  const linesOf = (count: number) =>
    Array.from({ length: count }, (_, n) => `line ${n}`).join("\n");
  const longCall = (lines: number): TranscriptRow => ({
    kind: "tool",
    tool: "read",
    called: {
      kind: "program",
      does: "read",
      title: "read",
      gist: "",
      served: null,
    },
    input: { kind: "unsaid" },
    output: linesOf(lines),
    outcome: { kind: "done" },
    cut: WHOLE,
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  test("a capped row says how much was left out", () => {
    const row = {
      ...longCall(30),
      cut: {
        kind: "cut",
        bytes: 9000,
        lines: 412,
        rest: { kind: "lost", why: "it was not kept" },
      },
    } as TranscriptRow;
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    expect(view.container.querySelector("[data-cut]")!.textContent).toBe(
      "+412 lines not shown: it was not kept",
    );
  });

  test("a running call shows only the last 16 lines of its output until asked for all", () => {
    const view = wrapped(
      <Writing
        open={{
          kind: "tool",
          item: "item-1",
          tool: "read",
          called: {
            kind: "program",
            does: "read",
            title: "read",
            gist: "",
            served: null,
          },
          input: { kind: "unsaid" },
          output: linesOf(40),
        }}
        nameOf={nameOf}
      />,
    );
    const shown = shownLines(view.container);
    expect([shown.length, shown[0], shown[15]]).toEqual([
      16,
      "line 24",
      "line 39",
    ]);
    fireEvent.click(view.getByRole("button", { name: "Show all 40 lines" }));
    expect(shownLines(view.container)).toHaveLength(40);
  });

  test("a running call whose last line is long shows that line's end, under the button that shows all", () => {
    const view = wrapped(
      <Writing
        open={{
          kind: "tool",
          item: "item-1",
          tool: "read",
          called: {
            kind: "program",
            does: "read",
            title: "read",
            gist: "",
            served: null,
          },
          input: { kind: "unsaid" },
          output: `${linesOf(20)}\n${"a".repeat(3_000)}END`,
        }}
        nameOf={nameOf}
      />,
    );
    const output = view.container.querySelector("[data-tool-output] p")!;
    const button = view.getByRole("button", { name: "Show all 21 lines" });
    expect([
      output.textContent!.endsWith("aEND"),
      output.textContent!.includes("line 0"),
      Boolean(
        button.compareDocumentPosition(output) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ]).toEqual([true, false, true]);
  });

  test("a finished call shows the first 60 lines of its output, then the button that shows all", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={longCall(80)}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    const shown = shownLines(view.container);
    expect([shown.length, shown[0], shown[59]]).toEqual([
      60,
      "line 0",
      "line 59",
    ]);
    const button = view.getByRole("button", { name: "Show all 80 lines" });
    expect(
      Boolean(
        button.compareDocumentPosition(
          view.container.querySelector("[data-tool-output] p")!,
        ) & Node.DOCUMENT_POSITION_PRECEDING,
      ),
    ).toBe(true);
    fireEvent.click(button);
    expect(shownLines(view.container)).toHaveLength(80);
  });
});

describe("an edit row", () => {
  const edited = (
    tool: string,
    files: readonly FileEdit[],
    outcome: ToolOutcome,
  ): TranscriptRow => ({
    kind: "tool",
    tool,
    called: {
      kind: "program",
      does: "edit",
      title: tool,
      gist: "/work/a.ts",
      served: null,
    },
    input: { kind: "said", input: { file_path: "/work/a.ts" } },
    output: "",
    outcome,
    cut: WHOLE,
    edits: { files, cut: { kind: "whole" }, ...linesChanged(files) },
  });

  const EDITS: readonly (readonly [string, FileEdit])[] = [
    [
      "Edit",
      {
        kind: "unnumbered",
        path: "/work/a.ts",
        diff: "-let a = 1\n+let a = 2\n+let b = 3\n+let c = 4",
      },
    ],
    [
      "edit",
      {
        kind: "numbered",
        path: "/work/a.ts",
        diff: "@@ -1,1 +1,3 @@\n-let a = 1\n+let a = 2\n+let b = 3\n+let c = 4",
      },
    ],
    [
      "edit",
      {
        kind: "numbered",
        path: "/work/a.ts",
        diff: "Index: /work/a.ts\n===\n--- /work/a.ts\n+++ /work/a.ts\n@@ -1,1 +1,3 @@\n-let a = 1\n+let a = 2\n+let b = 3\n+let c = 4",
      },
    ],
  ];

  test("from Claude Code, pi or OpenCode, heads with the lines it added and removed and opens on its diff, with no arguments", () => {
    for (const [tool, edit] of EDITS) {
      const view = wrapped(
        <Entry
          above={null}
          n={0}
          row={edited(tool, [edit], { kind: "done" })}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          edit={null}
          took={null}
        />,
      );
      const heading = view.container.querySelector(
        "[data-trace='tool'] [aria-expanded]",
      )!;
      expect(heading.textContent).toEndWith("+3 −1");
      fireEvent.click(heading);
      const body = view.container.querySelector("[data-tool-body]")!;
      expect(body.textContent).toContain("+let c = 4");
      expect(body.textContent).toContain("-let a = 1");
      expect(
        [...body.querySelectorAll("p.text-faint")].map(
          (label) => label.textContent,
        ),
      ).not.toContain("Arguments");
      cleanup();
    }
  });

  test("cut short on its row, still heads with every line it added and removed", () => {
    const shown: FileEdit = {
      kind: "numbered",
      path: "/work/a.ts",
      diff: "@@ -1,1 +1,1 @@\n-a\n+b",
    };
    const row: TranscriptRow = {
      kind: "tool",
      tool: "Edit",
      called: {
        kind: "program",
        does: "edit",
        title: "Edit",
        gist: "/work/a.ts",
        served: null,
      },
      input: { kind: "unsaid" },
      output: "",
      outcome: { kind: "done" },
      cut: WHOLE,
      edits: {
        files: [shown],
        cut: {
          kind: "cut",
          bytes: 9_000,
          lines: 800,
          rest: { kind: "kept", bytes: 9_000 },
        },
        added: 600,
        removed: 200,
      },
    };
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!
        .textContent,
    ).toEndWith("+600 −200");
  });

  test("heads with the lines it added in green and the lines it removed in red, at the row's right edge", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={edited("Edit", [EDITS[0]![1]], { kind: "done" })}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const word = view.container.querySelector("[data-trace-word]")!;
    expect([
      word.className.includes("ml-auto"),
      view.getByText(/^\+\d+$/).className.includes("text-green"),
      view.getByText(/^−\d+$/).className.includes("text-red"),
    ]).toEqual([true, true, true]);
  });

  test("heads with a space the eye sees between the lines it added and the lines it removed", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={edited("Edit", [EDITS[0]![1]], { kind: "done" })}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const between = view.getByText(/^\+\d+$/).nextElementSibling!;
    expect([
      between.textContent,
      between.className.includes("whitespace-pre"),
    ]).toEqual([" ", true]);
  });

  test("that failed still says failed", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={edited("Edit", [EDITS[0]![1]], {
          kind: "failed",
          why: "no match",
        })}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.getByText("failed").className).toContain("text-red");
  });
});

describe("a program's own call", () => {
  const ran = (tool: string, called: Called, input: Json): TranscriptRow => ({
    kind: "tool",
    tool,
    called,
    input: { kind: "said", input },
    output: "",
    outcome: { kind: "done" },
    cut: WHOLE,
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  const headingOf = (row: TranscriptRow) => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const heading = view.container.querySelector(
      "[data-trace='tool'] [aria-expanded]",
    )!;
    const seen = {
      glyph: heading
        .querySelector("[data-glyph]:not([data-glyph^='chevron'])")!
        .getAttribute("data-glyph"),
      words: heading.textContent,
      gist: heading.querySelector("[data-tool-gist]")?.textContent ?? null,
    };
    cleanup();
    return seen;
  };

  test("a shell command from Claude Code, pi or OpenCode heads with a terminal, Shell, and its command line", () => {
    expect([
      headingOf(
        ran(
          "Bash",
          {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: "bun test apps",
            served: null,
          },
          { command: "bun test apps", description: "Run the tests" },
        ),
      ),
      headingOf(
        ran(
          "bash",
          {
            kind: "program",
            does: "shell",
            title: "bash",
            gist: "ls -la",
            served: null,
          },
          { command: "ls -la" },
        ),
      ),
      headingOf(
        ran(
          "bash",
          {
            kind: "program",
            does: "shell",
            title: "bash",
            gist: "printf hi",
            served: null,
          },
          { command: "printf hi", cwd: "." },
        ),
      ),
    ]).toEqual([
      {
        glyph: "terminal",
        words: "Shellbun test appsdone",
        gist: "bun test apps",
      },
      { glyph: "terminal", words: "Shellls -ladone", gist: "ls -la" },
      { glyph: "terminal", words: "Shellprintf hidone", gist: "printf hi" },
    ]);
  });

  test("each kind of call has its own icon and verb, and one the table does not know goes by its own name", () => {
    const kinds = [
      [
        "Read",
        {
          kind: "program",
          does: "read",
          title: "Read",
          gist: "src/a.ts",
          served: null,
        },
      ],
      [
        "Write",
        {
          kind: "program",
          does: "write",
          title: "Write",
          gist: "src/b.ts",
          served: null,
        },
      ],
      [
        "Edit",
        {
          kind: "program",
          does: "edit",
          title: "Edit",
          gist: "src/c.ts",
          served: null,
        },
      ],
      [
        "Grep",
        {
          kind: "program",
          does: "search",
          title: "Grep",
          gist: "NEEDLE",
          served: null,
        },
      ],
      [
        "WebFetch",
        {
          kind: "program",
          does: "web",
          title: "WebFetch",
          gist: "https://example.com",
          served: null,
        },
      ],
      [
        "Skill",
        {
          kind: "program",
          does: "skill",
          title: "Skill",
          gist: "tdd",
          served: null,
        },
      ],
      [
        "mcp__linear__get_issue",
        {
          kind: "program",
          does: "mcp",
          title: "linear · get_issue",
          gist: "ABC-1",
          served: { server: "linear", tool: "get_issue" },
        },
      ],
      [
        "Teapot",
        {
          kind: "program",
          does: "other",
          title: "Teapot",
          gist: "",
          served: null,
        },
      ],
    ] as const;
    expect(
      kinds.map(([tool, called]) =>
        headingOf(ran(tool, called, { any: "thing" })),
      ),
    ).toEqual([
      { glyph: "file", words: "Readsrc/a.tsdone", gist: "src/a.ts" },
      { glyph: "pencil", words: "Writesrc/b.tsdone", gist: "src/b.ts" },
      { glyph: "pencil", words: "Editsrc/c.tsdone", gist: "src/c.ts" },
      { glyph: "search", words: "SearchNEEDLEdone", gist: "NEEDLE" },
      {
        glyph: "external",
        words: "Webhttps://example.comdone",
        gist: "https://example.com",
      },
      { glyph: "package", words: "Skilltdddone", gist: "tdd" },
      {
        glyph: "wrench",
        words: "linearget_issue ABC-1done",
        gist: "get_issue ABC-1",
      },
      { glyph: "wrench", words: "Teapotdone", gist: null },
    ]);
  });

  test("an MCP call from Claude Code or pi heads with its server, then its tool and the first words it was given, and a row written before servers were named keeps its name", () => {
    expect([
      headingOf(
        ran(
          "mcp__github__get_issue",
          {
            kind: "program",
            does: "mcp",
            title: "github · get_issue",
            gist: "acme/web · 42",
            served: { server: "github", tool: "get_issue" },
          },
          { repo: "acme/web", number: "42" },
        ),
      ),
      headingOf(
        ran(
          "mcp__slack__send_message",
          {
            kind: "program",
            does: "mcp",
            title: "slack · send_message",
            gist: "C123 · hello",
            served: { server: "slack", tool: "send_message" },
          },
          { channel: "C123", text: "hello" },
        ),
      ),
      headingOf(
        ran(
          "mcp__codemode__run",
          {
            kind: "program",
            does: "mcp",
            title: "mcp__codemode__run",
            gist: "return 1",
            served: null,
          },
          { code: "return 1" },
        ),
      ),
      headingOf(
        ran(
          "mcp__tend_00112233445566ff__shelf_put",
          {
            kind: "program",
            does: "mcp",
            title: "mcp__tend_00112233445566ff__shelf_put",
            gist: "",
            served: null,
          },
          {},
        ),
      ),
    ]).toEqual([
      {
        glyph: "wrench",
        words: "githubget_issue acme/web · 42done",
        gist: "get_issue acme/web · 42",
      },
      {
        glyph: "wrench",
        words: "slacksend_message C123 · hellodone",
        gist: "send_message C123 · hello",
      },
      {
        glyph: "wrench",
        words: "mcp__codemode__runreturn 1done",
        gist: "return 1",
      },
      {
        glyph: "wrench",
        words: "mcp__tend_00112233445566ff__shelf_putdone",
        gist: null,
      },
    ]);
  });

  test("a skill read from Claude Code, pi or OpenCode heads with a package, Skill, and the skill's name", () => {
    expect([
      headingOf(
        ran(
          "Skill",
          {
            kind: "program",
            does: "skill",
            title: "Skill",
            gist: "tdd",
            served: null,
          },
          { skill: "tdd" },
        ),
      ),
      headingOf(
        ran(
          "read",
          {
            kind: "program",
            does: "skill",
            title: "read",
            gist: "diagnose",
            served: null,
          },
          { path: "/s/diagnose/SKILL.md" },
        ),
      ),
      headingOf(
        ran(
          "skill",
          {
            kind: "program",
            does: "skill",
            title: "skill",
            gist: "review",
            served: null,
          },
          { name: "review" },
        ),
      ),
    ]).toEqual([
      { glyph: "package", words: "Skilltdddone", gist: "tdd" },
      { glyph: "package", words: "Skilldiagnosedone", gist: "diagnose" },
      { glyph: "package", words: "Skillreviewdone", gist: "review" },
    ]);
  });

  test("a program leads with its first two calls and counts the rest, and one that has made no call yet is named Codemode", () => {
    const code = (
      calls: readonly { readonly tool: string; readonly times: number }[],
    ): Called => ({
      kind: "code",
      code: "",
      cut: WHOLE,
      calls,
      took: { kind: "took", ms: 3500 },
      mailed: [],
    });
    expect([
      headingOf(
        ran(
          "mcp__codemode__run",
          code([
            { tool: "garden.about", times: 1 },
            { tool: "garden.peers", times: 1 },
            { tool: "review.status", times: 1 },
            { tool: "board.draw", times: 2 },
          ]),
          {},
        ),
      ),
      headingOf(ran("mcp__codemode__run", code([]), {})),
    ]).toEqual([
      {
        glyph: "program",
        words: "garden.about, garden.peers +23.5 s",
        gist: "garden.about, garden.peers +2",
      },
      { glyph: "program", words: "Codemode3.5 s", gist: null },
    ]);
  });

  test("a long gist stays on one line, cut short, and the whole of it is in the arguments the row opens to", () => {
    const line = `bun test ${"apps/app/src/transcript ".repeat(12)}`.trim();
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={ran(
          "Bash",
          {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: line,
            served: null,
          },
          { command: line },
        )}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const gist = view.container.querySelector("[data-tool-gist]")!;
    expect([
      gist.className.split(" ").includes("truncate"),
      gist.getAttribute("title"),
    ]).toEqual([true, line]);
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    expect(
      view.container.querySelector("[data-tool-body]")!.textContent,
    ).toContain(line);
  });
});

describe("what a program's own call opens to", () => {
  const opened = (
    tool: string,
    called: Called,
    input: Json,
    output: string,
  ) => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool,
          called,
          input: { kind: "said", input },
          output,
          outcome: { kind: "done" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    const body = view.container.querySelector("[data-tool-body]")!;
    const seen = {
      labels: [...body.querySelectorAll("p.text-faint")].map(
        (label) => label.textContent,
      ),
      given: body.querySelector("[data-tool-given]")?.textContent ?? null,
      outputs: [...body.querySelectorAll("[data-tool-output]")].map(
        (output) => output.textContent,
      ),
    };
    cleanup();
    return seen;
  };

  test("a shell command shows its command line, monospaced, and its output", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "tool",
          tool: "Bash",
          called: {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: "ls src",
            served: null,
          },
          input: {
            kind: "said",
            input: { command: "ls src", description: "List" },
          },
          output: "a.ts\nb.ts",
          outcome: { kind: "done" },
          cut: WHOLE,
          edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    expect(
      view.container.querySelector("[data-tool-given]")!.className,
    ).toContain("font-mono");
    cleanup();
    expect(
      opened(
        "Bash",
        {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "ls src",
          served: null,
        },
        { command: "ls src", description: "List" },
        "a.ts\nb.ts",
      ),
    ).toEqual({
      labels: ["Command", "Output"],
      given: "ls src",
      outputs: ["a.ts\nb.ts"],
    });
  });

  test("a read shows the path over the text it read", () => {
    expect(
      opened(
        "Read",
        {
          kind: "program",
          does: "read",
          title: "Read",
          gist: "src/a.ts",
          served: null,
        },
        { file_path: "src/a.ts" },
        "export const a = 1",
      ),
    ).toEqual({
      labels: ["src/a.ts"],
      given: null,
      outputs: ["export const a = 1"],
    });
  });

  test("a write shows the path over the content it wrote", () => {
    expect(
      opened(
        "write",
        {
          kind: "program",
          does: "write",
          title: "write",
          gist: "notes.md",
          served: null,
        },
        { path: "notes.md", content: "# Jam\nstrawberry" },
        "",
      ),
    ).toEqual({
      labels: ["notes.md"],
      given: null,
      outputs: ["# Jam\nstrawberry"],
    });
  });

  test("a search shows its pattern and what matched", () => {
    expect(
      opened(
        "Grep",
        {
          kind: "program",
          does: "search",
          title: "Grep",
          gist: "NEEDLE",
          served: null,
        },
        { pattern: "NEEDLE", path: "src" },
        "src/a.ts:3: NEEDLE jam",
      ),
    ).toEqual({
      labels: ["Pattern", "Matches"],
      given: "NEEDLE",
      outputs: ["src/a.ts:3: NEEDLE jam"],
    });
  });

  test("a fetch shows the address or the query it asked, and its result", () => {
    expect([
      opened(
        "WebFetch",
        {
          kind: "program",
          does: "web",
          title: "WebFetch",
          gist: "https://example.com/jam",
          served: null,
        },
        { url: "https://example.com/jam", prompt: "Summarise" },
        "Jam is fruit",
      ),
      opened(
        "WebSearch",
        {
          kind: "program",
          does: "web",
          title: "WebSearch",
          gist: "strawberry jam",
          served: null,
        },
        { query: "strawberry jam" },
        "3 results",
      ),
    ]).toEqual([
      {
        labels: ["Address", "Result"],
        given: "https://example.com/jam",
        outputs: ["Jam is fruit"],
      },
      {
        labels: ["Query", "Result"],
        given: "strawberry jam",
        outputs: ["3 results"],
      },
    ]);
  });

  test("any other call, or one with nothing to go by, keeps its arguments and result", () => {
    expect([
      opened(
        "mcp__linear__get_issue",
        {
          kind: "program",
          does: "mcp",
          title: "linear · get_issue",
          gist: "ABC-1",
          served: { server: "linear", tool: "get_issue" },
        },
        { id: "ABC-1" },
        "open",
      ).labels,
      opened(
        "Bash",
        {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "",
          served: null,
        },
        { cmd: 1 },
        "ok",
      ).labels,
      opened(
        "write",
        {
          kind: "program",
          does: "write",
          title: "write",
          gist: "notes.md",
          served: null,
        },
        { path: "notes.md" },
        "ok",
      ).labels,
    ]).toEqual([
      ["Arguments", "Result"],
      ["Arguments", "Result"],
      ["Arguments", "Result"],
    ]);
  });
});

describe("a program that calls tools", () => {
  const CODE =
    'const a = await tool("mcp__tend_00__shelf_put", {})\nreturn a.text';
  const program = (
    output: string,
    outcome: ToolOutcome,
    ms: number,
  ): TranscriptRow => ({
    kind: "tool",
    tool: "mcp__codemode__run",
    called: {
      kind: "code",
      code: CODE,
      cut: WHOLE,
      calls: [
        { tool: "shelf.put", times: 3 },
        { tool: "tendy.standing", times: 1 },
      ],
      took: { kind: "took", ms },
      mailed: [],
    },
    input: { kind: "said", input: { code: CODE } },
    output,
    outcome,
    cut: WHOLE,
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  });

  test("heads with no verb, leading with the calls it made counted beside the program's icon and how long it took, and opens to its code then its output", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={program("jam is on the shelf", { kind: "done" }, 1240)}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const heading = view.container.querySelector(
      "[data-trace='tool'] [aria-expanded]",
    )!;
    expect([
      heading.textContent,
      heading.querySelector("[data-tool-gist]")!.textContent,
    ]).toEqual([
      "shelf.put ×3, tendy.standing1.2 s",
      "shelf.put ×3, tendy.standing",
    ]);
    expect([
      heading.querySelector("[data-glyph='program']") !== null,
      heading
        .querySelector("[data-tool-gist]")!
        .className.includes("text-muted"),
    ]).toEqual([true, true]);
    fireEvent.click(heading);
    const body = view.container.querySelector("[data-tool-body]")!;
    expect(
      [...body.querySelectorAll("p")]
        .map((label) => label.textContent)
        .filter((words) => words === "Code" || words === "Output"),
    ).toEqual(["Code", "Output"]);
    expect([
      body.querySelector("[data-program-code]")!.textContent,
      body
        .querySelector("[data-program-code]")!
        .className.includes("font-mono"),
    ]).toEqual([CODE.replace("\n", ""), true]);
    expect(body.querySelector("[data-tool-output]")!.textContent).toBe(
      "jam is on the shelf",
    );
    expect(body.textContent).not.toContain("Arguments");
  });

  test("code longer than a gist shows whole when opened", () => {
    const code = `return [${Array.from({ length: 200 }, (_, at) => at).join(", ")}]`;
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={
          {
            ...program("ok", { kind: "done" }, 5),
            called: {
              kind: "code",
              code,
              cut: WHOLE,
              calls: [],
              took: { kind: "took", ms: 5 },
              mailed: [],
            },
          } as TranscriptRow
        }
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    fireEvent.click(
      view.container.querySelector("[data-trace='tool'] [aria-expanded]")!,
    );
    expect([
      code.length > 512,
      view.container.querySelector("[data-program-code]")!.textContent,
    ]).toEqual([true, code]);
  });

  test("a failed program says so in red with the time it ran before failing", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={program(
          "Error: no shelf",
          { kind: "failed", why: "Error: no shelf" },
          85,
        )}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.getByText("failed after 85 ms").className).toContain(
      "text-red",
    );
  });

  test("while it runs it leads with its calls so far, shows the code written so far and its output, and no time yet", () => {
    const open = {
      kind: "tool",
      item: "cm",
      tool: "mcp__codemode__run",
      called: {
        kind: "code",
        code: "const a = await tool(",
        cut: WHOLE,
        calls: [{ tool: "shelf.put", times: 1 }],
        took: { kind: "running" },
        mailed: [],
      },
      input: { kind: "said", input: { code: "const a = await tool(" } },
      output: "putting",
    } as const;
    const view = wrapped(<Writing open={open} nameOf={nameOf} />);
    const heading = view.container.querySelector(
      "[data-trace='tool'] [aria-expanded]",
    )!;
    expect([
      heading.textContent,
      heading.getAttribute("aria-expanded"),
    ]).toEqual(["shelf.putrunning", "true"]);
    expect(
      view.container.querySelector("[data-program-code]")!.textContent,
    ).toBe("const a = await tool(");
    expect(view.getByText("Output")).toBeTruthy();
  });
});

describe("thinking", () => {
  test("is folded under Thinking and its first line, and opens to its words, muted", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "thinking",
          words: "Reading what was asked\nThen the shelf.",
          cut: WHOLE,
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const heading = view.container.querySelector(
      "[data-trace='thinking'] [aria-expanded]",
    )!;
    expect([
      heading.textContent,
      heading.getAttribute("aria-expanded"),
    ]).toEqual(["ThinkingReading what was asked", "false"]);
    fireEvent.click(heading);
    expect([
      heading.textContent,
      view.container
        .querySelector("[data-trace='thinking'] .whitespace-pre-wrap")!
        .className.includes("text-muted"),
    ]).toEqual(["Thinking", true]);
  });

  test("with no words draws nothing", () => {
    expect(
      wrapped(
        <Entry
          above={null}
          n={0}
          row={{ kind: "thinking", words: " ", cut: WHOLE }}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          edit={null}
          took={null}
        />,
      ).container.textContent,
    ).toBe("");
  });
});

describe("a reply cut short", () => {
  test("a stopped reply keeps its words and adds no line of its own: the note that follows it says it was stopped", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{ kind: "agent", words: "Half of it", ended: { kind: "stopped" } }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.container.textContent).toBe("Half of it");
  });

  test("a failed reply says why in red", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "agent",
          words: "",
          ended: { kind: "failed", why: "overloaded" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(view.getByText("overloaded").className).toContain("text-red");
  });
});

describe("what is still being written", () => {
  test("draws open thinking and a running tool as steps of the stretch it is working in, the running tool open on its arguments and output so far, and open words after them", () => {
    const view = wrapped(
      <TranscriptView
        working={{
          kind: "working",
          leaves: { random: () => 0, still: () => true },
        }}
        kept={NOWHERE}
        above={NO_ABOVE}
        label="Transcript with Moss"
        transcript={page([
          {
            kind: "person",
            words: "go",
            id: null,
            files: [],
            pointed: [],
            how: { kind: "typed", from: "here" },
          },
        ])}
        open={[
          { kind: "thinking", item: "t", words: "Reading" },
          {
            kind: "tool",
            item: "c",
            tool: "Bash",
            called: {
              kind: "program",
              does: "shell",
              title: "Bash",
              gist: "ls",
              served: null,
            },
            input: { kind: "said", input: { command: "ls" } },
            output: "a\nb",
          },
          { kind: "message", item: "m", words: "Jam is" },
        ]}
        interrupted={false}
        mine={[]}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        now={NOW}
        viewer={VIEWER}
        paging={PAGING}
        back={NO_BACK}
      />,
    );
    expect(
      [...view.container.querySelectorAll("[data-open-item]")].map((item) =>
        item.getAttribute("data-open-item"),
      ),
    ).toEqual(["message"]);
    fireEvent.click(
      view.container.querySelector("[data-work-stretch] [aria-expanded]")!,
    );
    expect(
      [...view.container.querySelectorAll("[data-open-item]")].map((item) =>
        item.getAttribute("data-open-item"),
      ),
    ).toEqual(["thinking", "tool", "message"]);
    const tool = view.container.querySelector("[data-open-item='tool']")!;
    expect([
      tool.querySelector("[aria-expanded]")!.textContent,
      [...tool.querySelectorAll("p.text-faint")].map(
        (label) => label.textContent,
      ),
    ]).toEqual(["Shelllsrunning", ["Command", "Output"]]);
    expect(
      view.container.querySelector("[data-open-item='message']")!.textContent,
    ).toBe("Jam is");
  });

  test.each([
    RESTING,
    {
      kind: "working",
      leaves: { random: () => 0, still: () => true },
    } as const,
  ])(
    "an interrupted stream shows one loader without a waiting message while $kind",
    (working) => {
      const view = drawn(page([]), []);
      expect(view.queryByRole("status")).toBeNull();
      cleanup();
      const cut = wrapped(
        <TranscriptView
          working={working}
          kept={NOWHERE}
          above={NO_ABOVE}
          label="Transcript with Moss"
          transcript={page([])}
          open={[]}
          interrupted
          mine={[]}
          nameOf={nameOf}
          programOf={NO_PROGRAMS}
          now={NOW}
          viewer={VIEWER}
          paging={PAGING}
          back={NO_BACK}
        />,
      );
      expect(
        cut.getByRole("status").querySelector("[data-loader]"),
      ).not.toBeNull();
      expect(cut.container.textContent).not.toContain("Waiting for");
      expect(cut.container.textContent).not.toContain("interrupted");
    },
  );
});

describe("mail from another Tendy", () => {
  const body =
    "The shelf is full.\nMove the bread first, then **the jam**.\nhttps://example.com/shelf";

  test("reads as who sent it and its opening line, folded; the rest opens on a press as markdown", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "mail",
          from: { kind: "tendy", tendy: FERN },
          words: body,
          about: { kind: "nothing" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    const letter = view.container.querySelector("[data-turn='said']")!;
    const heading = letter.querySelector("[aria-expanded]")!;
    expect(heading.textContent).toBe("Message fromFernThe shelf is full.");
    expect(letter.querySelector("[data-folded-gist]")!.textContent).toBe(
      "The shelf is full.",
    );
    expect(heading.getAttribute("aria-expanded")).toBe("false");
    expect(letter.querySelector("[data-folded-body]")).toBeNull();
    fireEvent.click(heading);
    expect(heading.getAttribute("aria-expanded")).toBe("true");
    expect(letter.querySelector("[data-folded-body] strong")!.textContent).toBe(
      "the jam",
    );
    fireEvent.keyDown(heading, { key: "Enter" });
    expect(letter.querySelector("[data-folded-body]")).toBeNull();
  });

  test("names Tend by its own word", () => {
    const view = wrapped(
      <Entry
        above={null}
        n={0}
        row={{
          kind: "mail",
          from: { kind: "tend" },
          words: "the daemon restarted",
          about: { kind: "nothing" },
        }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
    );
    expect(
      [...view.container.querySelectorAll("[aria-expanded]")].map(
        (heading) => heading.textContent,
      ),
    ).toEqual(["Message fromTendthe daemon restarted"]);
  });
});
