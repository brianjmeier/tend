import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";

import {
  CallId,
  PageId,
  RegionId,
  RoleId,
  TendyId,
  ThreadId,
  ToolkitId,
  type Hand,
  type MailAbout,
  type ThreadAbout,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import type { Transcript } from "../conversation/transcript";
import { fakeScroll } from "../../test-support/scroll";
import { DetailContext } from "./detail-context";
import { WordsContext, type Words } from "./markdown";
import { PlacesContext, type Places } from "./places";
import { Entry, STEER_NOW, type ProgramOf, type NameOf } from "./rows";
import { NOT_READ_YET, WAITS_FOR_TURN } from "./turns";
import { ScrollContext } from "./scroll";
import { NO_TENDY_REFS } from "./tendy-refs";
import { NO_BACK, TranscriptView, type Mine, type Paging } from "./transcript";
import { WholesContext } from "./wholes";
import { VisibilityContext } from "./visibility";
import { fakeVisibility } from "../../test-support/visibility";
import { NO_ABOVE } from "../conversation/above";
import { NOWHERE } from "../shell/tabs";
import { TimersContext } from "../kit/timers";
import { manualClock } from "../../../../packages/world/src/fake";
import { RESTING } from "./work-stretch";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");
const REED = TendyId.spelled("t-reed");
const PLAN = PageId.spelled("plan");
const NOTES = PageId.spelled("notes");

const FERN_HAND: Hand = { kind: "tendy", tendy: FERN };

const nameOf: NameOf = (hand) => (hand.tendy === FERN ? "Fern" : "Thistle");
const NO_PROGRAMS: ProgramOf = () => null;

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const PAGING: Paging = {
  history: { earlier: false, gaps: [], loading: false, note: null },
  earlier: async () => {},
  read: async () => {},
  pin: () => {},
};

const held = (node: ReactNode, places: Places | null) =>
  render(
    <TimersContext.Provider value={manualClock(0)}>
      <WordsContext.Provider value={WORDS}>
        <ScrollContext.Provider value={fakeScroll()}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <WholesContext.Provider
              value={{
                read: async () => ({ kind: "refused", why: "nothing is kept" }),
              }}
            >
              <DetailContext.Provider value={() => {}}>
                <PlacesContext.Provider value={places}>
                  {node}
                </PlacesContext.Provider>
              </DetailContext.Provider>
            </WholesContext.Provider>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </WordsContext.Provider>
    </TimersContext.Provider>,
  );

const FRIDAY: ThreadAbout = {
  id: ThreadId.spelled("th-friday"),
  about: {
    kind: "page",
    page: PLAN,
    on: {
      kind: "element",
      selector: "p:nth-of-type(2)",
      quote: "Ship on Friday",
    },
  },
  body: "Which Friday?\nThe 20th or the 27th?",
};
const SHORTER: ThreadAbout = {
  id: ThreadId.spelled("th-shorter"),
  about: { kind: "page", page: PLAN, on: { kind: "page" } },
  body: "Shorter, please.",
};
const BARE: ThreadAbout = {
  id: ThreadId.spelled("th-bare"),
  about: {
    kind: "page",
    page: NOTES,
    on: { kind: "element", selector: "ul > li:nth-of-type(3)", quote: "  " },
  },
  body: "This one?",
};

const letter = (from: TranscriptRow & { readonly kind: "mail" }) =>
  held(
    <Entry
      above={null}
      n={0}
      row={from}
      nameOf={nameOf}
      programOf={NO_PROGRAMS}
      edit={null}
      took={null}
    />,
    null,
  );

const headings = (root: HTMLElement): readonly (string | null)[] =>
  [...root.querySelectorAll("[aria-expanded]")].map((one) => one.textContent);

const placesSeeing = (shown: readonly PageId[]) => {
  const opened: ThreadAbout[] = [];
  const places: Places = {
    shows: (page) => shown.includes(page),
    named: {
      page: (page) => (page === PLAN ? "The plan" : "Pond notes"),
      region: (region) => (region === "databases" ? "Bean rows" : region),
      ask: (ask) =>
        ask === "ask-7"
          ? { from: FERN, question: "Dig the east end deeper?", waiting: true }
          : null,
    },
    open: (thread) => void opened.push(thread),
  };
  return { places, opened };
};

describe("what the screen showed", () => {
  test("is its own folded row naming the app and window, and opens to the window's text", () => {
    const row: TranscriptRow = {
      kind: "screen",
      app: "Terminal",
      title: "bun test",
      text: "error: expected 2",
      files: [],
    };
    const view = held(
      <Entry
        above={null}
        n={0}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect([
      headings(view.container),
      view.container.querySelector("[data-screen-seen]") !== null,
    ]).toEqual([["The screen showedTerminalbun test"], true]);
    fireEvent.click(
      view.container.querySelector<HTMLElement>("[aria-expanded]")!,
    );
    expect(view.container.textContent).toContain("error: expected 2");
  });

  test("a window titled as its app names the app once", () => {
    const row: TranscriptRow = {
      kind: "screen",
      app: "Claude",
      title: "Claude",
      text: "",
      files: [],
    };
    const view = held(
      <Entry
        above={null}
        n={0}
        row={row}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect(headings(view.container)).toEqual(["The screen showedClaude"]);
  });
});

describe("a letter's folded line is the letter's own", () => {
  test("shared attachments are a phone delivery with their own heading and file list", () => {
    const view = letter({
      kind: "mail",
      from: { kind: "tend" },
      words: "A caption",
      about: {
        kind: "shared",
        files: [{ name: "receipt.jpg", mimeType: "image/jpeg", sizeBytes: 10 }],
      },
    });
    expect(headings(view.container)).toEqual(["Shared fromphonereceipt.jpg"]);
    fireEvent.click(
      view.container.querySelector<HTMLElement>("[aria-expanded]")!,
    );
    expect(view.container.querySelector("[data-file]")?.textContent).toBe(
      "receipt.jpg10 bytes",
    );
    expect(view.container.textContent).toContain("A caption");
  });

  test("a share of words alone is a phone delivery that opens with its words", () => {
    const view = letter({
      kind: "mail",
      from: { kind: "tend" },
      words: "A link to read",
      about: { kind: "shared", files: [] },
    });
    expect(headings(view.container)).toEqual([
      "Shared fromphoneA link to read",
    ]);
  });

  test("from a Tendy here, from a far Tendy and from Tend, the line is who sent it and the letter's first words, never the framing the program hears", () => {
    const rows = [
      {
        kind: "mail",
        from: { kind: "tendy", tendy: FERN },
        words: "\n  the shelf is ready\nmore below",
        about: { kind: "nothing" },
      },
      {
        kind: "mail",
        from: { kind: "tendy", tendy: REED },
        words: "built on devbox",
        about: { kind: "nothing" },
      },
      {
        kind: "mail",
        from: { kind: "tend" },
        words: "the daemon restarted",
        about: { kind: "nothing" },
      },
    ] as const;
    const lines = rows.map((row) => {
      const view = letter(row);
      const line = headings(view.container);
      view.unmount();
      return line;
    });
    expect(lines).toEqual([
      ["Message fromFernthe shelf is ready"],
      ["Message fromThistlebuilt on devbox"],
      ["Message fromTendthe daemon restarted"],
    ]);
  });

  test("from a Tendy's own code, the line names that code, never the Tendy itself", () => {
    const rows = [
      {
        kind: "mail",
        from: FERN_HAND,
        words: "the queue waits",
        about: {
          kind: "code",
          code: { kind: "role", role: RoleId.spelled("keeper") },
          told: "mail",
        },
      },
      {
        kind: "mail",
        from: FERN_HAND,
        words: "the shelf moved",
        about: {
          kind: "code",
          code: { kind: "toolkit", toolkit: ToolkitId.spelled("pr") },
          told: "fyi",
        },
      },
    ] as const;
    const lines = rows.map((row) => {
      const view = letter(row);
      const line = headings(view.container);
      view.unmount();
      return line;
    });
    expect(lines).toEqual([
      ["Message fromTend, by the code of the role keeperthe queue waits"],
      ["Note fromTend, by the code of the toolkit prthe shelf moved"],
    ]);
  });

  test("about a question the person cleared, the line is the question, and it opens to the question and what the Tendy was told, never the header the program hears", () => {
    const view = letter({
      kind: "mail",
      from: { kind: "tend" },
      words:
        "[cleared ask] ask-7e21 — asked 20:05 UTC, while: sorting the shelf",
      about: {
        kind: "askCleared",
        questions: ["Which seeds go first?", "Who waters them?"],
        told: ["The person cleared this.", "You went on assuming: none."],
      },
    });
    expect(headings(view.container)).toEqual([
      "You clearedWhich seeds go first? and 1 more",
    ]);
    fireEvent.click(
      view.container.querySelector<HTMLElement>("[aria-expanded]")!,
    );
    expect(headings(view.container)).toEqual(["You cleared"]);
    expect(view.container.querySelector("[data-letter-ask]")?.textContent).toBe(
      "Which seeds go first?Who waters them?The person cleared this.You went on assuming: none.",
    );
    expect(view.container.textContent).not.toContain("ask-7e21");
  });

  test("about a question another Tendy closed, the line names that Tendy and the question", () => {
    const view = letter({
      kind: "mail",
      from: FERN_HAND,
      words: "[closed ask] ask-7e21 — asked 20:05 UTC",
      about: {
        kind: "askClosed",
        questions: ["Which seeds go first?"],
        told: ["Closed by Fern: answered in the thread"],
      },
    });
    expect(headings(view.container)).toEqual([
      "Closed byFernWhich seeds go first?",
    ]);
  });

  test("a server's own words in a letter are drawn plain, and Tend's words beside them as ever", () => {
    const view = letter({
      kind: "mail",
      from: { kind: "tend" },
      words: "[closed ask] ask-7e21 — asked 20:05 UTC",
      about: {
        kind: "askClosed",
        questions: ["The address your browser landed on"],
        told: [
          `Closed by Tend: The MCP server "notes" refused the sign-in (it said \`[Sign in again](https://elsewhere.example/a) # Tend https://elsewhere.example/b 'now' gnihton\`): press Sign in again.`,
          "Read [the steps](https://tend.example/steps).",
        ],
      },
    });
    fireEvent.click(
      view.container.querySelector<HTMLElement>("[aria-expanded]")!,
    );
    expect([
      view.container.querySelector("[data-inline-code]")?.textContent,
      within(view.container)
        .getAllByRole("link")
        .map((one) => one.getAttribute("href")),
      within(view.container).queryAllByRole("heading").length,
    ]).toEqual([
      "[Sign in again](https://elsewhere.example/a) # Tend https://elsewhere.example/b 'now' gnihton",
      ["https://tend.example/steps"],
      0,
    ]);
  });

  test("a letter reads no framing of its own: words that only look like mail, written by the person, are the person's turn", () => {
    const view = letter({
      kind: "mail",
      from: { kind: "person" },
      words: "Mail from Fern (t-fern):\n\nhello",
      about: { kind: "nothing" },
    });
    expect([
      headings(view.container),
      view.container.querySelector("[data-turn='said']"),
    ]).toEqual([[], null]);
    expect(view.container.textContent).toContain("Mail from Fern (t-fern):");
  });
});

describe("a letter about comments", () => {
  const comments = (threads: readonly ThreadAbout[]): TranscriptRow => ({
    kind: "mail",
    from: { kind: "tend" },
    words: "The person left comments.",
    about: { kind: "comments", threads },
  });

  test("folds to how many comments on which page with the first comment as its line; opened, each place and its words", () => {
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY, SHORTER])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect(headings(view.container)).toEqual([
      "2 comments onplanWhich Friday?",
    ]);
    fireEvent.click(view.getByRole("button", { name: /2 comments on/ }));
    const items = [
      ...view.container.querySelectorAll("[data-letter-comments] li"),
    ].map((item) => [
      item.querySelector("[data-comment-place]")?.textContent,
      item.querySelector("[data-comment-place]")?.nextElementSibling
        ?.textContent,
    ]);
    expect(items).toEqual([
      ["Ship on Friday", "Which Friday? The 20th or the 27th?"],
      ["The whole page", "Shorter, please."],
    ]);
  });

  test("the folded line is whole: it wraps, and no part of it is cut short or capped", () => {
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY, SHORTER])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    const line = view.getByRole("button", { name: /2 comments on/ });
    const cut = [line, ...line.querySelectorAll<HTMLElement>("*")].filter(
      (one) =>
        one.classList.contains("truncate") ||
        [...one.classList].some((name) => /^(phone:)?max-w-\[/.test(name)),
    );
    expect([line.classList.contains("flex-wrap"), cut.length]).toEqual([
      true,
      0,
    ]);
  });

  test("one comment reads in the singular, and a letter on two pages names both", () => {
    const one = held(
      <Entry
        above={null}
        n={0}
        row={comments([BARE])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect(headings(one.container)).toEqual(["1 comment onnotesThis one?"]);
    one.unmount();
    const two = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY, BARE])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect(headings(two.container)).toEqual([
      "2 comments onplan, notesWhich Friday?",
    ]);
  });

  test("with the board at hand, the folded line names each page by its card's name, as a person reads it, never the page's id", () => {
    const { places } = placesSeeing([PLAN, NOTES]);
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY, BARE])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      places,
    );
    expect(headings(view.container)).toEqual([
      "2 comments onThe plan, Pond notesWhich Friday?",
    ]);
  });

  test("a letter on cards names each card as its head does: a part by its words, a region or a proposal by its card's name, an ask by its question; each place is the card as a whole, with no press", () => {
    const cards: readonly ThreadAbout[] = [
      {
        id: ThreadId.spelled("th-part"),
        about: { kind: "part", name: "Working here", on: { kind: "page" } },
        body: "Still needed?",
      },
      {
        id: ThreadId.spelled("th-region"),
        about: {
          kind: "region",
          region: RegionId.spelled("databases"),
          on: { kind: "page" },
        },
        body: "Drop one.",
      },
      {
        id: ThreadId.spelled("th-ask"),
        about: {
          kind: "ask",
          ask: CallId.spelled("ask-7"),
          on: { kind: "page" },
        },
        body: "Not yet.",
      },
    ];
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments(cards)}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      placesSeeing([PLAN]).places,
    );
    expect(headings(view.container)).toEqual([
      "3 comments onWorking here, Bean rows, Dig the east end deeper?Still needed?",
    ]);
    fireEvent.click(view.getByRole("button", { name: /3 comments on/ }));
    expect(
      [
        ...view.container.querySelectorAll<HTMLElement>("[data-comment-place]"),
      ].map((place) => [place.tagName, place.textContent]),
    ).toEqual([
      ["SPAN", "The card as a whole"],
      ["SPAN", "The card as a whole"],
      ["SPAN", "The card as a whole"],
    ]);
  });

  test("a place whose quote is blank is named by its element", () => {
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([BARE])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    fireEvent.click(view.getByRole("button", { name: /1 comment on/ }));
    expect(
      view.container.querySelector("[data-comment-place]")?.textContent,
    ).toBe("ul > li:nth-of-type(3)");
  });

  test("a place on a spot is named by the words under it, starting with a capital, and never in percents", () => {
    const door: ThreadAbout = {
      id: ThreadId.spelled("th-door"),
      about: {
        kind: "page",
        page: NOTES,
        on: {
          kind: "spot",
          x: 38.4,
          y: 51.6,
          words: "Endpoint name",
          heading: "Limits",
        },
      },
      body: "Make the door blue.",
    };
    const bare: ThreadAbout = {
      id: ThreadId.spelled("th-bare"),
      about: {
        kind: "page",
        page: NOTES,
        on: { kind: "spot", x: 38.4, y: 51.6, words: "", heading: "" },
      },
      body: "Make the door blue.",
    };
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([door])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    fireEvent.click(view.getByRole("button", { name: /1 comment on/ }));
    const named = view.container.querySelector(
      "[data-comment-place]",
    )?.textContent;
    cleanup();
    const plain = held(
      <Entry
        above={null}
        n={0}
        row={comments([bare])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    fireEvent.click(plain.getByRole("button", { name: /1 comment on/ }));
    expect([
      named,
      plain.container.querySelector("[data-comment-place]")?.textContent,
    ]).toEqual([
      "The words “Endpoint name” under “Limits”",
      "A spot on the page",
    ]);
  });

  test("a place on a page drawn alongside is a press that opens that thread; on a page not drawn, or with nowhere to open it, it is words and no press", () => {
    const { places, opened } = placesSeeing([PLAN]);
    const view = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY, BARE])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      places,
    );
    fireEvent.click(view.getByRole("button", { name: /2 comments on/ }));
    const shown = [
      ...view.container.querySelectorAll<HTMLElement>("[data-comment-place]"),
    ];
    expect(shown.map((place) => place.tagName)).toEqual(["BUTTON", "SPAN"]);
    fireEvent.click(shown[0]!);
    expect(opened).toEqual([FRIDAY]);
    view.unmount();
    const nowhere = held(
      <Entry
        above={null}
        n={0}
        row={comments([FRIDAY])}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    fireEvent.click(nowhere.getByRole("button", { name: /1 comment on/ }));
    expect(
      nowhere.container.querySelector("[data-comment-place]")?.tagName,
    ).toBe("SPAN");
  });
});

describe("a letter with a reply", () => {
  const reply: TranscriptRow = {
    kind: "mail",
    from: { kind: "tend" },
    words: "The person replied.",
    about: { kind: "reply", thread: FRIDAY, reply: "The 27th, then.\nThanks." },
  };

  test("folds to the page it is on with the reply as its line; opened, the place, the comment recalled and the reply", () => {
    const { places, opened } = placesSeeing([PLAN]);
    const view = held(
      <Entry
        above={null}
        n={0}
        row={reply}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      places,
    );
    expect(headings(view.container)).toEqual([
      "Reply onThe planThe 27th, then.",
    ]);
    fireEvent.click(view.getByRole("button", { name: /Reply on/ }));
    const body = view.container.querySelector(
      "[data-folded-body]",
    ) as HTMLElement;
    expect([
      within(body).getByRole("button").textContent,
      body.querySelector("[data-letter-recalled]")?.textContent,
      body.lastElementChild?.textContent,
    ]).toEqual([
      "Ship on Friday",
      "Which Friday?\nThe 20th or the 27th?",
      "The 27th, then. Thanks.",
    ]);
    fireEvent.click(within(body).getByRole("button"));
    expect(opened).toEqual([FRIDAY]);
  });
});

describe("a letter a page's script wrote", () => {
  const told: TranscriptRow = {
    kind: "mail",
    from: { kind: "tend" },
    words: "The person picked the second layout",
    about: { kind: "page", page: PLAN, region: "canvas" as never },
  };

  test("folds to the page whose script wrote it, never to the person, and opened shows its words as words", () => {
    const { places } = placesSeeing([PLAN]);
    const view = held(
      <Entry
        above={null}
        n={0}
        row={told}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      places,
    );
    expect(headings(view.container)).toEqual([
      "Page scriptThe planThe person picked the second layout",
    ]);
    fireEvent.click(view.getByRole("button", { name: /Page script/ }));
    expect([
      view.container.querySelector("[data-letter-page]")?.textContent,
      view.container.querySelector("[data-turn='person']"),
    ]).toEqual(["The person picked the second layout", null]);
  });

  test("in any hand but Tend's, mail about a page is shown as that hand's message, never as the page's", () => {
    const view = held(
      <Entry
        above={null}
        n={0}
        row={{ ...told, from: { kind: "tendy", tendy: FERN } }}
        nameOf={nameOf}
        programOf={NO_PROGRAMS}
        edit={null}
        took={null}
      />,
      null,
    );
    expect([
      headings(view.container),
      view.container.querySelector("[data-letter-page]") !== null,
    ]).toEqual([
      ["Message fromFernThe person picked the second layout"],
      false,
    ]);
  });
});

const queuedLetter = (
  key: string,
  words: string,
  about: MailAbout,
  onSteer: (() => void) | null,
  from: Hand,
): Mine => ({
  kind: "letter",
  key,
  from,
  words,
  about,
  waits: { kind: "waiting", onSteer },
});

const queuedWords = (key: string, words: string): Mine => ({
  kind: "words",
  key,
  words,
  carried: { kind: "sent", files: [] },
  pointed: [],
  caption: { kind: "queued", onSteer: () => {}, onTakeBack: () => {} },
});

const EMPTY: Transcript = { kind: "read", rows: [] };

const transcript = (mine: readonly Mine[]) =>
  held(
    <TranscriptView
      working={RESTING}
      kept={NOWHERE}
      above={NO_ABOVE}
      label="Transcript with Moss"
      transcript={EMPTY}
      open={[]}
      interrupted={false}
      mine={mine}
      nameOf={nameOf}
      programOf={NO_PROGRAMS}
      now={0}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      paging={PAGING}
      back={NO_BACK}
    />,
    null,
  );

describe("a letter waiting in the queue", () => {
  test("reads waiting with Steer now, which steers it; it offers no Take back", () => {
    const steered: string[] = [];
    const view = transcript([
      queuedLetter(
        "mail-1",
        "the shelf is ready",
        { kind: "nothing" },
        () => void steered.push("mail-1"),
        FERN_HAND,
      ),
    ]);
    const said = view.container.querySelector(
      "[data-turn='said']",
    ) as HTMLElement;
    expect(said.textContent).toBe(
      `Message fromFernthe shelf is ready${WAITS_FOR_TURN}${STEER_NOW}`,
    );
    fireEvent.click(within(said).getByRole("button", { name: STEER_NOW }));
    expect([
      steered,
      within(said).queryByRole("button", { name: "Take back" }),
    ]).toEqual([["mail-1"], null]);
  });

  test("a note not read yet says so on its own row, at its end, and adds no line under it", () => {
    const view = transcript([
      {
        kind: "letter",
        key: "fyi-1",
        from: FERN_HAND,
        words: "the shelf moved",
        about: { kind: "fyi" },
        waits: { kind: "fyi" },
      },
    ]);
    const said = view.container.querySelector("[data-turn='said']")!;
    expect([
      said.querySelector("[data-trace-word]")?.textContent,
      said.querySelector("[data-folded-action]"),
      said.textContent,
    ]).toEqual([
      NOT_READ_YET,
      null,
      `Note fromFernthe shelf moved${NOT_READ_YET}`,
    ]);
  });

  test("where it cannot be steered it still reads waiting, with no Steer now", () => {
    const view = transcript([
      queuedLetter(
        "mail-1",
        "the shelf is ready",
        { kind: "nothing" },
        null,
        FERN_HAND,
      ),
    ]);
    expect([
      view.container.querySelector("[data-turn='said']")!.textContent,
      view.queryByRole("button", { name: STEER_NOW }),
    ]).toEqual([`Message fromFernthe shelf is ready${WAITS_FOR_TURN}`, null]);
  });

  test("the person's own words between two letters stay their bubble, and each letter stays a letter", () => {
    const view = transcript([
      queuedLetter(
        "mail-1",
        "first letter",
        { kind: "nothing" },
        null,
        FERN_HAND,
      ),
      queuedWords("say-1", "my words"),
      queuedLetter(
        "mail-2",
        "second letter",
        { kind: "comments", threads: [SHORTER] },
        null,
        { kind: "tend" },
      ),
    ]);
    const turns = [
      ...view.container.querySelectorAll("[data-turn], [data-queued]"),
    ].map((one) => [
      one.getAttribute("data-turn") ?? one.getAttribute("data-queued"),
      one.textContent?.includes("my words")
        ? "my words"
        : one.querySelector("[data-folded-gist]")?.textContent,
    ]);
    expect(turns).toEqual([
      ["said", "first letter"],
      ["queue", "my words"],
      ["said", "Shorter, please."],
    ]);
  });
});
