import { expect, test } from "bun:test";

import { PHONE_CALLS } from "../../protocol/src/phone";
import {
  CallId,
  RegionId,
  TendyId,
  type Subject,
  type View,
} from "../../protocol/src/index";
import { FIXTURE_NOW, fixture } from "./fake";
import { fillBoard } from "./fill";
import { boardOf, type Act, type Board, type Drawing } from "./index";
import {
  actOffered,
  boardOffered,
  DONE_ON_THE_COMPUTER,
  EVERY_CALL,
  offeredBy,
  OFFERS,
  refusalShown,
  type Offer,
  type Offered,
} from "./offered";
import { piecesOf } from "./press";

const offers = Object.keys(OFFERS) as Offer[];

test("each offer names every call it makes, so one dropped from a list is seen", () => {
  expect(OFFERS).toEqual({
    startTendies: [
      "tendies.start",
      "tendies.picks",
      "models.recents",
      "models.recent",
      "folders.list",
      "folders.look",
    ],
    beginTendies: ["tendies.begin"],
    writeCards: ["tendies.card"],
    tendTendies: [
      "tendies.rename",
      "tendies.end",
      "tendies.forget",
      "tendies.takeRole",
      "tendies.move",
      "tendies.order",
      "tendies.snooze",
      "tendies.answerMove",
      "tendies.startOver",
      "tendies.bringBack",
    ],
    pickPrograms: [
      "tendies.picks",
      "models.askAgain",
      "models.recents",
      "models.recent",
      "tendies.pin",
      "tendies.unpin",
    ],
    readHosting: ["tendies.hosting"],
    stopTurns: ["tendies.stop"],
    unstallTendies: ["tendies.unstall"],
    continueTurns: ["tendies.continue"],
    compactTurns: ["tendies.compact"],
    editSent: ["tendies.goBack", "tendies.withdraw"],
    attachFiles: [
      "files.begin",
      "files.append",
      "files.complete",
      "files.stop",
      "files.discard",
    ],
    listen: [
      "overlay.listen",
      "overlay.heard",
      "overlay.allow",
      "overlay.glance",
      "overlay.speak",
      "settings.listHere",
    ],
    senses: ["overlay.allow", "settings.writeHere"],
    saveCode: ["code.review", "code.decide"],
    readDownloads: ["downloads.list", "downloads.again", "downloads.retry"],
    rememberJumps: ["palette.history", "palette.record"],
    readArchive: ["tendies.archived", "tendies.restore"],
    readSettings: [
      "settings.list",
      "settings.compare",
      "settings.listHere",
      "settings.listOn",
      "settings.write",
      "settings.change",
      "settings.writeHere",
      "settings.changeHere",
      "settings.writeOn",
      "settings.changeOn",
      "settings.secret",
      "tendies.settings",
      "tendies.carried",
      "tendies.starts",
      "tendies.picks",
      "models.startsOn",
      "machines.links",
      "machines.press",
      "accounts.list",
      "accounts.add",
      "accounts.remove",
      "accounts.retryable",
      "accounts.retry",
      "accounts.schedule",
      "accounts.signIn.begin",
      "accounts.signIn.complete",
      "accounts.signIn.status",
      "accounts.signIn.cancel",
      "code.yours",
      "folders.list",
      "folders.look",
      "mcpProxy.list",
      "mcpProxy.tools",
      "mcpProxy.signIn.begin",
      "mcpProxy.signIn.complete",
      "mcpProxy.signOut",
      "mcpProxy.client.keep",
      "phone.state",
      "phone.pair",
      "phone.rekey",
      "phone.revoke",
    ],
    keepAppearance: ["settings.listHere", "settings.writeHere"],
    openFiles: ["machines.links"],
    reconnectMachines: ["machines.press"],
    moveHome: ["tendies.claimHome"],
    signInMachines: [
      "machines.signIn.begin",
      "machines.signIn.complete",
      "machines.signIn.status",
      "machines.signIn.cancel",
      "machines.signIn.underWay",
    ],
    openTerminals: [
      "terminals.open",
      "terminals.read",
      "terminals.write",
      "terminals.resize",
      "terminals.close",
    ],
    setUpHome: [
      "tendies.startHome",
      "machines.hosts",
      "machines.programs",
      "machines.links",
      "machines.press",
      "settings.list",
      "settings.listHere",
      "settings.write",
      "settings.writeHere",
    ],
    readHealth: ["daemon.report", "machines.links"],
    readResources: ["resources.read"],
    pressResources: ["resources.press"],
    dropWaiting: ["waiting.drop"],
    arrangeBoards: ["boards.discard", "boards.lock"],
    boardLayout: ["boards.layout"],
    pressBoards: ["boards.fields", "boards.press"],
    readAgain: ["boards.again"],
    commentPages: [
      "comments.send",
      "comments.reply",
      "comments.resolve",
      "comments.delete",
      "comments.clear",
    ],
    readKit: [],
  });
});

test("a client that may make every call is offered everything", () => {
  expect(offers.filter((offer) => !offeredBy(EVERY_CALL)[offer])).toEqual([]);
});

test("a paired phone may start a Tendy, write on a draft and begin it, stop a turn, attach files and decide a board save, but cannot fetch raw drafts or edit settings", () => {
  expect(PHONE_CALLS.has("code.draft")).toBe(false);
  const offered = offeredBy((name) => PHONE_CALLS.has(name));
  expect(offers.filter((offer) => offered[offer])).toEqual([
    "startTendies",
    "beginTendies",
    "writeCards",
    "pickPrograms",
    "readHosting",
    "stopTurns",
    "attachFiles",
    "saveCode",
    "readResources",
    "commentPages",
    "readKit",
  ]);
});

test("an offer is made only when every call it needs may be made", () => {
  const offered = offeredBy((name) => name === "palette.history");
  const remembered = offeredBy(
    (name) => name === "palette.history" || name === "palette.record",
  );
  expect([
    offered.rememberJumps,
    remembered.rememberJumps,
    offers.filter((offer) => remembered[offer]),
  ]).toEqual([false, true, ["rememberJumps", "readKit"]]);
});

test("an act is let through only when what it needs is offered; opening, answering and jumping always are", () => {
  const phone = offeredBy((name) => PHONE_CALLS.has(name));
  const tendy = TendyId.spelled("t-moss");
  const acts: readonly Act[] = [
    { kind: "open", subject: { kind: "tendy", tendy } },
    { kind: "answer", ask: CallId.spelled("a-1"), version: 1, replies: [] },
    { kind: "jump", tendy },
    { kind: "spawn", parent: tendy },
    { kind: "rename", tendy, spot: "head" },
    { kind: "archive", tendy },
    { kind: "dropWaiting", waiting: "w-1" },
    { kind: "lock", tendy },
  ];
  expect([
    acts.map((act) => actOffered(act, phone)),
    acts.every((act) => actOffered(act, offeredBy(EVERY_CALL))),
  ]).toEqual([[true, true, true, true, false, false, false, false], true]);
});

test("a refusal from the phone's door reads as one plain sentence; any other refusal keeps its words", () => {
  expect([
    refusalShown("unauthorized", "palette.history is not one a phone may call"),
    refusalShown("unauthorized", "the credential is not the app's"),
    refusalShown("invalid", "is not one a phone may call"),
  ]).toEqual([
    DONE_ON_THE_COMPUTER,
    "the credential is not the app's",
    "is not one a phone may call",
  ]);
});

const pressOf = (label: string): View => ({
  kind: "press",
  label,
  tool: `t.${label}`,
  input: {},
  open: [],
  glyph: null,
});

const drawnFor = (view: View, offered: Offered): Board => {
  const home: Subject = { kind: "home" };
  const data = fixture();
  const board = fillBoard(home, boardOf(data, home)!, data, FIXTURE_NOW);
  const drawing: Drawing = {
    kind: "view",
    pieces: piecesOf(view, "open"),
    on: { board: home, region: RegionId.spelled("plan") },
  };
  return boardOffered(
    {
      ...board,
      regions: [
        {
          region: board.regions[0]!.region,
          view: {
            shape: "drawing",
            view: {
              by: "Moss",
              maker: "Moss",
              line: "Drawn by Moss just now.",
              drawing,
            },
          },
          trouble: null,
          proposals: [],
        },
      ],
    },
    offered,
  );
};

const UNPRESSED = offeredBy((name) => name !== "boards.press");

const piecesShown = (board: Board): unknown =>
  board.regions.map((region) =>
    region.view?.shape === "drawing" && region.view.view.drawing.kind === "view"
      ? region.view.view.drawing.pieces
      : region.view,
  );

test("a client that may not press is shown a drawing with every press taken out, at every depth, and a card, a row's item or a list's item left empty by that goes too, in a grid's cells, its beside and a grid inside it as well", () => {
  const drawn: View = {
    kind: "stack",
    items: [
      { kind: "heading", text: "Landing", level: 2 },
      { kind: "card", items: [pressOf("lonely")] },
      {
        kind: "card",
        items: [
          { kind: "prose", markdown: "Ready." },
          {
            kind: "row",
            items: [
              pressOf("in-row"),
              { kind: "word", words: "late", tone: "amber" },
            ],
          },
        ],
      },
      {
        kind: "list",
        items: [
          { kind: "card", items: [pressOf("deep")] },
          {
            kind: "note",
            by: "Fern",
            at: "2026-11-24T09:30:00.000Z",
            text: "seen",
          },
        ],
      },
      {
        kind: "grid",
        columns: [{ label: "PR", beside: [pressOf("column")] }],
        rows: [
          {
            header: "#42",
            beside: [
              pressOf("beside"),
              { kind: "word", words: "draft", tone: "amber" },
            ],
            cells: [
              {
                kind: "grid",
                columns: [
                  { label: "Check", beside: [pressOf("inner-column")] },
                ],
                rows: [
                  {
                    header: "lint",
                    beside: [],
                    cells: [pressOf("inner-cell")],
                    press: {
                      label: "Rerun",
                      tool: "ci.rerun",
                      input: {},
                      open: [],
                      glyph: null,
                    },
                    menu: [],
                  },
                ],
              },
            ],
            press: {
              label: "Merge",
              tool: "pr.merge",
              input: {},
              open: [],
              glyph: null,
            },
            menu: [
              {
                label: "Close",
                tool: "pr.close",
                input: {},
                open: [],
                glyph: null,
              },
            ],
          },
        ],
      },
    ],
  };
  expect(piecesShown(drawnFor(drawn, UNPRESSED))).toEqual([
    [
      { kind: "heading", text: "Landing", level: 2 },
      {
        kind: "card",
        pieces: [
          { kind: "prose", markdown: "Ready." },
          {
            kind: "row",
            items: [[{ kind: "word", words: "late", tone: "amber" }]],
          },
        ],
      },
      {
        kind: "list",
        items: [
          [
            {
              kind: "note",
              by: "Fern",
              at: "2026-11-24T09:30:00.000Z",
              text: "seen",
            },
          ],
        ],
      },
      {
        kind: "grid",
        heads: [{ label: "PR", beside: [] }],
        lines: [
          {
            header: "#42",
            beside: [{ kind: "word", words: "draft", tone: "amber" }],
            cells: [
              [
                {
                  kind: "grid",
                  heads: [{ label: "Check", beside: [] }],
                  lines: [
                    {
                      header: "lint",
                      beside: [],
                      cells: [[]],
                      press: null,
                      menu: [],
                    },
                  ],
                },
              ],
            ],
            press: null,
            menu: [],
          },
        ],
      },
    ],
  ]);
});

test("a drawing that holds only presses, however deep, is not shown to a client that may not press, and is shown whole to one that may", () => {
  const only: View = {
    kind: "card",
    items: [
      {
        kind: "row",
        items: [pressOf("a"), { kind: "list", items: [pressOf("b")] }],
      },
    ],
  };
  expect([
    drawnFor(only, UNPRESSED).regions,
    piecesShown(drawnFor(only, offeredBy(EVERY_CALL))),
  ]).toEqual([[], [piecesOf(only, "open")]]);
});
