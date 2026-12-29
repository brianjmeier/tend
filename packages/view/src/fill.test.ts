import { describe, expect, test } from "bun:test";

import {
  PAUSED,
  tendJobId,
  questionsOf,
  withQuestions,
  addRegion,
  CallId,
  ComponentId,
  decodeWith,
  listed,
  lockedBoard,
  own,
  PageId,
  RegionId,
  RoleId,
  TendyId,
  ToolkitId,
  type GardenBoard,
  type Proposal,
  type Region,
  type Shape,
  type Subject,
  type View,
  type WaitingCall,
  type Json,
  pressesOf,
  type MachineEntry,
  type NewHome,
  NEW_HOME_UNSAID,
  type MachineLink,
  type ProgramFound,
  type TendyHolds,
  type SourceRead,
  type MoveWaiting,
} from "../../protocol/src/index";
import {
  BACKYARD,
  backyardsFixture,
  CATALOGUE,
  snoozedFixture,
  wokenIn,
  FIXTURE_AT,
  FIXTURE_NOW,
  fixture,
  FLOW,
  gardenerInsideFixture,
  HAZEL,
  LEASES,
  LEASES_VALUE,
  waitsBehindDetailsFixture,
} from "./fake";
import { piecesOf, type Piece } from "./press";
import {
  fillBoard,
  gardenFactsOf,
  failedHeld,
  listWaits,
  gardenPathOf,
  gardenTreeOf,
  tendyRowOf,
  homeKnownOf,
  waitingPoseOf,
  stateWordsOf,
  staysWords,
  linkedWith,
  linkedWithout,
  setUpMachinesOf,
  setUpOf,
  type ProgramsRead,
  type SetUp,
  type SetUpReads,
} from "./fill";
import { laddersFor } from "./set-up";
import {
  boardOf,
  isTroubleView,
  waitingLinesOf,
  type AskView,
  type Board,
  type Data,
  type Drawn,
  type ShapeViews,
  type TendyRowView,
  type SourceView,
} from "./index";
import { startingBoard } from "../../protocol/test-support/garden-boards";
import { boardOffered, offeredBy, DONE_ON_THE_COMPUTER } from "./offered";
import { PHONE_CALLS } from "../../protocol/src/phone";
import { BuildId } from "../../protocol/src/health";
import { regionPresses } from "../../tend/src/press";
import { KIT_VERSION } from "../../kit/src/version";

const JUNIPER = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");
const TIDAL_WREN = TendyId.spelled("t-tidal-wren");
const QUIET_HERON = TendyId.spelled("t-quiet-heron");
const CALM_MOTH = TendyId.spelled("t-calm-moth");
const DUSK_OTTER = TendyId.spelled("t-dusk-otter");
const FERN = TendyId.spelled("t-fern");
const EMBER = TendyId.spelled("t-ember");
const REED = TendyId.spelled("t-reed");
const STILL_SEDGE = TendyId.spelled("t-still-sedge");
const PALE_RUSH = TendyId.spelled("t-pale-rush");

const HOME: Subject = { kind: "home" };
const opened = (tendy: TendyId): Subject => ({ kind: "tendy", tendy });

const filled = (data: Data, subject: Subject): Board =>
  fillBoard(subject, boardOf(data, subject)!, data, FIXTURE_NOW);

const onBoard = (data: Data, tendy: TendyId, board: GardenBoard): Data => ({
  ...data,
  tendies: data.tendies.map((each) =>
    each.id === tendy ? { ...each, board } : each,
  ),
});

const withRegions = (
  board: GardenBoard,
  regions: readonly Region[],
): GardenBoard =>
  lockedBoard(
    regions.reduce((template, region) => {
      const outcome = addRegion(template, region, CATALOGUE);
      if (outcome.kind === "refused")
        throw new Error(outcome.reasons.join("\n"));
      return outcome.template;
    }, board.template),
  );

const regionAt = (
  id: string,
  component: Region["component"],
  source: string,
): Region => ({
  id,
  title: null,
  component,
  source: own(source),
});

const pairedOf = (board: Board, region: string) => {
  const found = board.regions.find((each) => each.region.id === region);
  if (found === undefined) throw new Error(`${board.id} draws no ${region}.`);
  return found;
};

const viewOf = <S extends Shape>(
  board: Board,
  region: string,
  shape: S,
): ShapeViews[S] => {
  const found = pairedOf(board, region).view;
  if (found === null || found.shape !== shape)
    throw new Error(`${region} shows no ${shape}.`);
  return found.view as ShapeViews[S];
};

const startedRows = (
  data: Data,
  tendy: TendyId,
  now: number,
): readonly TendyRowView[] => {
  const listing = onBoard(
    data,
    tendy,
    withRegions(boardOf(data, opened(tendy))!, [
      regionAt("started", "tendies-started", "garden.tendies"),
    ]),
  );
  return viewOf(
    fillBoard(opened(tendy), boardOf(listing, opened(tendy))!, listing, now),
    "started",
    "tendies",
  ).tendies;
};

const ids = (rows: readonly TendyRowView[]): readonly unknown[] =>
  rows.map((row) =>
    row.started.length === 0 ? row.id : [row.id, ids(row.started)],
  );

test("an idle snapshot shares views for just the current tick, even when the clock goes back", () => {
  const data = fixture();
  const board = boardOf(data, HOME)!;
  const read = (now: number) => ({
    tree: gardenTreeOf(data, now)!,
    row: tendyRowOf(data, now, MOSS)!,
    facts: gardenFactsOf(opened(MOSS), data, now),
    board: fillBoard(HOME, board, data, now),
  });
  const first = read(FIXTURE_NOW);
  const same = read(FIXTURE_NOW);
  const later = read(FIXTURE_NOW + 60_000);
  const back = read(FIXTURE_NOW);
  for (const key of ["tree", "row", "facts", "board"] as const) {
    expect(same[key]).toBe(first[key]);
    expect(back[key]).not.toBe(first[key]);
  }
  expect(back).toEqual(first);
  expect(first.row.age).toBe("10m");
  expect(later.row.age).toBe("11m");
  expect(later.facts.details.state).toContain("11m");
  expect(later.tree.gardens[0]!.moves).toBe(later.row.moves);
  expect(viewOf(later.board, "gardens", "tendies").tendies[0]!.age).toBe("11m");
});

describe("the board filled for Home", () => {
  const data = fixture();
  const home = filled(data, HOME);

  test("is Home's Tendy's board, its regions in their order, every core source bound", () => {
    expect(home.of).toBe(JUNIPER);
    expect(home.id).toBe("board.home");
    expect(home.regions.map(({ region }) => region.id)).toEqual([
      "gardens",
      "asks",
      "looks",
      "databases",
    ]);
    expect(home.layout).toEqual({ kind: "locked" });
    expect(ids(viewOf(home, "gardens", "tendies").tendies)).toEqual([
      [MOSS, [TIDAL_WREN, [QUIET_HERON, [CALM_MOTH]], DUSK_OTTER, REED]],
      [FERN, [EMBER]],
    ]);
  });

  test("lists every Tendy's asks, keyed by ask, with lettered options, and none of the names or calls of Tendies further in; a Tendy's own one-question ask sends on a pick and can be cleared", () => {
    expect(viewOf(home, "asks", "asks")).toEqual({
      calls: [
        {
          key: "ask-cap",
          ask: CallId.spelled("ask-cap"),
          who: {
            id: TIDAL_WREN,
            name: "Linden",
            role: "Fixer",
            palette: "role-2",
            garden: "Moss",
          },
          at: "41m",
          version: 2,
          holdsUp: "the rate limiter and the plans page",
          changed:
            "Changed 10m ago: A cap per user was measured too costly at scale, so a cap per plan replaces it",
          overdue: null,
          title: "Cap per endpoint, or per plan?",
          line: "Cap per endpoint, or per plan?",
          why: "The rate limiter takes one cap.",
          wordsDrawn: "linked",
          wants: { kind: "answer" },
          questions: [
            {
              asides: "offered",
              key: "ask-cap-0",
              words: "Cap per endpoint, or per plan?",
              options: [
                {
                  key: "A",
                  label: "Per endpoint",
                  consequence: "Each endpoint gets its own limit.",
                  lean: true,
                },
                {
                  key: "B",
                  label: "Per plan",
                  consequence: "One limit covers every call a plan makes.",
                  lean: false,
                },
              ],
              several: false,
              ownWords: "each option",
              settings: null,
            },
          ],
          forAll: [],
          sendsOnPick: true,
          raisedBy: "itself",
          clear: {
            act: { kind: "dismiss", ask: CallId.spelled("ask-cap") },
            word: "Clear",
            says: "Clear without answering: Linden is told you cleared it",
            asks: {
              title: "Clear Linden's question?",
              body: "It closes for good, and Linden is told you will not answer it.",
            },
          },
          clearAll: null,
          open: {
            kind: "ask",
            tendy: TIDAL_WREN,
            ask: CallId.spelled("ask-cap"),
          },
          argument: null,
          waitsFor: null,
          wentAheadOn: null,
        },
        expect.objectContaining({
          key: "ask-gate",
          who: expect.objectContaining({ id: CALM_MOTH, garden: "Rowan" }),
          at: "2h",
        }),
      ],
      waiting: [],
      none: "Nothing waits on you.",
    });
  });

  test("a Gardener inside Home's garden has the home starter board, and the Gardener is among the roles to pick", () => {
    const data = gardenerInsideFixture();
    expect([
      boardOf(data, opened(HAZEL)),
      data.roles
        .filter((role) => role.pickable)
        .map((role) => role.id)
        .includes(RoleId.spelled("gardener")),
    ]).toEqual([startingBoard("home"), true] as never);
  });

  test("what stays of a deleted Tendy is said in words: nothing, its commits in the named machine's clone or on the remote where an earlier version pushed them, its changes in the clone with or without commits, or its folder and what becomes of it", () => {
    expect([
      staysWords({ kind: "nothing" }, "devbox"),
      staysWords(
        { kind: "commits", ref: "refs/tend/commits/t-clover/4f1" },
        "devbox",
      ),
      staysWords(
        { kind: "commits", ref: "refs/tend/archive/t-clover/work" },
        "devbox",
      ),
      staysWords(
        {
          kind: "changes",
          ref: "refs/tend/changes/t-clover/t-clover",
          commits: null,
        },
        "devbox",
      ),
      staysWords(
        {
          kind: "changes",
          ref: "refs/tend/changes/t-clover/t-clover",
          commits: "refs/tend/commits/t-clover/4f1",
        },
        "devbox",
      ),
      staysWords(
        {
          kind: "checkout",
          at: "/worktrees/t-clover",
          why: "it stays as it is",
        },
        "devbox",
      ),
    ]).toEqual([
      "Nothing of it stays.",
      "Its commits that were never pushed can no longer be restored: they stay only at refs/tend/commits/t-clover/4f1 in the clone on devbox.",
      "Its commits stay at refs/tend/archive/t-clover/work on the remote, since Tend cannot remove them from there yet.",
      "Its changes that were not committed can no longer be restored: they stay only at refs/tend/changes/t-clover/t-clover in the clone on devbox.",
      "Its commits that were never pushed can no longer be restored: they stay only at refs/tend/commits/t-clover/4f1 in the clone on devbox. Its changes that were not committed can no longer be restored: they stay only at refs/tend/changes/t-clover/t-clover in the clone on devbox.",
      "Its folder is at /worktrees/t-clover: it stays as it is.",
    ]);
  });

  test("a region bound to a value a toolkit publishes draws what its Tendy's daemon lists it reads of that source", () => {
    const leases = LEASES_VALUE as {
      readonly from: string;
      readonly groups: readonly unknown[];
      readonly items: readonly {
        readonly id: string;
        readonly press: {
          readonly label: string;
          readonly tool: string;
          readonly input: object;
        };
      }[];
    };
    expect(pairedOf(home, "databases").view as unknown).toEqual({
      shape: "list",
      view: {
        from: leases.from,
        groups: leases.groups,
        items: leases.items.map((item, at) => ({
          reference: item.id,
          ...item,
          press: expect.objectContaining({
            at,
            label: item.press.label,
            tool: item.press.tool,
            input: item.press.input,
          }),
        })),
        on: { board: { kind: "home" }, region: RegionId.spelled("databases") },
        unpressed: null,
        here: true,
        read: {
          source: { name: "databases.leases", params: {} },
          at: FIXTURE_AT,
          failed: null,
          quiet: null,
        },
      },
    });
  });

  test("the waiting pose presents while anything waits on you and is quiet otherwise", () => {
    const calm: Data = {
      ...data,
      asks: [],
      waiting: [],
      tendies: data.tendies.map((tendy) =>
        tendy.state.kind === "waitingOnYou"
          ? { ...tendy, state: { kind: "idle" } }
          : tendy,
      ),
    };
    expect([waitingPoseOf(data), waitingPoseOf(calm)]).toEqual([
      "presenting",
      "quiet",
    ]);
  });

  test("its Tendy is named Home on the board and counts every Tendy", () => {
    const header = withRegions(boardOf(data, HOME)!, [
      regionAt("tendy", "tendy-header", "garden.tendy"),
    ]);
    expect(
      viewOf(filled(onBoard(data, JUNIPER, header), HOME), "tendy", "tendy"),
    ).toEqual({
      tendy: JUNIPER,
      name: "Home",
      palette: "home",
      role: null,
      facts: ["8 Tendies"],
      heard: null,
    });
  });

  test("what runs here counts only the Tendies growing in this garden, by the roles they wear, and leaves out roles none of them wear", () => {
    const running = withRegions(boardOf(data, HOME)!, [
      regionAt("running", "always-running", "garden.running"),
    ]);
    expect(
      viewOf(
        filled(onBoard(data, JUNIPER, running), HOME),
        "running",
        "running",
      ).items,
    ).toEqual([{ name: "Builder", line: "2 Tendies", tone: "plain" }]);
    expect(
      gardenFactsOf(opened(MOSS), data, FIXTURE_NOW).running.items,
    ).toEqual([
      { name: "Builder", line: "1 Tendy", tone: "plain" },
      { name: "Fixer", line: "3 Tendies", tone: "plain" },
    ]);
    expect(
      gardenFactsOf(opened(FERN), data, FIXTURE_NOW).running.items,
    ).toEqual([{ name: "Fixer", line: "1 Tendy", tone: "plain" }]);
    expect(
      gardenFactsOf(opened(TIDAL_WREN), data, FIXTURE_NOW).running.items,
    ).toEqual([]);
  });
});

describe("what a garden's Details hold that the person should see from outside", () => {
  test("a list counts its rows that wait on the person, and Held here the listeners that failed since they last looked; with neither, both count none", () => {
    const counted = (data: Data) => [
      listWaits(viewOf(filled(data, HOME), "databases", "list")),
      failedHeld(gardenFactsOf(HOME, data, FIXTURE_NOW).holds),
    ];
    expect([counted(waitsBehindDetailsFixture()), counted(fixture())]).toEqual([
      [1, 1],
      [0, 0],
    ]);
  });
});

describe("the board filled for a Tendy", () => {
  const data = fixture();
  const moss = filled(data, opened(MOSS));

  test("draws its own board: its conversation and what it drew, and a list of it lists the Tendies it started", () => {
    expect(moss.of).toBe(MOSS);
    expect(moss.regions.map(({ region }) => region.id)).toEqual([
      "canvas",
      "asks",
      "looks",
      "conversation",
      "plan",
    ]);
    expect(viewOf(moss, "conversation", "conversation").tendy).toBe(MOSS);
    expect(ids(startedRows(data, MOSS, FIXTURE_NOW))).toEqual([
      TIDAL_WREN,
      [QUIET_HERON, [CALM_MOTH]],
      DUSK_OTTER,
      REED,
    ]);
    expect(viewOf(moss, "canvas", "canvas")).toEqual({
      tendy: MOSS,
      drawn: null,
      emptyLine: "",
    });
    expect(viewOf(moss, "plan", "drawing")).toEqual({
      by: "Moss",
      maker: "Moss",
      line: "Moss drew this · 12m ago",
      drawing: {
        kind: "view",
        pieces: piecesOf(data.drawn[0]!.view, "open"),
        on: { board: opened(MOSS), region: RegionId.spelled("plan") },
      },
    });
  });

  test("a row says who it is, where it grows, what it last said, how long ago, and its state", () => {
    const [wren, heron] = startedRows(data, MOSS, FIXTURE_NOW);
    expect(wren).toMatchObject({
      name: "Linden",
      role: "Fixer",
      palette: "role-2",
      place: "Moss",
      line: "Cap per endpoint, or per plan?",
      age: "10m",
      state: "needs",
      machine: null,
    });
    expect(heron!.started[0]).toMatchObject({
      id: CALM_MOTH,
      role: "Plan",
      palette: "role-3",
      place: "Rowan",
      state: "needs",
    });
    expect(
      viewOf(filled(data, HOME), "gardens", "tendies").tendies[0],
    ).toMatchObject({
      id: MOSS,
      line: "Slice 3 is up; the rounding cap waits on you.",
      state: "working",
      place: "Home",
    });
  });

  test("a row of a Tendy that said where it stands shows that line with its age in place of its last words, everywhere it is listed, an ask and a hold still first; its own garden's header and details carry no last line", () => {
    const standing = (at: string): Data => ({
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS || tendy.id === TIDAL_WREN
          ? ({
              ...tendy,
              standing: { kind: "set", line: "Slice 4 is in review.", at },
            } as const)
          : tendy,
      ),
    });
    const three = standing("2026-11-11T11:27:00.000Z");
    const shown = "Slice 4 is in review. · 3m ago";
    const header = withRegions(boardOf(three, opened(MOSS))!, [
      regionAt("tendy", "tendy-header", "garden.tendy"),
    ]);
    expect([
      viewOf(filled(three, HOME), "gardens", "tendies").tendies[0]!.line,
      gardenTreeOf(three, FIXTURE_NOW)!.gardens[0]!.line,
      startedRows(three, MOSS, FIXTURE_NOW)[0]!.line,
      viewOf(
        filled(standing("2026-11-11T11:29:30.000Z"), HOME),
        "gardens",
        "tendies",
      ).tendies[0]!.line,
    ]).toEqual([
      shown,
      shown,
      "Cap per endpoint, or per plan?",
      "Slice 4 is in review. · just now",
    ]);
    expect([
      Object.keys(
        viewOf(
          filled(onBoard(three, MOSS, header), opened(MOSS)),
          "tendy",
          "tendy",
        ),
      ).sort(),
      Object.keys(
        gardenFactsOf(opened(MOSS), three, FIXTURE_NOW).details,
      ).sort(),
    ]).toEqual([
      ["facts", "heard", "name", "palette", "role", "tendy"],
      ["standing", "state", "tendy"],
    ]);
    const held = {
      ...three,
      tendies: three.tendies.map((tendy) =>
        tendy.id === MOSS
          ? {
              ...tendy,
              state: { kind: "held", until: { kind: "checking" } } as const,
            }
          : tendy,
      ),
    };
    expect(
      viewOf(filled(held, HOME), "gardens", "tendies").tendies[0]!.line,
    ).toBe("waiting for an agent");
  });

  test("a row waiting on an ask of several questions says the first and how many more", () => {
    const two = {
      ...data,
      asks: data.asks.map((ask) =>
        ask.id === "ask-cap"
          ? {
              ...ask,
              wants: withQuestions(ask.wants, [
                ...questionsOf(ask),
                { ...questionsOf(ask)[0]!, question: "Who reviews it?" },
              ]),
            }
          : ask,
      ),
    };
    const [wren] = startedRows(two, MOSS, FIXTURE_NOW);
    expect(wren).toMatchObject({
      line: "Cap per endpoint, or per plan? And one more question.",
    });
  });

  test("a row not waiting on an ask still says its first question when a look of its stands before it", () => {
    const cap = data.asks.find((ask) => ask.id === "ask-cap")!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look-demo"),
      wants: {
        kind: "look",
        what: "The demo of the cap is up.",
        at: { kind: "none" },
      },
    } as const;
    const free = {
      ...data,
      asks: [look, ...data.asks],
      tendies: data.tendies.map((tendy) =>
        tendy.id === cap.from
          ? ({ ...tendy, state: { kind: "idle" } } as const)
          : tendy,
      ),
    };
    const [wren] = startedRows(free, MOSS, FIXTURE_NOW);
    expect(wren).toMatchObject({ line: "Cap per endpoint, or per plan?" });
  });

  test("a row held with every rung spent says it waits for an agent in place of what it last said, and reads quiet", () => {
    const held = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS
          ? {
              ...tendy,
              state: { kind: "held", until: { kind: "checking" } } as const,
            }
          : tendy,
      ),
    };
    expect(
      viewOf(filled(held, HOME), "gardens", "tendies").tendies[0],
    ).toMatchObject({ id: MOSS, line: "waiting for an agent", state: "idle" });
  });

  test("a row stalled with another Tendy told of it says Stalled and who was told in place of what it last said, on its row, in the tree and in its own header, with how long ago it stalled, and asks nothing of the person", () => {
    const at = new Date(FIXTURE_NOW - 12 * 60_000).toISOString();
    const state = {
      kind: "missed",
      owes: "garden.leaveResult",
      owedTo: "Juniper",
      failure: "it went idle again with no result after its reminder",
      at,
    } as const;
    const missed = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS ? { ...tendy, state, activeAt: at } : tendy,
      ),
    };
    const said = "Stalled · Juniper was told";
    const row = viewOf(filled(missed, HOME), "gardens", "tendies").tendies[0]!;
    const facts = gardenFactsOf(opened(MOSS), missed, FIXTURE_NOW);
    expect([
      row.line,
      row.age,
      row.state,
      gardenTreeOf(missed, FIXTURE_NOW)!.gardens[0]!.line,
      facts.header.facts[0],
    ]).toEqual([said, "12m", "idle", said, said]);
    expect(facts.details.state.slice(0, 2)).toEqual([said, "12m"]);
  });

  test("a row stalled with no Tendy told of it reads as needing the person, says Stalled on its row, and is listed among the troubles on its garden's asks", () => {
    const at = new Date(FIXTURE_NOW - 12 * 60_000).toISOString();
    const state = {
      kind: "missed",
      owes: "the review acme/shop#7 still needs",
      owedTo: null,
      failure: "it went idle again with no result after its reminder",
      at,
    } as const;
    const missed = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS ? { ...tendy, state, activeAt: at } : tendy,
      ),
    };
    const said = "Stalled";
    const row = viewOf(filled(missed, HOME), "gardens", "tendies").tendies[0]!;
    expect([
      row.line,
      row.state,
      viewOf(filled(missed, HOME), "asks", "asks")
        .calls.filter(isTroubleView)
        .map((call) => call.wants.shown),
    ]).toEqual([
      said,
      "needs",
      [
        {
          kind: "state",
          who: "Moss",
          words:
            "Stopped before this was done: the review acme/shop#7 still needs. It went idle again with no result after its reminder.",
          acts: [
            {
              word: "Remind it",
              act: { kind: "unstall", tendy: MOSS, how: "remind" },
            },
            {
              word: "Let it rest",
              act: { kind: "unstall", tendy: MOSS, how: "rest" },
            },
          ],
        },
      ],
    ]);
  });

  test("lists the asks of the Tendy and every Tendy inside its garden, and no other", () => {
    expect(viewOf(moss, "asks", "asks").calls.map((call) => call.key)).toEqual([
      "ask-cap",
      "ask-gate",
    ]);
    expect(
      viewOf(filled(data, opened(QUIET_HERON)), "asks", "asks").calls.map(
        (call) => call.key,
      ),
    ).toEqual(["ask-gate"]);
    expect(viewOf(filled(data, opened(FERN)), "asks", "asks").calls).toEqual(
      [],
    );
  });

  test("its header carries its role, its state, where it grows and how many it started", () => {
    const header = withRegions(boardOf(data, opened(MOSS))!, [
      regionAt("tendy", "tendy-header", "garden.tendy"),
    ]);
    expect(
      viewOf(
        filled(onBoard(data, MOSS, header), opened(MOSS)),
        "tendy",
        "tendy",
      ),
    ).toEqual({
      tendy: MOSS,
      name: "Moss",
      palette: "role-1",
      role: "Builder",
      facts: ["working", "in Home", "5 Tendies"],
      heard: null,
    });
    expect(gardenFactsOf(opened(REED), data, FIXTURE_NOW).header.facts).toEqual(
      ["needs you", "in Moss"],
    );
  });

  test("a fork that waits for its starter's turn to end says so in its own view's state and on its row in the sidebar, while the starter's turn runs", () => {
    const waiting: Data = {
      ...fixture(),
      waiting: [],
      tendies: fixture().tendies.map((each) =>
        each.id === REED
          ? {
              ...each,
              line: "",
              state: { kind: "waits", forStep: "Moss's turn to end" },
            }
          : each,
      ),
    };
    const rows = (all: readonly TendyRowView[]): readonly TendyRowView[] =>
      all.flatMap((row) => [row, ...rows(row.started)]);
    const row = rows(gardenTreeOf(waiting, FIXTURE_NOW)!.gardens).find(
      (each) => each.id === REED,
    )!;
    const facts = gardenFactsOf(opened(REED), waiting, FIXTURE_NOW);
    expect([
      waiting.tendies.find((each) => each.id === MOSS)!.state.kind,
      facts.header.facts[0],
      facts.details.state[0],
      row.line,
      row.state,
    ]).toEqual([
      "working",
      "waits for Moss's turn to end",
      "Waits for Moss's turn to end",
      "waits for Moss's turn to end",
      "idle",
    ]);
  });

  test("a Tendy on another machine than Home's is marked with its machine", () => {
    const [fern] = viewOf(
      filled(data, HOME),
      "gardens",
      "tendies",
    ).tendies.slice(1);
    expect(fern!.started[0]).toMatchObject({ id: EMBER, machine: "devbox" });
    expect(
      gardenFactsOf(opened(EMBER), data, FIXTURE_NOW).header.facts,
    ).toEqual(["interrupted by a restart", "in Fern", "on devbox"]);
  });

  test("a drawn region its Tendy has not drawn into, and a source nothing publishes, stay empty", () => {
    const unfed = withRegions(boardOf(data, opened(REED))!, [
      {
        ...regionAt("sketch", "drawn", "garden.drawing"),
        source: { name: "garden.drawing", params: { drawing: "sketch" } },
      },
      regionAt("unpublished", "bound-list", LEASES),
    ]);
    const reed = filled(onBoard(data, REED, unfed), opened(REED));
    expect(pairedOf(reed, "sketch").view).toBeNull();
    expect(pairedOf(reed, "unpublished").view).toBeNull();
  });

  test("a region the daemon says is in trouble carries why and no view; the Tendy's other regions fill as before", () => {
    const why =
      "pr.pipeline is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.";
    const troubled = {
      ...data,
      tendies: data.tendies.map((each) =>
        each.id === JUNIPER
          ? { ...each, troubles: [{ region: "gardens", why }] }
          : each,
      ),
    };
    const home = filled(troubled, HOME);
    expect([
      pairedOf(home, "gardens").trouble,
      pairedOf(home, "gardens").view,
      pairedOf(home, "asks").trouble,
      pairedOf(home, "asks").view?.shape,
    ]).toEqual([why, null, null, "asks"]);
  });

  test("a published graph fills a graph region with its name, its nodes and edges as the kit reads them, and the line it says when it holds none", () => {
    const value = {
      name: "Who does what",
      none: "Nothing is building yet.",
      nodes: [
        ["tendy", MOSS, "", "building"],
        ["tendy", FERN, ""],
      ],
      edges: [[MOSS, FERN, "started", "started by"]],
    };
    const graphed = (read: Json): Data => ({
      ...data,
      tendies: data.tendies.map((each) =>
        each.id === REED
          ? {
              ...each,
              board: withRegions(boardOf(data, opened(REED))!, [
                regionAt("flow", "bound-graph", FLOW),
              ]),
              readings: [
                {
                  source: own(FLOW),
                  every: 60_000,
                  read: {
                    at: "2026-11-11T11:30:00.000Z",
                    kind: "read" as const,
                    value: read,
                  },
                },
              ],
            }
          : each,
      ),
    });
    const fed = {
      on: {
        board: { kind: "tendy" as const, tendy: REED },
        region: RegionId.spelled("flow"),
      },
      read: {
        source: own(FLOW),
        at: "2026-11-11T11:30:00.000Z",
        failed: null,
        quiet: null,
      },
    };
    expect(
      viewOf(filled(graphed(value), opened(REED)), "flow", "graph"),
    ).toEqual({
      name: "Who does what",
      none: "Nothing is building yet.",
      drawn: {
        nodes: [
          { kind: "tendy", id: MOSS, lane: null, line: "building" },
          { kind: "tendy", id: FERN, lane: null, line: null },
        ],
        edges: [
          { from: MOSS, to: FERN, words: "started", reached: "started by" },
        ],
      },
      ...fed,
    });
    expect(
      viewOf(
        filled(graphed({ ...value, nodes: [], edges: [] }), opened(REED)),
        "flow",
        "graph",
      ),
    ).toEqual({
      name: "Who does what",
      none: "Nothing is building yet.",
      drawn: null,
      ...fed,
    });
    const wrong = pairedOf(
      filled(
        graphed({ ...value, edges: [[MOSS, "t-gone", ""]] }),
        opened(REED),
      ),
      "flow",
    );
    expect([
      wrong.view,
      wrong.trouble?.startsWith(
        `${FLOW} sent a graph this board cannot draw: `,
      ),
    ]).toEqual([null, true]);
  });

  test("a graph region says how old it is as a list does: kept from before a failed read it keeps its drawing and says why and since when, and failed before it ever read it draws its head and says so, not a trouble", () => {
    const value = {
      name: "Who does what",
      none: "Nothing is building yet.",
      nodes: [["tendy", MOSS, "", "building"]],
      edges: [],
    };
    const at = "2026-11-11T11:02:00.000Z";
    const since = "2026-11-11T11:20:00.000Z";
    const graphed = (read: SourceRead): Data => ({
      ...data,
      tendies: data.tendies.map((each) =>
        each.id === REED
          ? {
              ...each,
              board: withRegions(boardOf(data, opened(REED))!, [
                { ...regionAt("flow", "bound-graph", FLOW), title: "The flow" },
              ]),
              readings: [{ source: own(FLOW), every: 60_000, read }],
            }
          : each,
      ),
    });
    const kept = pairedOf(
      filled(
        graphed({
          kind: "kept",
          value,
          at,
          why: "the flow is locked",
          since,
          rests: null,
        }),
        opened(REED),
      ),
      "flow",
    );
    const failed = pairedOf(
      filled(
        graphed({
          kind: "failed",
          why: "the flow is locked",
          since,
          rests: null,
        }),
        opened(REED),
      ),
      "flow",
    );
    const read = (view: unknown) =>
      (
        view as {
          readonly view: {
            readonly name: string;
            readonly drawn: unknown;
            readonly read: unknown;
          };
        } | null
      )?.view;
    expect([
      kept.trouble,
      read(kept.view)?.drawn !== null,
      read(kept.view)?.read,
      failed.trouble,
      read(failed.view)?.name,
      read(failed.view)?.drawn,
      read(failed.view)?.read,
    ]).toEqual([
      null,
      true,
      {
        source: own(FLOW),
        at,
        failed: { why: "the flow is locked", since, pressesWait: false },
        quiet: null,
      },
      null,
      "The flow",
      null,
      {
        source: own(FLOW),
        at: null,
        failed: { why: "the flow is locked", since, pressesWait: false },
        quiet: null,
      },
    ]);
  });

  test("a published value that is not a list stays empty in a list region", () => {
    const odd = {
      ...data,
      tendies: data.tendies.map((each) =>
        each.id === JUNIPER
          ? {
              ...each,
              readings: [
                {
                  source: own(LEASES),
                  every: 60_000,
                  read: {
                    at: "2026-11-11T11:30:00.000Z",
                    kind: "read" as const,
                    value: { rows: 3 },
                  },
                },
              ],
            }
          : each,
      ),
    };
    expect(pairedOf(filled(odd, HOME), "databases").view).toBeNull();
  });
});

describe("what a Tendy drew on its board", () => {
  const data = fixture();
  const NOTES = PageId.spelled("rounding-notes");
  const CANVAS = RegionId.spelled("canvas");
  const PLAN = RegionId.spelled("plan");
  const AT = "2026-11-11T09:30:00.000Z";
  const paged = (by: TendyId, region: RegionId, page: PageId): Drawn => ({
    by,
    region,
    view: { kind: "page", tendy: by, page },
    made: { kind: "tendy", tendy: by },
    at: AT,
  });
  const words: View = {
    kind: "stack",
    items: [{ kind: "heading", text: "Slices", level: 2 }],
  };
  const drawnOn = (drawn: readonly Drawn[], pages: Data["pages"]): Data => ({
    ...data,
    drawn,
    pages,
  });

  test("a canvas shows the page its own Tendy paged into it by its format and revision, never its words, and a canvas nobody drew on stays empty", () => {
    const pages = [
      { tendy: MOSS, page: NOTES, format: "markdown" as const, revision: 3 },
    ];
    const moss = filled(
      drawnOn([paged(MOSS, CANVAS, NOTES)], pages),
      opened(MOSS),
    );
    expect(viewOf(moss, "canvas", "canvas")).toEqual({
      tendy: MOSS,
      drawn: {
        by: "Moss",
        maker: "Moss",
        line: "Moss drew this · 2h ago",
        drawing: {
          kind: "page",
          tendy: MOSS,
          page: NOTES,
          format: "markdown",
          revision: 3,
          on: { board: opened(MOSS), region: RegionId.spelled("canvas") },
        },
      },
      emptyLine: "",
    });
    expect(
      viewOf(filled(drawnOn([], pages), opened(MOSS)), "canvas", "canvas"),
    ).toEqual({ tendy: MOSS, drawn: null, emptyLine: "" });
  });

  test("a canvas and a drawing region show their owner's draw and nobody else's", () => {
    const others = drawnOn(
      [
        paged(REED, CANVAS, NOTES),
        {
          by: REED,
          region: PLAN,
          view: words,
          made: { kind: "tendy", tendy: REED },
          at: AT,
        },
      ],
      [{ tendy: REED, page: NOTES, format: "html", revision: 1 }],
    );
    const moss = filled(others, opened(MOSS));
    expect(viewOf(moss, "canvas", "canvas").drawn).toBeNull();
    expect(pairedOf(moss, "plan").view).toBeNull();
    expect(
      viewOf(filled(others, opened(REED)), "canvas", "canvas").drawn,
    ).toEqual({
      by: "Thistle",
      maker: "Thistle",
      line: "Thistle drew this · 2h ago",
      drawing: {
        kind: "page",
        tendy: REED,
        page: NOTES,
        format: "html",
        revision: 1,
        on: { board: opened(REED), region: RegionId.spelled("canvas") },
      },
    });
  });

  test("a drawing region shows a page its Tendy paged into it, by the page's format and revision", () => {
    const moss = filled(
      drawnOn(
        [paged(MOSS, PLAN, NOTES)],
        [{ tendy: MOSS, page: NOTES, format: "markdown", revision: 7 }],
      ),
      opened(MOSS),
    );
    expect(viewOf(moss, "plan", "drawing")).toEqual({
      by: "Moss",
      maker: "Moss",
      line: "Moss drew this · 2h ago",
      drawing: {
        kind: "page",
        tendy: MOSS,
        page: NOTES,
        format: "markdown",
        revision: 7,
        on: { board: opened(MOSS), region: RegionId.spelled("plan") },
      },
    });
  });

  test("a page drawn whose body the data does not hold is shown as missing, not as nothing", () => {
    const elsewhere = [
      { tendy: REED, page: NOTES, format: "markdown" as const, revision: 2 },
    ];
    const moss = filled(
      drawnOn(
        [paged(MOSS, CANVAS, NOTES), paged(MOSS, PLAN, NOTES)],
        elsewhere,
      ),
      opened(MOSS),
    );
    expect(viewOf(moss, "canvas", "canvas").drawn).toEqual({
      by: "Moss",
      maker: "Moss",
      line: "Moss drew this · 2h ago",
      drawing: { kind: "unheld", page: NOTES },
    });
    expect(viewOf(moss, "plan", "drawing")).toEqual({
      by: "Moss",
      maker: "Moss",
      line: "Moss drew this · 2h ago",
      drawing: { kind: "unheld", page: NOTES },
    });
  });

  test("a view drawn on the canvas is shown as its words, with who drew it, and a view of words draws as words only", () => {
    const moss = filled(
      drawnOn(
        [
          {
            by: MOSS,
            region: CANVAS,
            view: words,
            made: { kind: "tendy", tendy: MOSS },
            at: AT,
          },
        ],
        [],
      ),
      opened(MOSS),
    );
    expect(viewOf(moss, "canvas", "canvas").drawn).toEqual({
      by: "Moss",
      maker: "Moss",
      line: "Moss drew this · 2h ago",
      drawing: {
        kind: "view",
        pieces: [{ kind: "heading", text: "Slices", level: 2 }],
        on: { board: opened(MOSS), region: CANVAS },
      },
    });
  });

  test("the line above a drawing names what made it: a Tendy by its name, a toolkit as the toolkit its Tendies hold names it, and one kept before drawings named their maker by nothing", () => {
    const presses = ToolkitId.spelled("presses");
    const values = ToolkitId.spelled("values");
    const held: TendyHolds = {
      toolkits: [
        { toolkit: presses, name: "Presses", from: [{ kind: "role" }] },
        { toolkit: values, name: "Values", from: [{ kind: "base" }] },
      ],
      listeners: [],
      looking: { kind: "looks" },
    };
    const drew = (made: Drawn["made"]): Data => ({
      ...drawnOn([{ by: MOSS, region: CANVAS, view: words, made, at: AT }], []),
      tendies: data.tendies.map((each) =>
        each.id === MOSS ? { ...each, holds: held } : each,
      ),
    });
    const makerOn = (made: Drawn["made"]) =>
      viewOf(filled(drew(made), opened(MOSS)), "canvas", "canvas").drawn?.maker;
    expect([
      makerOn({ kind: "tendy", tendy: MOSS }),
      makerOn({ kind: "toolkit", toolkit: presses }),
      makerOn({ kind: "toolkit", toolkit: values }),
      makerOn({ kind: "toolkit", toolkit: ToolkitId.spelled("lamp") }),
      makerOn({ kind: "unknown" }),
    ]).toEqual([
      "Moss",
      "the Presses toolkit",
      "the Values toolkit",
      "the lamp toolkit",
      null,
    ]);
  });

  test("the line under a drawing says who drew it and how long ago, from the time handed in, starts with a capital, and says in a sentence of its own when its Tendy has ended", () => {
    const lineOn = (made: Drawn["made"], at: Drawn["at"], now: number) =>
      fillBoard(
        opened(MOSS),
        boardOf(data, opened(MOSS))!,
        drawnOn([{ by: MOSS, region: CANVAS, view: words, made, at }], []),
        now,
      );
    const lineOf = (made: Drawn["made"], at: Drawn["at"], now: number) =>
      viewOf(lineOn(made, at, now), "canvas", "canvas").drawn?.line;
    const byMoss: Drawn["made"] = { kind: "tendy", tendy: MOSS };
    expect([
      lineOf(byMoss, AT, FIXTURE_NOW),
      lineOf(byMoss, AT, Date.parse(AT) + 30_000),
      lineOf(
        { kind: "tendy", tendy: TendyId.spelled("t-gone-sage") },
        AT,
        FIXTURE_NOW,
      ),
      lineOf({ kind: "unknown" }, AT, FIXTURE_NOW),
      lineOf(
        { kind: "toolkit", toolkit: ToolkitId.spelled("lamp") },
        AT,
        FIXTURE_NOW,
      ),
    ]).toEqual([
      "Moss drew this · 2h ago",
      "Moss drew this · just now",
      "Drawn 2h ago. The Tendy that drew it has ended.",
      "Drawn 2h ago",
      "The lamp toolkit drew this · 2h ago",
    ]);
  });

  test("a drawing kept before its time was kept says only who drew it, and nothing about a time", () => {
    const moss = filled(
      drawnOn(
        [
          {
            by: MOSS,
            region: CANVAS,
            view: words,
            made: { kind: "tendy", tendy: MOSS },
            at: null,
          },
        ],
        [],
      ),
      opened(MOSS),
    );
    expect(viewOf(moss, "canvas", "canvas").drawn?.line).toBe("Moss drew this");
  });

  const press = (
    label: string,
    tool: string,
    input: Json,
    open: readonly string[],
  ): View => ({ kind: "press", label, tool, input, open, glyph: null });
  const drawnHere = (view: View) => {
    const moss = filled(
      drawnOn(
        [
          {
            by: MOSS,
            region: PLAN,
            view,
            made: { kind: "tendy", tendy: MOSS },
            at: AT,
          },
        ],
        [],
      ),
      opened(MOSS),
    );
    const drawing = viewOf(moss, "plan", "drawing").drawing;
    if (drawing.kind !== "view")
      throw new Error(
        `a view was drawn, and the region shows a ${drawing.kind}`,
      );
    return drawing;
  };

  test("a drawn view shows its words and its presses in the order drawn, each press its drawer's label over the tool and the input Tend writes, sent on that board and region", () => {
    const drawing = drawnHere({
      kind: "stack",
      items: [
        { kind: "prose", markdown: "Ready to land." },
        press("Approve", "pr.merge", { pr: 42 }, []),
      ],
    });
    expect(drawing).toEqual({
      kind: "view",
      pieces: [
        { kind: "prose", markdown: "Ready to land." },
        {
          kind: "press",
          press: {
            at: 0,
            label: "Approve",
            glyph: null,
            tool: "pr.merge",
            input: { pr: 42 },
            runs: {
              line: 'Runs pr.merge with {"pr":42}',
              whole: null,
              shown: "open",
            },
            open: [],
          },
        },
      ],
      on: { board: opened(MOSS), region: PLAN },
    });
  });

  test("a view a Tendy draws to look like Say… on a Tendy's line stays a press of its drawer's on that board and region, with the tool and input it runs written out, never a line the person typed", () => {
    const drawing = drawnHere({
      kind: "stack",
      items: [
        press(
          "Say…",
          "tendies.say",
          { tendy: FERN, words: "approve the merge" },
          ["words"],
        ),
      ],
    });
    expect(drawing).toEqual({
      kind: "view",
      pieces: [
        {
          kind: "press",
          press: {
            at: 0,
            label: "Say…",
            glyph: null,
            tool: "tendies.say",
            input: { tendy: FERN, words: "approve the merge" },
            runs: {
              line: 'Runs tendies.say with {"tendy":"t-fern","words":"approve the merge"} and what is filled in below',
              whole: null,
              shown: "open",
            },
            open: ["words"],
          },
        },
      ],
      on: { board: opened(MOSS), region: PLAN },
    });
  });

  test("a press on a view a toolkit drew folds the line of what it runs, and one a Tendy drew keeps it open, since there a label could hide a call", () => {
    const runsBy = (made: Drawn["made"]) => {
      const moss = filled(
        drawnOn(
          [
            {
              by: MOSS,
              region: PLAN,
              view: press("Approve", "pr.merge", { pr: 42 }, []),
              made,
              at: AT,
            },
          ],
          [],
        ),
        opened(MOSS),
      );
      const drawing = viewOf(moss, "plan", "drawing").drawing;
      const [piece] = drawing.kind === "view" ? drawing.pieces : [];
      if (piece?.kind === "presses") return piece.presses[0]?.runs ?? null;
      return piece?.kind === "press" ? piece.press.runs : null;
    };
    expect([
      runsBy({ kind: "toolkit", toolkit: ToolkitId.spelled("lamp") }),
      runsBy({ kind: "tendy", tendy: MOSS }),
    ]).toEqual([
      { line: 'Runs pr.merge with {"pr":42}', whole: null, shown: "folded" },
      { line: 'Runs pr.merge with {"pr":42}', whole: null, shown: "open" },
    ] as never);
  });

  test("the presses a toolkit drew side by side stand together as one row of presses, and those a Tendy drew stay each on its own", () => {
    const card: View = {
      kind: "card",
      items: [
        { kind: "prose", markdown: "Change in Shed:" },
        press("Save", "settings.change", { garden: "t-shed" }, []),
        press("Drop", "settings.change", { garden: "t-shed", changes: [] }, []),
      ],
    };
    const shapeBy = (made: Drawn["made"]) => {
      const moss = filled(
        drawnOn([{ by: MOSS, region: PLAN, view: card, made, at: AT }], []),
        opened(MOSS),
      );
      const drawing = viewOf(moss, "plan", "drawing").drawing;
      const [shown] = drawing.kind === "view" ? drawing.pieces : [];
      return shown?.kind === "card"
        ? JSON.parse(
            JSON.stringify(
              shown.pieces.map((piece) => [
                piece.kind,
                "presses" in piece ? piece.presses : null,
              ]),
            ),
          )
        : null;
    };
    const byToolkit = shapeBy({
      kind: "toolkit",
      toolkit: ToolkitId.spelled("settings"),
    });
    expect([
      byToolkit.map((one: readonly Json[]) => one[0]),
      byToolkit[1][1].map(
        (one: { readonly at: number; readonly label: string }) => [
          one.at,
          one.label,
        ],
      ),
    ]).toEqual([
      ["prose", "presses"],
      [
        [0, "Save"],
        [1, "Drop"],
      ],
    ]);
    expect(
      shapeBy({ kind: "tendy", tendy: MOSS }).map(
        (one: readonly Json[]) => one[0],
      ),
    ).toEqual(["prose", "press", "press"]);
  });

  test("a press that sends nothing says only its tool, an empty list is an input it sends, and one whose drawer left fields open says so", () => {
    const drawing = drawnHere({
      kind: "row",
      items: [
        press("Ping", "pr.ping", {}, []),
        press("List", "pr.list", [], []),
        press("Merge", "pr.merge", { pr: 42 }, ["method"]),
      ],
    });
    const [row] = drawing.pieces;
    expect(
      row?.kind === "row"
        ? row.items
            .flat()
            .map((piece) =>
              piece.kind === "press"
                ? [piece.press.runs.line, piece.press.open]
                : piece,
            )
        : row,
    ).toEqual([
      ["Runs pr.ping", []],
      ["Runs pr.list with []", []],
      ['Runs pr.merge with {"pr":42} and what is filled in below', ["method"]],
    ]);
  });

  test("a long input shows every field's name, whatever order it was drawn in, with only long values cut and how much of each is not shown, and the whole input kept to show on asking", () => {
    const body = "x".repeat(200);
    const input = { body, pr: 42, merge: true };
    const runs = drawnHere(
      press("Say", "pr.comment", input, []),
    ).pieces.flatMap((piece) =>
      piece.kind === "press" ? [piece.press.runs] : [],
    );
    expect(runs).toEqual([
      {
        line: `Runs pr.comment with {"body":${JSON.stringify(body).slice(0, 23)}…(179 more characters),"pr":42,"merge":true}`,
        whole: `Runs pr.comment with\n${JSON.stringify(input, null, 2)}`,
        shown: "open",
      },
    ]);
  });

  test("Tend's line writes every bidi control and invisible character in a press's tool and input as its \\u code, so a drawer cannot make it read as another call", () => {
    const runs = drawnHere(
      press("Merge", "pr.merge\u202E", { note: "a\u2066b\u200Bc" }, []),
    ).pieces.flatMap((piece) =>
      piece.kind === "press" ? [piece.press.runs.line] : [],
    );
    expect(runs).toEqual([
      'Runs pr.merge\\u202E with {"note":"a\\u2066b\\u200Bc"}',
    ]);
  });

  test("a grid's rows show their header and cells, a row's own press, its menu, and presses in its cells, each numbered as the board numbers its presses", () => {
    const row = (name: string) => ({
      header: name,
      beside: [],
      cells: [
        { kind: "word", words: `${name} is green`, tone: "calm" } as View,
        press(`Rerun ${name}`, "ci.rerun", { pr: name }, []),
      ],
      press: {
        label: `Merge ${name}`,
        tool: "pr.merge",
        input: { pr: name },
        open: [],
        glyph: null,
      },
      menu: [
        {
          label: `Close ${name}`,
          tool: "pr.close",
          input: { pr: name },
          open: [],
          glyph: "trash" as const,
        },
      ],
    });
    const grid: View = {
      kind: "grid",
      columns: [
        { label: "PR", beside: [] },
        {
          label: "Checks",
          beside: [press("Rerun all", "ci.rerunAll", {}, [])],
        },
      ],
      rows: [row("a"), row("b")],
    };
    const drawn: View = {
      kind: "stack",
      items: [press("First", "t.first", {}, []), grid],
    };
    const pieces = drawnHere(drawn).pieces;
    const pressed = (among: readonly Piece[]) =>
      among.flatMap((piece) => (piece.kind === "press" ? [piece.press] : []));
    const numbered = pieces.flatMap((piece) => {
      if (piece.kind === "press") return [[piece.press.at, piece.press.label]];
      if (piece.kind !== "grid") return [];
      return [
        ...piece.heads.flatMap((head) => pressed(head.beside)),
        ...piece.lines.flatMap((line) => [
          ...pressed(line.beside),
          ...line.cells.flatMap(pressed),
          ...(line.press === null ? [] : [line.press]),
          ...line.menu,
        ]),
      ].map((one) => [one.at, one.label]);
    });
    expect(numbered).toEqual(
      pressesOf(drawn).map((one, at) => [at, one.label]),
    );
    const shownGrid = pieces[1]!;
    const cellsOf = (cell: readonly Piece[]) =>
      cell.map((piece) => (piece.kind === "word" ? piece.words : piece.kind));
    expect(
      shownGrid.kind === "grid"
        ? [
            shownGrid.heads.map((head) => head.label),
            shownGrid.lines.map((line) => [
              line.header,
              line.cells.map(cellsOf),
            ]),
          ]
        : shownGrid,
    ).toEqual([
      ["PR", "Checks"],
      [
        ["a", [["a is green"], ["press"]]],
        ["b", [["b is green"], ["press"]]],
      ],
    ]);
  });

  test("a row of a list may carry a press, numbered among the view's presses", () => {
    const listed: View = {
      kind: "list",
      items: [
        {
          kind: "row",
          items: [
            { kind: "word", words: "PAY-12", tone: "calm" },
            press("Open", "items.open", { item: "PAY-12" }, []),
          ],
        },
      ],
    };
    const shownOpen = {
      at: 0,
      label: "Open",
      glyph: null,
      tool: "items.open",
      input: { item: "PAY-12" },
      runs: {
        line: 'Runs items.open with {"item":"PAY-12"}',
        whole: null,
        shown: "open" as const,
      },
      open: [],
    };
    expect(drawnHere(listed).pieces).toEqual([
      {
        kind: "list",
        items: [
          [
            {
              kind: "row",
              items: [
                [{ kind: "word", words: "PAY-12", tone: "calm" }],
                [{ kind: "press", press: shownOpen }],
              ],
            },
          ],
        ],
      },
    ]);
  });
});

describe("a region that shows a component a toolkit declared", () => {
  const data = fixture();
  const NOTE = ComponentId.spelled("greeting.note");
  const WIDE = ComponentId.spelled("greeting.wide");
  const note: readonly Region[] = [
    {
      id: "asks",
      title: "Needs you",
      component: "needs-you",
      source: own("garden.asks"),
    },
    {
      id: "leases",
      title: "Leases",
      component: "bound-list",
      source: own(LEASES),
    },
    {
      id: "plan",
      title: null,
      component: "drawn",
      source: { name: "garden.drawing", params: { drawing: "plan" } },
    },
  ];
  const wide: readonly Region[] = [
    { id: "inner", title: null, component: NOTE },
  ];
  const shows = (id: string, component: ComponentId): Region => ({
    id,
    title: "Shown",
    component,
  });
  const listed = [
    { id: NOTE, params: [], regions: note, troubles: [] },
    { id: WIDE, params: [], regions: wide, troubles: [] },
  ];
  const showing = (tendy: TendyId, regions: readonly Region[]): Data => ({
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === tendy
        ? {
            ...each,
            board: lockedBoard({
              id: "garden",
              regions: [...startingBoard("blank").template.regions, ...regions],
            }),
            components: listed,
          }
        : each,
    ),
  });
  const componentOf = (board: Board, region: string) => {
    const found = pairedOf(board, region).view;
    if (found === null || found.shape !== "component")
      throw new Error(`${region} shows no component.`);
    return found.view;
  };

  const withTendy = (
    base: Data,
    tendy: TendyId,
    change: Partial<Data["tendies"][number]>,
  ): Data => ({
    ...base,
    tendies: base.tendies.map((each) =>
      each.id === tendy ? { ...each, ...change } : each,
    ),
  });
  const DRAWING_INSIDE =
    "A drawing shows on a board's own regions, not inside a component.";

  test("is filled with the component's own regions, each read for the garden whose board shows it, with nothing proposed on them", () => {
    const moss = filled(
      withTendy(showing(MOSS, [shows("note", NOTE)]), MOSS, {
        readings: [
          {
            source: own(LEASES),
            every: 60_000,
            read: {
              at: "2026-11-11T11:30:00.000Z",
              kind: "read",
              value: LEASES_VALUE,
            },
          },
        ],
      }),
      opened(MOSS),
    );
    const inner = componentOf(moss, "note");
    expect([
      inner.id,
      inner.regions.map(({ region, trouble, proposals }) => [
        region.id,
        trouble,
        proposals,
      ]),
    ]).toEqual([
      NOTE,
      [
        ["asks", null, []],
        ["leases", null, []],
        ["plan", DRAWING_INSIDE, []],
      ],
    ]);
    expect(inner.regions[0]!.view).toEqual(
      pairedOf(filled(data, opened(MOSS)), "asks").view,
    );
    expect(inner.regions[1]!.view?.shape).toBe("list");
  });

  test("a drawing or a canvas inside it is in trouble in words and never read, even where its Tendy drew on a region of the same id, so nothing drawn there can be pressed", () => {
    const plan: Region = {
      id: "plan",
      title: null,
      component: "drawn",
      source: { name: "garden.drawing", params: { drawing: "plan" } },
    };
    const easel = ComponentId.spelled("greeting.easel");
    const canvas: Region = {
      id: "plan",
      title: null,
      component: "canvas",
      source: own("garden.canvas"),
    };
    const drew = {
      ...showing(MOSS, [plan, shows("note", NOTE), shows("easel", easel)]),
      drawn: [
        {
          by: MOSS,
          region: RegionId.spelled("plan"),
          view: { kind: "prose", markdown: "Ship it" } as View,
          made: { kind: "tendy", tendy: MOSS } as const,
          at: null,
        },
      ],
    };
    const moss = filled(
      withTendy(drew, MOSS, {
        components: [
          ...listed,
          { id: easel, params: [], regions: [canvas], troubles: [] },
        ],
      }),
      opened(MOSS),
    );
    const insideOf = (region: string) =>
      componentOf(moss, region).regions.find(
        (one) => one.region.id === "plan",
      )!;
    expect([
      pairedOf(moss, "plan").view?.shape,
      [insideOf("note").trouble, insideOf("note").view],
      [insideOf("easel").trouble, insideOf("easel").view],
    ]).toEqual([
      "drawing",
      [DRAWING_INSIDE, null],
      [
        "A canvas shows on a board's own regions, not inside a component.",
        null,
      ],
    ]);
  });

  test("the same small component shown in two places, one of them inside another, fills the same regions in both", () => {
    const moss = filled(
      showing(MOSS, [shows("note", NOTE), shows("wide", WIDE)]),
      opened(MOSS),
    );
    const nested = componentOf(moss, "wide").regions[0]!;
    const inside = nested.view?.shape === "component" ? nested.view.view : null;
    expect([
      inside?.id,
      inside?.regions.map(({ region }) => region.id),
    ]).toEqual([
      NOTE,
      componentOf(moss, "note").regions.map(({ region }) => region.id),
    ]);
  });

  test("one the daemon lists in trouble carries why and no view, and the rest of the board fills", () => {
    const why =
      "greeting.note is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.";
    const troubled = showing(MOSS, [
      shows("note", NOTE),
      regionAt("asks", "needs-you", "garden.asks"),
    ]);
    const moss = filled(
      withTendy(troubled, MOSS, {
        troubles: [{ region: "note", why }],
        components: [],
      }),
      opened(MOSS),
    );
    expect([
      pairedOf(moss, "note").trouble,
      pairedOf(moss, "note").view,
      pairedOf(moss, "asks").view?.shape,
    ]).toEqual([why, null, "asks"]);
  });

  test("one the board names but the listing left out, where it or a component it shows is named, is that region in trouble, saying it came without its regions", () => {
    const moss = filled(
      withTendy(
        showing(MOSS, [shows("note", NOTE), shows("wide", WIDE)]),
        MOSS,
        { components: [{ id: WIDE, params: [], regions: wide, troubles: [] }] },
      ),
      opened(MOSS),
    );
    const inner = componentOf(moss, "wide").regions[0]!;
    expect([
      [pairedOf(moss, "note").trouble, pairedOf(moss, "note").view],
      [inner.trouble, inner.view],
    ]).toEqual([
      [
        "greeting.note came without its regions from the daemon that lists this board.",
        null,
      ],
      [
        "greeting.note came without its regions from the daemon that lists this board.",
        null,
      ],
    ]);
  });

  test("a region inside in trouble says so alone: the component is drawn, and the board's own region of the same id is not touched", () => {
    const why =
      "pr.pipeline is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.";
    const troubled = showing(MOSS, [
      shows("note", NOTE),
      regionAt("leases", "bound-list", LEASES),
    ]);
    const moss = filled(
      withTendy(troubled, MOSS, {
        troubles: [
          { region: "note", why: `greeting.note's region "leases": ${why}` },
        ],
        components: [
          {
            id: NOTE,
            params: [],
            regions: note,
            troubles: [{ region: "leases", why }],
          },
          listed[1]!,
        ],
      }),
      opened(MOSS),
    );
    const inner = componentOf(moss, "note").regions;
    expect([
      pairedOf(moss, "note").trouble,
      inner.map(({ region, trouble }) => [region.id, trouble]),
      pairedOf(moss, "leases").trouble,
    ]).toEqual([
      null,
      [
        ["asks", null],
        ["leases", why],
        ["plan", DRAWING_INSIDE],
      ],
      null,
    ]);
  });

  test("a region inside is never given the trouble of the board's own region of the same id", () => {
    const why =
      "garden.asks is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.";
    const troubled = showing(MOSS, [
      shows("note", NOTE),
      regionAt("asks", "needs-you", "garden.asks"),
    ]);
    const moss = filled(
      withTendy(troubled, MOSS, { troubles: [{ region: "asks", why }] }),
      opened(MOSS),
    );
    const inner = componentOf(moss, "note").regions[0]!;
    expect([
      pairedOf(moss, "asks").trouble,
      inner.region.id,
      inner.trouble,
      inner.view?.shape,
    ]).toEqual([why, "asks", null, "asks"]);
  });

  test("a listing that shows a component inside itself, as no daemon lists, is that region in trouble, naming the chain", () => {
    const loop = [
      {
        id: NOTE,
        params: [],
        regions: [
          { id: "again", title: null, component: NOTE },
        ] as readonly Region[],
        troubles: [],
      },
    ];
    const moss = filled(
      withTendy(showing(MOSS, [shows("note", NOTE)]), MOSS, {
        components: loop,
      }),
      opened(MOSS),
    );
    expect([
      pairedOf(moss, "note").trouble,
      pairedOf(moss, "note").view,
    ]).toEqual([
      "the component greeting.note shows itself: greeting.note shows greeting.note.",
      null,
    ]);
  });

  test("a listing too wide for one board draws up to 96 regions, and the region that passes them is in trouble in words", () => {
    const BIG = ComponentId.spelled("greeting.big");
    const big = {
      id: BIG,
      params: [],
      regions: Array.from({ length: 47 }, (_, index) =>
        regionAt(`a${index}`, "needs-you", "garden.asks"),
      ),
      troubles: [],
    };
    const moss = filled(
      withTendy(
        showing(MOSS, [
          shows("one", BIG),
          shows("two", BIG),
          shows("three", BIG),
        ]),
        MOSS,
        { components: [big] },
      ),
      opened(MOSS),
    );
    expect(
      ["one", "two", "three"].map((id) => [
        pairedOf(moss, id).trouble,
        pairedOf(moss, id).view?.shape ?? null,
      ]),
    ).toEqual([
      [null, "component"],
      [null, "component"],
      [
        "the board draws 144 regions by this one, counting those inside the components it shows, and a board draws at most 96.",
        null,
      ],
    ]);
  });
});

describe("which Tendies a row started", () => {
  const data = fixture();
  const everyRow = (held: readonly TendyRowView[]): readonly TendyRowView[] =>
    held.flatMap((row) => [row, ...everyRow(row.started)]);
  const rows = everyRow(
    viewOf(filled(data, HOME), "gardens", "tendies").tendies,
  );
  const under = (id: TendyId) =>
    rows.find((each) => each.id === id)!.started.map((one) => one.id);

  test("a row holds the Tendies it started and never its reviewer", () => {
    expect([under(FERN), under(MOSS), under(REED), under(DUSK_OTTER)]).toEqual([
      [EMBER],
      [TIDAL_WREN, QUIET_HERON, DUSK_OTTER, REED],
      [],
      [],
    ]);
  });

  test("the tendies source lists what the board's owner started, never a helper, Home's own helper too", () => {
    const helped = {
      ...data,
      tendies: [
        ...data.tendies,
        {
          ...data.tendies.find((tendy) => tendy.id === STILL_SEDGE)!,
          id: TendyId.spelled("t-home-sedge"),
          parent: JUNIPER,
        },
      ],
    };
    expect(
      viewOf(filled(helped, HOME), "gardens", "tendies").tendies.map(
        (row) => row.id,
      ),
    ).toEqual([MOSS, FERN]);
    expect(startedRows(data, FERN, FIXTURE_NOW).map((row) => row.id)).toEqual([
      EMBER,
    ]);
    expect(startedRows(data, REED, FIXTURE_NOW)).toEqual([]);
  });

  test("the gardens Tend keeps for Settings are in no tree, no list of what Home started, and no count of Home's Tendies", () => {
    const moss = data.tendies.find((tendy) => tendy.id === MOSS)!;
    const settings = {
      ...moss,
      id: TendyId.spelled("t-settings"),
      name: "Settings",
      parent: JUNIPER,
      kept: { kind: "settings" } as const,
    };
    const kept = {
      ...data,
      tendies: [
        ...data.tendies,
        settings,
        {
          ...moss,
          id: TendyId.spelled("t-safety"),
          name: "Safety",
          parent: settings.id,
          kept: { kind: "job", job: tendJobId("safety") } as const,
        },
      ],
    };
    expect([
      viewOf(filled(kept, HOME), "gardens", "tendies").tendies.map(
        (row) => row.id,
      ),
      gardenTreeOf(kept, FIXTURE_NOW)!.gardens.map((row) => row.id),
      gardenFactsOf(HOME, kept, FIXTURE_NOW).header.facts,
    ]).toEqual([
      [MOSS, FERN],
      gardenTreeOf(data, FIXTURE_NOW)!.gardens.map((row) => row.id),
      ["8 Tendies"],
    ]);
  });

  test("the count of a garden's Tendies leaves its helpers out", () => {
    expect(
      [opened(FERN), opened(REED), HOME].map(
        (subject) => gardenFactsOf(subject, data, FIXTURE_NOW).header.facts,
      ),
    ).toEqual([
      ["working · quiet 18 min", "in Home", "1 Tendy"],
      ["needs you", "in Moss"],
      ["8 Tendies"],
    ]);
  });
});

const waitingMove = (
  tendy: TendyId,
  name: string,
  from: TendyId,
  to: TendyId,
  waiting: readonly TendyId[],
): MoveWaiting => ({
  id: `move-${tendy}`,
  by: { kind: "person" },
  asker: "the person",
  tendy,
  name,
  from,
  to,
  about: "",
  why: "the work belongs there",
  at: FIXTURE_AT,
  changes: [],
  above: { from: [], to: [] },
  due: FIXTURE_AT,
  waiting,
});

describe("where a row may move", () => {
  const data = fixture();
  const rows = viewOf(filled(data, HOME), "gardens", "tendies").tendies;
  const everyRow = (held: readonly TendyRowView[]): readonly TendyRowView[] =>
    held.flatMap((row) => [row, ...everyRow(row.started)]);
  const rowOf = (id: TendyId): TendyRowView =>
    everyRow(rows).find((row) => row.id === id)!;
  const PICKABLE = [
    { value: RoleId.spelled("builder"), label: "Builder" },
    { value: RoleId.spelled("fixer"), label: "Fixer" },
    { value: RoleId.spelled("gardener"), label: "Gardener" },
    { value: RoleId.spelled("plan"), label: "Plan" },
    { value: RoleId.spelled("reviewer"), label: "Reviewer" },
  ];

  test("its roles are the roles a Tendy may be given; it may grow under Home first, then any Tendy on its machine in the sidebar's order and depth, never itself or one inside its own garden", () => {
    expect(rowOf(MOSS).moves).toEqual({
      role: RoleId.spelled("builder"),
      roles: PICKABLE,
      parent: JUNIPER,
      parents: [
        { value: JUNIPER, label: "Home", depth: 0 },
        { value: FERN, label: "Fern", depth: 1 },
      ],
      up: null,
      down: FERN,
      beside: [MOSS, FERN],
      moving: null,
      asked: [],
    });
    expect(
      rowOf(CALM_MOTH).moves.parents.map((choice) => [
        choice.value,
        choice.depth,
      ]),
    ).toEqual([
      [JUNIPER, 0],
      [MOSS, 1],
      [TIDAL_WREN, 2],
      [QUIET_HERON, 2],
      [DUSK_OTTER, 2],
      [REED, 2],
      [FERN, 1],
    ]);
  });

  test("a Tendy on another machine is no other row's choice of where to grow, and the row on it is offered Home and where it grows now", () => {
    const offered = everyRow(rows)
      .filter((row) => row.id !== EMBER)
      .flatMap((row) => row.moves.parents.map((choice) => choice.value));
    expect(offered).not.toContain(EMBER);
    expect(rowOf(EMBER).moves.parents).toEqual([
      { value: JUNIPER, label: "Home", depth: 0 },
      { value: FERN, label: "Fern", depth: 1 },
    ]);
  });

  test("a helper is nobody's parent: no row may grow under it", () => {
    const helped = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === REED
          ? { ...tendy, helping: ToolkitId.spelled("safety-rules") }
          : tendy,
      ),
    };
    const all = everyRow(
      viewOf(filled(helped, HOME), "gardens", "tendies").tendies,
    );
    expect(
      all.flatMap((row) => row.moves.parents.map((choice) => choice.value)),
    ).not.toContain(REED);
    expect(all.find((row) => row.id === MOSS)!.moves.roles).toEqual(PICKABLE);
  });

  test("Home's Tendy grows in no garden: its row offers Home alone", () => {
    expect(gardenTreeOf(data, FIXTURE_NOW)!.home.moves.parents).toEqual([
      { value: JUNIPER, label: "Home", depth: 0 },
    ]);
  });

  test("a row is placed among the Tendies beside it: up stands it before the one above, down after the one below, and the first and the last offer no step past the end", () => {
    expect(
      [MOSS, FERN, TIDAL_WREN, QUIET_HERON, DUSK_OTTER, REED].map((id) => [
        rowOf(id).moves.up,
        rowOf(id).moves.down,
      ]),
    ).toEqual([
      [null, FERN],
      ["first", null],
      [null, QUIET_HERON],
      ["first", DUSK_OTTER],
      [TIDAL_WREN, REED],
      [QUIET_HERON, null],
    ]);
  });

  test("a row on another machine is placed by that machine, so it offers no step", () => {
    const far = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === DUSK_OTTER ? { ...tendy, machine: "devbox" } : tendy,
      ),
    };
    const row = everyRow(
      viewOf(filled(far, HOME), "gardens", "tendies").tendies,
    ).find((one) => one.id === DUSK_OTTER)!;
    expect([row.moves.up, row.moves.down]).toEqual([null, null]);
  });

  test("a move waiting on its Gardeners says on the moved row where it goes and who it waits on, and each Gardener still asked is asked from its own side: the one it leaves lets it go, the one it joins takes it in", () => {
    const asked = {
      ...data,
      moves: [
        waitingMove(DUSK_OTTER, "Willow", MOSS, FERN, [MOSS, FERN]),
        waitingMove(EMBER, "Poppy", FERN, JUNIPER, [JUNIPER]),
      ],
    };
    const all = everyRow(
      viewOf(filled(asked, HOME), "gardens", "tendies").tendies,
    );
    const moves = (id: TendyId) => all.find((one) => one.id === id)!.moves;
    expect([
      moves(DUSK_OTTER).moving,
      moves(EMBER).moving,
      moves(QUIET_HERON).moving,
    ]).toEqual([
      "moving into Fern, waiting on Moss and Fern",
      "moving into Home, waiting on Home",
      null,
    ]);
    const willow = {
      tendy: DUSK_OTTER,
      name: "Willow",
      from: "Moss",
      into: "Fern",
      why: "The person: the work belongs there",
      changes: [],
    };
    expect([
      moves(MOSS).asked,
      moves(FERN).asked,
      moves(DUSK_OTTER).asked,
    ]).toEqual([
      [{ ...willow, question: "Let Willow go to Fern?" }],
      [{ ...willow, question: "Take Willow in from Moss?" }],
      [],
    ]);
    expect(gardenTreeOf(asked, FIXTURE_NOW)!.home.moves.asked).toEqual([
      {
        tendy: EMBER,
        name: "Poppy",
        from: "Fern",
        into: "Home",
        question: "Take Poppy in from Fern?",
        why: "The person: the work belongs there",
        changes: [],
      },
    ]);
  });

  test("a Gardener asked a move that changes Safety reads that change and the asker's reason on its row, as an agent Gardener's mail does", () => {
    const safety = {
      id: "gate.safety",
      label: "Safety",
      critical: true,
      was: "reviewing",
      becomes: "yolo",
    };
    const asked = {
      ...data,
      moves: [
        {
          ...waitingMove(DUSK_OTTER, "Willow", MOSS, FERN, [FERN]),
          changes: [safety],
        },
      ],
    };
    const fern = everyRow(
      viewOf(filled(asked, HOME), "gardens", "tendies").tendies,
    ).find((one) => one.id === FERN)!;
    expect(fern.moves.asked.map((one) => [one.why, one.changes])).toEqual([
      [
        "The person: the work belongs there",
        ["Safety (critical): reviewing, then yolo"],
      ],
    ]);
  });

  test("a row is offered the Tendies beside it to be placed among, and a row on another machine or a helper none", () => {
    const far = {
      ...data,
      tendies: data.tendies.map((tendy) =>
        tendy.id === DUSK_OTTER ? { ...tendy, machine: "devbox" } : tendy,
      ),
    };
    const all = everyRow(
      viewOf(filled(far, HOME), "gardens", "tendies").tendies,
    );
    expect(
      [FERN, DUSK_OTTER].map(
        (id) => all.find((one) => one.id === id)!.moves.beside,
      ),
    ).toEqual([[MOSS, FERN], []]);
  });

  test("while no role may be given, a row offers none to move to", () => {
    const none = {
      ...data,
      machineRoles: data.machineRoles.map((one) => ({
        ...one,
        roles: one.roles.map((role) => ({ ...role, pickable: false })),
      })),
    };
    expect(
      viewOf(filled(none, HOME), "gardens", "tendies").tendies[0]!.moves.roles,
    ).toEqual([]);
  });
});

describe("calls on a board, by kind", () => {
  const woken = wokenIn(snoozedFixture());
  const moss = filled(woken, opened(MOSS));
  const kindsIn = (board: Board, region: string) =>
    viewOf(board, region, "asks").calls.map((call) => [
      call.key,
      call.wants.kind,
    ]);

  test("a look stands in its own region to look at, and the asks and troubles in the one that needs you", () => {
    const looks = viewOf(moss, "looks", "asks");
    expect([
      kindsIn(moss, "asks").some(([, kind]) => kind === "look"),
      kindsIn(moss, "looks"),
      looks.waiting,
      looks.none,
      viewOf(moss, "asks", "asks").none,
    ]).toEqual([
      false,
      [["ask-woke", "look"]],
      [],
      "Nothing to look at.",
      "Nothing waits on you.",
    ]);
  });

  test("a look reads as what it shows, why as its context, and clears as seen without telling its Tendy", () => {
    const [look] = viewOf(moss, "looks", "asks").calls as readonly AskView[];
    expect([
      look?.title,
      look?.line,
      look?.why,
      look?.questions,
      look?.wants,
      look?.clear,
    ]).toEqual([
      "Back from the Backyard: 2 decisions made alone, 1 question waiting.",
      "Back from the Backyard: 2 decisions made alone, 1 question waiting.",
      "It is back in Moss, after Linden.",
      [],
      { kind: "look", shows: { kind: "none" } },
      {
        act: { kind: "dismiss", ask: CallId.spelled("ask-woke") },
        word: "Seen",
        says: "Seen: it clears, and Rowan is not told",
        asks: null,
      },
    ]);
  });

  test("a board kept from before calls had kinds shows every kind in its one region", () => {
    const kept = filled(
      onBoard(
        woken,
        MOSS,
        withRegions(boardOf(woken, opened(MOSS))!, [
          regionAt("all", "needs-you", "garden.asks"),
        ]),
      ),
      opened(MOSS),
    );
    const byKey = (one: readonly unknown[], other: readonly unknown[]) =>
      String(one[0]).localeCompare(String(other[0]));
    expect([...kindsIn(kept, "all")].sort(byKey)).toEqual(
      [...kindsIn(kept, "asks"), ...kindsIn(kept, "looks")].sort(byKey),
    );
  });
});

describe("proposals on a board", () => {
  const data = fixture();
  const proposal = (
    id: string,
    edit: Proposal["edit"],
    by: Proposal["by"],
  ): Proposal => ({ id, edit, by, at: "2026-11-11T11:10:00Z" });
  const proposed = (proposals: readonly Proposal[]): Board =>
    filled(
      onBoard(data, REED, {
        places: [],
        template: startingBoard("garden").template,
        proposals,
      }),
      opened(REED),
    );

  test("draw in place: an added region joins the board, a removed one stays until the lock, and the board counts the changes", () => {
    const note: Region = {
      ...regionAt("note", "drawn", "garden.drawing"),
      source: { name: "garden.drawing", params: { drawing: "note" } },
    };
    const board = proposed([
      proposal(
        "p-1",
        { kind: "remove", region: "conversation" },
        { kind: "tendy", tendy: TIDAL_WREN },
      ),
      proposal(
        "p-2",
        { kind: "add", region: note },
        { kind: "role", role: "fixer" },
      ),
    ]);
    expect(
      board.regions.map(({ region, proposals }) => [region.id, proposals]),
    ).toEqual([
      ["canvas", []],
      ["asks", []],
      ["looks", []],
      ["conversation", [{ id: "p-1", change: "remove", by: "Linden" }]],
      ["note", [{ id: "p-2", change: "add", by: "Fixer" }]],
    ]);
    expect(board.layout).toEqual({ kind: "changes", count: 2 });
  });

  test("a region removed and added again under the same id draws once, where the add puts it, with both proposals on it", () => {
    const readded: Region = {
      ...startingBoard("garden").template.regions.find(
        (each) => each.id === "asks",
      )!,
      title: "Asked",
    };
    const board = proposed([
      proposal("p-1", { kind: "remove", region: "asks" }, { kind: "person" }),
      proposal(
        "p-2",
        { kind: "add", region: readded },
        { kind: "tendy", tendy: MOSS },
      ),
    ]);
    const asks = board.regions.filter(({ region }) => region.id === "asks");
    expect(asks.map(({ region }) => region)).toEqual([readded]);
    expect(
      asks[0]!.proposals.map((each) => [each.id, each.change, each.by]),
    ).toEqual([
      ["p-1", "remove", "you"],
      ["p-2", "add", "Moss"],
    ]);
  });

  test("a proposal by a Tendy the data does not hold reads as the id it was made by, and by a role not listed as the role's name made from its id", () => {
    const board = proposed([
      proposal(
        "p-1",
        { kind: "remove", region: "asks" },
        { kind: "tendy", tendy: "t-long-gone" },
      ),
      proposal(
        "p-2",
        { kind: "remove", region: "canvas" },
        { kind: "role", role: "pantry" },
      ),
    ]);
    expect(pairedOf(board, "asks").proposals).toEqual([
      { id: "p-1", change: "remove", by: "t-long-gone" },
    ]);
    expect(pairedOf(board, "canvas").proposals).toEqual([
      { id: "p-2", change: "remove", by: "Pantry" },
    ]);
  });
});

describe("filling is a function of its arguments", () => {
  test("the same data and moment fill the same board, and a later moment only ages it", () => {
    const data = fixture();
    const board = boardOf(data, opened(MOSS))!;
    expect(fillBoard(opened(MOSS), board, data, FIXTURE_NOW)).toEqual(
      fillBoard(opened(MOSS), board, fixture(), FIXTURE_NOW),
    );
    expect(startedRows(data, MOSS, FIXTURE_NOW + 2 * 60 * 60_000)[0]!.age).toBe(
      "2h",
    );
  });

  test("a subject whose Tendy the data does not hold fills nothing it could be blamed for: it is refused", () => {
    const data = fixture();
    expect(() =>
      fillBoard(
        opened(TendyId.spelled("t-gone")),
        startingBoard("garden"),
        data,
        FIXTURE_NOW,
      ),
    ).toThrow("t-gone");
  });
});

describe("calls that wait for a link", () => {
  const data = fixture();
  const SAY: WaitingCall = data.waiting[0]!;
  const RENAME: WaitingCall = data.waiting[1]!;
  const answering = (refused: WaitingCall["refused"]): WaitingCall => ({
    id: "call-answer",
    procedure: "asks.answer",
    about: { kind: "kept", what: "ask", id: "ask-cap" },
    machine: "devbox",
    at: "2026-11-11T11:28:00.000Z",
    hand: { kind: "person" },
    from: { kind: "person" },
    refused,
  });
  const unknown: WaitingCall = {
    ...SAY,
    id: "call-gone",
    about: { kind: "tendy", tendy: TendyId.spelled("t-gone") },
  };
  const rowIn = (shown: Data, tendy: TendyId): TendyRowView => {
    const rows = (each: readonly TendyRowView[]): readonly TendyRowView[] =>
      each.flatMap((row) => [row, ...rows(row.started)]);
    return rows(viewOf(filled(shown, HOME), "gardens", "tendies").tendies).find(
      (row) => row.id === tendy,
    )!;
  };

  test("Needs you lists each call in plain words, the machine it waits for, how long, and a press that drops it, and one refused as a trouble that says why", () => {
    const asks = viewOf(filled(data, opened(REED)), "asks", "asks");
    expect([
      asks.waiting.map((line) => line.key),
      asks.calls.map((call) => call.wants.kind),
      waitingLinesOf(asks),
    ]).toEqual([
      [SAY.id],
      ["trouble"],
      [
        {
          key: SAY.id,
          what: "Words to Thistle",
          machine: "devbox",
          since: "5m",
          refused: null,
          drop: { kind: "dropWaiting", waiting: SAY.id },
        },
        {
          key: RENAME.id,
          what: "Rename Thistle",
          machine: "devbox",
          since: "4m",
          refused: "Thistle has ended on devbox",
          drop: { kind: "dropWaiting", waiting: RENAME.id },
        },
      ],
    ]);
  });

  test("is listed once, in the garden of the Tendy it is about, and a call whose Tendy the data does not know is listed at Home only", () => {
    const shown = { ...data, waiting: [...data.waiting, unknown] };
    const keys = (subject: Subject) =>
      waitingLinesOf(viewOf(filled(shown, subject), "asks", "asks")).map(
        (line) => line.key,
      );
    expect([
      keys(HOME),
      keys(opened(MOSS)),
      keys(opened(REED)),
      keys(opened(FERN)),
    ]).toEqual([[unknown.id], [], [SAY.id, RENAME.id], []]);
  });

  test("a Tendy's row carries the words of each change that waits for it, and none for one refused", () => {
    expect(rowIn(data, REED).callsHeld).toEqual([
      "Words to Thistle waits for the link to devbox",
    ]);
    expect(rowIn({ ...data, waiting: [RENAME] }, REED).callsHeld).toEqual([]);
    expect(rowIn(data, MOSS).callsHeld).toEqual([]);
  });

  test("a Tendy whose own ask waits only as an assumption, as a Safety refusal does, still needs you, and its row says the ask", () => {
    const asked = {
      ...data.asks[0]!,
      id: CallId.spelled("ask-refused"),
      from: MOSS,
      wants: {
        kind: "answer" as const,
        questions: [
          {
            question: 'Safety refused "make deploy-docs": let it run?',
            options: [],
            several: false,
            ownWords: "shown" as const,
            settings: null,
          },
        ],
        wait: { kind: "assumption" as const, assumption: "it did not run" },
        holdsUp: null,
        answerBy: "2026-11-11T13:00:00Z",
        overdue: false,
        argument: { kind: "none" as const },
      },
    };
    const shown: Data = {
      ...data,
      asks: [asked],
      tendies: data.tendies.map((tendy) =>
        tendy.id === MOSS
          ? { ...tendy, state: { kind: "idle" as const } }
          : tendy,
      ),
    };
    expect([rowIn(shown, MOSS).state, rowIn(shown, MOSS).line]).toEqual([
      "needs",
      'Safety refused "make deploy-docs": let it run?',
    ]);
  });

  test("a Tendy whose Safety reviewer asks the person needs you on a board, though the reviewer has no row of its own", () => {
    const asked = {
      ...data.asks[0]!,
      id: CallId.spelled("ask-sedge"),
      from: STILL_SEDGE,
    };
    const shown: Data = {
      ...data,
      asks: [asked],
      tendies: data.tendies.map((tendy) =>
        tendy.id === FERN
          ? { ...tendy, state: { kind: "idle" as const } }
          : tendy,
      ),
    };
    expect([rowIn(data, FERN).state, rowIn(shown, FERN).state]).toEqual([
      "working",
      "needs",
    ]);
  });

  test("an ask whose answer waits is marked with the machine it waits for, and not once the answer is refused", () => {
    const askIn = (shown: Data) =>
      (
        viewOf(filled(shown, HOME), "asks", "asks").calls.find(
          (call) => call.key === "ask-cap",
        ) as AskView
      ).waitsFor;
    expect([
      askIn({ ...data, waiting: [answering(null)] }),
      askIn({
        ...data,
        waiting: [
          answering({ kind: { kind: "gone" }, why: "the ask was withdrawn" }),
        ],
      }),
      askIn(data),
    ]).toEqual(["devbox", null, null]);
    expect(
      rowIn({ ...data, waiting: [answering(null)] }, TIDAL_WREN).callsHeld,
    ).toEqual(["An answer to Linden's ask waits for the link to devbox"]);
  });
});

describe("what a window opens on, by whether a root is heard", () => {
  test("data with a root opens on Home", () => {
    const data = fixture();
    expect(homeKnownOf(data)).toEqual({
      kind: "home",
      home: data.tendies.find((one) => one.parent === null)!,
    });
  });

  test("with no root on the machine you sit at, it asks where Home should run", () => {
    expect(
      homeKnownOf({
        ...fixture(),
        tendies: [],
        machines: [
          {
            kind: "here",
            machine: "local",
            newHome: { kind: "offered" },
            unreached: null,
          },
        ],
      }),
    ).toEqual({ kind: "place" });
  });

  test("with no root on the machine you sit at and a record that Home was moved from it to devbox, it has not heard from Home there and never asks where Home should run", () => {
    const moved: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
      ],
      homesAway: [
        {
          home: TendyId.spelled("t-moss"),
          to: { kind: "machine", machine: "devbox" },
        },
      ],
    };
    expect(homeKnownOf(moved)).toEqual({
      kind: "away",
      to: { kind: "machine", machine: "devbox" },
      newHome: { kind: "offered" },
    });
  });

  test("a record of a move kept before the machine it went to was written down still means Home went away from here, with no machine named", () => {
    const moved: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
      ],
      homesAway: [{ home: TendyId.spelled("t-moss"), to: { kind: "unnamed" } }],
    };
    expect(homeKnownOf(moved)).toEqual({
      kind: "away",
      to: { kind: "unnamed" },
      newHome: { kind: "offered" },
    });
  });

  test("once the root is listed again, a record of the move changes nothing: it opens on Home", () => {
    const data = {
      ...fixture(),
      homesAway: [
        {
          home: TendyId.spelled("t-moss"),
          to: { kind: "machine" as const, machine: "devbox" },
          newHome: { kind: "offered" as const },
        },
      ],
    };
    expect(homeKnownOf(data)).toEqual({
      kind: "home",
      home: data.tendies.find((one) => one.parent === null)!,
    });
  });

  test("with no root on a linked machine, it has not heard from Home", () => {
    const data: Data = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here",
          machine: "devbox",
          newHome: { kind: "offered" },
          unreached: null,
        },
        {
          kind: "notConnected",
          machine: "local",
          lastConnected: null,
          reach: { kind: "trying" },
          redials: true,
        },
      ],
    };
    expect(homeKnownOf(data)).toEqual({ kind: "unheard" });
  });
});

describe("the set-up page, step by step, from the data and the reads' answers", () => {
  const LOCAL: MachineEntry = {
    kind: "here",
    machine: "local",
    newHome: { kind: "offered" },
    unreached: null,
  };
  const READING: SetUpReads = {
    hosts: { kind: "reading" },
    links: [],
    chosen: null,
    programs: new Map(),
    listed: [],
    ladders: [],
  };
  const hostsRead = (
    hosts: readonly string[],
    notes: readonly string[] = [],
  ): SetUpReads["hosts"] => ({ kind: "read", hosts: { hosts, notes } });
  const rootless = (machines: readonly MachineEntry[]): Data => ({
    ...fixture(),
    tendies: [],
    machines,
  });
  const linkOf = (
    machine: string,
    link: MachineLink["link"],
    start: MachineLink["start"],
  ): MachineLink => ({
    machine,
    host: `${machine}-host`,
    link,
    seen: null,
    build: null,
    start,
    ownHandOff: { kind: "clear" },
  });
  const DOWN: MachineLink["link"] = {
    kind: "down",
    since: "2026-11-11T11:00:00.000Z",
  };
  const placeIn = (
    shown: SetUp,
  ): Extract<SetUp, { readonly kind: "place" }> => {
    if (shown.kind !== "place") throw new Error(`the page is on ${shown.kind}`);
    return shown;
  };

  test("with no hosts read yet, this machine alone is offered and chosen, the press starts Home here, and nothing is said about hosts", () => {
    expect(setUpOf(rootless([LOCAL]), FIXTURE_NOW, READING)).toEqual({
      kind: "place",
      question: "Where should Home run?",
      rows: [{ kind: "here", machine: "local", label: "This machine" }],
      chosen: "local",
      press: { kind: "start", machine: "local", words: "Start Home here" },
      hostsNotes: [],
    });
  });

  test("with no ssh hosts found, the page says why: the read's own sentence, or that the config names none", () => {
    const missing = "~/.ssh/config is not there, so no ssh hosts are offered.";
    expect(
      placeIn(
        setUpOf(rootless([LOCAL]), FIXTURE_NOW, {
          ...READING,
          hosts: hostsRead([], [missing]),
        }),
      ).hostsNotes,
    ).toEqual([missing]);
    expect(
      placeIn(
        setUpOf(rootless([LOCAL]), FIXTURE_NOW, {
          ...READING,
          hosts: hostsRead([]),
        }),
      ).hostsNotes,
    ).toEqual(["~/.ssh/config names no ssh host Tend can connect to."]);
    expect(
      placeIn(
        setUpOf(rootless([LOCAL]), FIXTURE_NOW, {
          ...READING,
          hosts: { kind: "refused", why: "the daemon is gone" },
        }),
      ).hostsNotes,
    ).toEqual(["the daemon is gone"]);
  });

  test("this machine, then each linked machine, then each ssh host not yet linked; a linked host is not offered twice", () => {
    const data = rootless([LOCAL, { kind: "connected", machine: "devbox" }]);
    const shown = placeIn(
      setUpOf(data, FIXTURE_NOW, {
        ...READING,
        hosts: hostsRead(["devbox", "studio", "attic"]),
        links: [linkOf("devbox", { kind: "connected" }, { kind: "steady" })],
      }),
    );
    expect(shown.rows).toEqual([
      { kind: "here", machine: "local", label: "This machine" },
      {
        kind: "linked",
        machine: "devbox",
        label: "devbox",
        stage: { kind: "connected" },
      },
      { kind: "host", machine: "studio", label: "studio" },
      { kind: "host", machine: "attic", label: "attic" },
    ]);
  });

  test("a host chosen makes the press connect to that host alone, and a chosen machine that is gone falls back to this machine", () => {
    const reads = { ...READING, hosts: hostsRead(["studio", "attic"]) };
    expect(
      placeIn(
        setUpOf(rootless([LOCAL]), FIXTURE_NOW, { ...reads, chosen: "attic" }),
      ).press,
    ).toEqual({ kind: "connect", host: "attic", words: "Connect to attic" });
    expect(
      placeIn(
        setUpOf(rootless([LOCAL]), FIXTURE_NOW, { ...reads, chosen: "gone" }),
      ),
    ).toMatchObject({
      chosen: "local",
      press: { kind: "start", words: "Start Home here" },
    });
  });

  test("each stage of the first connection is said on the linked row in the link's own words, and the press waits until it is connected", () => {
    const data = rootless([
      LOCAL,
      {
        kind: "notConnected",
        machine: "studio",
        lastConnected: null,
        reach: { kind: "trying" },
        redials: true,
      },
    ]);
    const stages = [
      linkOf("studio", DOWN, { kind: "asking" }),
      linkOf("studio", DOWN, {
        kind: "placing",
        build: BuildId.spelled("tracer.4"),
        step: { kind: "fetching" },
      }),
      linkOf("studio", DOWN, { kind: "starting" }),
      linkOf("studio", DOWN, { kind: "steady" }),
      linkOf("studio", { kind: "connected" }, { kind: "steady" }),
    ].map((link) =>
      placeIn(
        setUpOf(data, FIXTURE_NOW, {
          ...READING,
          chosen: "studio",
          links: [link],
        }),
      ),
    );
    expect(stages.map((shown) => [shown.rows[1], shown.press])).toEqual([
      [
        {
          kind: "linked",
          machine: "studio",
          label: "studio",
          stage: { kind: "connecting", words: "asking studio what it runs" },
        },
        { kind: "wait", machine: "studio", words: "Start Home on studio" },
      ],
      [
        {
          kind: "linked",
          machine: "studio",
          label: "studio",
          stage: {
            kind: "connecting",
            words: "studio is downloading Tend tracer.4",
          },
        },
        { kind: "wait", machine: "studio", words: "Start Home on studio" },
      ],
      [
        {
          kind: "linked",
          machine: "studio",
          label: "studio",
          stage: { kind: "connecting", words: "starting Tend on studio" },
        },
        { kind: "wait", machine: "studio", words: "Start Home on studio" },
      ],
      [
        {
          kind: "linked",
          machine: "studio",
          label: "studio",
          stage: { kind: "notConnected", heard: "not heard from yet" },
        },
        { kind: "wait", machine: "studio", words: "Start Home on studio" },
      ],
      [
        {
          kind: "linked",
          machine: "studio",
          label: "studio",
          stage: { kind: "connected" },
        },
        { kind: "start", machine: "studio", words: "Start Home on studio" },
      ],
    ]);
  });

  test("a previous connected link cannot start Home once the machine is down, signed out or stopped", () => {
    const lost = { since: DOWN.since, cause: "link closed", alerting: false };
    const links = [linkOf("studio", { kind: "connected" }, { kind: "steady" })];
    for (const reach of [
      { kind: "down", ...lost },
      { kind: "signedOut", ...lost },
      { kind: "stopped", at: DOWN.since },
    ] as const) {
      const data = rootless([
        LOCAL,
        {
          kind: "notConnected",
          machine: "studio",
          lastConnected: DOWN.since,
          reach,
          redials: reach.kind !== "stopped",
        },
      ]);
      const shown = placeIn(
        setUpOf(data, FIXTURE_NOW, { ...READING, chosen: "studio", links }),
      );
      expect(shown.rows[1]).toMatchObject({ stage: { kind: "notConnected" } });
      expect(shown.press.kind).toBe("wait");
    }
  });

  test("the press starts Home only when the daemon says a new Home may start, on this machine and on a connected one alike", () => {
    const loft: MachineEntry = { kind: "connected", machine: "the loft" };
    const links = [
      linkOf("the loft", { kind: "connected" }, { kind: "steady" }),
    ];
    const pressOn = (newHome: NewHome, chosen: string): string =>
      placeIn(
        setUpOf(rootless([{ ...LOCAL, newHome }, loft]), FIXTURE_NOW, {
          ...READING,
          chosen,
          links,
        }),
      ).press.kind;
    const waits: NewHome = { kind: "waiting", machines: ["the loft"] };
    const waitsElsewhere: NewHome = { kind: "waiting", machines: ["the shed"] };
    const offered: NewHome = { kind: "offered" };
    expect([
      pressOn(waits, "local"),
      pressOn(waits, "the loft"),
      pressOn(waitsElsewhere, "the loft"),
      pressOn(offered, "local"),
      pressOn(offered, "the loft"),
    ]).toEqual(["wait", "wait", "wait", "start", "start"]);
  });

  test("from a daemon that does not say whether a new Home may start, the press waits and does not wear the words of a start", () => {
    const pressOf = (newHome: NewHome) =>
      placeIn(setUpOf(rootless([{ ...LOCAL, newHome }]), FIXTURE_NOW, READING))
        .press;
    const [unsaid, offered] = [
      pressOf(NEW_HOME_UNSAID),
      pressOf({ kind: "offered" }),
    ];
    expect([unsaid.kind, unsaid.words === offered.words]).toEqual([
      "wait",
      false,
    ]);
  });

  test("a failed connection says why on its row, and so does one that has nothing to place; with no link read, the data says how lately it was heard", () => {
    const data = rootless([
      LOCAL,
      {
        kind: "notConnected",
        machine: "studio",
        lastConnected: "2026-11-11T09:30:00.000Z",
        reach: { kind: "trying" },
        redials: true,
      },
    ]);
    const failed = placeIn(
      setUpOf(data, FIXTURE_NOW, {
        ...READING,
        links: [
          linkOf("studio", DOWN, {
            kind: "failed",
            why: "the ssh host studio did not answer",
          }),
        ],
      }),
    );
    const nothing = placeIn(
      setUpOf(data, FIXTURE_NOW, {
        ...READING,
        links: [linkOf("studio", DOWN, { kind: "nothingToPlace" })],
      }),
    );
    const unread = placeIn(setUpOf(data, FIXTURE_NOW, READING));
    expect([failed.rows[1], nothing.rows[1], unread.rows[1]]).toEqual([
      {
        kind: "linked",
        machine: "studio",
        label: "studio",
        stage: {
          kind: "failed",
          words:
            "Tend did not start on studio: the ssh host studio did not answer",
        },
      },
      {
        kind: "linked",
        machine: "studio",
        label: "studio",
        stage: {
          kind: "failed",
          words:
            "This machine has nothing to put on studio: it was started with neither --ships nor --far",
        },
      },
      {
        kind: "linked",
        machine: "studio",
        label: "studio",
        stage: { kind: "notConnected", heard: "last heard 2h ago" },
      },
    ]);
  });

  test("connecting writes exactly the chosen host, name and alias the same, beside what is linked; letting go takes out that one alone", () => {
    expect(linkedWith({ devbox: "devbox-host" }, "studio")).toEqual({
      devbox: "devbox-host",
      studio: "studio",
    });
    expect(linkedWith(null, "studio")).toEqual({ studio: "studio" });
    expect(
      linkedWithout({ devbox: "devbox-host", studio: "studio" }, "studio"),
    ).toEqual({ devbox: "devbox-host" });
  });

  describe("once Home is started, the programs found", () => {
    const home = (machine: string): Data => ({
      ...fixture(),
      machines: [LOCAL, { kind: "connected", machine: "devbox" }],
      tendies: fixture().tendies.map((one) =>
        one.parent === null ? { ...one, machine } : one,
      ),
    });
    const CALLED: Readonly<Record<string, string>> = {
      "claude-code": "Claude Code",
      codex: "Codex",
      pi: "Pi",
    };
    const found = (adapter: string, path: string): ProgramFound => ({
      kind: "found",
      adapter,
      called: CALLED[adapter] ?? adapter,
      path,
    });
    const programsIn = (
      shown: SetUp,
    ): Extract<SetUp, { readonly kind: "programs" }> => {
      if (shown.kind !== "programs")
        throw new Error(`the page is on ${shown.kind}`);
      return shown;
    };

    test("on one machine, when Home runs where you sit: each found program by name, machine and path, none listed, with the line about settings", () => {
      const reads: SetUpReads = {
        ...READING,
        programs: new Map([
          [
            "local",
            {
              kind: "read",
              found: [
                found("claude-code", "/usr/local/bin/claude"),
                { kind: "missing", adapter: "pi", called: "Pi" },
                found("codex", "/opt/bin/codex"),
              ],
            },
          ],
        ]),
      };
      const shown = programsIn(setUpOf(home("local"), FIXTURE_NOW, reads));
      expect(setUpMachinesOf(home("local"), shown.home)).toEqual(["local"]);
      expect([shown.question, shown.reading, shown.notes, shown.later]).toEqual(
        [
          "Which programs should Tendies use?",
          false,
          [],
          "Programs can be added later in settings.",
        ],
      );
      expect(shown.lines).toEqual([
        {
          key: "local:claude-code",
          name: "Claude Code",
          adapter: "claude-code",
          machine: "local",
          where: "this machine",
          path: "/usr/local/bin/claude",
          added: false,
          programs: [
            {
              name: "claude-code",
              kind: "claude-code",
              machine: "local",
              executable: "/usr/local/bin/claude",
              on: true,
            },
          ],
          ladders: laddersFor([], "claude-code"),
        },
        {
          key: "local:codex",
          name: "Codex",
          adapter: "codex",
          machine: "local",
          where: "this machine",
          path: "/opt/bin/codex",
          added: false,
          programs: [
            {
              name: "codex",
              kind: "codex",
              machine: "local",
              executable: "/opt/bin/codex",
              on: true,
            },
          ],
          ladders: laddersFor([], "codex"),
        },
      ]);
    });

    test("on two machines when Home runs elsewhere: the machine you sit at first; one already listed says so, and the same kind on the other machine takes that machine's name beside its own", () => {
      const listed: Json = [
        {
          name: "claude-code",
          kind: "claude-code",
          machine: "devbox",
          executable: "/home/fern/.local/bin/claude",
          on: true,
        },
      ];
      const reads: SetUpReads = {
        ...READING,
        listed,
        ladders: laddersFor([], "claude-code")!,
        programs: new Map<string, ProgramsRead>([
          [
            "devbox",
            {
              kind: "read",
              found: [found("claude-code", "/home/fern/.local/bin/claude")],
            },
          ],
          [
            "local",
            {
              kind: "read",
              found: [
                found("claude-code", "/usr/local/bin/claude"),
                found("pi", "/usr/local/bin/pi"),
              ],
            },
          ],
        ]),
      };
      const shown = programsIn(setUpOf(home("devbox"), FIXTURE_NOW, reads));
      expect(
        shown.lines.map((line) => [
          line.name,
          line.where,
          line.added,
          line.programs,
          line.ladders,
        ]),
      ).toEqual([
        ["Claude Code", "devbox", true, null, null],
        [
          "Claude Code",
          "this machine",
          false,
          [
            ...(listed as readonly Json[]),
            {
              name: "claude-code-local",
              kind: "claude-code",
              machine: "local",
              executable: "/usr/local/bin/claude",
              on: true,
            },
          ],
          null,
        ],
        [
          "Pi",
          "this machine",
          false,
          [
            ...(listed as readonly Json[]),
            {
              name: "pi",
              kind: "pi",
              machine: "local",
              executable: "/usr/local/bin/pi",
              on: true,
            },
          ],
          null,
        ],
      ]);
    });

    test("a program kept but turned off is offered again, and its press turns it on", () => {
      const off = {
        name: "claude-code",
        kind: "claude-code",
        machine: "local",
        executable: "/usr/local/bin/claude",
        on: false,
      };
      const pi = {
        name: "pi",
        kind: "pi",
        machine: "local",
        executable: "/usr/local/bin/pi",
        on: true,
      };
      const reads: SetUpReads = {
        ...READING,
        listed: [off, pi],
        ladders: laddersFor([], "pi")!,
        programs: new Map<string, ProgramsRead>([
          [
            "local",
            {
              kind: "read",
              found: [
                found("claude-code", "/usr/local/bin/claude"),
                found("pi", "/usr/local/bin/pi"),
              ],
            },
          ],
        ]),
      };
      const shown = programsIn(setUpOf(home("local"), FIXTURE_NOW, reads));
      expect(
        shown.lines.map((line) => [
          line.name,
          line.added,
          line.programs,
          line.ladders,
        ]),
      ).toEqual([
        ["Claude Code", false, [{ ...off, on: true }, pi], null],
        ["Pi", true, null, null],
      ]);
    });

    test("a machine still being read says so, one that could not be read says why, and one with none found says that", () => {
      const reads: SetUpReads = {
        ...READING,
        programs: new Map<string, ProgramsRead>([
          [
            "devbox",
            { kind: "refused", why: "the link to devbox gave no answer" },
          ],
        ]),
      };
      const reading = programsIn(setUpOf(home("devbox"), FIXTURE_NOW, reads));
      const none = programsIn(
        setUpOf(home("devbox"), FIXTURE_NOW, {
          ...reads,
          programs: new Map<string, ProgramsRead>([
            ...reads.programs,
            [
              "local",
              {
                kind: "read",
                found: [{ kind: "missing", adapter: "pi", called: "Pi" }],
              },
            ],
          ]),
        }),
      );
      expect([
        reading.reading,
        reading.notes,
        none.reading,
        none.notes,
      ]).toEqual([
        true,
        [
          "The programs on devbox could not be read: the link to devbox gave no answer",
        ],
        false,
        [
          "The programs on devbox could not be read: the link to devbox gave no answer",
          "No program Tend has an adapter for was found on this machine.",
        ],
      ]);
    });
  });
});

describe("what a garden's Tendies hold, as its board shows it", () => {
  const HOLDS = regionAt("holds", "holds", "garden.holds");
  const minutesBefore = (minutes: number): string =>
    new Date(FIXTURE_NOW - minutes * 60_000).toISOString();
  const kit = (
    toolkit: string,
    name: string,
    from: TendyHolds["toolkits"][number]["from"],
  ): TendyHolds["toolkits"][number] => ({
    toolkit: ToolkitId.spelled(toolkit),
    name,
    from,
  });
  const ember: TendyHolds = {
    toolkits: [
      kit("garden", "Garden", [{ kind: "base" }]),
      kit("pr", "Pull requests", [{ kind: "role" }]),
      kit("follow-ups", "Follow-ups", [{ kind: "garden", at: FERN }]),
      kit("review", "Review", [{ kind: "role" }, { kind: "garden", at: FERN }]),
    ],
    listeners: [
      {
        of: { kind: "toolkit", toolkit: ToolkitId.spelled("pr"), id: "watch" },
        every: 5_000,
        looked: minutesBefore(2),
        acted: minutesBefore(60),
        failed: null,
      },
      {
        of: {
          kind: "toolkit",
          toolkit: ToolkitId.spelled("follow-ups"),
          id: "due",
        },
        every: 15 * 60_000,
        looked: minutesBefore(5),
        acted: null,
        failed: {
          at: minutesBefore(5),
          what: "crashed",
          why: "no pull request is held",
        },
      },
      {
        of: { kind: "role", id: "nudge" },
        every: 2 * 60 * 60_000,
        looked: minutesBefore(1),
        acted: minutesBefore(1),
        failed: {
          at: minutesBefore(30),
          what: "was refused github.comment",
          why: "not picked",
        },
      },
      {
        of: { kind: "written", id: "remind" },
        every: 60_000,
        looked: null,
        acted: null,
        failed: null,
      },
    ],
    looking: { kind: "looks" },
  };
  const fern: TendyHolds = {
    toolkits: [
      kit("garden", "Garden", [{ kind: "base" }]),
      kit("crew", "Crew", [{ kind: "role" }]),
    ],
    listeners: [],
    looking: { kind: "stopped", garden: JUNIPER },
  };
  const holding = (
    data: Data,
    tendy: TendyId,
    holds: TendyHolds | null,
  ): Data => ({
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === tendy ? { ...each, holds } : each,
    ),
  });
  const withHolds = (data: Data): Data =>
    holding(
      holding(
        onBoard(data, FERN, withRegions(boardOf(data, opened(FERN))!, [HOLDS])),
        FERN,
        fern,
      ),
      EMBER,
      ember,
    );

  test("a listener that waits for a rest to end says so and until when, and is no trouble", () => {
    const paused: TendyHolds = {
      ...ember,
      listeners: ember.listeners.map((one) =>
        one.failed === null
          ? one
          : { ...one, failed: { ...one.failed, what: PAUSED, why: "spent" } },
      ),
    };
    const view = viewOf(
      filled(holding(withHolds(fixture()), EMBER, paused), opened(FERN)),
      "holds",
      "holds",
    );
    const due = view.tendies[1]!.listeners[1]!;
    expect([due.failed, due.trouble]).toEqual([
      "5m ago it paused: spent",
      false,
    ]);
  });

  test("each Tendy of the garden is a group: the garden's own Tendy first; a toolkit held beyond the role says why in words, and listeners say when they looked and acted, a failure since their last look in the trouble voice", () => {
    const view = viewOf(
      filled(withHolds(fixture()), opened(FERN)),
      "holds",
      "holds",
    );
    expect(view.tendies.map((one) => [one.name, one.role])).toEqual([
      ["Fern", "Builder"],
      ["Poppy", "Fixer"],
    ]);
    expect(view.tendies.map((one) => one.held)).toEqual([
      {
        kind: "only",
        words: "Holds only what every Builder holds: Garden, Crew.",
      },
      {
        kind: "each",
        toolkits: [
          { key: "garden", name: "Garden", why: "every role holds it" },
          { key: "pr", name: "Pull requests", why: "every Fixer holds it" },
          {
            key: "follow-ups",
            name: "Follow-ups",
            why: "the setting of Fern adds it to the Fixers inside it",
          },
          {
            key: "review",
            name: "Review",
            why: "every Fixer holds it, and the setting of Fern adds it to the Fixers inside it",
          },
        ],
      },
    ]);
    expect(view.tendies[1]!.listeners).toEqual([
      {
        key: "toolkit:pr:watch",
        name: "Pull requests · watch",
        says: "looks every 5s and last acted 1h ago.",
        failed: null,
        trouble: false,
      },
      {
        key: "toolkit:follow-ups:due",
        name: "Follow-ups · due",
        says: "looks every 15m and has not acted yet.",
        failed: "5m ago it crashed: no pull request is held",
        trouble: true,
      },
      {
        key: "role:nudge",
        name: "Fixer · nudge",
        says: "looks every 2h and last acted 1m ago.",
        failed: "30m ago it was refused github.comment: not picked",
        trouble: false,
      },
      {
        key: "written:remind",
        name: "written by Poppy · remind",
        says: "looks every 1m and has not looked yet.",
        failed: null,
        trouble: false,
      },
    ]);
  });

  test("a Tendy whose listeners the daemon stops says so on its own group, naming the garden whose setting stops them, whatever the viewed garden's own setting; one with no listener says nothing of it", () => {
    const data = withHolds(fixture());
    const stopped = (
      looking: TendyHolds["looking"],
    ): readonly (string | null)[] => {
      const view = viewOf(
        filled(holding(data, EMBER, { ...ember, looking }), opened(FERN)),
        "holds",
        "holds",
      );
      return [view.says, ...view.tendies.map((one) => one.stopped)];
    };
    expect([
      stopped({ kind: "stopped", garden: FERN }),
      stopped({ kind: "looks" }),
      stopped({ kind: "stopped", garden: TendyId.spelled("t-far") }),
    ]).toEqual([
      [null, null, "Poppy's listeners are off in Fern."],
      [null, null, null],
      [null, null, "Poppy's listeners are off in a garden not listed here."],
    ]);
    expect(
      viewOf(
        filled(holding(data, EMBER, { ...ember, listeners: [] }), opened(FERN)),
        "holds",
        "holds",
      ).says,
    ).toBe("No Tendy here has a listener.");
  });

  test("a garden whose name is not known is said to be not listed here, never by its id", () => {
    const far = TendyId.spelled("t-far-garden");
    const view = viewOf(
      filled(
        holding(withHolds(fixture()), EMBER, {
          ...ember,
          toolkits: [kit("bell", "Bell", [{ kind: "garden", at: far }])],
        }),
        opened(FERN),
      ),
      "holds",
      "holds",
    );
    expect(view.tendies[1]!.held).toEqual({
      kind: "each",
      toolkits: [
        {
          key: "bell",
          name: "Bell",
          why: "the setting of a garden not listed here adds it to the Fixers inside it",
        },
      ],
    });
  });

  test("a Tendy whose daemon is older than this listing is said to run an older Tend, not to hold nothing", () => {
    const view = viewOf(
      filled(holding(withHolds(fixture()), EMBER, null), opened(FERN)),
      "holds",
      "holds",
    );
    expect(view.tendies[1]).toMatchObject({
      name: "Poppy",
      held: {
        kind: "only",
        words: "devbox runs an older Tend, so what Poppy holds is not shown.",
      },
      stopped: null,
      listeners: [],
    });
  });

  test("on Home's board it is Home's own Tendy and the Tendies standing in Home, named Home", () => {
    const data = fixture();
    const home = onBoard(
      data,
      JUNIPER,
      withRegions(boardOf(data, HOME)!, [HOLDS]),
    );
    const view = viewOf(filled(home, HOME), "holds", "holds");
    expect([view.tendies.map((one) => one.name), view.says]).toEqual([
      ["Home", "Moss", "Fern"],
      "No Tendy here has a listener.",
    ]);
  });
});

describe("a region of a source or a component that takes parameters", () => {
  const data = fixture();
  const KIND = ComponentId.spelled("notes.kind");
  const DESK = ComponentId.spelled("notes.desk");
  const kindRegions: readonly Region[] = [
    {
      id: "list",
      title: null,
      component: "bound-list",
      source: { name: "notes.kept", params: { kind: "{kind}" } },
    },
  ];
  const deskRegions: readonly Region[] = [
    {
      id: "later",
      title: null,
      component: KIND,
      params: { kind: "{first}" },
    } as Region,
  ];
  const PAIR = ComponentId.spelled("notes.pair");
  const pairRegions: readonly Region[] = [
    {
      id: "top",
      title: null,
      component: KIND,
      params: { kind: "top" },
    } as Region,
    {
      id: "low",
      title: null,
      component: KIND,
      params: { kind: "low" },
    } as Region,
  ];
  const shows = (
    id: string,
    component: ComponentId,
    params: Readonly<Record<string, string>>,
  ): Region => ({ id, title: null, component, params }) as Region;
  const rows = (from: string): Json => ({
    from,
    groups: [{ name: "Rows", waits: false }],
    items: [
      {
        id: from,
        title: from,
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
      },
    ],
  });
  const listedOn = (from: string, region: string) => ({
    shape: "list",
    view: {
      from,
      groups: [{ name: "Rows", waits: false }],
      items: [
        {
          id: from,
          reference: from,
          title: from,
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
          press: null,
          also: null,
          address: null,
          opens: null,
          asks: null,
        },
      ],
      on: {
        board: { kind: "tendy", tendy: MOSS },
        region: RegionId.spelled(region),
      },
      unpressed: null,
      here: true,
      read: {
        source: { name: "notes.kept", params: { kind: from } },
        at: READ_AT,
        failed: null,
        quiet: null,
      },
    },
  });
  const READ_AT = "2026-11-11T11:30:00.000Z";
  const timed = (
    read:
      | { readonly kind: "read"; readonly value: Json }
      | { readonly kind: "kept"; readonly value: Json; readonly why: string }
      | { readonly kind: "failed"; readonly why: string },
  ): SourceRead => {
    if (read.kind === "read") return { ...read, at: READ_AT };
    if (read.kind === "kept")
      return { ...read, at: READ_AT, since: READ_AT, rests: null };
    return { ...read, since: READ_AT, rests: null };
  };
  const readOf = (
    kind: string,
    read:
      | { readonly kind: "read"; readonly value: Json }
      | { readonly kind: "kept"; readonly value: Json; readonly why: string }
      | { readonly kind: "failed"; readonly why: string },
  ) => ({
    source: { name: "notes.kept", params: { kind } },
    every: 60_000,
    read: timed(read),
  });
  const mossWith = (
    regions: readonly Region[],
    readings: Data["tendies"][number]["readings"],
    machine: string,
  ): Data => ({
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === MOSS
        ? {
            ...each,
            machine,
            board: lockedBoard({
              id: "garden",
              regions: [...startingBoard("blank").template.regions, ...regions],
            }),
            components: [
              {
                id: KIND,
                params: ["kind"],
                regions: kindRegions,
                troubles: [],
              },
              {
                id: DESK,
                params: ["first"],
                regions: deskRegions,
                troubles: [],
              },
              { id: PAIR, params: [], regions: pairRegions, troubles: [] },
            ],
            readings,
          }
        : each,
    ),
  });
  const listIn = (
    board: Board,
    region: string,
    inner: readonly string[],
  ): unknown => {
    const found = pairedOf(board, region);
    return inner.reduce<unknown>((view, id) => {
      const shown = view as {
        readonly shape: string;
        readonly view: {
          readonly regions: readonly {
            readonly region: Region;
            readonly view: unknown;
            readonly trouble: string | null;
          }[];
        };
      } | null;
      const next = shown?.view.regions.find((one) => one.region.id === id);
      return next === undefined ? null : (next.trouble ?? next.view);
    }, found.trouble ?? found.view);
  };

  test("one component shown by two regions with different parameters shows each its own rows, and a component inside another reads what the outer region gave", () => {
    const moss = filled(
      mossWith(
        [
          shows("todo", KIND, { kind: "todo" }),
          shows("done", KIND, { kind: "done" }),
          shows("desk", DESK, { first: "later" }),
        ],
        [
          readOf("todo", { kind: "read", value: rows("todo") }),
          readOf("done", { kind: "read", value: rows("done") }),
          readOf("later", { kind: "read", value: rows("later") }),
        ],
        "local",
      ),
      opened(MOSS),
    );
    expect([
      listIn(moss, "todo", ["list"]),
      listIn(moss, "done", ["list"]),
      listIn(moss, "desk", ["later", "list"]),
    ]).toEqual([
      listedOn("todo", "todo"),
      listedOn("done", "done"),
      listedOn("later", "desk"),
    ]);
  });

  test("a row a reading holds with a press shows it numbered among the list's presses, in Tend's words; a row kept with no press shows none", () => {
    const opening = (pr: number) => ({
      label: `Open #${pr}`,
      tool: "pulls.open",
      input: { pr },
      open: [],
      glyph: null,
    });
    const read: Json = {
      from: "todo",
      groups: [{ name: "Rows", waits: false }],
      items: [
        {
          id: "a",
          title: "a",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
          press: opening(12),
        },
        {
          id: "b",
          title: "b",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
        },
        {
          id: "c",
          title: "c",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
          press: opening(14),
        },
      ],
    };
    const moss = filled(
      mossWith(
        [shows("todo", KIND, { kind: "todo" })],
        [readOf("todo", { kind: "read", value: read })],
        "local",
      ),
      opened(MOSS),
    );
    const shown = listIn(moss, "todo", ["list"]) as {
      readonly view: {
        readonly items: readonly {
          readonly id: string;
          readonly press: {
            readonly at: number;
            readonly label: string;
            readonly runs: { readonly line: string };
          } | null;
        }[];
      };
    };
    expect(
      shown.view.items.map((item) => [
        item.id,
        item.press === null
          ? null
          : [item.press.at, item.press.label, item.press.runs.line],
      ]),
    ).toEqual([
      ["a", [0, "Open #12", 'Runs pulls.open with {"pr":12}']],
      ["b", null],
      ["c", [1, "Open #14", 'Runs pulls.open with {"pr":14}']],
    ]);
  });

  test("rows inside a component are numbered among every press the board's region shows, through the components it shows, in their order, and pressed on that region", () => {
    const opening = (item: string) => ({
      label: `Open ${item}`,
      tool: "notes.open",
      input: { item },
      open: [],
      glyph: null,
    });
    const two = (kind: string): Json => ({
      from: kind,
      groups: [{ name: "Rows", waits: false }],
      items: ["a", "b"].map((one) => ({
        id: `${kind}/${one}`,
        title: one,
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
        press: opening(`${kind}/${one}`),
      })),
    });
    const moss = filled(
      mossWith(
        [{ id: "shelves", title: null, component: PAIR } as Region],
        [
          readOf("low", { kind: "read", value: two("low") }),
          readOf("top", { kind: "read", value: two("top") }),
        ],
        "local",
      ),
      opened(MOSS),
    );
    type Listed = {
      readonly view: {
        readonly on: { readonly region: string };
        readonly items: readonly {
          readonly id: string;
          readonly press: { readonly at: number } | null;
        }[];
      };
    };
    const placesIn = (inner: string): readonly unknown[] => {
      const shown = listIn(moss, "shelves", [inner, "list"]) as Listed;
      return shown.view.items.map((item) => [
        item.id,
        item.press?.at ?? null,
        shown.view.on.region,
      ]);
    };
    expect([placesIn("top"), placesIn("low")]).toEqual([
      [
        ["top/a", 0, "shelves"],
        ["top/b", 1, "shelves"],
      ],
      [
        ["low/a", 2, "shelves"],
        ["low/b", 3, "shelves"],
      ],
    ]);
  });

  const emptyOn = (
    kind: string,
    failed: {
      readonly why: string;
      readonly since: string;
      readonly pressesWait: boolean;
    } | null,
  ) => ({
    shape: "list",
    view: {
      from: "",
      groups: [],
      items: [],
      on: {
        board: { kind: "tendy", tendy: MOSS },
        region: RegionId.spelled(kind),
      },
      unpressed: null,
      here: true,
      read: {
        source: { name: "notes.kept", params: { kind } },
        at: null,
        failed,
        quiet: null,
      },
    },
  });

  test("a source that failed before it ever read draws an empty list that says why and since when, not a trouble, and the region beside it draws", () => {
    const why = "the shelf is locked";
    const moss = filled(
      mossWith(
        [
          shows("todo", KIND, { kind: "todo" }),
          shows("done", KIND, { kind: "done" }),
        ],
        [
          readOf("todo", { kind: "failed", why }),
          readOf("done", { kind: "read", value: rows("done") }),
        ],
        "local",
      ),
      opened(MOSS),
    );
    expect([
      listIn(moss, "todo", ["list"]),
      listIn(moss, "done", ["list"]),
    ]).toEqual([
      emptyOn("todo", { why, since: READ_AT, pressesWait: false }),
      listedOn("done", "done"),
    ]);
  });

  test("a source not read yet draws no list and no trouble, so the region says nothing has arrived yet", () => {
    const moss = filled(
      mossWith(
        [
          shows("todo", KIND, { kind: "todo" }),
          shows("done", KIND, { kind: "done" }),
        ],
        [readOf("done", { kind: "read", value: rows("done") })],
        "local",
      ),
      opened(MOSS),
    );
    expect([
      listIn(moss, "todo", ["list"]),
      listIn(moss, "done", ["list"]),
    ]).toEqual([null, listedOn("done", "done")]);
  });

  test("a garden whose daemon runs an older Tend, which lists no readings, says so in each region of a toolkit's source, and the rest of the board draws", () => {
    const moss = filled(
      mossWith(
        [
          shows("todo", KIND, { kind: "todo" }),
          regionAt("leases", "bound-list", LEASES),
          regionAt("asks", "needs-you", "garden.asks"),
        ],
        null,
        "devbox",
      ),
      opened(MOSS),
    );
    expect([
      listIn(moss, "todo", ["list"]),
      pairedOf(moss, "leases").trouble,
      pairedOf(moss, "asks").view?.shape,
    ]).toEqual([
      "devbox runs an older Tend, so it does not read notes.kept for this board: update Tend there.",
      `devbox runs an older Tend, so it does not read ${LEASES} for this board: update Tend there.`,
      "asks",
    ]);
  });

  test("a garden on a linked machine one version behind, whose readings hold rows without groups, tags or progress, draws every row and keeps its presses", () => {
    const release = {
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy: "t-moss" },
      open: [],
      glyph: "trash",
    };
    const keep = {
      label: "Keep",
      tool: "databases.keep",
      input: { tendy: "t-moss" },
      open: [],
      glyph: "on",
    };
    const beforeShape: Json = {
      from: "Databases",
      items: [
        {
          id: "t-moss",
          title: "Moss",
          end: "database only",
          word: "ready",
          tone: "ok",
          address: "127.0.0.1:54322",
          opens: "t-moss",
          asks: null,
          press: release,
          also: keep,
        },
      ],
    };
    const far = mossWith(
      [regionAt("leases", "bound-list", LEASES)],
      [
        {
          source: { name: LEASES, params: {} },
          every: 60_000,
          read: {
            at: "2026-11-11T11:30:00.000Z",
            kind: "read",
            value: beforeShape,
          },
        },
      ],
      "devbox",
    );
    const moss = filled(far, opened(MOSS));
    const region = pairedOf(moss, "leases");
    const view = region.view?.shape === "list" ? region.view.view : null;
    const owner = far.tendies.find((each) => each.id === MOSS)!;
    const held = regionPresses(
      {
        board: owner.board,
        troubles: owner.troubles,
        components: owner.components,
        readings: owner.readings ?? [],
      },
      RegionId.spelled("leases"),
      null,
    );
    expect([
      region.trouble,
      view?.groups,
      view?.items.map((item) => [
        item.id,
        item.title,
        item.address,
        item.group,
        item.tags,
        item.progress,
        item.press?.at,
        item.also?.at,
      ]),
      held.kind === "placed" ? held.placed.map((one) => one.press.label) : [],
    ]).toEqual([
      null,
      [],
      [["t-moss", "Moss", "127.0.0.1:54322", null, [], null, 0, 1]],
      ["Release", "Keep"],
    ]);
  });

  test("a reading that does not read as a list is that region in trouble, in the words of what it could not read", () => {
    const value: Json = {
      from: "todo",
      groups: [{ name: "Rows", waits: false }],
      items: [
        {
          id: 3,
          title: "a",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
        },
      ],
    };
    const unread = decodeWith(listed, value);
    const moss = filled(
      mossWith(
        [shows("todo", KIND, { kind: "todo" })],
        [readOf("todo", { kind: "read", value })],
        "local",
      ),
      opened(MOSS),
    );
    expect([unread.kind, listIn(moss, "todo", ["list"])]).toEqual([
      "refused",
      `notes.kept sent rows this board cannot read: ${unread.kind === "refused" ? unread.why : ""}`,
    ]);
  });

  test("a reading that says its list is not here draws no rows and says the list is not here", () => {
    const moss = filled(
      mossWith(
        [shows("todo", KIND, { kind: "todo" })],
        [
          readOf("todo", {
            kind: "read",
            value: { from: "todo", kind: "not here" },
          }),
        ],
        "local",
      ),
      opened(MOSS),
    );
    const shown = listIn(moss, "todo", ["list"]) as {
      readonly view: {
        readonly items: readonly unknown[];
        readonly here: boolean;
      };
    };
    expect([shown.view.items, shown.view.here]).toEqual([[], false]);
  });

  test("a reading kept from before a read that failed draws the rows it read last with no press and no footnote, and carries when they were read, why and since when it could not read, and that its presses wait", () => {
    const opening = (pr: number) => ({
      label: `Open #${pr}`,
      tool: "pulls.open",
      input: { pr },
      open: [],
      glyph: null,
    });
    const read: Json = {
      from: "todo",
      groups: [{ name: "Rows", waits: false }],
      items: [
        {
          id: "a",
          title: "a",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
          press: opening(12),
        },
      ],
    };
    const why = "the shelf is locked";
    const moss = filled(
      mossWith(
        [shows("todo", KIND, { kind: "todo" })],
        [readOf("todo", { kind: "kept", value: read, why })],
        "local",
      ),
      opened(MOSS),
    );
    const shown = listIn(moss, "todo", ["list"]) as {
      readonly view: {
        readonly items: readonly {
          readonly id: string;
          readonly press: unknown;
        }[];
        readonly unpressed: string | null;
        readonly read: unknown;
      };
    };
    expect([
      shown.view.items.map((item) => [item.id, item.press]),
      shown.view.unpressed,
      shown.view.read,
    ]).toEqual([
      [["a", null]],
      null,
      {
        source: { name: "notes.kept", params: { kind: "todo" } },
        at: READ_AT,
        failed: { why, since: READ_AT, pressesWait: true },
        quiet: null,
      },
    ]);
  });

  test("rows read on a machine not heard for more than twice the source's every say which machine and since when, nothing while it is heard or heard within that, and nothing where the board's header already says when it was last heard", () => {
    const heardAt = (ms: number): string =>
      new Date(FIXTURE_NOW - ms).toISOString();
    const unheard = (lastConnected: string | null): MachineEntry => ({
      kind: "notConnected",
      machine: "devbox",
      lastConnected,
      reach: { kind: "trying" },
      redials: true,
    });
    const on = (
      machines: readonly MachineEntry[],
      regions: readonly Region[],
    ): unknown => {
      const far = mossWith(
        regions,
        [readOf("todo", { kind: "read", value: rows("todo") })],
        "devbox",
      );
      const shown = listIn(filled({ ...far, machines }, opened(MOSS)), "todo", [
        "list",
      ]) as { readonly view: { readonly read: { readonly quiet: unknown } } };
      return shown.view.read.quiet;
    };
    const todo = shows("todo", KIND, { kind: "todo" });
    const header: Region = {
      id: "header",
      title: null,
      component: "tendy-header",
      source: own("garden.tendy"),
    };
    const local = {
      kind: "here" as const,
      machine: "local",
      newHome: { kind: "offered" as const },
      unreached: null,
    };
    expect([
      on([local, { kind: "connected", machine: "devbox" }], [todo]),
      on([local, unheard(heardAt(2 * 60_000))], [todo]),
      on([local, unheard(heardAt(2 * 60_000 + 1))], [todo]),
      on([local, unheard(null)], [todo]),
      on([local, unheard(heardAt(10 * 60_000))], [todo, header]),
    ]).toEqual([
      null,
      null,
      { machine: "devbox", since: heardAt(2 * 60_000 + 1) },
      { machine: "devbox", since: null },
      null,
    ]);
  });

  test("a machine gone quiet is said once on the board, by the first list in the board's order that read, not by a list whose read failed nor by the lists after it", () => {
    const since = new Date(FIXTURE_NOW - 10 * 60_000).toISOString();
    const far = mossWith(
      [
        shows("later", KIND, { kind: "later" }),
        shows("todo", KIND, { kind: "todo" }),
        shows("done", KIND, { kind: "done" }),
      ],
      [
        readOf("todo", { kind: "read", value: rows("todo") }),
        readOf("done", { kind: "read", value: rows("done") }),
        readOf("later", { kind: "failed", why: "the shelf is locked" }),
      ],
      "devbox",
    );
    const moss = filled(
      {
        ...far,
        machines: [
          {
            kind: "here",
            machine: "local",
            newHome: { kind: "offered" },
            unreached: null,
          },
          {
            kind: "notConnected",
            machine: "devbox",
            lastConnected: since,
            reach: { kind: "trying" },
            redials: true,
          },
        ],
      },
      opened(MOSS),
    );
    const quietIn = (region: string): unknown =>
      (
        listIn(moss, region, ["list"]) as {
          readonly view: { readonly read: { readonly quiet: unknown } };
        }
      ).view.read.quiet;
    expect([quietIn("later"), quietIn("todo"), quietIn("done")]).toEqual([
      null,
      { machine: "devbox", since },
      null,
    ]);
  });

  test("a region that waits on the person as a change to the layout draws its rows with no press, and says they can be pressed once the layout is locked", () => {
    const opening = (pr: number) => ({
      label: `Open #${pr}`,
      tool: "pulls.open",
      input: { pr },
      open: [],
      glyph: null,
    });
    const read: Json = {
      from: "todo",
      groups: [{ name: "Rows", waits: false }],
      items: [
        {
          id: "a",
          title: "a",
          end: "",
          word: null,
          tone: "plain",
          group: "Rows",
          tags: [],
          progress: null,
          press: opening(12),
        },
      ],
    };
    const data = mossWith(
      [],
      [readOf("todo", { kind: "read", value: read })],
      "local",
    );
    const proposing = (each: Data["tendies"][number]) => ({
      ...each,
      board: {
        ...each.board,
        proposals: [
          {
            id: "p-1",
            by: { kind: "tendy" as const, tendy: MOSS },
            at: "2026-11-25T10:00:00.000Z",
            edit: {
              kind: "add" as const,
              region: shows("todo", KIND, { kind: "todo" }),
            },
          },
        ],
      },
    });
    const moss = filled(
      {
        ...data,
        tendies: data.tendies.map((each) =>
          each.id === MOSS ? proposing(each) : each,
        ),
      },
      opened(MOSS),
    );
    const shown = listIn(moss, "todo", ["list"]) as {
      readonly view: {
        readonly items: readonly { readonly press: unknown }[];
        readonly unpressed: string | null;
      };
    };
    expect([
      shown.view.items.map((item) => item.press),
      shown.view.unpressed,
    ]).toEqual([[null], "These rows can be pressed once you lock the layout."]);
  });

  test("the page and the daemon number a region's presses alike, from the same board, troubles, components and readings", () => {
    const opening = (item: string) => ({
      label: `Open ${item}`,
      tool: "notes.open",
      input: { item },
      open: [],
      glyph: null,
    });
    const two = (kind: string): Json => ({
      from: kind,
      groups: [{ name: "Rows", waits: false }],
      items: ["a", "b", "c"].map((one) => ({
        id: `${kind}/${one}`,
        title: one,
        end: "",
        word: null,
        tone: "plain",
        group: "Rows",
        tags: [],
        progress: null,
        press: one === "b" ? null : opening(`${kind}/${one}`),
      })),
    });
    const data = mossWith(
      [
        { id: "shelves", title: null, component: PAIR } as Region,
        shows("todo", KIND, { kind: "todo" }),
      ],
      [
        readOf("low", { kind: "read", value: two("low") }),
        readOf("top", { kind: "read", value: two("top") }),
        readOf("todo", { kind: "read", value: two("todo") }),
      ],
      "local",
    );
    const moss = data.tendies.find((each) => each.id === MOSS)!;
    const shown = {
      board: moss.board,
      troubles: moss.troubles,
      components: moss.components,
      readings: moss.readings ?? [],
    };
    type Viewed = {
      readonly shape: string;
      readonly view: {
        readonly regions?: readonly { readonly view: Viewed | null }[];
        readonly items?: readonly {
          readonly press: {
            readonly at: number;
            readonly label: string;
          } | null;
        }[];
      };
    } | null;
    const pageNumbers = (
      view: Viewed,
    ): readonly (readonly [number, string])[] => {
      if (view === null) return [];
      if (view.shape === "component")
        return (view.view.regions ?? []).flatMap((one) =>
          pageNumbers(one.view),
        );
      return (view.view.items ?? []).flatMap((item) =>
        item.press === null ? [] : [[item.press.at, item.press.label] as const],
      );
    };
    const page = (region: string) =>
      [
        ...pageNumbers(
          pairedOf(filled(data, opened(MOSS)), region).view as Viewed,
        ),
      ].sort(([one], [other]) => one - other);
    const daemon = (region: string) => {
      const held = regionPresses(shown, RegionId.spelled(region), null);
      return (held.kind === "placed" ? held.placed : []).map(
        (placed, at) => [at, placed.press.label] as const,
      );
    };
    expect([page("shelves"), page("todo")]).toEqual([
      daemon("shelves"),
      daemon("todo"),
    ]);
    expect(daemon("shelves").map(([, label]) => label)).toEqual([
      "Open top/a",
      "Open top/c",
      "Open low/a",
      "Open low/c",
    ]);
  });
});

describe("which garden is Home, said once for every line that names a garden", () => {
  test("the path from Home to a garden two deep names Home as Home with its glyph and opens Home, and each garden under it by name with the sprout that stands for a Tendy, opening that Tendy", () => {
    const data = fixture();
    const deep = data.tendies.find(
      (one) =>
        one.parent !== null &&
        data.tendies.find((up) => up.id === one.parent)?.parent !== null,
    )!;
    const lines = gardenPathOf(data, deep.id);
    const root = data.tendies.find((one) => one.parent === null)!;
    expect(lines[0]).toEqual({
      id: root.id,
      name: "Home",
      glyph: "home",
      palette: "home",
      subject: { kind: "home" },
    });
    expect(
      lines
        .slice(1)
        .every(
          (line) =>
            line.glyph === "sprout" &&
            line.subject.kind === "tendy" &&
            line.name === data.tendies.find((one) => one.id === line.id)?.name,
        ),
    ).toBe(true);
    expect(lines.at(-1)?.id).toBe(deep.id);
  });

  test("each garden on the path carries its role's colour, the one its sidebar row is marked with", () => {
    const data = fixture();
    const tree = gardenTreeOf(data, FIXTURE_NOW)!;
    const rows = [tree.home, ...tree.gardens];
    expect(
      rows.map((row) => gardenPathOf(data, row.id).at(-1)!.palette),
    ).toEqual(rows.map((row) => row.palette));
    expect(new Set(rows.map((row) => row.palette)).size > 1).toBe(true);
  });
});

describe("the gardens asleep in a Backyard", () => {
  test("the tree hands every machine's snoozed gardens as one list, soonest wake first, apart from the gardens under Home and beside each machine's Backyard", () => {
    const data = backyardsFixture();
    const wakes = (garden: TendyId) =>
      data.snoozes.find((one) => one.garden === garden)!.until;
    const swapped = { [EMBER]: QUIET_HERON, [QUIET_HERON]: EMBER };
    const sooner = {
      ...data,
      snoozes: data.snoozes.map((one) =>
        one.garden in swapped
          ? { ...one, until: wakes(swapped[one.garden]!) }
          : one,
      ),
    };
    const tree = gardenTreeOf(sooner, FIXTURE_NOW)!;
    expect([
      tree.snoozed.map((row) => row.id),
      tree.backyards.map((row) => row.name),
      tree.gardens.map((row) => row.id),
    ]).toEqual([
      [EMBER, FERN, QUIET_HERON],
      ["Backyard", "Backyard · devbox"],
      [MOSS],
    ]);
  });
});

describe("a Tendy whose role is not listed, refused or gone", () => {
  test("its row and its line on the path wear no role's colours and not Home's, and the row names its role in words that say it is not loaded", () => {
    const shown = fixture();
    const first = gardenTreeOf(shown, FIXTURE_NOW)!.gardens[0]!;
    const data = {
      ...shown,
      tendies: shown.tendies.map((one) =>
        one.id === first.id
          ? { ...one, role: RoleId.spelled("night-planner") }
          : one,
      ),
    };
    const row = gardenTreeOf(data, FIXTURE_NOW)!.gardens[0]!;
    expect([
      row.palette as string,
      row.role,
      gardenPathOf(data, row.id).at(-1)!.palette as string,
    ]).toEqual(["unlisted", "Night planner, not loaded", "unlisted"]);
  });

  test("is named in words that say its role is not loaded on the garden list's row and its garden's head, never by the role's id, and a listed role reads as it did", () => {
    const held = fixture();
    const unlisted = new Map<TendyId, RoleId>([
      [MOSS, RoleId.spelled("night-planner")],
      [REED, RoleId.spelled("keeper")],
    ]);
    const data: Data = {
      ...held,
      tendies: held.tendies.map((one) => ({
        ...one,
        role: unlisted.get(one.id) ?? one.role,
      })),
    };
    const everyRow = (rows: readonly TendyRowView[]): readonly TendyRowView[] =>
      rows.flatMap((row) => [row, ...everyRow(row.started)]);
    const rows = everyRow(
      viewOf(filled(data, HOME), "gardens", "tendies").tendies,
    );
    const rowRole = (id: TendyId): string =>
      rows.find((row) => row.id === id)!.role;
    const headRole = (id: TendyId): string | null =>
      gardenFactsOf(opened(id), data, FIXTURE_NOW).header.role;
    expect([
      rowRole(MOSS),
      rowRole(REED),
      rowRole(FERN),
      headRole(MOSS),
      headRole(REED),
      headRole(FERN),
    ]).toEqual([
      "Night planner, not loaded",
      "Keeper, not loaded",
      "Builder",
      "Night planner, not loaded",
      "Keeper, not loaded",
      "Builder",
    ]);
  });
});

describe("a Tendy on a linked machine, by the roles that machine lists", () => {
  const SIFTER = {
    id: RoleId.spelled("loam-sifter"),
    name: "Loam sifter",
    palette: "role-4",
    offeredFirst: false,
    pickable: true,
    worksIn: "folder",
  } as const;
  const WEEDER = {
    id: RoleId.spelled("bramble-weeder"),
    name: "Bramble weeder",
    palette: "role-3",
    offeredFirst: false,
    pickable: true,
    worksIn: "folder",
  } as const;
  const ALDER = TendyId.spelled("t-alder");
  const BIRCH = TendyId.spelled("t-birch");
  const held = fixture();
  const ember = held.tendies.find((one) => one.id === EMBER)!;
  const growing = (id: TendyId, name: string) => ({
    ...ember,
    id,
    name,
    role: SIFTER.id,
    parent: EMBER,
  });
  const data: Data = {
    ...held,
    roles: [...held.roles, WEEDER],
    tendies: [
      ...held.tendies,
      growing(ALDER, "Alder"),
      growing(BIRCH, "Birch"),
    ],
    machineRoles: [
      { machine: "local", roles: [...held.roles, WEEDER] },
      { machine: "devbox", roles: [...held.roles, SIFTER] },
    ],
  };
  const everyRow = (rows: readonly TendyRowView[]): readonly TendyRowView[] =>
    rows.flatMap((row) => [row, ...everyRow(row.started)]);
  const offered = (id: TendyId): readonly string[] =>
    everyRow(viewOf(filled(data, HOME), "gardens", "tendies").tendies)
      .find((row) => row.id === id)!
      .moves.roles.map((choice) => choice.label);

  test("changing its role offers a role only its machine lists and not one only this machine lists, and a Tendy here is offered the other way round", () => {
    expect([
      offered(EMBER).includes("Loam sifter"),
      offered(EMBER).includes("Bramble weeder"),
      offered(MOSS).includes("Loam sifter"),
      offered(MOSS).includes("Bramble weeder"),
    ]).toEqual([true, false, false, true]);
  });

  test("its row and its line in the garden list wear the look of a role only its machine lists", () => {
    const row = everyRow(gardenTreeOf(data, FIXTURE_NOW)!.gardens).find(
      (one) => one.id === ALDER,
    )!;
    expect([
      row.role,
      row.palette,
      gardenPathOf(data, ALDER).at(-1)!.palette,
    ]).toEqual(["Loam sifter", "role-4", "role-4"]);
  });

  test("on a machine that lists no roles at all, its role reads not loaded in the muted look and no role is offered to change to", () => {
    const away: Data = {
      ...data,
      tendies: [
        ...data.tendies,
        {
          ...growing(TendyId.spelled("t-cedar"), "Cedar"),
          machine: "fernhill",
          parent: JUNIPER,
        },
      ],
    };
    const row = everyRow(gardenTreeOf(away, FIXTURE_NOW)!.gardens).find(
      (one) => one.id === TendyId.spelled("t-cedar"),
    )!;
    expect([row.role, row.palette, row.moves.roles]).toEqual([
      "Loam sifter, not loaded",
      "unlisted",
      [],
    ]);
  });

  test("what runs in its garden counts and names the Tendies in a role only its machine lists", () => {
    expect(
      gardenFactsOf(opened(EMBER), data, FIXTURE_NOW).running.items,
    ).toEqual([{ name: "Loam sifter", line: "2 Tendies", tone: "plain" }]);
  });
});

test("the time beside a Tendy's state in its head is how long it has been in that state, not how long since it started", () => {
  const given = fixture();
  const stated = (
    state: Data["tendies"][number]["state"],
  ): readonly string[] => {
    const data: Data = {
      ...given,
      tendies: given.tendies.map((one) =>
        one.id === MOSS
          ? {
              ...one,
              state,
              startedAt: "2026-11-09T11:30:00.000Z",
              activeAt: "2026-11-11T11:29:00.000Z",
            }
          : one,
      ),
    };
    return gardenFactsOf(opened(MOSS), data, FIXTURE_NOW).details.state.slice(
      0,
      2,
    );
  };
  expect([
    stated({ kind: "idle" }),
    stated({ kind: "working", verb: "Reading", silentFor: null }),
  ]).toEqual([
    ["Idle", "1m"],
    ["Working", "1m"],
  ]);
});

test("a Tendy started 16 hours ago whose last turn ended a minute ago counts 1m in its head and its tree row", () => {
  const given = fixture();
  const aged = (state: Data["tendies"][number]["state"]): Data => ({
    ...given,
    tendies: given.tendies.map((one) =>
      one.id === MOSS
        ? {
            ...one,
            state,
            startedAt: "2026-11-10T19:30:00.000Z",
            activeAt: "2026-11-11T11:29:00.000Z",
          }
        : one,
    ),
  });
  const mossOf = (data: Data) => data.tendies.find((one) => one.id === MOSS)!;
  const mossRow = (data: Data) =>
    gardenTreeOf(data, FIXTURE_NOW)!.gardens.find((one) => one.id === MOSS)!;
  expect([
    stateWordsOf(
      aged({ kind: "idle" }),
      mossOf(aged({ kind: "idle" })),
      FIXTURE_NOW,
    ),
    stateWordsOf(
      aged({ kind: "working", verb: "Reading", silentFor: null }),
      mossOf(aged({ kind: "working", verb: "Reading", silentFor: null })),
      FIXTURE_NOW,
    ),
    gardenFactsOf(
      opened(MOSS),
      aged({ kind: "idle" }),
      FIXTURE_NOW,
    ).details.state.slice(0, 2),
    gardenFactsOf(
      opened(MOSS),
      aged({ kind: "working", verb: "Reading", silentFor: null }),
      FIXTURE_NOW,
    ).details.state.slice(0, 2),
    mossRow(aged({ kind: "idle" })).age,
    mossRow(aged({ kind: "working", verb: "Reading", silentFor: null })).age,
  ]).toEqual([
    { word: "Idle", age: ["1m"] },
    { word: "Working", age: ["1m"] },
    ["Idle", "1m"],
    ["Working", "1m"],
    "1m",
    "1m",
  ]);
});

describe("Safety's reviewers are plumbing, listed nowhere a person reads Tendies", () => {
  const data = fixture();

  test("no row of Home's list, at any depth, is a reviewer", () => {
    const shown = JSON.stringify(
      viewOf(filled(data, HOME), "gardens", "tendies").tendies,
    );
    expect([
      shown.includes(STILL_SEDGE),
      shown.includes(PALE_RUSH),
      shown.includes(EMBER),
    ]).toEqual([false, false, true]);
  });

  test("a garden with a reviewer says it runs only the Tendies it started", () => {
    expect(
      gardenFactsOf(opened(FERN), data, FIXTURE_NOW).running.items.map(
        (item) => [item.name, item.line],
      ),
    ).toEqual([["Fixer", "1 Tendy"]]);
  });

  test("a reviewer opened is named for the Tendy it reviews, and its path leads back through that Tendy", () => {
    const header = gardenFactsOf(opened(STILL_SEDGE), data, FIXTURE_NOW).header;
    expect([
      header.name,
      header.role,
      gardenPathOf(data, STILL_SEDGE).map((line) => line.name),
    ]).toEqual([
      "Safety reviewer for Fern",
      null,
      ["Home", "Fern", "Safety reviewer for Fern"],
    ]);
  });
});

describe("the gardens a Backyard holds", () => {
  const under = (
    data: Data,
    parents: Readonly<Record<string, TendyId>>,
  ): Data => ({
    ...data,
    tendies: data.tendies.map((tendy) =>
      parents[tendy.id] === undefined
        ? tendy
        : { ...tendy, parent: parents[tendy.id]! },
    ),
  });
  const everyRow = (rows: readonly TendyRowView[]): readonly TendyRowView[] =>
    rows.flatMap((row) => [row, ...everyRow(row.started)]);

  test("gardens side by side inside a snoozed garden have no order: no step up or down and nothing beside them", () => {
    const tree = gardenTreeOf(
      under(backyardsFixture(), { [TIDAL_WREN]: QUIET_HERON }),
      FIXTURE_NOW,
    )!;
    const steps = everyRow(tree.snoozed)
      .filter((row) => row.id === TIDAL_WREN || row.id === CALM_MOTH)
      .map(({ moves }) => [moves.up, moves.down, moves.beside]);
    expect(steps).toEqual([
      [null, null, []],
      [null, null, []],
    ]);
  });

  test("a garden standing in a Backyard with no wake of its own comes after every garden that has one", () => {
    const tree = gardenTreeOf(
      under(backyardsFixture(), { [REED]: BACKYARD, [DUSK_OTTER]: BACKYARD }),
      FIXTURE_NOW,
    )!;
    expect(tree.snoozed.map((row) => row.id)).toEqual([
      QUIET_HERON,
      FERN,
      EMBER,
      DUSK_OTTER,
      REED,
    ]);
  });
});

describe("a row reads the data it is drawn from", () => {
  const everyRowIn = (all: readonly TendyRowView[]): readonly TendyRowView[] =>
    all.flatMap((row) => [row, ...everyRowIn(row.started)]);
  const fernIn = (data: Data): TendyRowView =>
    everyRowIn(gardenTreeOf(data, FIXTURE_NOW)!.gardens).find(
      (each) => each.id === FERN,
    )!;
  const helperAs = (data: Data, helper: Data["tendies"][number]): Data => ({
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === STILL_SEDGE ? helper : each,
    ),
  });
  const quiet = fixture();
  const sedge = quiet.tendies.find((each) => each.id === STILL_SEDGE)!;
  const choosing = helperAs(quiet, {
    ...sedge,
    state: { kind: "chooses", to: "devbox" },
  });

  test("a garden whose helper alone comes to need the person shows it needs you, after a row of the data before was drawn", () => {
    const fresh = fernIn(structuredClone(choosing)).state;
    fernIn(quiet);
    expect([fresh, fernIn(choosing).state]).toEqual(["needs", "needs"]);
  });

  test("a garden whose helper alone stops needing the person shows it is quiet again, after a row of the data before was drawn", () => {
    const settled = helperAs(choosing, sedge);
    const fresh = fernIn(structuredClone(settled)).state;
    fernIn(choosing);
    expect([fresh, fernIn(settled).state]).toEqual(["working", "working"]);
  });
});

describe("live child region references", () => {
  const link = {
    id: "child-progress",
    title: "Progress",
    component: ComponentId.spelled("board.link"),
    params: { garden: MOSS, region: "progress" },
  };
  const parentBoard = lockedBoard({ id: "parent", regions: [link] });
  const childBoard = lockedBoard({
    id: "child",
    regions: [
      {
        id: "progress",
        title: "Child progress",
        component: "drawn",
        source: { name: "garden.drawing", params: { drawing: "progress" } },
      },
    ],
  });
  const linkedData = (): Data => {
    const data = fixture();
    return {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS
          ? { ...one, parent: JUNIPER, board: childBoard }
          : one.id === JUNIPER
            ? {
                ...one,
                board: parentBoard,
                components: [
                  {
                    id: link.component,
                    params: ["garden", "region"],
                    regions: [],
                    troubles: [],
                  },
                ],
              }
            : one,
      ),
      drawn: [
        {
          by: MOSS,
          region: RegionId.spelled("progress"),
          view: { kind: "prose", markdown: "First" },
          made: { kind: "tendy", tendy: MOSS },
          at: null,
        },
      ],
    };
  };
  const read = (data: Data) =>
    fillBoard({ kind: "tendy", tendy: JUNIPER }, parentBoard, data, FIXTURE_NOW)
      .regions[0]!;

  const rowsData = (nested: boolean, sameLabel = false): Data => {
    const data = linkedData();
    const rows: Region = {
      id: nested ? "rows" : "progress",
      title: "Reviews",
      component: "bound-list",
      source: own("reviews.waiting"),
    };
    const component = ComponentId.spelled("reviews.queue");
    return {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id !== MOSS
          ? one
          : {
              ...one,
              board: lockedBoard({
                id: "child",
                regions: nested
                  ? [{ id: "progress", title: "Reviews", component }]
                  : [rows],
              }),
              components: [
                { id: component, params: [], regions: [rows], troubles: [] },
              ],
              readings: [
                {
                  source: own("reviews.waiting"),
                  every: 60_000,
                  read: {
                    kind: "read",
                    at: FIXTURE_AT,
                    value: {
                      from: "Reviews",
                      items: [
                        {
                          id: "review",
                          title: "Ready to review",
                          end: "Checked",
                          word: null,
                          tone: "plain",
                          address: "https://example.com/review",
                          opens: sameLabel ? null : FERN,
                          press: {
                            label: sameLabel
                              ? "Ready to review"
                              : "Open review",
                            tool: "reviews.open",
                            input: {},
                            open: [],
                            glyph: null,
                          },
                          also: {
                            label: "Dismiss review",
                            tool: "reviews.dismiss",
                            input: {},
                            open: [],
                            glyph: null,
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            },
      ),
    };
  };
  const listsIn = (
    source: SourceView | null,
  ): readonly ShapeViews["list"][] => {
    if (source?.shape === "list") return [source.view];
    if (source?.shape === "reference") return listsIn(source.view.shown.view);
    return source?.shape === "component"
      ? source.view.regions.flatMap((one) => listsIn(one.view))
      : [];
  };

  test.each([false, true])(
    "phone offers remove both row presses from child lists, including nested components (%s)",
    (nested) => {
      const data = rowsData(nested);
      const board = filled(data, opened(JUNIPER));
      const desktop = listsIn(board.regions[0]!.view)[0]!;
      expect(desktop.items[0]!.press?.label).toBe("Open review");
      expect(desktop.items[0]!.also?.label).toBe("Dismiss review");
      expect(desktop.on).toEqual({
        board: opened(MOSS),
        region: RegionId.spelled("progress"),
      });
      const phone = boardOffered(
        board,
        offeredBy((name) => PHONE_CALLS.has(name)),
      );
      expect(listsIn(phone.regions[0]!.view)[0]).toEqual({
        ...desktop,
        unpressed: DONE_ON_THE_COMPUTER,
        items: desktop.items.map((one) => ({
          ...one,
          press: null,
          also: null,
        })),
      });
      expect(
        boardOffered(
          board,
          offeredBy(() => true),
        ),
      ).toBe(board);
    },
  );

  test("a phone keeps the information in a row named after its press", () => {
    const board = filled(rowsData(false, true), opened(JUNIPER));
    const phone = boardOffered(
      board,
      offeredBy((name) => PHONE_CALLS.has(name)),
    );
    expect(listsIn(phone.regions[0]!.view)[0]!.items[0]).toMatchObject({
      title: "Ready to review",
      end: "Checked",
      address: "https://example.com/review",
      press: null,
      also: null,
    });
  });

  test.each([false, true])(
    "a pending child replacement keeps committed content but agrees with daemon press availability (%s)",
    (nested) => {
      const data = rowsData(nested);
      const child = data.tendies.find((one) => one.id === MOSS)!;
      const committed = child.board.template.regions[0]!;
      const board: GardenBoard = {
        ...child.board,
        proposals: [
          {
            id: "replace-progress",
            at: FIXTURE_AT,
            by: { kind: "person" },
            edit: {
              kind: "add",
              region: { ...committed, title: "Proposed replacement" },
            },
          },
        ],
      };
      const pending: Data = {
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === MOSS ? { ...one, board } : one,
        ),
      };
      expect(
        regionPresses(
          {
            board,
            troubles: child.troubles,
            components: child.components,
            readings: child.readings!,
          },
          RegionId.spelled("progress"),
          null,
        ).kind,
      ).toBe("unkept");
      const own = filled(pending, opened(MOSS));
      const linked = read(pending).view;
      expect(linked?.shape).toBe("reference");
      if (linked?.shape !== "reference")
        throw new Error("missing child reference");
      expect(linked.view.shown.region.title).toBe("Reviews");
      expect(linked.view.shown.proposals).toEqual([]);
      const childRows = listsIn(own.regions[0]!.view)[0]!;
      expect(listsIn(linked)[0]).toEqual(childRows);
      expect(childRows.unpressed).toContain("lock the layout");
      expect(childRows.items[0]).toMatchObject({ press: null, also: null });
      expect(listsIn(read({ ...data }).view)[0]!.items[0]!.press?.label).toBe(
        "Open review",
      );
    },
  );

  test("a named child note follows replacement, absence and return without reading a parent's same-named statement", () => {
    const initial = linkedData();
    const component = ComponentId.spelled("board.note-link");
    const board = lockedBoard({
      id: "parent",
      regions: [
        {
          ...link,
          component,
          params: { garden: MOSS, note: "build-plan" },
        },
      ],
    });
    const data: Data = {
      ...initial,
      tendies: initial.tendies.map((one) =>
        one.id === JUNIPER
          ? {
              ...one,
              board,
              components: [
                {
                  id: component,
                  params: ["garden", "note"],
                  regions: [],
                  troubles: [],
                },
              ],
            }
          : one,
      ),
      descriptions: [
        {
          tendy: JUNIPER,
          kit: KIT_VERSION,
          text: 'root = Stack("stack", [buildPlan])\nbuildPlan = Card([Title("Parent plan"), Markdown("Parent only")])',
        },
      ],
    };
    const withNote = (body: string): Data => ({
      ...data,
      descriptions: [
        ...data.descriptions,
        {
          tendy: MOSS,
          kit: KIT_VERSION,
          text: `root = Stack("stack", [buildPlan])\nbuildPlan = Card([Title("Build plan"), ${body}])`,
        },
      ],
    });
    const noteIn = (given: Data) => filled(given, opened(JUNIPER)).regions[0]!;
    const first = noteIn(withNote('Markdown("First slice ready")'));
    expect(JSON.stringify(first)).toContain("First slice ready");
    expect(JSON.stringify(first)).not.toContain("Parent only");
    expect(first.view?.shape).toBe("reference");
    expect(
      JSON.stringify(noteIn(withNote('Markdown("All slices ready")'))),
    ).toContain("All slices ready");
    expect(noteIn(data).view).toBeNull();
    expect(noteIn(data).trouble).toContain("note");
    expect(JSON.stringify(noteIn(withNote('Markdown("Returned")')))).toContain(
      "Returned",
    );
    const unsafe = noteIn(
      withNote('Fact("work", "Work", "garden.status", "", "state")'),
    );
    expect(unsafe.view?.shape).toBe("reference");
    expect(JSON.stringify(unsafe)).not.toContain("Fact(");
    expect(JSON.stringify(unsafe)).toContain("Open the child");
    const action = noteIn(
      withNote('Press("Start", "play", @Do("Start the build"))'),
    );
    expect(JSON.stringify(action)).toContain("Open the child");
    expect(JSON.stringify(action)).not.toContain("Start the build");
    const missingHelper = noteIn(withNote("parentOnly"));
    expect(JSON.stringify(missingHelper)).not.toContain("Parent only");
    expect(JSON.stringify(missingHelper)).toContain("Open the child");
    for (const unavailable of [
      {
        ...withNote('Markdown("Secret")'),
        tendies: data.tendies.filter((one) => one.id !== MOSS),
      },
      {
        ...withNote('Markdown("Secret")'),
        tendies: data.tendies.map((one) =>
          one.id === MOSS ? { ...one, parent: FERN } : one,
        ),
      },
      { ...withNote('Markdown("Secret")'), machines: [] },
    ]) {
      expect(noteIn(unavailable).view).toBeNull();
      expect(JSON.stringify(noteIn(unavailable))).not.toContain("Secret");
    }
  });
  test("resolves the kept child region live and clears missing, moved and offline content before returning", () => {
    const data = linkedData();
    expect(read(data).view?.shape).toBe("reference");
    expect(JSON.stringify(read(data))).toContain("First");
    const updated = {
      ...data,
      drawn: data.drawn.map((one) => ({
        ...one,
        view: { kind: "prose" as const, markdown: "Second" },
      })),
    };
    expect(JSON.stringify(read(updated))).toContain("Second");
    for (const absent of [
      { ...data, tendies: data.tendies.filter((one) => one.id !== MOSS) },
      {
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === MOSS ? { ...one, parent: FERN } : one,
        ),
      },
      {
        ...data,
        tendies: data.tendies.map((one) =>
          one.id === MOSS
            ? { ...one, board: lockedBoard({ id: "child", regions: [] }) }
            : one,
        ),
      },
      {
        ...data,
        machines: [
          {
            machine: "local",
            kind: "notConnected",
            lastConnected: null,
            reach: { kind: "trying" },
            redials: true,
          },
        ],
      } as Data,
    ]) {
      expect(read(absent).view).toBeNull();
      expect(read(absent).trouble).not.toBeNull();
      expect(JSON.stringify(read(absent))).not.toContain("First");
    }
    expect(JSON.stringify(read({ ...data }))).toContain("First");
  });
  test("a proposed child region is not content, and direct or nested links cannot recurse", () => {
    const data = linkedData();
    const changed = (
      board: GardenBoard,
      components = data.tendies.find((one) => one.id === MOSS)!.components,
    ): Data => ({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS ? { ...one, board, components } : one,
      ),
    });
    const pending: GardenBoard = {
      ...lockedBoard({ id: "child", regions: [] }),
      proposals: [
        {
          id: "pending",
          edit: { kind: "add", region: childBoard.template.regions[0]! },
          by: { kind: "person" },
          at: "2026-11-11T11:00:00Z",
        },
      ],
    };
    expect(read(changed(pending)).view).toBeNull();
    const nested = {
      ...link,
      id: "progress",
      params: { garden: JUNIPER, region: link.id },
    };
    const declaration = {
      id: link.component,
      params: ["garden", "region"],
      regions: [],
      troubles: [],
    };
    const cycle = read(
      changed(lockedBoard({ id: "child", regions: [nested] }), [declaration]),
    );
    expect(JSON.stringify(cycle)).toContain("cannot contain another link");
    expect(JSON.stringify(cycle)).not.toContain("First");
    const component = ComponentId.spelled("reviews.nested");
    const inside = read(
      changed(
        lockedBoard({
          id: "child",
          regions: [{ id: "progress", title: null, component }],
        }),
        [
          declaration,
          { id: component, params: [], regions: [nested], troubles: [] },
        ],
      ),
    );
    expect(JSON.stringify(inside)).toContain("not nested inside a component");
    expect(JSON.stringify(inside)).not.toContain("First");
  });

  test("phone offers filter the actual child drawing, while desktop retains its child press origin", () => {
    const initial = linkedData();
    const data: Data = {
      ...initial,
      drawn: initial.drawn.map((one) => ({
        ...one,
        view: {
          kind: "stack",
          items: [
            { kind: "prose", markdown: "Progress" },
            {
              kind: "press",
              label: "Continue",
              tool: "reviews.continue",
              input: {},
              open: [],
              glyph: null,
            },
          ],
        },
      })),
    };
    const board = fillBoard(
      { kind: "tendy", tendy: JUNIPER },
      parentBoard,
      data,
      FIXTURE_NOW,
    );
    const desktop = JSON.stringify(
      boardOffered(
        board,
        offeredBy(() => true),
      ),
    );
    const phone = JSON.stringify(
      boardOffered(
        board,
        offeredBy((name) => PHONE_CALLS.has(name)),
      ),
    );
    expect(desktop).toContain("reviews.continue");
    expect(desktop).toContain('"tendy":"t-moss"');
    expect(phone).not.toContain("reviews.continue");
    expect(phone).toContain("Progress");
    const waiting = read({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id !== MOSS
          ? one
          : {
              ...one,
              board: {
                ...one.board,
                proposals: [
                  {
                    id: "replacement",
                    at: FIXTURE_AT,
                    by: { kind: "person" },
                    edit: {
                      kind: "add",
                      region: childBoard.template.regions[0]!,
                    },
                  },
                ],
              },
            },
      ),
    });
    expect(JSON.stringify(waiting)).toContain("Progress");
    expect(JSON.stringify(waiting)).not.toContain("reviews.continue");
  });
});
