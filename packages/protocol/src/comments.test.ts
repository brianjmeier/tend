import { describe, expect, test } from "bun:test";

import {
  askKeptOf,
  BODY_CHARS,
  QUOTE_CHARS,
  spotWords,
  CARD_NAME_CHARS,
  commentSentence,
  regionNameOf,
  titleOf,
  letter as letterCodec,
  letterRefusal,
  letterWords,
  mailAbout,
  markSelector,
  othersThreadWords,
  onWords as placeWords,
  replyRefusal,
  replyWords,
  threadActRefusal,
  toldOfReply,
  withReply,
  REPLIES_KEPT,
  thread as threadCodec,
  THREADS_KEPT,
  WHOLE,
  type AskKept,
  type CardNaming,
  type SeenOn,
  type Commentable,
  type HeldPage,
  type Letter,
  type NewComment,
  type Thread,
} from "./comments";
import { PERSON } from "./answer";
import { ask as askCodec } from "./ask";
import { decodeWith } from "./decode";
import { CallId, PageId, RegionId, TendyId } from "./ids";
import { PROCEDURES } from "./procedures";

const WREN = TendyId.spelled("t-wren");
const PLAN = PageId.spelled("plan");
const NOTES = PageId.spelled("notes");
const SKETCH = PageId.spelled("sketch");
const HELD: readonly HeldPage[] = [
  { page: PLAN, kind: "markdown" },
  { page: NOTES, kind: "html" },
];
const GO_ON = CallId.spelled("ask-7");
const GO_ON_AGAIN = CallId.spelled("ask-8");
const waitingOn = (question: string): AskKept => ({
  from: WREN,
  question,
  waiting: true,
});
const ASKED = (ask: CallId): AskKept | null =>
  ask === GO_ON || ask === GO_ON_AGAIN ? waitingOn("Go on?") : null;
const SHOWN: Commentable = {
  pages: HELD,
  regions: [RegionId.spelled("canvas"), RegionId.spelled("plan")],
  asks: ASKED,
};
const WRENS = (): string => "Wren";

const decoded = <T>(
  read:
    | { readonly kind: "decoded"; readonly value: T }
    | { readonly kind: "refused"; readonly why: string },
): T => {
  if (read.kind === "refused") throw new Error(read.why);
  return read.value;
};

const commentOf = (about: unknown, body: string): NewComment =>
  decoded(
    decodeWith(letterCodec, {
      kind: "comments",
      to: WREN,
      comments: [{ about, body }],
    }),
  ).comments[0]!;
const onPage = (page: PageId, body: string): NewComment =>
  commentOf({ kind: "page", page, on: { kind: "page" } }, body);
const onWords = (page: PageId, quote: string, body: string): NewComment =>
  commentOf(
    {
      kind: "page",
      page,
      on: { kind: "element", selector: "p:nth-of-type(2)", quote },
    },
    body,
  );
const onRegion = (region: string, body: string): NewComment =>
  commentOf({ kind: "region", region }, body);
const onPart = (name: string, body: string): NewComment =>
  commentOf({ kind: "part", name }, body);
const onAsk = (ask: CallId, body: string): NewComment =>
  commentOf({ kind: "ask", ask }, body);
const namedBy = (page: (page: PageId) => string): CardNaming => ({
  page,
  region: (region) => region,
  ask: ASKED,
});
const NAMED = namedBy((page) => page);
const letterOf = (comments: readonly NewComment[]): Letter => ({
  kind: "comments",
  to: WREN,
  comments,
});

const threadOf = (id: string, comment: NewComment): Thread =>
  decoded(
    decodeWith(threadCodec, {
      id,
      tendy: WREN,
      about: comment.about,
      body: comment.body,
      at: "2026-11-16T09:00:00.000Z",
      replies: [],
      resolved: null,
    }),
  );

describe("what a letter of comments may hold", () => {
  const refusalOf = (
    comments: readonly NewComment[],
    holding: number,
  ): string | null => letterRefusal(letterOf(comments), SHOWN, "Wren", holding);

  test("a letter holding comments on pages its Tendy shows, within the limits, goes", () => {
    expect(
      refusalOf(
        [
          onWords(PLAN, "41 refunds", "Is this today's?"),
          onPage(NOTES, "Shorter, please."),
        ],
        THREADS_KEPT - 2,
      ),
    ).toBeNull();
  });

  test("a letter with no comment is refused", () => {
    expect(refusalOf([], 0)).toBe(
      "a letter of comments holds at least one comment",
    );
  });

  test("a comment on a page the Tendy does not show now is refused naming the page and the ones it shows", () => {
    expect(refusalOf([onPage(PageId.spelled("old"), "Still true?")], 0)).toBe(
      'Wren does not show a page "old" now: it shows "plan" and "notes"',
    );
    expect(
      letterRefusal(
        letterOf([onPage(PLAN, "x")]),
        { pages: [], regions: [], asks: () => null },
        "Wren",
        0,
      ),
    ).toBe('Wren does not show a page "plan" now: it shows no page');
  });

  test("an html page takes comments on the page as a whole only", () => {
    expect(refusalOf([onWords(NOTES, "Notes", "Rename")], 0)).toBe(
      '"notes" is an html page, whose frame runs no script, so a comment on it is on the page as a whole',
    );
  });

  test("a blank body and one past 4,000 characters are refused", () => {
    expect(refusalOf([onPage(PLAN, "  ")], 0)).toBe(
      "a comment says something: its body is blank",
    );
    expect(refusalOf([onPage(PLAN, "x".repeat(BODY_CHARS + 1))], 0)).toBe(
      `a comment holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`,
    );
    expect(refusalOf([onPage(PLAN, "x".repeat(BODY_CHARS))], 0)).toBeNull();
  });

  test("an element is named by a selector of at most 1,024 characters, with a quote of at most 300", () => {
    expect(
      refusalOf(
        [
          commentOf(
            {
              kind: "page",
              page: PLAN,
              on: { kind: "element", selector: " ", quote: " " },
            },
            "y",
          ),
        ],
        0,
      ),
    ).toBe(
      "a comment on an element names it or quotes its words: its selector and its quote are blank",
    );
    expect(
      refusalOf(
        [
          commentOf(
            {
              kind: "page",
              page: PLAN,
              on: { kind: "element", selector: "p".repeat(1025), quote: "x" },
            },
            "y",
          ),
        ],
        0,
      ),
    ).toBe(
      "an element's selector holds at most 1024 characters, and this one holds 1025",
    );
    expect(refusalOf([onWords(PLAN, "q".repeat(301), "y")], 0)).toBe(
      "a comment quotes at most 300 characters, and this one quotes 301",
    );
  });

  test("a letter that would leave its Tendy holding more than 200 threads is refused", () => {
    expect(
      refusalOf([onPage(PLAN, "a"), onPage(PLAN, "b")], THREADS_KEPT - 1),
    ).toBe(
      `Wren holds ${THREADS_KEPT - 1} comment threads, and a Tendy holds at most ${THREADS_KEPT}, so 2 more do not fit`,
    );
  });
});

describe("a comment on a spot of a drawing", () => {
  const sent = (page: string, x: unknown, y: unknown) =>
    decodeWith(letterCodec, {
      kind: "comments",
      to: WREN,
      comments: [
        {
          about: { kind: "page", page, on: { kind: "spot", x, y } },
          body: "Make the door blue.",
        },
      ],
    });
  const spotted = (page: string, x: number, y: number): Letter =>
    decoded(sent(page, x, y));
  const onOf = (letter: Letter): unknown => {
    const about = letter.comments[0]!.about;
    return about.kind === "page" ? about.on : about;
  };

  test("a spot is across and down in percent of the drawing's own box, from 0 to 100", () => {
    expect(onOf(spotted("notes", 38.4, 51.6))).toEqual({
      kind: "spot",
      x: 38.4,
      y: 51.6,
      words: "",
      heading: "",
    });
    expect([
      onOf(spotted("notes", 0, 0)),
      onOf(spotted("notes", 100, 100)),
    ]).toEqual([
      { kind: "spot", x: 0, y: 0, words: "", heading: "" },
      { kind: "spot", x: 100, y: 100, words: "", heading: "" },
    ]);
  });

  test("a spot past either edge of the drawing is refused in words", () => {
    expect(sent("notes", 120, 52)).toEqual({
      kind: "refused",
      why: "value.comments[0].about.on.x: a spot is 0 to 100 percent of the drawing, across and down from its top left, and this one is 120",
    });
    expect(sent("notes", 38, -1)).toEqual({
      kind: "refused",
      why: "value.comments[0].about.on.y: a spot is 0 to 100 percent of the drawing, across and down from its top left, and this one is -1",
    });
  });

  test("an html or scripted page takes a spot, and a markdown page, whose blocks are its spots, refuses it", () => {
    const refusalOf = (page: string): string | null =>
      letterRefusal(
        spotted(page, 38, 52),
        { ...SHOWN, pages: [...HELD, { page: SKETCH, kind: "scripted" }] },
        "Wren",
        0,
      );
    expect([refusalOf("notes"), refusalOf("sketch")]).toEqual([null, null]);
    expect(refusalOf("plan")).toBe(
      '"plan" is a markdown page, whose blocks are its spots: comment on one of its blocks, or on the page as a whole',
    );
  });

  test("a spot is never named in percents: with no words under it, it is a spot on the page", () => {
    expect(
      placeWords(
        onOf(spotted("notes", 38.4, 51.6)) as {
          kind: "spot";
          x: number;
          y: number;
          words: string;
          heading: string;
        },
      ),
    ).toBe("a spot on the page");
  });
});

describe("a spot carries the words under it and the heading they stand under", () => {
  const RATE =
    "Count requests per key and reset the window every minute so a burst never starves the rest of the queue";
  const spot = (words: string, heading: string) => ({
    kind: "page",
    page: NOTES,
    on: { kind: "spot", x: 62, y: 58, words, heading },
  });
  const sketch = namedBy(() => "Rate limiter");

  test("about twelve words, cut on a word and the cut shown, the spaces of the page folded to one", () => {
    expect(spotWords(RATE)).toBe(
      "Count requests per key and reset the window every minute so a…",
    );
    expect(spotWords("  Endpoint\n   name  ")).toBe("Endpoint name");
    expect(
      spotWords("Twelve words exactly are here so nothing at all is cut off"),
    ).toBe("Twelve words exactly are here so nothing at all is cut off");
    expect(spotWords("")).toBe("");
  });

  test("the Tendy reads the words and their heading, never a percent; with no words it reads the card's name", () => {
    expect(
      commentSentence(
        commentOf(spot(spotWords(RATE), "Limits"), "x").about,
        sketch,
        "Per account, not per key.",
      ),
    ).toBe(
      "On the words “Count requests per key and reset the window every minute so a…” under “Limits” in Rate limiter: Per account, not per key.",
    );
    expect(
      commentSentence(
        commentOf(spot("Endpoint name", ""), "x").about,
        sketch,
        "Rename it.",
      ),
    ).toBe("On the words “Endpoint name” in Rate limiter: Rename it.");
    expect(
      commentSentence(
        commentOf(spot("", ""), "x").about,
        sketch,
        "Make the door blue.",
      ),
    ).toBe("On Rate limiter: Make the door blue.");
    expect(
      placeWords({
        kind: "spot",
        x: 62,
        y: 58,
        words: "Endpoint name",
        heading: "Limits",
      }),
    ).toBe("the words “Endpoint name” under “Limits”");
  });

  test("words or a heading past 300 characters are refused in words", () => {
    const refusalOf = (words: string, heading: string): string | null =>
      letterRefusal(
        letterOf([commentOf(spot(words, heading), "x")]),
        SHOWN,
        "Wren",
        0,
      );
    expect(refusalOf("w".repeat(QUOTE_CHARS + 1), "")).toBe(
      `a comment quotes at most ${QUOTE_CHARS} characters, and this one quotes ${QUOTE_CHARS + 1}`,
    );
    expect(refusalOf("Endpoint name", "h".repeat(QUOTE_CHARS + 1))).toBe(
      `a heading quoted holds at most ${QUOTE_CHARS} characters, and this one holds ${QUOTE_CHARS + 1}`,
    );
    expect(refusalOf("Endpoint name", "Limits")).toBeNull();
  });
});

describe("a thread kept and a comment sent before a comment stopped carrying a mark", () => {
  const ARROW = {
    kind: "arrow",
    from: { x: 120, y: 40 },
    to: { x: 300, y: 90 },
  };
  const keptThread = (mark: unknown) => ({
    id: "th-1",
    tendy: WREN,
    page: PLAN,
    on: { kind: "page" },
    body: "Which Friday?",
    at: "2026-11-16T09:00:00.000Z",
    replies: [],
    resolved: null,
    mark,
  });
  const sentLetter = (mark: unknown) => ({
    kind: "comments",
    to: WREN,
    comments: [
      { page: PLAN, on: { kind: "page" }, body: "Which Friday?", mark },
    ],
  });

  test("a thread kept with a mark, or with none, reads as the same thread without it", () => {
    const now = {
      id: "th-1",
      tendy: WREN,
      from: { kind: "person" },
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
      at: "2026-11-16T09:00:00.000Z",
      replies: [],
      resolved: null,
    };
    expect<unknown>([
      decodeWith(threadCodec, keptThread(null)),
      decodeWith(threadCodec, keptThread(ARROW)),
    ]).toEqual([
      { kind: "decoded", value: now },
      { kind: "decoded", value: now },
    ]);
  });

  test("a comment sent by a build that still writes a mark, null or drawn, reads as the same comment without it", () => {
    const now = {
      kind: "comments",
      to: WREN,
      comments: [
        {
          about: { kind: "page", page: PLAN, on: { kind: "page" } },
          body: "Which Friday?",
        },
      ],
    };
    expect<unknown>([
      decodeWith(letterCodec, sentLetter(null)),
      decodeWith(letterCodec, sentLetter(ARROW)),
    ]).toEqual([
      { kind: "decoded", value: now },
      { kind: "decoded", value: now },
    ]);
  });
});

describe("the sentence for one comment", () => {
  test("it names the region, what the comment is on, and the person's words", () => {
    const sketch = namedBy(() => "Sketch");
    expect(
      commentSentence(
        commentOf(
          {
            kind: "page",
            page: NOTES,
            on: { kind: "spot", x: 38.4, y: 51.6, words: "", heading: "" },
          },
          "x",
        ).about,
        sketch,
        "Make the door blue.",
      ),
    ).toBe("On Sketch: Make the door blue.");
    expect(
      commentSentence(onPage(NOTES, "x").about, sketch, "Shorter, please."),
    ).toBe("On Sketch, on the page as a whole: Shorter, please.");
    expect(
      commentSentence(
        onWords(PLAN, "41 refunds", "x").about,
        namedBy((page) => page),
        "Is this today's?",
      ),
    ).toBe("On the words “41 refunds” in plan: Is this today's?");
    expect(
      commentSentence(
        onWords(PLAN, "", "x").about,
        namedBy((page) => page),
        "This chart",
      ),
    ).toBe("On the element p:nth-of-type(2) in plan: This chart");
  });
});

describe("the words a long quote is read by", () => {
  test("a quote longer than a spot's words is read cut on a word, the cut shown, never in the middle of one", () => {
    const long =
      "Endpoint name as the router spells it Requests allowed in each sliding window of one minute What a refused caller is told";
    expect(
      commentSentence(
        onWords(PLAN, long, "x").about,
        namedBy((page) => page),
        "Credits too.",
      ),
    ).toBe(
      "On the words “Endpoint name as the router spells it Requests allowed in each sliding…” in plan: Credits too.",
    );
  });
});

const NOTHING_SEEN: SeenOn = () => [];

describe("the letter a Tendy is mailed", () => {
  const NAMES = new Map<PageId, string>([
    [PLAN, "Sketch"],
    [NOTES, "notes"],
  ]);
  const named = namedBy((page) => NAMES.get(page) ?? page);
  const onSpot = (page: PageId, body: string): NewComment =>
    commentOf(
      {
        kind: "page",
        page,
        on: { kind: "spot", x: 38, y: 52, words: "", heading: "" },
      },
      body,
    );

  test("a comment on a note with live facts carries what Tend showed on it when the person commented, and where to read what it shows now", () => {
    const thread: Thread = {
      ...threadOf(
        "th-5",
        commentOf(
          { kind: "part", name: "plan", on: WHOLE },
          "Can we move forward?",
        ),
      ),
    };
    const seen: SeenOn = (one) =>
      one.about.kind === "part" && one.about.name === "plan"
        ? [
            "plan/decision, Decision: unanswered, kept current by Tend",
            "plan/summary may be stale: Release was open when written, now closed",
          ]
        : [];
    expect(
      letterWords([thread], named, PERSON, WRENS, seen).split("\n\n")[1],
    ).toBe(
      [
        "Thread th-5, on plan:",
        "On plan: Can we move forward?",
        "When Tend took the comment, the note showed:",
        "- plan/decision, Decision: unanswered, kept current by Tend",
        "- plan/summary may be stale: Release was open when written, now closed",
        "Tend keeps these current with no turn of yours: board.description reads what they show now.",
      ].join("\n"),
    );
  });

  test("one comment: the page by its name, the thread id, the sentence the person read, and how to answer and close it", () => {
    expect(
      letterWords(
        [
          threadOf(
            "th-1",
            onWords(PLAN, "41 refunds", "Is this today's number?"),
          ),
        ],
        named,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ),
    ).toBe(
      [
        'The person left a comment on your page "plan".',
        "",
        'Thread th-1, on your page "plan":',
        "On the words “41 refunds” in Sketch: Is this today's number?",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    );
  });

  test("several comments on one page are counted, a comment on the page as a whole says so, and one on a spot names it", () => {
    expect(
      letterWords(
        [
          threadOf("th-1", onWords(PLAN, "41 refunds", "Split by day.")),
          threadOf("th-2", onPage(PLAN, "Shorter, please.")),
        ],
        named,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ),
    ).toBe(
      [
        'The person left 2 comments on your page "plan".',
        "",
        'Thread th-1, on your page "plan":',
        "On the words “41 refunds” in Sketch: Split by day.",
        "",
        'Thread th-2, on your page "plan":',
        "On Sketch, on the page as a whole: Shorter, please.",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    );
    expect(
      letterWords(
        [threadOf("th-3", onSpot(NOTES, "Make the door blue."))],
        named,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ).split("\n\n")[1],
    ).toBe('Thread th-3, on your page "notes":\nOn notes: Make the door blue.');
  });

  test("comments on two pages name each page, and each sentence names its region", () => {
    expect(
      letterWords(
        [
          threadOf("th-1", onWords(PLAN, "", "This chart")),
          threadOf("th-2", onPage(NOTES, "Old")),
          threadOf("th-3", onPage(PLAN, "Fine")),
        ],
        named,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ),
    ).toBe(
      [
        'The person left 3 comments: 2 on your page "plan" and 1 on your page "notes".',
        "",
        'Thread th-1, on your page "plan":',
        "On the element p:nth-of-type(2) in Sketch: This chart",
        "",
        'Thread th-2, on your page "notes":',
        "On notes, on the page as a whole: Old",
        "",
        'Thread th-3, on your page "plan":',
        "On Sketch, on the page as a whole: Fine",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    );
  });

  test("a page shown in a region with no title is named to its Tendy by the page's own id, the handle it drew it by", () => {
    const untitled = namedBy((page) =>
      regionNameOf([{ id: "canvas", title: null }], ["canvas"], page),
    );
    expect(
      letterWords(
        [
          threadOf(
            "th-4",
            onPage(PageId.spelled("invoice-preview"), "Shorter, please."),
          ),
        ],
        untitled,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ).split("\n\n")[1],
    ).toBe(
      'Thread th-4, on your page "invoice-preview":\nOn invoice-preview, on the page as a whole: Shorter, please.',
    );
  });

  test("the person's reply recalls the thread's first 160 characters", () => {
    const long = threadOf("th-1", onPage(PLAN, `${"a".repeat(170)}`));
    expect(
      replyWords(
        threadOf("th-1", onPage(PLAN, "Is this today's number?")),
        "Yes, split it by day.",
        NAMED,
        "The person",
        "your",
      ),
    ).toBe(
      [
        'The person replied on thread th-1 of your page "plan", which began: "Is this today\'s number?"',
        "",
        "Yes, split it by day.",
        "",
        "Answer with board.reply, or close it with board.resolve, by its thread id.",
      ].join("\n"),
    );
    expect(
      replyWords(long, "x", NAMED, "The person", "your").split("\n")[0],
    ).toBe(
      `The person replied on thread th-1 of your page "plan", which began: "${"a".repeat(160)}…"`,
    );
  });
});

describe("a comment on any card", () => {
  const refusalOf = (comments: readonly NewComment[]): string | null =>
    letterRefusal(letterOf(comments), SHOWN, "Wren", 0);

  test("a comment is about a drawn page, a region of the board, or a part the page draws", () => {
    expect<unknown>([
      onRegion("plan", "Drop the second one.").about,
      onPart("Working here", "Is fern still needed?").about,
    ]).toEqual([
      { kind: "region", region: "plan", on: { kind: "page" } },
      { kind: "part", name: "Working here", on: { kind: "page" } },
    ]);
    expect(
      decodeWith(letterCodec, {
        kind: "comments",
        to: WREN,
        comments: [
          {
            about: { kind: "region", region: "plan", name: "Databases" },
            body: "x",
          },
        ],
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(letterCodec, {
        kind: "comments",
        to: WREN,
        comments: [{ about: { kind: "ask", name: "Go on?" }, body: "x" }],
      }).kind,
    ).toBe("refused");
  });

  test("a thread kept and a mail written before a comment named what it is about read as comments on the page", () => {
    const before = {
      id: "th-1",
      tendy: WREN,
      page: PLAN,
      on: { kind: "spot", x: 38, y: 52, words: "", heading: "" },
      body: "Make the door blue.",
      at: "2026-11-16T09:00:00.000Z",
      replies: [],
      resolved: null,
    };
    expect<unknown>(decodeWith(threadCodec, before)).toEqual({
      kind: "decoded",
      value: {
        id: "th-1",
        tendy: WREN,
        from: { kind: "person" },
        about: {
          kind: "page",
          page: PLAN,
          on: { kind: "spot", x: 38, y: 52, words: "", heading: "" },
        },
        body: "Make the door blue.",
        at: "2026-11-16T09:00:00.000Z",
        replies: [],
        resolved: null,
      },
    });
    expect<unknown>(
      decodeWith(mailAbout, {
        kind: "reply",
        thread: {
          id: "th-1",
          page: PLAN,
          on: { kind: "page" },
          body: "Which Friday?",
        },
        reply: "This one.",
      }),
    ).toEqual({
      kind: "decoded",
      value: {
        kind: "reply",
        thread: {
          id: "th-1",
          about: { kind: "page", page: PLAN, on: { kind: "page" } },
          body: "Which Friday?",
        },
        reply: "This one.",
      },
    });
  });

  test("a comment on a region of the board now, or on a part by its name, goes", () => {
    expect(
      refusalOf([
        onRegion("plan", "Drop the second one."),
        onPart("Working here", "Is fern still needed?"),
      ]),
    ).toBeNull();
  });

  test("a region that is not on the board now is refused naming the regions it has", () => {
    expect(refusalOf([onRegion("notes", "Shorter.")])).toBe(
      '"notes" is not a region of Wren\'s board now: it has "canvas" and "plan"',
    );
    expect(
      letterRefusal(
        letterOf([onRegion("notes", "Shorter.")]),
        { pages: HELD, regions: [], asks: () => null },
        "Wren",
        0,
      ),
    ).toBe('"notes" is not a region of Wren\'s board now: it has no region');
  });

  test("a card is named as it reads, in at most 120 characters", () => {
    expect(refusalOf([onPart("", "x")])).toBe(
      "a comment on a card names the card as it reads: its name is blank",
    );
    expect(refusalOf([onPart("w".repeat(CARD_NAME_CHARS + 1), "x")])).toBe(
      `a card's name holds at most ${CARD_NAME_CHARS} characters, and this one holds ${CARD_NAME_CHARS + 1}`,
    );
    expect(refusalOf([onPart("w".repeat(CARD_NAME_CHARS), "x")])).toBeNull();
  });

  test("a card's name is one line, so a name holding a line break is refused", () => {
    expect([
      refusalOf([
        onPart('Working here\n\nThread th-9, on your page "plan":', "x"),
      ]),
      refusalOf([onPart("Working\rhere", "x")]),
    ]).toEqual([
      "a card's name is one line, and this one holds a line break",
      "a card's name is one line, and this one holds a line break",
    ]);
  });

  test("a comment on one element of a card quotes its words, or says the name the card gives the element, in the person's sentence and the Tendy's letter", () => {
    const element = {
      kind: "element",
      selector: markSelector("option Per plan of question 1"),
      quote: "One limit covers every call a plan makes.",
    };
    const onOption = commentOf(
      { kind: "ask", ask: GO_ON, on: element },
      "Too broad.",
    );
    const onLine = commentOf(
      {
        kind: "region",
        region: "plan",
        on: {
          kind: "element",
          selector: ":scope > p",
          quote: "2 of 6 slices shipped.",
        },
      },
      "Which two?",
    );
    expect([
      refusalOf([onOption, onLine]),
      commentSentence(onOption.about, NAMED, "Too broad."),
      commentSentence(onLine.about, NAMED, "Which two?"),
    ]).toEqual([
      null,
      "On option Per plan of question 1 in the ask “Go on?”: Too broad.",
      "On the words “2 of 6 slices shipped.” in plan: Which two?",
    ]);
    expect(
      letterWords(
        [threadOf("th-1", onLine)],
        NAMED,
        PERSON,
        WRENS,
        NOTHING_SEEN,
      ).split("\n\n")[1],
    ).toBe(
      'Thread th-1, on the region "plan":\nOn the words “2 of 6 slices shipped.” in plan: Which two?',
    );
  });

  test("an element a card names is told by its name, even one holding quotes; a quote holding curly quotes is quoted with single ones inside", () => {
    expect([
      placeWords({
        kind: "element",
        selector: markSelector('option Say "no" of question 2'),
        quote: "Say no",
      }),
      placeWords({
        kind: "element",
        selector: ":scope > p",
        quote: "Add “Weekly” to the board?",
      }),
    ]).toEqual([
      'option Say "no" of question 2',
      "the words “Add ‘Weekly’ to the board?”",
    ]);
  });

  test("a card has no spot, and an element of a card is named and quoted within the limits", () => {
    const spot = commentOf(
      {
        kind: "part",
        name: "Working here",
        on: { kind: "spot", x: 1, y: 1, words: "", heading: "" },
      },
      "x",
    );
    const blank = commentOf(
      {
        kind: "part",
        name: "Working here",
        on: { kind: "element", selector: " ", quote: "" },
      },
      "x",
    );
    const quoted = commentOf(
      {
        kind: "part",
        name: "Working here",
        on: { kind: "element", selector: "", quote: "Is fern" },
      },
      "x",
    );
    const long = commentOf(
      {
        kind: "part",
        name: "Working here",
        on: {
          kind: "element",
          selector: "p",
          quote: "w".repeat(QUOTE_CHARS + 1),
        },
      },
      "x",
    );
    expect([
      refusalOf([spot]),
      refusalOf([blank]),
      refusalOf([quoted]),
      refusalOf([long]),
    ]).toEqual([
      "a spot is a place on an html page's drawing: on a card, comment on one of its elements or on the card as a whole",
      "a comment on an element names it or quotes its words: its selector and its quote are blank",
      null,
      `a comment quotes at most ${QUOTE_CHARS} characters, and this one quotes ${QUOTE_CHARS + 1}`,
    ]);
  });

  test("a comment on a card still says something", () => {
    expect(refusalOf([onPart("Working here", " ")])).toBe(
      "a comment says something: its body is blank",
    );
  });

  test("a region is named by the title its board gives it now, or by its id when it has none", () => {
    const regions = [
      { id: "plan", title: "Databases" },
      { id: "canvas", title: " " },
      { id: "notes", title: null },
    ];
    expect([
      titleOf(regions, RegionId.spelled("plan")),
      titleOf(regions, RegionId.spelled("canvas")),
      titleOf(regions, RegionId.spelled("notes")),
      titleOf(regions, RegionId.spelled("attic")),
    ]).toEqual(["Databases", "canvas", "notes", "attic"]);
  });

  test("the sentence for a region or a part names the card as the person read it", () => {
    const named: CardNaming = {
      page: (page) => (page === PLAN ? "Sketch" : page),
      region: (region) => (region === "plan" ? "Databases" : region),
      ask: ASKED,
    };
    expect(
      commentSentence(
        onRegion("plan", "x").about,
        named,
        "Drop the second one.",
      ),
    ).toBe("On Databases: Drop the second one.");
    expect(
      commentSentence(
        onPart("Working here", "x").about,
        named,
        "Is fern still needed?",
      ),
    ).toBe("On Working here: Is fern still needed?");
    expect(
      commentSentence(onPage(PLAN, "x").about, named, "Shorter, please."),
    ).toBe("On Sketch, on the page as a whole: Shorter, please.");
  });

  test("a letter of comments on a page, a part and a region counts each and names each", () => {
    const named: CardNaming = {
      page: (page) => (page === PLAN ? "Sketch" : page),
      region: (region) => (region === "plan" ? "Databases" : region),
      ask: ASKED,
    };
    const threads = [
      threadOf("th-1", onPage(PLAN, "Shorter, please.")),
      threadOf("th-4", onPart("Working here", "Is fern still needed?")),
      threadOf("th-5", onRegion("plan", "Drop the second one.")),
    ];
    expect(letterWords(threads, named, PERSON, WRENS, NOTHING_SEEN)).toBe(
      [
        'The person left 3 comments: 1 on your page "plan", 1 on Working here and 1 on the region "plan".',
        "",
        'Thread th-1, on your page "plan":',
        "On Sketch, on the page as a whole: Shorter, please.",
        "",
        "Thread th-4, on Working here:",
        "On Working here: Is fern still needed?",
        "",
        'Thread th-5, on the region "plan":',
        "On Databases: Drop the second one.",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    );
    expect(
      letterWords([threads[1]!], named, PERSON, WRENS, NOTHING_SEEN).split(
        "\n",
      )[0],
    ).toBe("The person left a comment on Working here.");
  });

  test("the person's reply on a card's thread names the card", () => {
    expect(
      replyWords(
        threadOf("th-5", onRegion("plan", "Drop the second one.")),
        "Keep the first.",
        NAMED,
        "The person",
        "your",
      ).split("\n")[0],
    ).toBe(
      'The person replied on thread th-5 of the region "plan", which began: "Drop the second one."',
    );
    expect(
      replyWords(
        threadOf("th-4", onPart("Working here", "Is fern still needed?")),
        "Yes.",
        NAMED,
        "The person",
        "your",
      ).split("\n")[0],
    ).toBe(
      'The person replied on thread th-4 of Working here, which began: "Is fern still needed?"',
    );
  });
});

describe("another Tendy's thread", () => {
  test("the refusal names what the thread is on in the words a letter uses, with whose it is", () => {
    const named = [
      onPage(PLAN, "x"),
      onRegion("plan", "x"),
      onPart("Working here", "x"),
    ].map((comment, at) =>
      othersThreadWords(threadOf(`th-${at}`, comment), "Wren"),
    );
    expect(named).toEqual([
      'thread th-0 is on Wren\'s page "plan": only the person and Wren answer or close it',
      'thread th-1 is on the region "plan": only the person and Wren answer or close it',
      "thread th-2 is on Working here: only the person and Wren answer or close it",
    ]);
  });
});

describe("a comment on one ask", () => {
  const refusalOf = (
    comments: readonly NewComment[],
    shown: Commentable,
  ): string | null => letterRefusal(letterOf(comments), shown, "Wren", 0);

  test("an ask is named by its id, and a comment on one the Tendy asked goes", () => {
    expect<unknown>(onAsk(GO_ON, "x").about).toEqual({
      kind: "ask",
      ask: GO_ON,
      on: { kind: "page" },
    });
    expect(
      refusalOf([onAsk(GO_ON, "Not before the tests pass.")], SHOWN),
    ).toBeNull();
  });

  test("an ask not kept here, or not asked by the Tendy the letter goes to, is refused in words", () => {
    expect(refusalOf([onAsk(GO_ON, "x")], { ...SHOWN, asks: () => null })).toBe(
      "no ask ask-7 of Wren's is kept here: a comment on an ask goes to the Tendy that asked it",
    );
    expect(
      refusalOf([onAsk(GO_ON, "x")], {
        ...SHOWN,
        asks: () => ({
          from: TendyId.spelled("t-fern"),
          question: "Go on?",
          waiting: true,
        }),
      }),
    ).toBe(
      "no ask ask-7 of Wren's is kept here: a comment on an ask goes to the Tendy that asked it",
    );
  });

  test("the sentence gives the ask's question whole, says when it no longer waits, and says when it is no longer kept", () => {
    const question = `${"Ship it on Friday, after the tests, or on Monday with the review? ".repeat(4)}Say which.`;
    const named = (kept: AskKept | null): CardNaming => ({
      ...NAMED,
      ask: () => kept,
    });
    expect([
      commentSentence(
        onAsk(GO_ON, "x").about,
        named(waitingOn("Go on?")),
        "Not before the tests pass.",
      ),
      commentSentence(
        onAsk(GO_ON, "x").about,
        named(waitingOn(question)),
        "Friday.",
      ),
      commentSentence(
        onAsk(GO_ON, "x").about,
        named({ from: WREN, question: "Go on?", waiting: false }),
        "Too late now.",
      ),
      commentSentence(onAsk(GO_ON, "x").about, named(null), "Still?"),
    ]).toEqual([
      "On the ask “Go on?”: Not before the tests pass.",
      `On the ask “${question}”: Friday.`,
      "On the ask “Go on?”, which no longer waits on the person: Too late now.",
      "On an ask that is no longer kept: Still?",
    ]);
  });

  test("an ask's question is its questions in order, each whole", () => {
    const question = (words: string) => ({
      question: words,
      options: [
        { label: "Yes", consequence: "It goes on.", lean: false, whole: null },
      ],
      several: false,
      ownWords: "none",
      settings: null,
    });
    const kept = decodeWith(askCodec, {
      id: "ask-7",
      from: WREN,
      askedBy: "tendy",
      key: null,
      version: 1,
      changes: [],
      context: "The shelf.",
      raisedAt: "2026-10-28T10:02:00Z",
      wants: {
        kind: "answer",
        questions: [question("Go on?"), question("With the tests?")],
        wait: { kind: "blocks" },
        holdsUp: "the shelf",
        answerBy: "2026-10-28T12:00:00Z",
        overdue: false,
        argument: { kind: "none" },
      },
    });
    expect(
      kept.kind === "decoded" ? askKeptOf(kept.value, true) : kept,
    ).toEqual({
      from: WREN,
      question: "Go on? With the tests?",
      waiting: true,
    });
  });

  test("two asks with the same question are two threads, each named by its own ask", () => {
    const threads = [
      threadOf("th-1", onAsk(GO_ON, "Yes.")),
      threadOf("th-2", onAsk(GO_ON_AGAIN, "No.")),
    ];
    expect(letterWords(threads, NAMED, PERSON, WRENS, NOTHING_SEEN)).toBe(
      [
        "The person left 2 comments: 1 on your ask ask-7 and 1 on your ask ask-8.",
        "",
        "Thread th-1, on your ask ask-7:",
        "On the ask “Go on?”: Yes.",
        "",
        "Thread th-2, on your ask ask-8:",
        "On the ask “Go on?”: No.",
        "",
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n"),
    );
  });

  test("the person's reply on an ask's thread says when the ask no longer waits, and another Tendy's refusal names whose ask it is", () => {
    const on = threadOf("th-3", onAsk(GO_ON, "Not before the tests pass."));
    const settled: CardNaming = {
      ...NAMED,
      ask: () => ({ from: WREN, question: "Go on?", waiting: false }),
    };
    expect([
      replyWords(on, "They pass now.", NAMED, "The person", "your").split(
        "\n\n",
      ),
      replyWords(on, "They pass now.", settled, "The person", "your")
        .split("\n\n")
        .slice(0, 2),
      replyWords(
        on,
        "x",
        { ...NAMED, ask: () => null },
        "The person",
        "your",
      ).split("\n\n")[1],
    ]).toEqual([
      [
        'The person replied on thread th-3 of your ask ask-7, which began: "Not before the tests pass."',
        "They pass now.",
        "Answer with board.reply, or close it with board.resolve, by its thread id.",
      ],
      [
        'The person replied on thread th-3 of your ask ask-7, which began: "Not before the tests pass."',
        "Your ask ask-7 no longer waits on the person.",
      ],
      "Your ask ask-7 no longer waits on the person.",
    ]);
    expect(othersThreadWords(on, "Wren")).toBe(
      "thread th-3 is on Wren's ask ask-7: only the person and Wren answer or close it",
    );
  });
});

describe("what a reply may be", () => {
  const open = threadOf("th-1", onPage(PLAN, "Is this right?"));

  test("a reply on an open thread with room goes", () => {
    expect(replyRefusal(open, "Yes.")).toBeNull();
  });

  test("a blank reply and one past 4,000 characters are refused", () => {
    expect(replyRefusal(open, "")).toBe(
      "a reply says something: its body is blank",
    );
    expect(replyRefusal(open, "x".repeat(BODY_CHARS + 1))).toBe(
      `a reply holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`,
    );
  });

  test("a reply on a resolved thread is refused saying to reopen it", () => {
    expect(
      replyRefusal(
        { ...open, resolved: { by: { kind: "person" }, at: open.at } },
        "One more thing",
      ),
    ).toBe("thread th-1 is resolved: reopen it to reply on it");
  });

  test("a thread holds 50 replies, and the 51st is refused", () => {
    const full = {
      ...open,
      replies: Array.from({ length: REPLIES_KEPT }, () => ({
        from: { kind: "person" } as const,
        body: "again",
        at: open.at,
      })),
    };
    expect(
      replyRefusal({ ...full, replies: full.replies.slice(1) }, "last"),
    ).toBeNull();
    expect(replyRefusal(full, "too many")).toBe(
      `thread th-1 holds ${REPLIES_KEPT} replies, the most a thread holds`,
    );
  });
});

describe("who answers a thread, and who hears of it", () => {
  const FERN = TendyId.spelled("t-fern");
  const named = (tendy: TendyId): string => (tendy === WREN ? "Wren" : "Fern");
  const opened = {
    ...threadOf("th-1", onPage(PLAN, "Is this right?")),
    from: { kind: "tendy", tendy: FERN },
  } as const;
  const LATER = "2026-11-16T10:00:00.000Z";

  test("the person and both Tendies in it answer it; another Tendy is refused, and nobody answers once its Tendy has ended", () => {
    expect([
      threadActRefusal(opened, { kind: "person" }, "Wren", false),
      threadActRefusal(opened, { kind: "tendy", tendy: WREN }, "Wren", false),
      threadActRefusal(opened, { kind: "tendy", tendy: FERN }, "Wren", false),
    ]).toEqual([null, null, null]);
    expect(
      threadActRefusal(
        opened,
        { kind: "tendy", tendy: TendyId.spelled("t-moss") },
        "Wren",
        false,
      ),
    ).toEqual({
      kind: { kind: "denied" },
      why: othersThreadWords(opened, "Wren"),
    });
    expect(threadActRefusal(opened, { kind: "person" }, "Wren", true)).toEqual({
      kind: { kind: "gone" },
      why: "Wren has ended, so its threads are closed to replies and resolves",
    });
  });

  test("a reply is added, the person's same words twice are kept once, and a refused reply says why", () => {
    const once = withReply(opened, { kind: "person" }, "Yes.", LATER);
    expect(typeof once === "string" ? once : once.replies).toEqual([
      { from: { kind: "person" }, body: "Yes.", at: LATER },
    ]);
    expect(
      typeof once === "string"
        ? once
        : withReply(once, { kind: "person" }, "Yes.", LATER),
    ).toBe(once);
    expect(withReply(opened, { kind: "tendy", tendy: WREN }, "", LATER)).toBe(
      "a reply says something: its body is blank",
    );
  });

  test("each Tendy in the thread but the one replying is told, the opener reading it as the other's", () => {
    expect(
      toldOfReply(opened, { kind: "person" }, "Yes.", NAMED, named).map(
        (one) => [one.to, one.words.split("\n")[0]],
      ),
    ).toEqual([
      [
        WREN,
        'The person replied on thread th-1 of your page "plan", which began: "Is this right?"',
      ],
      [
        FERN,
        'The person replied on thread th-1 of Wren\'s page "plan", which began: "Is this right?"',
      ],
    ]);
    expect(
      toldOfReply(
        opened,
        { kind: "tendy", tendy: WREN },
        "Yes.",
        NAMED,
        named,
      ).map((one) => [one.to, one.words.split("\n")[0]]),
    ).toEqual([
      [
        FERN,
        'Wren replied on thread th-1 of Wren\'s page "plan", which began: "Is this right?"',
      ],
    ]);
  });
});

describe("the comment procedures", () => {
  test("a send carries the key the page minted, and a blank key is refused", () => {
    const letter = letterOf([onPage(PLAN, "x")]);
    expect(
      decodeWith(PROCEDURES["comments.send"].input, { letter, key: "draft-7" })
        .kind,
    ).toBe("decoded");
    expect(
      decodeWith(PROCEDURES["comments.send"].input, { letter, key: " " }).kind,
    ).toBe("refused");
    expect(decodeWith(PROCEDURES["comments.send"].input, { letter }).kind).toBe(
      "refused",
    );
  });

  test("resolve says which way", () => {
    expect(
      decodeWith(PROCEDURES["comments.resolve"].input, {
        thread: "th-1",
        resolved: false,
      }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(PROCEDURES["comments.resolve"].input, { thread: "th-1" }).kind,
    ).toBe("refused");
  });
});
