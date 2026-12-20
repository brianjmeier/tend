import { describe, expect, test } from "bun:test";

import {
  TEND_HAND,
  CallId,
  BODY_CHARS,
  PageId,
  RegionId,
  REPLIES_KEPT,
  TendyId,
  THREADS_KEPT,
  ThreadId,
  type Answer,
  type Hand,
  type Json,
  type Letter,
  type MailAbout,
  type NewComment,
  type Titled,
  type AskKept,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import type { DrawnPage } from "../../../../packages/view/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { Place } from "../boards/index";
import { openWriter, type PartKey, type Writer } from "../state/index";
import {
  comments,
  commentsKey,
  commentsPutKey,
  PART_BYTES,
  type Comments,
} from "./index";
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards";

const DIR = "/home/someone/tend/state";
const WREN = TendyId.spelled("t-wren");
const FINCH = TendyId.spelled("t-finch");
const PLAN = PageId.spelled("plan");
const NOTES = PageId.spelled("notes");
const PERSON: Hand = { kind: "person" };
const asWren: Hand = { kind: "tendy", tendy: WREN };
const asFinch: Hand = { kind: "tendy", tendy: FINCH };

type Mailed = {
  readonly from: Hand;
  readonly to: TendyId;
  readonly body: string;
  readonly key: string;
  readonly about: MailAbout;
};

type Bench = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly places: Map<TendyId, Place>;
  readonly regions: Map<TendyId, readonly Titled[]>;
  readonly asks: Map<CallId, AskKept>;
  readonly comments: Comments;
  readonly pages: DrawnPage[];
  readonly mailed: Mailed[];
  readonly reports: string[];
  readonly touches: () => number;
  readonly shows: { lines: readonly string[] };
  refuseMail(times: number): void;
  reopen(): Promise<Bench>;
};

const here = (name: string): Place => ({
  kind: "here",
  name,
  starter: startingBoard("garden"),
});

const opened = async (
  fake: FakeWorld,
  places: Map<TendyId, Place>,
  regions: Map<TendyId, readonly Titled[]>,
  asks: Map<CallId, AskKept>,
  pages: DrawnPage[],
  mailed: Mailed[],
  shows: { lines: readonly string[] } = { lines: [] },
): Promise<Bench> => {
  const answer = await openWriter(fake.world, DIR, "comments test");
  if (answer.kind !== "opened")
    throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`);
  const reports: string[] = [];
  let touched = 0;
  let refusing = 0;
  const made = comments({
    world: fake.world,
    writer: answer.writer,
    place: (tendy) => places.get(tendy) ?? { kind: "unknown" },
    pages: () => pages,
    regionName: (tendy, page) =>
      tendy === WREN && page === NOTES ? "Sketch" : page,
    regions: (tendy) =>
      places.get(tendy)?.kind === "here" ? (regions.get(tendy) ?? []) : [],
    asked: (ask) => asks.get(ask) ?? null,
    mail: async (from, to, body, key, about) => {
      if (refusing > 0) {
        refusing -= 1;
        throw new Error(
          "the daemon stopped before the letter was handed to mail",
        );
      }
      mailed.push({ from, to, body, key, about });
      return done("mailed", to);
    },
    touched: () => {
      touched += 1;
    },
    report: (what) => {
      reports.push(what);
    },
    seen: () => shows.lines,
  });
  return {
    fake,
    writer: answer.writer,
    places,
    regions,
    asks,
    comments: made,
    pages,
    mailed,
    reports,
    touches: () => touched,
    shows,
    refuseMail: (times) => {
      refusing = times;
    },
    reopen: async () => {
      await answer.writer.close();
      return opened(fake, places, regions, asks, pages, mailed, shows);
    },
  };
};

const bench = async (): Promise<Bench> => {
  const places = new Map<TendyId, Place>([
    [WREN, here("Wren")],
    [FINCH, here("Finch")],
  ]);
  return opened(
    fakeWorld(FAKE_START),
    places,
    new Map(),
    new Map(),
    [
      { tendy: WREN, page: PLAN, format: "markdown", revision: 1 },
      { tendy: WREN, page: NOTES, format: "html", revision: 2 },
    ],
    [],
  );
};

const onPage = (page: PageId, body: string): NewComment => ({
  about: { kind: "page", page, on: { kind: "page" } },
  body,
});
const onWords = (page: PageId, quote: string, body: string): NewComment => ({
  about: {
    kind: "page",
    page,
    on: { kind: "element", selector: "p:nth-of-type(1)", quote },
  },
  body,
});
const letterTo = (to: TendyId, comments: readonly NewComment[]): Letter => ({
  kind: "comments",
  to,
  comments,
});

const whyOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
    : answer.kind;

const sentOne = async (b: Bench, body: string): Promise<ThreadId> => {
  const answer = await b.comments.deliver(
    PERSON,
    letterTo(WREN, [onWords(PLAN, "Friday", body)]),
    `key-${body}`,
  );
  if (answer.kind !== "done") throw new Error(whyOf(answer));
  return b.comments.threads(WREN).at(-1)!.id;
};

describe("delivering the person's comments", () => {
  test("a comment on a note carries what the note showed when Tend took it, and a letter sent again after mail failed carries the same, not what the note shows by then", async () => {
    const b = await bench();
    b.shows.lines = ["plan/release, Release: open, kept current by Tend"];
    b.refuseMail(1);
    const letter = letterTo(WREN, [
      {
        about: { kind: "part", name: "plan", on: { kind: "page" } },
        body: "Can we move forward?",
      },
    ]);
    const first = await b.comments.deliver(PERSON, letter, "note-1");
    b.shows.lines = ["plan/release, Release: closed, kept current by Tend"];
    const again = await (
      await b.reopen()
    ).comments.deliver(PERSON, letter, "note-1");
    expect([
      first.kind,
      again.kind,
      b.mailed.map((one) => one.body.includes("Release: open")),
      b.mailed.map((one) => one.body.includes("Release: closed")),
    ]).toEqual(["refused", "done", [true], [false]]);
  });

  test("many comments are one write, one thread each, and one letter from Tend naming every thread", async () => {
    const b = await bench();
    const answer = await b.comments.deliver(
      PERSON,
      letterTo(WREN, [
        onWords(PLAN, "Friday", "Which Friday?"),
        onPage(NOTES, "Shorter, please."),
      ]),
      "draft-1",
    );
    const threads = b.comments.threads(WREN);
    expect(answer).toEqual(done("sent", 2));
    expect(
      threads.map((one) => [
        one.tendy,
        one.about,
        one.body,
        one.at,
        one.replies,
        one.resolved,
      ]),
    ).toEqual([
      [
        WREN,
        onWords(PLAN, "Friday", "").about,
        "Which Friday?",
        new Date(FAKE_START).toISOString(),
        [],
        null,
      ],
      [
        WREN,
        onPage(NOTES, "").about,
        "Shorter, please.",
        new Date(FAKE_START + 1).toISOString(),
        [],
        null,
      ],
    ]);
    expect(b.mailed.map((one) => [one.from, one.to])).toEqual([
      [TEND_HAND, WREN],
    ]);
    expect(
      threads.every((one) =>
        b.mailed[0]!.body.includes(
          `Thread ${one.id}, on your page "${one.about.kind === "page" ? one.about.page : ""}":\n`,
        ),
      ),
    ).toBe(true);
    expect(b.touches()).toBe(1);
  });

  test("the same key twice mints nothing more and mails again under the same mail key", async () => {
    const b = await bench();
    const letter = letterTo(WREN, [onPage(PLAN, "Which Friday?")]);
    const first = await b.comments.deliver(PERSON, letter, "draft-1");
    const again = await b.comments.deliver(PERSON, letter, "draft-1");
    expect(again).toEqual(first);
    expect(b.comments.threads(WREN)).toHaveLength(1);
    expect(b.mailed.map((one) => one.key)).toEqual([
      b.mailed[0]!.key,
      b.mailed[0]!.key,
    ]);
    expect(b.mailed[1]!.body).toBe(b.mailed[0]!.body);
  });

  test("a crash between the write and the mail loses nothing: the send made again mails the kept letter under its key, and mints nothing", async () => {
    const b = await bench();
    const letter = letterTo(WREN, [onPage(PLAN, "Which Friday?")]);
    b.refuseMail(1);
    const lost = await b.comments.deliver(PERSON, letter, "draft-1");
    const kept = b.comments.threads(WREN);
    const again = await (
      await b.reopen()
    ).comments.deliver(PERSON, letter, "draft-1");
    expect(whyOf(lost)).toStartWith(
      "unreachable: the comments were kept, and the letter to Wren was not handed to mail",
    );
    expect(kept).toHaveLength(1);
    expect(again).toEqual(done("sent", 1));
    expect(b.mailed).toHaveLength(1);
    expect(b.mailed[0]!.body).toContain(
      `Thread ${kept[0]!.id}, on your page "plan":\n`,
    );
  });

  test("a comment on a spot reaches the Tendy as the sentence the person read, naming the region the page is shown in, under its thread id", async () => {
    const b = await bench();
    const spot: NewComment = {
      about: {
        kind: "page",
        page: NOTES,
        on: { kind: "spot", x: 38, y: 52, words: "", heading: "" },
      },
      body: "Make the door blue.",
    };
    expect(
      await b.comments.deliver(
        PERSON,
        letterTo(WREN, [spot, onWords(PLAN, "Friday", "Which Friday?")]),
        "draft-1",
      ),
    ).toEqual(done("sent", 2));
    const [door, friday] = b.comments.threads(WREN);
    expect([door!.about, b.mailed[0]!.body]).toEqual([
      spot.about,
      [
        'The person left 2 comments: 1 on your page "notes" and 1 on your page "plan".',
        `Thread ${door!.id}, on your page "notes":\nOn Sketch: Make the door blue.`,
        `Thread ${friday!.id}, on your page "plan":\nOn the words “Friday” in plan: Which Friday?`,
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n\n"),
    ]);
  });

  test("the threads of one letter are made in the letter's order, no two at the same instant, and a letter sent within that instant is made after them", async () => {
    const b = await bench();
    const spotAt = (x: number, y: number): NewComment => ({
      about: {
        kind: "page",
        page: NOTES,
        on: { kind: "spot", x, y, words: "", heading: "" },
      },
      body: `At ${x}, ${y}.`,
    });
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [
        spotAt(10, 10),
        spotAt(90, 10),
        spotAt(10, 90),
        spotAt(90, 90),
      ]),
      "draft-1",
    );
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [spotAt(50, 50)]),
      "draft-2",
    );
    const made = b.comments
      .threads(WREN)
      .map((one) => [one.body, Date.parse(one.at) - FAKE_START]);
    expect(made).toEqual([
      ["At 10, 10.", 0],
      ["At 90, 10.", 1],
      ["At 10, 90.", 2],
      ["At 90, 90.", 3],
      ["At 50, 50.", 4],
    ]);
  });

  test("a spot on a markdown page is refused in words, and nothing is kept or mailed", async () => {
    const b = await bench();
    const spot: NewComment = {
      about: {
        kind: "page",
        page: PLAN,
        on: { kind: "spot", x: 38, y: 52, words: "", heading: "" },
      },
      body: "Here.",
    };
    expect(
      whyOf(
        await b.comments.deliver(PERSON, letterTo(WREN, [spot]), "draft-1"),
      ),
    ).toBe(
      'invalid: "plan" is a markdown page, whose blocks are its spots: comment on one of its blocks, or on the page as a whole',
    );
    expect([b.comments.threads(WREN), b.mailed]).toEqual([[], []]);
  });

  test("the same key for another Tendy is another send", async () => {
    const b = await bench();
    b.pages.push({ tendy: FINCH, page: PLAN, format: "markdown", revision: 1 });
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onPage(PLAN, "a")]),
      "draft-1",
    );
    await b.comments.deliver(
      PERSON,
      letterTo(FINCH, [onPage(PLAN, "b")]),
      "draft-1",
    );
    expect([
      b.comments.threads(WREN).length,
      b.comments.threads(FINCH).length,
      new Set(b.mailed.map((one) => one.key)).size,
    ]).toEqual([1, 1, 2]);
  });

  describe("is refused in words before anything is written", () => {
    const refusedWith = async (
      b: Bench,
      by: Hand,
      letter: Letter,
    ): Promise<string> => {
      const answer = await b.comments.deliver(by, letter, "draft-1");
      expect([b.comments.threads(letter.to), b.mailed, b.touches()]).toEqual([
        [],
        [],
        0,
      ]);
      return whyOf(answer);
    };

    test("when the letter holds no comment", async () => {
      expect(await refusedWith(await bench(), PERSON, letterTo(WREN, []))).toBe(
        "invalid: a letter of comments holds at least one comment",
      );
    });

    test("when the Tendy is not live", async () => {
      const b = await bench();
      b.places.set(WREN, { kind: "ended", name: "Wren" });
      expect(
        await refusedWith(b, PERSON, letterTo(WREN, [onPage(PLAN, "x")])),
      ).toBe("gone: Wren has ended, so no comment reaches it");
      expect(
        await refusedWith(
          b,
          PERSON,
          letterTo(TendyId.spelled("t-nobody"), [onPage(PLAN, "x")]),
        ),
      ).toBe(
        "unknown: no Tendy t-nobody is kept here, so no comment reaches it",
      );
    });

    test("when a comment names a page the Tendy does not hold now, naming the page", async () => {
      expect(
        await refusedWith(
          await bench(),
          PERSON,
          letterTo(WREN, [
            onPage(PLAN, "x"),
            onPage(PageId.spelled("old"), "y"),
          ]),
        ),
      ).toBe(
        'invalid: Wren does not show a page "old" now: it shows "plan" and "notes"',
      );
    });

    test("when a comment names an element of an html page", async () => {
      expect(
        await refusedWith(
          await bench(),
          PERSON,
          letterTo(WREN, [onWords(NOTES, "Notes", "x")]),
        ),
      ).toBe(
        'invalid: "notes" is an html page, whose frame runs no script, so a comment on it is on the page as a whole',
      );
    });

    test("when a body is blank or past 4,000 characters", async () => {
      expect(
        await refusedWith(
          await bench(),
          PERSON,
          letterTo(WREN, [onPage(PLAN, " ")]),
        ),
      ).toBe("invalid: a comment says something: its body is blank");
      expect(
        await refusedWith(
          await bench(),
          PERSON,
          letterTo(WREN, [onPage(PLAN, "x".repeat(BODY_CHARS + 1))]),
        ),
      ).toBe(
        `invalid: a comment holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`,
      );
    });

    test("when the Tendy would hold more than 200 threads", async () => {
      const b = await bench();
      await b.comments.deliver(
        PERSON,
        letterTo(
          WREN,
          Array.from({ length: THREADS_KEPT - 1 }, (_, n) =>
            onPage(PLAN, `c${n}`),
          ),
        ),
        "many",
      );
      const answer = await b.comments.deliver(
        PERSON,
        letterTo(WREN, [onPage(PLAN, "one"), onPage(PLAN, "two")]),
        "two-more",
      );
      expect(whyOf(answer)).toBe(
        `invalid: Wren holds ${THREADS_KEPT - 1} comment threads, and a Tendy holds at most ${THREADS_KEPT}, so 2 more do not fit`,
      );
      expect(b.comments.threads(WREN)).toHaveLength(THREADS_KEPT - 1);
      expect(
        await b.comments.deliver(
          PERSON,
          letterTo(WREN, [onPage(PLAN, "one")]),
          "one-more",
        ),
      ).toEqual(done("sent", 1));
    });

    test("when the Tendy's threads would pass 256 KiB", async () => {
      const b = await bench();
      const big = (n: number) =>
        letterTo(
          WREN,
          Array.from({ length: 30 }, (_, at) =>
            onPage(PLAN, `${n}-${at} ${"x".repeat(BODY_CHARS - 10)}`),
          ),
        );
      const answers = [
        await b.comments.deliver(PERSON, big(1), "big-1"),
        await b.comments.deliver(PERSON, big(2), "big-2"),
        await b.comments.deliver(PERSON, big(3), "big-3"),
      ];
      expect(answers.map(whyOf).slice(0, 2)).toEqual(["done", "done"]);
      expect(whyOf(answers[2]!)).toStartWith(
        "invalid: Wren's comment threads would keep ",
      );
      expect(whyOf(answers[2]!)).toEndWith(
        `bytes, and a Tendy keeps at most ${PART_BYTES} (256 KiB) of them: say it in fewer words`,
      );
      expect(b.comments.threads(WREN)).toHaveLength(60);
    });
  });
});

describe("a comment on a region or a part of the page", () => {
  const DATABASES = RegionId.spelled("databases");
  const onRegion = (region: RegionId, body: string): NewComment => ({
    about: { kind: "region", region, on: { kind: "page" } },
    body,
  });
  const titled = (id: string, title: string | null): Titled => ({ id, title });
  const onPart = (name: string, body: string): NewComment => ({
    about: { kind: "part", name, on: { kind: "page" } },
    body,
  });

  test("a comment on a region of the board and one on a part are kept under the Tendy's own part and mailed as the sentences the person read", async () => {
    const b = await bench();
    b.regions.set(WREN, [
      titled("canvas", "Canvas"),
      titled(DATABASES, "Databases"),
    ]);
    expect(
      await b.comments.deliver(
        PERSON,
        letterTo(WREN, [
          onRegion(DATABASES, "Drop the second one."),
          onPart("Working here", "Is fern still needed?"),
        ]),
        "draft-1",
      ),
    ).toEqual(done("sent", 2));
    const [region, part] = b.comments.threads(WREN);
    expect([
      region!.about,
      part!.about,
      b.writer.doc().part(commentsKey(WREN)) !== null,
    ]).toEqual([
      { kind: "region", region: DATABASES, on: { kind: "page" } },
      { kind: "part", name: "Working here", on: { kind: "page" } },
      true,
    ]);
    expect(b.mailed[0]!.body).toBe(
      [
        'The person left 2 comments: 1 on the region "databases" and 1 on Working here.',
        `Thread ${region!.id}, on the region "databases":\nOn Databases: Drop the second one.`,
        `Thread ${part!.id}, on Working here:\nOn Working here: Is fern still needed?`,
        "Answer a comment with board.reply and close it with board.resolve, each by its thread id.",
      ].join("\n\n"),
    );
  });

  test("a region's comment is mailed naming the region by its title as the board has it at the send, or by its id when it has none", async () => {
    const b = await bench();
    b.regions.set(WREN, [titled(DATABASES, "Stores")]);
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onRegion(DATABASES, "Drop the second one.")]),
      "draft-1",
    );
    b.regions.set(WREN, [titled(DATABASES, null)]);
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onRegion(DATABASES, "And the third.")]),
      "draft-2",
    );
    expect(
      b.mailed.map((one) => one.body.split("\n\n")[1]!.split("\n")[1]),
    ).toEqual([
      "On Stores: Drop the second one.",
      "On databases: And the third.",
    ]);
  });

  test("a region that is not on the Tendy's board now is refused in words, and nothing is kept or mailed", async () => {
    const b = await bench();
    b.regions.set(WREN, [titled("canvas", "Canvas")]);
    expect(
      whyOf(
        await b.comments.deliver(
          PERSON,
          letterTo(WREN, [onRegion(DATABASES, "Drop it.")]),
          "draft-1",
        ),
      ),
    ).toBe(
      'invalid: "databases" is not a region of Wren\'s board now: it has "canvas"',
    );
    expect([b.comments.threads(WREN), b.mailed]).toEqual([[], []]);
  });

  test("a thread is never left out of the data because what it was on is gone: a page no longer held and a region taken off the board keep their threads", async () => {
    const b = await bench();
    b.regions.set(WREN, [titled(DATABASES, "Databases")]);
    const id = await sentOne(b, "Which Friday?");
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onRegion(DATABASES, "Drop it.")]),
      "draft-2",
    );
    b.pages.splice(0, 1);
    b.regions.set(WREN, []);
    expect(b.comments.shown().map((one) => one.about.kind)).toEqual([
      "page",
      "region",
    ]);
    expect(b.comments.shown()[0]!.id).toBe(id);
  });

  test("the data carries a region's and a part's threads while their Tendy is here, the region on the board or not", async () => {
    const b = await bench();
    b.regions.set(WREN, [titled(DATABASES, "Databases")]);
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [
        onRegion(DATABASES, "Drop it."),
        onPart("Working here", "Still needed?"),
      ]),
      "draft-1",
    );
    const before = b.comments.shown().map((one) => one.about.kind);
    b.regions.set(WREN, []);
    const regionGone = b.comments.shown().map((one) => one.about.kind);
    b.places.set(WREN, { kind: "ended", name: "Wren" });
    const ended = b.comments.shown().map((one) => one.about.kind);
    expect([before, regionGone, ended]).toEqual([
      ["region", "part"],
      ["region", "part"],
      [],
    ]);
  });

  test("a thread on a card answers to its own Tendy only, and the refusal names the card", async () => {
    const b = await bench();
    b.regions.set(WREN, [titled(DATABASES, "Databases")]);
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onPart("Working here", "Still needed?")]),
      "draft-1",
    );
    const id = b.comments.threads(WREN)[0]!.id;
    expect(whyOf(await b.comments.reply(asFinch, id, "Mine."))).toBe(
      `denied: thread ${id} is on Working here: only the person and Wren answer or close it`,
    );
  });
});

describe("a comment on one ask", () => {
  const GO_ON = CallId.spelled("ask-7");
  const onAsk = (ask: CallId, body: string): NewComment => ({
    about: { kind: "ask", ask, on: { kind: "page" } },
    body,
  });
  const asked = (from: TendyId, waiting: boolean): AskKept => ({
    from,
    question: "Go on?",
    waiting,
  });

  test("a comment on an ask the Tendy asked is kept and mailed to it with the ask's question", async () => {
    const b = await bench();
    b.asks.set(GO_ON, asked(WREN, true));
    expect(
      await b.comments.deliver(
        PERSON,
        letterTo(WREN, [onAsk(GO_ON, "Not before the tests pass.")]),
        "draft-1",
      ),
    ).toEqual(done("sent", 1));
    const [thread] = b.comments.threads(WREN);
    expect([
      thread!.about,
      b.mailed[0]!.body.split("\n\n").slice(0, 2),
    ]).toEqual([
      { kind: "ask", ask: GO_ON, on: { kind: "page" } },
      [
        "The person left a comment on your ask ask-7.",
        `Thread ${thread!.id}, on your ask ask-7:\nOn the ask “Go on?”: Not before the tests pass.`,
      ],
    ]);
  });

  test("an ask another Tendy asked, or one not kept, is refused in words, and nothing is kept or mailed", async () => {
    const b = await bench();
    b.asks.set(GO_ON, asked(FINCH, true));
    const theirs = whyOf(
      await b.comments.deliver(
        PERSON,
        letterTo(WREN, [onAsk(GO_ON, "x")]),
        "draft-1",
      ),
    );
    const unknown = whyOf(
      await b.comments.deliver(
        PERSON,
        letterTo(WREN, [onAsk(CallId.spelled("ask-9"), "x")]),
        "draft-2",
      ),
    );
    expect([theirs, unknown, b.comments.threads(WREN), b.mailed]).toEqual([
      "invalid: no ask ask-7 of Wren's is kept here: a comment on an ask goes to the Tendy that asked it",
      "invalid: no ask ask-9 of Wren's is kept here: a comment on an ask goes to the Tendy that asked it",
      [],
      [],
    ]);
  });

  test("a thread on an ask that has since been answered stays in the data and answerable, and the reply says the ask no longer waits", async () => {
    const b = await bench();
    b.asks.set(GO_ON, asked(WREN, true));
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onAsk(GO_ON, "Not before the tests pass.")]),
      "draft-1",
    );
    const id = b.comments.threads(WREN)[0]!.id;
    b.asks.set(GO_ON, asked(WREN, false));
    expect(await b.comments.reply(PERSON, id, "They pass now.")).toEqual(
      done("replied", id),
    );
    expect([
      b.comments.shown().map((one) => one.id),
      b.mailed[1]!.body.split("\n\n").slice(0, 2),
    ]).toEqual([
      [id],
      [
        `The person replied on thread ${id} of your ask ask-7, which began: "Not before the tests pass."`,
        "Your ask ask-7 no longer waits on the person.",
      ],
    ]);
  });
});

describe("a letter carries what it is about to its row", () => {
  test("a letter of comments names its page and, per thread, its id, its place and its comment", async () => {
    const b = await bench();
    await b.comments.deliver(
      PERSON,
      letterTo(WREN, [
        onWords(PLAN, "Friday", "Which Friday?"),
        onPage(NOTES, "Shorter, please."),
      ]),
      "draft-1",
    );
    const [friday, shorter] = b.comments.threads(WREN);
    expect(b.mailed.map((one) => one.about)).toEqual([
      {
        kind: "comments",
        threads: [
          {
            id: friday!.id,
            about: onWords(PLAN, "Friday", "").about,
            body: "Which Friday?",
          },
          {
            id: shorter!.id,
            about: onPage(NOTES, "").about,
            body: "Shorter, please.",
          },
        ],
      },
    ]);
  });

  test("a reply names its thread, the comment it answers and the reply", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    await b.comments.reply(PERSON, id, "The 20th.");
    expect(b.mailed[1]!.about).toEqual({
      kind: "reply",
      thread: {
        id,
        about: onWords(PLAN, "Friday", "").about,
        body: "Which Friday?",
      },
      reply: "The 20th.",
    });
  });
});

describe("a comment a Tendy leaves", () => {
  test("is kept with the Tendy as its author and mailed to the card's Tendy naming who left it, the same as the person's", async () => {
    const b = await bench();
    expect(
      await b.comments.deliver(
        asFinch,
        letterTo(WREN, [onPage(PLAN, "Which Friday?")]),
        "tool-1",
      ),
    ).toEqual(done("sent", 1));
    const [thread] = b.comments.threads(WREN);
    expect([
      thread!.from,
      b.mailed.map((one) => [one.from, one.to, one.body.split("\n")[0]]),
    ]).toEqual([
      asFinch,
      [[TEND_HAND, WREN, 'Finch left a comment on your page "plan".']],
    ]);
  });

  test("a reply by the card's Tendy reaches the Tendy that left it, and the author's reply reaches the card's Tendy", async () => {
    const b = await bench();
    await b.comments.deliver(
      asFinch,
      letterTo(WREN, [onPage(PLAN, "Which Friday?")]),
      "tool-1",
    );
    const id = b.comments.threads(WREN)[0]!.id;
    expect([
      await b.comments.reply(asWren, id, "The 20th."),
      await b.comments.reply(asFinch, id, "Thanks."),
    ]).toEqual([done("replied", id), done("replied", id)]);
    expect(
      b.mailed.slice(1).map((one) => [one.to, one.body.split("\n")[0]]),
    ).toEqual([
      [
        FINCH,
        `Wren replied on thread ${id} of Wren's page "plan", which began: "Which Friday?"`,
      ],
      [
        WREN,
        `Finch replied on thread ${id} of your page "plan", which began: "Which Friday?"`,
      ],
    ]);
  });

  test("is among the threads of the Tendy that left it as well as the card's Tendy's, and of no other", async () => {
    const b = await bench();
    await b.comments.deliver(
      asFinch,
      letterTo(WREN, [onPage(PLAN, "Which Friday?")]),
      "tool-1",
    );
    const id = b.comments.threads(WREN)[0]!.id;
    expect(
      [WREN, FINCH, TendyId.spelled("t-robin")].map((tendy) =>
        b.comments.threads(tendy).map((one) => one.id),
      ),
    ).toEqual([[id], [id], []]);
  });
});

describe("replying on a thread", () => {
  test("the person's reply is kept with its hand and time and mailed once to the page's Tendy with a recall of the thread", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    b.fake.clock.advance(60_000);
    expect(await b.comments.reply(PERSON, id, "The 20th.")).toEqual(
      done("replied", id),
    );
    const replies = b.comments.threads(WREN)[0]!.replies;
    expect(replies).toEqual([
      {
        from: PERSON,
        body: "The 20th.",
        at: new Date(FAKE_START + 60_000).toISOString(),
      },
    ]);
    expect(
      b.mailed
        .slice(1)
        .map((one) => [one.from, one.to, one.body.split("\n")[0]]),
    ).toEqual([
      [
        TEND_HAND,
        WREN,
        `The person replied on thread ${id} of your page "plan", which began: "Which Friday?"`,
      ],
    ]);
    expect(b.mailed[1]!.key).not.toBe(b.mailed[0]!.key);
  });

  test("a reply kept while its letter was not handed to mail is not added again: the same words sent again mail the kept reply once", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    b.refuseMail(1);
    const lost = await b.comments.reply(PERSON, id, "The 20th.");
    const again = await b.comments.reply(PERSON, id, "The 20th.");
    expect(whyOf(lost)).toStartWith(
      "unreachable: the reply was kept on the page, and Wren was not told of it",
    );
    expect(again).toEqual(done("replied", id));
    expect(b.comments.threads(WREN)[0]!.replies.map((one) => one.body)).toEqual(
      ["The 20th."],
    );
    expect(b.mailed.slice(1)).toHaveLength(1);
    expect(await b.comments.reply(PERSON, id, "And the 27th.")).toEqual(
      done("replied", id),
    );
    expect(b.comments.threads(WREN)[0]!.replies.map((one) => one.body)).toEqual(
      ["The 20th.", "And the 27th."],
    );
  });

  test("the page's Tendy replies on its own thread, and nobody is mailed", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    expect(await b.comments.reply(asWren, id, "The 20th.")).toEqual(
      done("replied", id),
    );
    expect(b.comments.threads(WREN)[0]!.replies.map((one) => one.from)).toEqual(
      [asWren],
    );
    expect(b.mailed).toHaveLength(1);
  });

  test("another Tendy's reply and Tend's own hand are refused, naming the page's Tendy", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    expect(whyOf(await b.comments.reply(asFinch, id, "Mine."))).toBe(
      `denied: thread ${id} is on Wren's page "plan": only the person and Wren answer or close it`,
    );
    expect(whyOf(await b.comments.reply(TEND_HAND, id, "Mine."))).toBe(
      `denied: thread ${id} is on Wren's page "plan": only the person and Wren answer or close it`,
    );
    expect(b.comments.threads(WREN)[0]!.replies).toEqual([]);
  });

  test("a thread nobody keeps is refused naming the closest", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    const answer = await b.comments.reply(
      PERSON,
      ThreadId.spelled(`${id}x`),
      "x",
    );
    expect(answer.kind === "refused" && answer.refusal.kind).toEqual({
      kind: "unknown",
      closest: [id],
    });
  });

  test("a blank body, one past 4,000 characters, a 51st reply and a reply on a resolved thread are refused in words", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    expect(whyOf(await b.comments.reply(PERSON, id, ""))).toBe(
      "invalid: a reply says something: its body is blank",
    );
    expect(
      whyOf(await b.comments.reply(PERSON, id, "x".repeat(BODY_CHARS + 1))),
    ).toBe(
      `invalid: a reply holds at most ${BODY_CHARS} characters, and this one holds ${BODY_CHARS + 1}`,
    );
    for (let n = 0; n < REPLIES_KEPT; n += 1)
      await b.comments.reply(asWren, id, `reply ${n}`);
    expect(whyOf(await b.comments.reply(PERSON, id, "one more"))).toBe(
      `invalid: thread ${id} holds ${REPLIES_KEPT} replies, the most a thread holds`,
    );
    const other = await sentOne(b, "Who ships?");
    await b.comments.resolve(PERSON, other, true);
    expect(whyOf(await b.comments.reply(PERSON, other, "again"))).toBe(
      `invalid: thread ${other} is resolved: reopen it to reply on it`,
    );
  });

  test("a reply or a resolve on a thread of an ended Tendy is refused", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    b.places.set(WREN, { kind: "ended", name: "Wren" });
    const ended = [
      whyOf(await b.comments.reply(PERSON, id, "x")),
      whyOf(await b.comments.resolve(PERSON, id, true)),
    ];
    expect(ended).toEqual([
      "gone: Wren has ended, so its threads are closed to replies and resolves",
      "gone: Wren has ended, so its threads are closed to replies and resolves",
    ]);
    expect(b.comments.threads(WREN)[0]!.replies).toEqual([]);
  });
});

describe("resolving and reopening a thread", () => {
  test("the person and the page's Tendy resolve and reopen; setting a thread to the state it is in changes nothing; nobody is mailed", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    const before = b.touches();
    expect(await b.comments.resolve(asWren, id, true)).toEqual(
      done("resolved", id),
    );
    const closed = b.comments.threads(WREN)[0]!.resolved;
    b.fake.clock.advance(1_000);
    expect(await b.comments.resolve(PERSON, id, true)).toEqual(
      done("resolved", id),
    );
    expect(b.comments.threads(WREN)[0]!.resolved).toEqual(closed);
    expect(closed).toEqual({
      by: asWren,
      at: new Date(FAKE_START).toISOString(),
    });
    expect(await b.comments.resolve(PERSON, id, false)).toEqual(
      done("reopened", id),
    );
    expect(await b.comments.resolve(PERSON, id, false)).toEqual(
      done("reopened", id),
    );
    expect(b.comments.threads(WREN)[0]!.resolved).toBeNull();
    expect([b.touches() - before, b.mailed.length]).toEqual([2, 1]);
  });

  test("another Tendy's resolve is refused, and the thread stays as it was", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    expect(whyOf(await b.comments.resolve(asFinch, id, true))).toBe(
      `denied: thread ${id} is on Wren's page "plan": only the person and Wren answer or close it`,
    );
    expect(b.comments.threads(WREN)[0]!.resolved).toBeNull();
  });
});

describe("deleting a sent comment and clearing resolved ones", () => {
  const putAway = (
    b: Bench,
  ): readonly {
    readonly thread: { readonly id: string };
    readonly by: Hand;
    readonly how: string;
  }[] => {
    const part = b.writer.doc().part(commentsPutKey(WREN)) as {
      readonly threads: readonly {
        readonly thread: { readonly id: string };
        readonly by: Hand;
        readonly how: string;
      }[];
    } | null;
    return part?.threads ?? [];
  };

  test("the person deletes a sent thread: it leaves the data and the Tendy's threads, is put away whole with who and how, and nobody is mailed", async () => {
    const b = await bench();
    const kept = await sentOne(b, "Which Friday?");
    const gone = await sentOne(b, "Who ships?");
    await b.comments.reply(asWren, gone, "Finch does.");
    const mails = b.mailed.length;
    expect(await b.comments.delete(gone)).toEqual(done("deleted", gone));
    expect([
      b.comments.threads(WREN).map((one) => one.id),
      b.comments.shown().map((one) => one.id),
      putAway(b).map((one) => [one.thread.id, one.by, one.how]),
      b.mailed.length - mails,
    ]).toEqual([[kept], [kept], [[gone, PERSON, "deleted"]], 0]);
  });

  test("a resolved thread is deleted the same way, a delete asked again answers deleted and puts nothing away twice, and what is put away is kept across a reopen", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    await b.comments.resolve(PERSON, id, true);
    await b.comments.delete(id);
    expect(await b.comments.delete(id)).toEqual(done("deleted", id));
    const again = await b.reopen();
    expect([
      again.comments.threads(WREN),
      putAway(again).map((one) => one.thread.id),
    ]).toEqual([[], [id]]);
  });

  test("clearing puts away every resolved thread of the Tendy and only those, and says how many", async () => {
    const b = await bench();
    const open = await sentOne(b, "Which Friday?");
    const one = await sentOne(b, "Who ships?");
    const other = await sentOne(b, "Which plan?");
    await b.comments.resolve(PERSON, one, true);
    await b.comments.resolve(asWren, other, true);
    expect(await b.comments.clear(WREN)).toEqual(done("cleared", 2));
    expect([
      b.comments.threads(WREN).map((kept) => kept.id),
      putAway(b).map((kept) => [kept.thread.id, kept.how]),
      await b.comments.clear(WREN),
    ]).toEqual([
      [open],
      [
        [one, "cleared"],
        [other, "cleared"],
      ],
      done("cleared", 0),
    ]);
  });

  test("a thread nobody keeps and a Tendy nobody keeps are refused in words", async () => {
    const b = await bench();
    expect([
      whyOf(await b.comments.delete(ThreadId.spelled("th-none"))),
      whyOf(await b.comments.clear(TendyId.spelled("t-none"))),
    ]).toEqual([
      "unknown: no comment thread th-none is kept",
      "unknown: no Tendy t-none is kept here, so it has no comments to clear",
    ]);
  });
});

describe("the threads the data shows", () => {
  test("open and resolved threads of the pages each live Tendy holds now", async () => {
    const b = await bench();
    const open = await sentOne(b, "Which Friday?");
    const closed = await sentOne(b, "Who ships?");
    await b.comments.resolve(PERSON, closed, true);
    expect(b.comments.shown().map((one) => one.id)).toEqual([open, closed]);
  });

  test("a thread whose page the Tendy no longer holds stays in the data, before and after the page is drawn again", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    const plan = b.pages.splice(0, 1);
    const pruned = b.comments.shown();
    b.pages.unshift(...plan);
    expect([
      pruned.map((one) => one.id),
      b.comments.shown().map((one) => one.id),
      b.comments.threads(WREN).map((one) => one.id),
    ]).toEqual([[id], [id], [id]]);
  });

  test("an ended Tendy's threads are not shown", async () => {
    const b = await bench();
    await sentOne(b, "Which Friday?");
    b.places.set(WREN, { kind: "ended", name: "Wren" });
    expect(b.comments.shown()).toEqual([]);
  });

  test("threads are kept across a reopen of the state document", async () => {
    const b = await bench();
    const id = await sentOne(b, "Which Friday?");
    await b.comments.reply(asWren, id, "The 20th.");
    const again = await b.reopen();
    expect(
      again.comments.threads(WREN).map((one) => [one.id, one.replies.length]),
    ).toEqual([[id, 1]]);
    expect(again.comments.shown().map((one) => one.id)).toEqual([id]);
  });

  test("threads kept while a comment still carried a mark, drawn or null, read and answer as threads without one", async () => {
    const b = await bench();
    const kept = (id: string, mark: Json): Json => ({
      id,
      tendy: WREN,
      page: PLAN,
      on: { kind: "page" },
      body: "Which Friday?",
      at: "2026-11-16T09:00:00.000Z",
      replies: [],
      resolved: null,
      mark,
    });
    await b.writer.commit(
      () =>
        new Map<PartKey, Json>([
          [
            commentsKey(WREN),
            {
              threads: [
                kept("th-1", null),
                kept("th-2", {
                  kind: "ring",
                  rect: { x: 120, y: 40, w: 300, h: 90 },
                }),
              ],
              sends: [],
            },
          ],
        ]),
    );
    const again = await b.reopen();
    const now = (id: string) => ({
      id,
      tendy: WREN,
      from: PERSON,
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
      at: "2026-11-16T09:00:00.000Z",
      replies: [],
      resolved: null,
    });
    const answered = await again.comments.reply(
      asWren,
      ThreadId.spelled("th-2"),
      "The 20th.",
    );
    expect<unknown>([
      again.comments.threads(WREN)[0],
      answered.kind,
      again.reports,
    ]).toEqual([now("th-1"), "done", []]);
    expect(again.writer.doc().part(commentsKey(WREN))).toEqual({
      threads: [
        now("th-1"),
        {
          ...now("th-2"),
          replies: [
            {
              from: asWren,
              body: "The 20th.",
              at: new Date(FAKE_START).toISOString(),
            },
          ],
        },
      ],
      sends: [],
    });
  });

  test("a part this version cannot read is left alone, refused in words, and reported once", async () => {
    const b = await bench();
    await b.writer.commit(
      () => new Map<PartKey, Json>([[commentsKey(WREN), { threads: "torn" }]]),
    );
    const answer = await b.comments.deliver(
      PERSON,
      letterTo(WREN, [onPage(PLAN, "x")]),
      "draft-1",
    );
    expect(whyOf(answer)).toBe(
      "invalid: Wren's comment threads are kept in a shape this version cannot read, so they are left as they are",
    );
    expect([b.comments.threads(WREN), b.comments.shown()]).toEqual([[], []]);
    expect(b.reports).toEqual([
      "Wren's comment threads are kept in a shape this version cannot read, so they are left as they are",
    ]);
    expect(b.writer.doc().part(commentsKey(WREN))).toEqual({ threads: "torn" });
  });
});
