import { describe, expect, test } from "bun:test";

import {
  boardShownOf,
  CORE_SOURCES,
  lockedBoard,
  PageId,
  RegionId,
  TendyId,
  ToolkitId,
  type Answer,
  type GardenBoard,
  type Json,
  type Maker,
  type PageBody,
  type Proposer,
  type Region,
  type View,
} from "../../../../packages/protocol/src/index";
import {
  drawnAnswer,
  pagedAnswer,
} from "../../../../packages/tend/src/answers";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import { boardKey, boards, type Place } from "../boards/index";
import { openWriter, type Writer } from "../state/index";
import {
  PAGE_CHARS,
  pageBodyRefusal,
} from "../../../../packages/protocol/src/page-check";
import {
  drawsKey,
  draws,
  drawnIn,
  forgotten,
  TENDY_BYTES,
  VIEW_CHARS,
  type Draws,
  type PageHeld,
} from "./index";
import {
  sourcesOnly,
  startingBoard,
} from "../../../../packages/protocol/test-support/garden-boards";

const DIR = "/home/someone/tend/state";
const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");
const HOME = TendyId.spelled("t-home");
const CANVAS = RegionId.spelled("canvas");
const PLAN = RegionId.spelled("plan");
const ASKS = RegionId.spelled("asks");
const NOTES = PageId.spelled("notes");
const LATER = PageId.spelled("later");

const md = (markdown: string): PageBody => ({ kind: "markdown", markdown });
const byTendy = (tendy: TendyId): Maker => ({ kind: "tendy", tendy });
const NOTES_KIT: Maker = {
  kind: "toolkit",
  toolkit: ToolkitId.spelled("notes"),
};
const prose = (markdown: string): View => ({ kind: "prose", markdown });

const region = (id: string, row: number, source: string): Region => ({
  id,
  title: null,
  component: source === "garden.canvas" ? "canvas" : "drawn",
  source: {
    name: source,
    params: source === "garden.drawing" ? { drawing: id } : {},
  },
});

const boardOf = (regions: readonly Region[]): GardenBoard =>
  lockedBoard({ id: "drawn", regions });

type Bench = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly draws: Draws;
  readonly places: Map<TendyId, Place>;
  readonly live: TendyId[];
  readonly reports: string[];
  readonly touches: () => number;
  restart(): Promise<Bench>;
};

const PLACES = (): Map<TendyId, Place> =>
  new Map<TendyId, Place>([
    [FERN, { kind: "here", name: "fern", starter: startingBoard("garden") }],
    [MOSS, { kind: "here", name: "moss", starter: startingBoard("garden") }],
    [HOME, { kind: "here", name: "home", starter: startingBoard("home") }],
    [REED, { kind: "ended", name: "reed" }],
  ]);

const openedOn = async (
  fake: FakeWorld,
  places: Map<TendyId, Place>,
  live: TendyId[],
): Promise<Bench> => {
  const answer = await openWriter(fake.world, DIR, "draws test");
  if (answer.kind !== "opened")
    throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`);
  let touched = 0;
  const reports: string[] = [];
  return {
    fake,
    writer: answer.writer,
    places,
    live,
    reports,
    touches: () => touched,
    draws: draws({
      writer: answer.writer,
      clock: fake.clock,
      place: (tendy) => places.get(tendy) ?? { kind: "unknown" },
      live: () => live,
      touched: () => {
        touched += 1;
      },
      report: (what) => reports.push(what),
      shownOn: (_tendy, board) =>
        boardShownOf(board, sourcesOnly(CORE_SOURCES), () => []),
    }),
    restart: async () => {
      await answer.writer.close();
      return openedOn(fake, places, live);
    },
  };
};

const opened = (): Promise<Bench> =>
  openedOn(fakeWorld(FAKE_START), PLACES(), [FERN, MOSS, HOME]);

const keepBoard = (
  bench: Bench,
  tendy: TendyId,
  board: GardenBoard,
): Promise<unknown> =>
  bench.writer.commit(() => new Map([[boardKey(tendy), board]]));

const partOf = (bench: Bench, tendy: TendyId): Json | null =>
  bench.writer.doc().part(drawsKey(tendy));

const bytesOf = (part: Json | null): number =>
  new TextEncoder().encode(JSON.stringify(part)).length;

const START = new Date(FAKE_START).toISOString();

const why = (answer: Answer | PageHeld): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

describe("what a Tendy puts on its board is kept", () => {
  test("a page fills a region: its body is kept under the Tendy and the page, and the region's draw is the view of that page", async () => {
    const bench = await opened();
    const answer = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("# Plan"),
      byTendy(FERN),
    );
    expect(answer).toEqual(pagedAnswer(NOTES, CANVAS));
    expect(bench.draws.drawn()).toEqual([
      {
        by: FERN,
        region: CANVAS,
        view: { kind: "page", tendy: FERN, page: NOTES },
        made: byTendy(FERN),
        at: START,
      },
    ]);
    expect(bench.draws.pages()).toEqual([
      { tendy: FERN, page: NOTES, format: "markdown", revision: 1 },
    ]);
    expect(bench.draws.read(FERN, NOTES)).toEqual({
      kind: "held",
      read: { revision: 1, body: md("# Plan") },
    });
    expect(bench.touches()).toBe(1);
  });

  test("a draw makes the region's draw that view, and a new one replaces the last", async () => {
    const bench = await opened();
    const first = await bench.draws.draw(
      FERN,
      CANVAS,
      prose("one"),
      byTendy(FERN),
    );
    await bench.draws.draw(FERN, CANVAS, prose("two"), byTendy(FERN));
    expect(first).toEqual(drawnAnswer(CANVAS));
    expect(bench.draws.drawn()).toEqual([
      {
        by: FERN,
        region: CANVAS,
        view: prose("two"),
        made: byTendy(FERN),
        at: START,
      },
    ]);
  });

  test("the same page with a new body replaces it, and the same page with the same body writes nothing and moves nothing", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("first"), byTendy(FERN));
    await bench.draws.page(FERN, CANVAS, NOTES, md("second"), byTendy(FERN));
    const revision = bench.writer.doc().revision;
    const again = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("second"),
      byTendy(FERN),
    );
    await bench.draws.draw(
      FERN,
      CANVAS,
      { kind: "page", tendy: FERN, page: NOTES },
      byTendy(FERN),
    );
    expect(bench.draws.pages()).toEqual([
      { tendy: FERN, page: NOTES, format: "markdown", revision: 2 },
    ]);
    expect(bench.draws.read(FERN, NOTES)).toEqual({
      kind: "held",
      read: { revision: 2, body: md("second") },
    });
    expect([again.kind, bench.writer.doc().revision, bench.touches()]).toEqual([
      "done",
      revision,
      2,
    ]);
  });

  test("a page no region points to any more is dropped in the same write, whether the region is refilled with a view or another page", async () => {
    const bench = await keptTwoCanvases();
    await bench.draws.page(FERN, CANVAS, NOTES, md("notes"), byTendy(FERN));
    await bench.draws.draw(
      FERN,
      PLAN,
      { kind: "page", tendy: FERN, page: NOTES },
      byTendy(FERN),
    );
    await bench.draws.draw(FERN, CANVAS, prose("over"), byTendy(FERN));
    const shared = bench.draws.pages().map((one) => one.page);
    const revision = bench.writer.doc().revision;
    await bench.draws.page(FERN, PLAN, LATER, md("later"), byTendy(FERN));
    expect(shared).toEqual([NOTES]);
    expect(bench.writer.doc().revision).toBe(revision + 1);
    expect(bench.draws.pages()).toEqual([
      { tendy: FERN, page: LATER, format: "markdown", revision: 2 },
    ]);
    expect(
      (partOf(bench, FERN) as { readonly pages: readonly unknown[] }).pages,
    ).toHaveLength(1);
  });

  test("a draw and a page tell the agent it is drawn on the person's board, so it does not describe it", async () => {
    const bench = await opened();
    const said = [
      await bench.draws.draw(FERN, CANVAS, prose("one"), byTendy(FERN)),
      await bench.draws.page(FERN, CANVAS, NOTES, md("# Plan"), byTendy(FERN)),
    ].map((answer) =>
      answer.kind === "done" ? answer.done.shown : answer.kind,
    );
    expect(said).toEqual(
      Array(2).fill(
        "This is drawn on the person's board: do not describe what it shows in your reply.",
      ),
    );
  });

  test("a drawing keeps when it was drawn by the clock it is given; drawn again the same it keeps that time, and a new view or a new body takes the time it changed", async () => {
    const bench = await opened();
    const atNow = (): string => new Date(bench.fake.clock.now()).toISOString();
    const timeOf = (region: RegionId): unknown =>
      bench.draws.drawn().find((one) => one.region === region)?.at;
    await bench.draws.draw(FERN, CANVAS, prose("one"), byTendy(FERN));
    bench.fake.clock.advance(60_000);
    await bench.draws.draw(FERN, CANVAS, prose("one"), byTendy(FERN));
    const same = timeOf(CANVAS);
    await bench.draws.draw(FERN, CANVAS, prose("two"), byTendy(FERN));
    const redrawn = [timeOf(CANVAS), atNow()];
    await bench.draws.page(FERN, CANVAS, NOTES, md("first"), byTendy(FERN));
    bench.fake.clock.advance(60_000);
    await bench.draws.page(FERN, CANVAS, NOTES, md("first"), byTendy(FERN));
    const samePage = timeOf(CANVAS);
    await bench.draws.page(FERN, CANVAS, NOTES, md("second"), byTendy(FERN));
    expect([same, redrawn[0], samePage, timeOf(CANVAS)]).toEqual([
      START,
      redrawn[1],
      redrawn[1],
      atNow(),
    ]);
  });

  test("each Tendy's draws are its own, in one part of the state document each", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("fern's"), byTendy(FERN));
    await bench.draws.page(MOSS, CANVAS, NOTES, md("moss's"), byTendy(MOSS));
    expect(bench.draws.drawn().map((one) => one.by)).toEqual([FERN, MOSS]);
    expect(bench.draws.pages().map((one) => [one.tendy, one.revision])).toEqual(
      [
        [FERN, 1],
        [MOSS, 1],
      ],
    );
    expect([
      bench.draws.read(FERN, NOTES),
      bench.draws.read(MOSS, NOTES),
    ]).toEqual([
      { kind: "held", read: { revision: 1, body: md("fern's") } },
      { kind: "held", read: { revision: 1, body: md("moss's") } },
    ]);
    expect([
      partOf(bench, FERN) !== null,
      partOf(bench, MOSS) !== null,
    ]).toEqual([true, true]);
  });

  test("a page from a file keeps only its name, hash, size and window, and every Tendy's kept files are named, an ended one's too", async () => {
    const bench = await opened();
    const sidebar: PageBody = {
      kind: "file",
      name: "sidebar.html",
      hash: "a".repeat(64),
      bytes: 2_100_000,
      width: 1280,
      height: 800,
    };
    await bench.draws.page(FERN, CANVAS, NOTES, sidebar, byTendy(FERN));
    await bench.draws.page(
      MOSS,
      CANVAS,
      NOTES,
      { ...sidebar, hash: "b".repeat(64) },
      byTendy(MOSS),
    );
    bench.live.splice(bench.live.indexOf(MOSS), 1);

    expect(bench.draws.read(FERN, NOTES)).toEqual({
      kind: "held",
      read: { revision: 1, body: sidebar },
    });
    expect(bytesOf(partOf(bench, FERN))).toBeLessThan(1024);
    expect(bench.draws.pages()).toEqual([
      { tendy: FERN, page: NOTES, format: "scripted", revision: 1 },
    ]);
    expect(bench.draws.files()).toEqual(
      new Set(["a".repeat(64), "b".repeat(64)]),
    );
  });

  test("they stand after the state is closed and opened again", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("kept"), byTendy(FERN));
    const again = await bench.restart();
    expect(again.draws.drawn()).toEqual([
      {
        by: FERN,
        region: CANVAS,
        view: { kind: "page", tendy: FERN, page: NOTES },
        made: byTendy(FERN),
        at: START,
      },
    ]);
    expect(again.draws.pages()).toEqual([
      { tendy: FERN, page: NOTES, format: "markdown", revision: 1 },
    ]);
    expect(again.draws.read(FERN, NOTES)).toEqual({
      kind: "held",
      read: { revision: 1, body: md("kept") },
    });
  });

  test("a Tendy that is not live is not in the data, and is again once it is", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("kept"), byTendy(FERN));
    bench.live.splice(bench.live.indexOf(FERN), 1);
    const away = [bench.draws.drawn(), bench.draws.pages()];
    bench.live.push(FERN);
    expect(away).toEqual([[], []]);
    expect(bench.draws.drawn().map((one) => one.by)).toEqual([FERN]);
  });
});

describe("a page's revision", () => {
  const revisionOf = (bench: Bench, page: PageId): number | null =>
    bench.draws.pages().find((one) => one.page === page)?.revision ?? null;

  test("a page written with words that differ from the ones held takes the next number; the same words keep it", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("one"), byTendy(FERN));
    const first = revisionOf(bench, NOTES);
    await bench.draws.page(FERN, CANVAS, NOTES, md("two"), byTendy(FERN));
    const second = revisionOf(bench, NOTES);
    await bench.draws.page(FERN, CANVAS, NOTES, md("two"), byTendy(FERN));
    expect([first, second, revisionOf(bench, NOTES)]).toEqual([1, 2, 2]);
  });

  test("the same words in the other format are words that differ", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("<p>x</p>"), byTendy(FERN));
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      { kind: "html", html: "<p>x</p>" },
      byTendy(FERN),
    );
    expect(bench.draws.pages()).toEqual([
      { tendy: FERN, page: NOTES, format: "html", revision: 2 },
    ]);
  });

  test("one counter per Tendy: a page of another id takes the next number, and another Tendy counts on its own", async () => {
    const bench = await keptTwoCanvases();
    await bench.draws.page(FERN, CANVAS, NOTES, md("notes"), byTendy(FERN));
    await bench.draws.page(FERN, PLAN, LATER, md("later"), byTendy(FERN));
    await bench.draws.page(MOSS, CANVAS, NOTES, md("moss's"), byTendy(MOSS));
    expect(
      bench.draws.pages().map((one) => [one.tendy, one.page, one.revision]),
    ).toEqual([
      [FERN, NOTES, 1],
      [FERN, LATER, 2],
      [MOSS, NOTES, 1],
    ]);
  });

  test("a page dropped and later drawn again under the same id takes a higher number than it ever had, with the same words or not", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("same"), byTendy(FERN));
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("same, again"),
      byTendy(FERN),
    );
    await bench.draws.draw(FERN, CANVAS, prose("over it"), byTendy(FERN));
    const dropped = bench.draws.pages();
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("same, again"),
      byTendy(FERN),
    );
    expect(dropped).toEqual([]);
    expect(revisionOf(bench, NOTES)).toBe(3);
  });

  test("the numbers stand after the state is closed and opened again, and the next one follows on", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("one"), byTendy(FERN));
    await bench.draws.page(FERN, CANVAS, NOTES, md("two"), byTendy(FERN));
    const again = await bench.restart();
    const kept = revisionOf(again, NOTES);
    await again.draws.page(FERN, CANVAS, NOTES, md("three"), byTendy(FERN));
    expect([kept, revisionOf(again, NOTES)]).toEqual([2, 3]);
  });

  test("the counter goes with the part: once the part is gone, the Tendy counts from the start", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("one"), byTendy(FERN));
    await bench.draws.page(FERN, CANVAS, NOTES, md("two"), byTendy(FERN));
    await bench.writer.commit(() => new Map([[drawsKey(FERN), null]]));
    const gone = bench.draws.pages();
    await bench.draws.page(FERN, CANVAS, NOTES, md("one"), byTendy(FERN));
    expect([gone, revisionOf(bench, NOTES)]).toEqual([[], 1]);
  });
});

describe("one page's words are read by its Tendy and its id", () => {
  test("a page the Tendy shows now answers its words and its revision", async () => {
    const bench = await opened();
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      { kind: "html", html: "<h1>Plan</h1>" },
      byTendy(FERN),
    );
    expect(bench.draws.read(FERN, NOTES)).toEqual({
      kind: "held",
      read: { revision: 1, body: { kind: "html", html: "<h1>Plan</h1>" } },
    });
  });

  test("a page the Tendy does not show now is refused naming the Tendy and the page, whether it never drew it, drew over it or its region left the board", async () => {
    const bench = await opened();
    const never = bench.draws.read(FERN, NOTES);
    await bench.draws.page(FERN, CANVAS, NOTES, md("kept"), byTendy(FERN));
    await keepBoard(
      bench,
      FERN,
      boardOf([region("plan", 1, "garden.drawing")]),
    );
    const offBoard = bench.draws.read(FERN, NOTES);
    await keepBoard(bench, FERN, startingBoard("garden"));
    await bench.draws.draw(FERN, CANVAS, prose("over"), byTendy(FERN));
    const drawnOver = bench.draws.read(FERN, NOTES);
    const words = 'fern does not show a page "notes" now';
    expect([never, offBoard, drawnOver]).toEqual(
      [0, 1, 2].map(() => ({
        kind: "refused",
        refusal: { kind: { kind: "unknown", closest: [] }, why: words },
      })),
    );
  });

  test("a Tendy that has ended or is not live shows no page, and one not kept here is refused by its id", async () => {
    const bench = await opened();
    await bench.draws.page(MOSS, CANVAS, NOTES, md("kept"), byTendy(MOSS));
    bench.live.splice(bench.live.indexOf(MOSS), 1);
    const notLive = bench.draws.read(MOSS, NOTES);
    expect(
      [
        notLive,
        bench.draws.read(REED, NOTES),
        bench.draws.read(TendyId.spelled("t-none"), NOTES),
      ].map(why),
    ).toEqual([
      'moss does not show a page "notes" now',
      'reed has ended, so it shows no page "notes"',
      "no Tendy t-none is listed here",
    ]);
  });

  test("a part this version cannot read is refused in its words", async () => {
    const bench = await opened();
    await bench.writer.commit(
      () => new Map([[drawsKey(FERN), { draws: "a later shape" }]]),
    );
    expect(why(bench.draws.read(FERN, NOTES))).toBe(
      "fern's board keeps what it drew in a shape this version cannot read, so it is left as it is",
    );
  });
});

describe("only a region left to its Tendy is filled", () => {
  test("a region bound to garden.drawing is filled as the canvas is", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([region("plan", 1, "garden.drawing")]),
    );
    const answer = await bench.draws.draw(
      FERN,
      PLAN,
      prose("drawn"),
      byTendy(FERN),
    );
    expect([answer.kind, bench.draws.drawn().map((one) => one.region)]).toEqual(
      ["done", [PLAN]],
    );
  });

  test("a region not on the board, or bound to something else, is refused naming the regions the Tendy can fill", async () => {
    const bench = await opened();
    const missing = await bench.draws.page(
      FERN,
      PLAN,
      NOTES,
      md("x"),
      byTendy(FERN),
    );
    const other = await bench.draws.draw(FERN, ASKS, prose("x"), byTendy(FERN));
    expect(why(missing)).toBe(
      `fern's board has no region "plan" left to fern to fill: fern can fill canvas`,
    );
    expect(why(other)).toBe(
      `fern's board has no region "asks" left to fern to fill: fern can fill canvas`,
    );
    expect([partOf(bench, FERN), bench.touches()]).toEqual([null, 0]);
  });

  test("a board with no such region is refused saying so", async () => {
    const bench = await opened();
    const answer = await bench.draws.page(
      HOME,
      CANVAS,
      NOTES,
      md("x"),
      byTendy(HOME),
    );
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `home's board has no region for home to fill, so "canvas" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`,
      },
    });
  });

  test("a region only proposed is not yet the board's, and the refusal names the press the person has left to make", async () => {
    const bench = await opened();
    const board: GardenBoard = {
      places: [],
      template: { id: "drawn", regions: [] },
      proposals: [
        {
          id: "p1",
          by: { kind: "person" },
          at: new Date(FAKE_START).toISOString(),
          edit: { kind: "add", region: region("canvas", 1, "garden.canvas") },
        },
      ],
    };
    await keepBoard(bench, FERN, board);
    expect(
      why(await bench.draws.draw(FERN, CANVAS, prose("x"), byTendy(FERN))),
    ).toBe(
      `"canvas" is a change to fern's board that waits on the person, so it cannot be filled yet: it can once the person presses Keep on it, or "Lock layout" on the board`,
    );
  });

  test("a card the Tendy proposed is filled while it waits on the person, and is drawn with its page; one the person or another Tendy proposed is refused as before", async () => {
    const bench = await opened();
    const pantry = RegionId.spelled("pantry");
    const proposedBy = (
      by: Proposer,
      id: string,
    ): GardenBoard["proposals"][number] => ({
      id,
      by,
      at: START,
      edit: {
        kind: "add",
        region: { ...region(id, 2, "garden.canvas"), title: "Pantry" },
      },
    });
    await keepBoard(bench, FERN, {
      places: [],
      template: { id: "drawn", regions: [] },
      proposals: [
        proposedBy({ kind: "tendy", tendy: FERN }, "pantry"),
        proposedBy({ kind: "tendy", tendy: MOSS }, "attic"),
        proposedBy({ kind: "person" }, "cellar"),
      ],
    });
    const paged = await bench.draws.page(
      FERN,
      pantry,
      NOTES,
      md("Flour and oats."),
      byTendy(FERN),
    );
    const others = [
      await bench.draws.draw(
        FERN,
        RegionId.spelled("attic"),
        prose("x"),
        byTendy(FERN),
      ),
      await bench.draws.draw(
        FERN,
        RegionId.spelled("cellar"),
        prose("x"),
        byTendy(FERN),
      ),
    ];
    expect([
      paged,
      bench.draws.drawn().map((one) => [one.by, one.region, one.view]),
      bench.draws.pages().map((one) => one.page),
      others.map(why),
    ]).toEqual([
      pagedAnswer(NOTES, pantry),
      [[FERN, pantry, { kind: "page", tendy: FERN, page: NOTES }]],
      [NOTES],
      ["attic", "cellar"].map(
        (id) =>
          `"${id}" is a change to fern's board that waits on the person, so it cannot be filled yet: it can once the person presses Keep on it, or "Lock layout" on the board`,
      ),
    ]);
  });

  test("Keep leaves the card the Tendy proposed as it was drawn, page and all; Drop leaves nothing of what it drew there, and the card proposed again comes back empty", async () => {
    const bench = await opened();
    const layouts = boards({
      writer: bench.writer,
      world: bench.fake.world,
      root: () => HOME,
      place: (tendy) => bench.places.get(tendy) ?? { kind: "unknown" },
      catalogue: () => sourcesOnly(CORE_SOURCES),
      touched: () => {},
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    const PANTRY = RegionId.spelled("pantry");
    const ATTIC = RegionId.spelled("attic");
    const adding = (
      id: string,
      row: number,
    ): GardenBoard["proposals"][number] => ({
      id,
      by: { kind: "tendy", tendy: FERN },
      at: START,
      edit: { kind: "add", region: region(id, row, "garden.canvas") },
    });
    const empty: GardenBoard = {
      places: [],
      template: { id: "drawn", regions: [] },
      proposals: [],
    };
    await keepBoard(bench, FERN, {
      ...empty,
      proposals: [adding("pantry", 1), adding("attic", 2)],
    });
    await bench.draws.page(
      FERN,
      PANTRY,
      NOTES,
      md("Flour and oats."),
      byTendy(FERN),
    );
    await bench.draws.page(FERN, ATTIC, LATER, md("Old lamps."), byTendy(FERN));
    const fern = { kind: "tendy", tendy: FERN } as const;
    const kept = await layouts.keep(fern, "pantry");
    const dropped = await layouts.drop(fern, "attic");
    const left = partOf(bench, FERN);
    await keepBoard(bench, FERN, {
      places: [],
      template: {
        id: "drawn",
        regions: [region("pantry", 1, "garden.canvas")],
      },
      proposals: [adding("attic", 2)],
    });
    expect([
      kept.kind,
      dropped.kind,
      bench.draws.drawn().map((one) => one.region),
      bench.draws.pages().map((one) => one.page),
      JSON.stringify(left).includes("Old lamps."),
      JSON.stringify(left).includes(ATTIC),
    ]).toEqual(["changed", "changed", [PANTRY], [NOTES], false, false]);
  });

  const readdedPantry = async (
    drawnSince: boolean,
  ): Promise<{ readonly dropped: string; readonly back: Bench }> => {
    const bench = await opened();
    const layouts = boards({
      writer: bench.writer,
      world: bench.fake.world,
      root: () => HOME,
      place: (tendy) => bench.places.get(tendy) ?? { kind: "unknown" },
      catalogue: () => sourcesOnly(CORE_SOURCES),
      touched: () => {},
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    const pantry = region("pantry", 1, "garden.canvas");
    await keepBoard(bench, FERN, boardOf([pantry]));
    await bench.draws.page(
      FERN,
      RegionId.spelled("pantry"),
      NOTES,
      md("Kept flour."),
      byTendy(FERN),
    );
    bench.fake.clock.advance(60_000);
    await keepBoard(bench, FERN, boardOf([]));
    bench.fake.clock.advance(60_000);
    await keepBoard(bench, FERN, {
      places: [],
      template: { id: "drawn", regions: [] },
      proposals: [
        {
          id: "again",
          by: { kind: "tendy", tendy: FERN },
          at: new Date(bench.fake.clock.now()).toISOString(),
          edit: { kind: "add", region: pantry },
        },
      ],
    });
    bench.fake.clock.advance(60_000);
    if (drawnSince)
      await bench.draws.page(
        FERN,
        RegionId.spelled("pantry"),
        LATER,
        md("New jars."),
        byTendy(FERN),
      );
    const dropped = await layouts.drop({ kind: "tendy", tendy: FERN }, "again");
    await keepBoard(bench, FERN, boardOf([pantry]));
    return { dropped: dropped.kind, back: bench };
  };

  test("a region drawn in is not taken off the board: it stays, with what is drawn there, and the refusal says to erase the drawing first", async () => {
    const bench = await opened();
    const layouts = boards({
      writer: bench.writer,
      world: bench.fake.world,
      root: () => HOME,
      place: (tendy) => bench.places.get(tendy) ?? { kind: "unknown" },
      catalogue: () => sourcesOnly(CORE_SOURCES),
      touched: () => {},
      forget: forgotten,
      drawnIn,
      proposed: () => {},
    });
    await keepBoard(
      bench,
      FERN,
      boardOf([region("canvas", 1, "garden.canvas")]),
    );
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("Flour and oats."),
      byTendy(FERN),
    );
    const removed = await layouts.remove(FERN, "canvas");
    expect([
      removed,
      layouts.read(FERN),
      bench.draws.drawn().map((one) => one.region),
    ]).toEqual([
      {
        kind: "refused",
        reasons: [
          "canvas holds a drawing, so it stays on the board: erase with kind drawn to erase what is drawn there",
        ],
      },
      {
        kind: "board",
        kept: [region("canvas", 1, "garden.canvas")],
        shown: [region("canvas", 1, "garden.canvas")],
      },
      [CANVAS],
    ]);
  });

  const bodyOf = (held: PageHeld): PageBody | string =>
    held.kind === "held" ? held.read.body : held.refusal.why;

  test("Drop on a card the Tendy proposed again leaves the drawing it had kept there before, with its page", async () => {
    const { dropped, back } = await readdedPantry(false);
    expect([
      dropped,
      back.draws.drawn().map((one) => one.region),
      back.draws.pages().map((one) => one.page),
      bodyOf(back.draws.read(FERN, NOTES)),
    ]).toEqual([
      "changed",
      [RegionId.spelled("pantry")],
      [NOTES],
      md("Kept flour."),
    ]);
  });

  test("a card proposed again over a kept drawing holds one drawing, so Drop leaves what the Tendy drew on it since rather than lose the region's drawing", async () => {
    const { dropped, back } = await readdedPantry(true);
    expect([
      dropped,
      back.draws.drawn().map((one) => one.region),
      back.draws.pages().map((one) => one.page),
      bodyOf(back.draws.read(FERN, LATER)),
    ]).toEqual([
      "changed",
      [RegionId.spelled("pantry")],
      [LATER],
      md("New jars."),
    ]);
  });

  test("the regions a comment may be on are the ones the board shows, a proposed one with its title included, and a dropped one is gone", async () => {
    const bench = await opened();
    const proposed: GardenBoard = {
      places: [],
      template: { id: "drawn", regions: [region("plan", 1, "garden.drawing")] },
      proposals: [
        {
          id: "p1",
          by: { kind: "person" },
          at: new Date(FAKE_START).toISOString(),
          edit: {
            kind: "add",
            region: {
              ...region("pantry", 2, "garden.canvas"),
              title: "Pantry",
            },
          },
        },
      ],
    };
    await keepBoard(bench, FERN, proposed);
    const waiting = bench.draws.regions(FERN);
    await keepBoard(bench, FERN, { ...proposed, proposals: [] });
    expect([
      waiting.map((one) => [one.id, one.title]),
      bench.draws.regions(FERN).map((one) => one.id),
    ]).toEqual([
      [
        ["plan", null],
        ["pantry", "Pantry"],
      ],
      ["plan"],
    ]);
  });

  test("a layout that removes the region stops sending its draw and page; the kept draw stays, and is sent again once the region is back", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("kept"), byTendy(FERN));
    const part = partOf(bench, FERN);
    await keepBoard(
      bench,
      FERN,
      boardOf([region("plan", 1, "garden.drawing")]),
    );
    const gone = [
      bench.draws.drawn(),
      bench.draws.pages(),
      partOf(bench, FERN),
    ];
    await keepBoard(bench, FERN, startingBoard("garden"));
    expect(gone).toEqual([[], [], part]);
    expect(bench.draws.drawn().map((one) => one.region)).toEqual([CANVAS]);
  });

  test("a Tendy that has ended or is not kept here fills nothing", async () => {
    const bench = await opened();
    const ended = await bench.draws.page(
      REED,
      CANVAS,
      NOTES,
      md("x"),
      byTendy(REED),
    );
    const unknown = await bench.draws.page(
      TendyId.spelled("t-none"),
      CANVAS,
      NOTES,
      md("x"),
      byTendy(TendyId.spelled("t-none")),
    );
    expect([why(ended), why(unknown)]).toEqual([
      "reed has ended, so its board is not filled",
      "no Tendy t-none is kept here, so it has no board to fill",
    ]);
    expect(bench.touches()).toBe(0);
  });
});

describe("the limits", () => {
  test("a page that names its own colours, or shows more words than a board is for, is refused in the check's words and nothing of it is kept, html, scripted and markdown alike; the same page in Tend's tones and folds is kept", async () => {
    const bench = await opened();
    const bodies: readonly PageBody[] = [
      { kind: "html", html: `<div style="background:#fdf6e3">Alder</div>` },
      {
        kind: "scripted",
        html: `<svg><rect fill="lightblue"/></svg>`,
        presses: [],
        tells: false,
      },
      md(
        Array.from(
          { length: 30 },
          () =>
            "- Birch waits on Cedar and on the second lane today, and Rowan after it",
        ).join("\n"),
      ),
    ];
    const answers = await Promise.all(
      bodies.map((body, at) =>
        bench.draws.page(
          FERN,
          CANVAS,
          PageId.spelled(`p${at}`),
          body,
          byTendy(FERN),
        ),
      ),
    );
    const kept = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      {
        kind: "html",
        html: `<div class="tone-good" style="border:1px solid var(--tone-good-edge)">Alder</div><details><summary>Birch</summary><p>Cedar</p></details>`,
      },
      byTendy(FERN),
    );
    expect([
      ...answers.map(why),
      kept.kind,
      bench.draws.pages().map((one) => one.page),
    ] as readonly unknown[]).toEqual([
      ...bodies.map((body, at) => pageBodyRefusal(`p${at}`, body)),
      "done",
      [NOTES],
    ]);
    expect(answers.map(why).every((one) => one.startsWith("page p"))).toBe(
      true,
    );
  });

  test("a kept page whose redraw is refused is read back as it was, and the refusal says the page on the board stays as it was", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("# Plan"), byTendy(FERN));
    const essay = md(
      Array.from(
        { length: 30 },
        () =>
          "- Birch waits on Cedar and on the second lane today, and Rowan after it",
      ).join("\n"),
    );
    const redrawn = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      essay,
      byTendy(FERN),
    );
    expect([
      why(redrawn),
      bench.draws.read(FERN, NOTES),
    ] as readonly unknown[]).toEqual([
      `${pageBodyRefusal("notes", essay)}. Page notes on your board stays as it was until a draw of it is kept`,
      { kind: "held", read: { revision: 1, body: md("# Plan") } },
    ]);
  });

  test("a page body of 131,072 characters is kept, and one more is refused saying to keep on it only what is true now", async () => {
    const bench = await opened();
    const at = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("x".repeat(PAGE_CHARS)),
      byTendy(FERN),
    );
    const over = await bench.draws.page(
      FERN,
      CANVAS,
      LATER,
      { kind: "html", html: "x".repeat(PAGE_CHARS + 1) },
      byTendy(FERN),
    );
    expect(at.kind).toBe("done");
    expect(why(over)).toBe(
      `page later has 131073 characters, and a page holds at most 131072: keep on it only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written on a page`,
    );
    expect(bench.draws.pages().map((one) => one.page)).toEqual([NOTES]);
  });

  test("a view of 131,072 characters as JSON is kept, and one more is refused", async () => {
    const bench = await opened();
    const sized = (chars: number): View =>
      prose("x".repeat(chars - JSON.stringify(prose("")).length));
    const at = await bench.draws.draw(
      FERN,
      CANVAS,
      sized(VIEW_CHARS),
      byTendy(FERN),
    );
    const over = await bench.draws.draw(
      FERN,
      CANVAS,
      sized(VIEW_CHARS + 1),
      byTendy(FERN),
    );
    expect(at.kind).toBe("done");
    expect(why(over)).toBe(
      `the view for canvas has 131073 characters as JSON, and a view holds at most 131072: keep in it only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written in a view`,
    );
  });

  test("2 MiB is all one Tendy keeps: a fill that lands on it is kept, and one character more is refused saying to keep on its pages and views only what is true now", async () => {
    const bench = await opened();
    const many = Array.from({ length: 17 }, (_, at) =>
      region(`r${at}`, at + 1, "garden.canvas"),
    );
    await keepBoard(bench, FERN, boardOf(many));
    for (const [at] of many.slice(0, 15).entries())
      await bench.draws.page(
        FERN,
        RegionId.spelled(`r${at}`),
        PageId.spelled(`p${at}`),
        md("x".repeat(PAGE_CHARS)),
        byTendy(FERN),
      );
    await bench.draws.page(
      FERN,
      RegionId.spelled("r15"),
      LATER,
      md(""),
      byTendy(FERN),
    );
    const left = TENDY_BYTES - bytesOf(partOf(bench, FERN));
    const at = await bench.draws.page(
      FERN,
      RegionId.spelled("r15"),
      LATER,
      md("x".repeat(left)),
      byTendy(FERN),
    );
    const size = bytesOf(partOf(bench, FERN));
    const over = await bench.draws.page(
      FERN,
      RegionId.spelled("r15"),
      LATER,
      md("x".repeat(left + 1)),
      byTendy(FERN),
    );
    expect([at.kind, size]).toEqual(["done", TENDY_BYTES]);
    expect(why(over)).toBe(
      `fern's board would keep 2097153 bytes, and a Tendy keeps at most 2097152 (2 MiB): keep on its pages and views only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written on a page or in a view`,
    );
  });
});

describe("a drawing says what made it", () => {
  const pressing = (tool: string): View => ({
    kind: "stack",
    items: [
      { kind: "prose", markdown: "ready" },
      { kind: "press", label: "Ship", tool, input: {}, open: [], glyph: null },
    ],
  });
  const sent = {
    region: CANVAS,
    at: 0,
    label: "Ship",
    tool: "pr.merge",
    input: {},
  };
  const loaded = () => ({});

  test("a Tendy's draw and page name that Tendy, and a toolkit's code drawing on its garden's board names the toolkit, and stays so after a restart", async () => {
    const bench = await opened();
    await bench.draws.draw(FERN, CANVAS, prose("fern's"), byTendy(FERN));
    await bench.draws.draw(
      MOSS,
      CANVAS,
      prose("the notes toolkit's"),
      NOTES_KIT,
    );
    const again = await bench.restart();
    expect(again.draws.drawn().map((one) => [one.by, one.made])).toEqual([
      [FERN, byTendy(FERN)],
      [MOSS, NOTES_KIT],
    ]);
  });

  test("a page a toolkit's tool puts up on a Tendy's board names that toolkit, beside one the Tendy put up itself, and both stay so after a restart", async () => {
    const bench = await opened();
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("the notes toolkit's"),
      NOTES_KIT,
    );
    await bench.draws.page(MOSS, CANVAS, NOTES, md("moss's"), byTendy(MOSS));
    const again = await bench.restart();
    expect(
      again.draws.drawn().map((one) => [one.by, one.view.kind, one.made]),
    ).toEqual([
      [FERN, "page", NOTES_KIT],
      [MOSS, "page", byTendy(MOSS)],
    ]);
  });

  test("a drawing and a page kept in the shape this version wrote before, each naming a Tendy, read unchanged", async () => {
    const bench = await opened();
    const kept = {
      revision: 1,
      draws: [
        {
          region: "canvas",
          view: prose("fern's"),
          made: { kind: "tendy", tendy: FERN },
        },
        {
          region: "plan",
          view: { kind: "page", tendy: FERN, page: "notes" },
          made: { kind: "tendy", tendy: FERN },
        },
      ],
      pages: [{ page: "notes", body: md("notes"), revision: 1 }],
    };
    await keepBoard(
      bench,
      FERN,
      boardOf([
        region("canvas", 1, "garden.canvas"),
        region("plan", 2, "garden.drawing"),
      ]),
    );
    await bench.writer.commit(() => new Map([[drawsKey(FERN), kept]]));
    const again = await bench.restart();
    expect([again.draws.drawn(), again.draws.pages()]).toEqual([
      [
        {
          by: FERN,
          region: CANVAS,
          view: prose("fern's"),
          made: byTendy(FERN),
          at: null,
        },
        {
          by: FERN,
          region: PLAN,
          view: { kind: "page", tendy: FERN, page: NOTES },
          made: byTendy(FERN),
          at: null,
        },
      ],
      [{ tendy: FERN, page: NOTES, format: "markdown", revision: 1 }],
    ]);
  });

  test("a drawing kept before drawings kept their time, drawn again the same, takes the time of that draw", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([region("canvas", 1, "garden.canvas")]),
    );
    await bench.writer.commit(
      () =>
        new Map([
          [
            drawsKey(FERN),
            {
              revision: 1,
              draws: [
                {
                  region: "canvas",
                  view: prose("fern's"),
                  made: { kind: "tendy", tendy: FERN },
                },
              ],
              pages: [],
            },
          ],
        ]),
    );
    const again = await bench.restart();
    again.fake.clock.advance(60_000);
    await again.draws.draw(FERN, CANVAS, prose("fern's"), byTendy(FERN));
    expect(again.draws.drawn().map((one) => one.at)).toEqual([
      new Date(again.fake.clock.now()).toISOString(),
    ]);
  });

  test("a press is held as drawn by what made the drawing it is in", async () => {
    const bench = await opened();
    await bench.draws.draw(FERN, CANVAS, pressing("pr.merge"), byTendy(FERN));
    await bench.draws.draw(MOSS, CANVAS, pressing("pr.merge"), NOTES_KIT);
    const held = [
      bench.draws.press(FERN, sent, loaded),
      bench.draws.press(MOSS, sent, loaded),
    ];
    expect(
      held.map((one) => (one.kind === "held" ? one.drawnBy : one.answer)),
    ).toEqual([byTendy(FERN), NOTES_KIT]);
  });

  test("a drawing kept before drawings named their maker reads, with its maker unknown, and so does a press in it", async () => {
    const bench = await opened();
    await bench.writer.commit(
      () =>
        new Map([
          [
            drawsKey(FERN),
            {
              revision: 0,
              draws: [{ region: "canvas", view: pressing("pr.merge") }],
              pages: [],
            },
          ],
        ]),
    );
    const held = bench.draws.press(FERN, sent, loaded);
    expect([
      bench.draws.drawn(),
      held.kind === "held" ? held.drawnBy : held.answer,
    ]).toEqual([
      [
        {
          by: FERN,
          region: CANVAS,
          view: pressing("pr.merge"),
          made: { kind: "unknown" },
          at: null,
        },
      ],
      { kind: "unknown" },
    ]);
  });
});

describe("a kept drawing deeper than the board reads", () => {
  test("a drawing kept from before nested deeper than 16 views reads after a restart as a view the board does not read, in words, and the rest loads", async () => {
    const bench = await opened();
    let deep: Json = { kind: "prose", markdown: "deep" };
    for (let at = 0; at < 3000; at += 1)
      deep = { kind: "stack", items: [deep] };
    await bench.draws.draw(MOSS, CANVAS, prose("moss's"), byTendy(MOSS));
    await bench.writer.commit(
      () =>
        new Map([
          [
            drawsKey(FERN),
            {
              revision: 0,
              draws: [
                {
                  region: "canvas",
                  view: deep,
                  made: { kind: "tendy", tendy: FERN },
                },
              ],
              pages: [],
            },
          ],
        ]),
    );
    const again = await bench.restart();
    expect(again.draws.drawn().map((one) => [one.by, one.view])).toEqual([
      [
        FERN,
        {
          kind: "unknown",
          value:
            "a view nested more than 16 views deep, which the board does not read",
        },
      ],
      [MOSS, prose("moss's")],
    ]);
  });
});

describe("only what decodes is kept", () => {
  test("a view is kept as the protocol reads it: an entry it cannot read is kept as unknown", async () => {
    const bench = await opened();
    await bench.draws.draw(
      FERN,
      CANVAS,
      { kind: "heading", text: "no level" } as unknown as View,
      byTendy(FERN),
    );
    expect(bench.draws.drawn()[0]!.view).toEqual({
      kind: "unknown",
      value: { kind: "heading", text: "no level" },
    });
  });

  test("a page body that is neither html nor markdown is refused", async () => {
    const bench = await opened();
    const answer = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      { kind: "pdf", pdf: "x" } as unknown as PageBody,
      byTendy(FERN),
    );
    expect(
      answer.kind === "refused" &&
        answer.refusal.why.startsWith("page notes is not a page body:"),
    ).toBe(true);
    expect(partOf(bench, FERN)).toBeNull();
  });

  test("a kept part this version cannot read is left as it is: its draws are not sent, a new fill is refused in words, and it is reported once", async () => {
    const bench = await opened();
    await bench.draws.page(MOSS, CANVAS, NOTES, md("moss's"), byTendy(MOSS));
    await bench.writer.commit(
      () => new Map([[drawsKey(FERN), { draws: "a later shape" }]]),
    );
    const sent = bench.draws.drawn().map((one) => one.by);
    bench.draws.pages();
    const refused = await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      md("x"),
      byTendy(FERN),
    );
    expect(sent).toEqual([MOSS]);
    expect(why(refused)).toBe(
      "fern's board keeps what it drew in a shape this version cannot read, so it is left as it is",
    );
    expect(partOf(bench, FERN)).toEqual({ draws: "a later shape" });
    expect(bench.reports).toEqual([
      "fern's board keeps what it drew in a shape this version cannot read, so it is left as it is",
    ]);
  });
});

const keptTwoCanvases = async (): Promise<Bench> => {
  const bench = await opened();
  await keepBoard(
    bench,
    FERN,
    boardOf([
      region("canvas", 1, "garden.canvas"),
      region("plan", 2, "garden.drawing"),
    ]),
  );
  return bench;
};

describe("what a page's script may send its Tendy", () => {
  const scripted = (tells: boolean): PageBody => ({
    kind: "scripted",
    html: "<p>Pick one</p>",
    presses: [],
    tells,
  });

  test("a region holding a scripted page drawn to send words names that page, and nothing else does: no page, a view, an html page, a page drawn without words, another Tendy's region", async () => {
    const bench = await opened();
    const told = () =>
      [bench.draws.told(FERN, CANVAS), bench.draws.told(MOSS, CANVAS)].map(
        (one) => (one.kind === "page" ? one.page : why(one.answer)),
      );
    const empty = told();
    await bench.draws.draw(FERN, CANVAS, prose("one"), byTendy(FERN));
    const view = told();
    await bench.draws.page(
      FERN,
      CANVAS,
      NOTES,
      { kind: "html", html: "<p>x</p>" },
      byTendy(FERN),
    );
    const html = told();
    await bench.draws.page(FERN, CANVAS, NOTES, scripted(false), byTendy(FERN));
    const silent = told();
    await bench.draws.page(FERN, CANVAS, NOTES, scripted(true), byTendy(FERN));
    const telling = told();
    const none =
      "canvas on fern's board holds no page now, so nothing in it can send fern words";
    const moss =
      "canvas on moss's board holds no page now, so nothing in it can send moss words";
    const unsent =
      "page notes in canvas was not drawn to send fern words, so nothing was sent";
    expect([empty, view, html, silent, telling]).toEqual([
      [none, moss],
      [none, moss],
      [unsent, moss],
      [unsent, moss],
      [NOTES, moss],
    ]);
  });
});

describe("the name of the region a page is shown in", () => {
  test("a page is named by its region's title, and by its own name when the region has none or no region shows it", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([
        region("canvas", 1, "garden.canvas"),
        { ...region("plan", 2, "garden.drawing"), title: "Sketch" },
      ]),
    );
    await bench.draws.page(FERN, PLAN, LATER, md("door"), byTendy(FERN));
    await bench.draws.page(FERN, CANVAS, NOTES, md("notes"), byTendy(FERN));
    expect([
      bench.draws.regionName(FERN, LATER),
      bench.draws.regionName(FERN, NOTES),
      bench.draws.regionName(FERN, PageId.spelled("gone")),
      bench.draws.regionName(MOSS, LATER),
    ]).toEqual(["Sketch", "notes", "gone", "later"]);
  });

  test("naming a page reads only its own Tendy's board, so another Tendy's unreadable part is not reported", async () => {
    const bench = await opened();
    await bench.draws.page(FERN, CANVAS, NOTES, md("notes"), byTendy(FERN));
    await bench.writer.commit(
      () => new Map([[drawsKey(MOSS), { draws: "a later shape" }]]),
    );
    expect([bench.draws.regionName(FERN, NOTES), bench.reports]).toEqual([
      "notes",
      [],
    ]);
  });

  test("a page shown in two regions is named by the first of them in board order", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([
        { ...region("plan", 1, "garden.drawing"), title: "Sketch" },
        region("canvas", 2, "garden.canvas"),
      ]),
    );
    await bench.draws.page(FERN, CANVAS, LATER, md("door"), byTendy(FERN));
    await bench.draws.page(FERN, PLAN, LATER, md("door"), byTendy(FERN));
    expect(bench.draws.regionName(FERN, LATER)).toBe("Sketch");
  });

  test("a page whose region now shows another page is named by its own name", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([
        region("canvas", 1, "garden.canvas"),
        { ...region("plan", 2, "garden.drawing"), title: "Sketch" },
      ]),
    );
    await bench.draws.page(FERN, PLAN, LATER, md("door"), byTendy(FERN));
    await bench.draws.page(FERN, PLAN, NOTES, md("notes"), byTendy(FERN));
    expect([
      bench.draws.regionName(FERN, LATER),
      bench.draws.regionName(FERN, NOTES),
    ]).toEqual(["later", "Sketch"]);
  });

  test("a region whose title is empty or only spaces has no title, so the page is named by its own name", async () => {
    const bench = await opened();
    await keepBoard(
      bench,
      FERN,
      boardOf([
        { ...region("canvas", 1, "garden.canvas"), title: "" },
        { ...region("plan", 2, "garden.drawing"), title: "   " },
      ]),
    );
    await bench.draws.page(FERN, CANVAS, NOTES, md("notes"), byTendy(FERN));
    await bench.draws.page(FERN, PLAN, LATER, md("door"), byTendy(FERN));
    expect([
      bench.draws.regionName(FERN, NOTES),
      bench.draws.regionName(FERN, LATER),
    ]).toEqual(["notes", "later"]);
  });
});
