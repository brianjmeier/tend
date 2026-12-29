import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  bindsSource,
  ComponentId,
  CORE_SOURCES,
  GARDENER,
  parseTemplate,
  troublesOf,
  PROPOSALS_PER_BOARD,
  RegionId,
  RoleId,
  shownRegions,
  TendyId,
  ToolkitId,
  withProposal,
  type GardenBoard,
  type Json,
  type ListenerRan,
  type Proposer,
  type Region,
  type Catalogue,
  type Subject,
} from "../../../../packages/protocol/src/index";
import {
  holding,
  NOTHING_HELD,
  type Code,
  type Held,
  type KeptCarry,
} from "../../../../packages/tend/src/holding";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { done } from "../../../../packages/tend/src/answers";
import { localMachine } from "../../../../packages/world/src/index";
import { defineRole, defineToolkit } from "../../../../packages/tend/src/index";
import {
  FAKE_START,
  fakeWorld,
  memFiles,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { fixture, FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { fillBoard } from "../../../../packages/view/src/fill";
import { loadRegistry, toolkitsPicked, type Registry } from "../registry/index";
import { partKey } from "../runtime/stores";
import { openWriter, type Writer } from "../state/index";
import { startedBoard } from "../../../../packages/tend/src/starts";
import {
  boardKey,
  boards,
  boardsShown,
  catalogueOf,
  forgetSavedTemplates,
  heldShown,
  shownBoard,
  type Boards,
  type Place,
} from "./index";
import { drawnIn, forgotten } from "../draws/index";
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards";
import { DERIVED_PROVIDED } from "../settings/test-support/provided";

const DIR = "/home/someone/tend/state";
const HOME = TendyId.spelled("t-home");
const FERN = TendyId.spelled("t-fern");
const REED = TendyId.spelled("t-reed");
const GONE = TendyId.spelled("t-gone");
const HOME_BOARD: Subject = { kind: "home" };
const FERN_BOARD: Subject = { kind: "tendy", tendy: FERN };

const STOCKED: Catalogue = {
  sources: { ...CORE_SOURCES, "pantry.stocked": { shape: "list", params: [] } },
  components: {},
};
const CORE: Catalogue = { sources: CORE_SOURCES, components: {} };

const running: Region = {
  id: "running",
  title: "Always running",
  component: "always-running",
  source: { name: "garden.running", params: {} },
};
const pantry: Region = {
  id: "pantry",
  title: "Pantry",
  component: "bound-list",
  source: { name: "pantry.stocked", params: {} },
};
const queue: Region = {
  id: "queue",
  title: "Queue",
  component: "pr-queue",
  source: { name: "garden.tendies", params: {} },
};
const twice: Region = { ...running, id: "asks" };

type Bench = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly boards: Boards;
  readonly places: Map<TendyId, Place>;
  readonly touches: () => number;
  readonly proposers: TendyId[][];
  catalogue: Catalogue;
  board(tendy: TendyId): GardenBoard;
};

const PLACES = (): Map<TendyId, Place> =>
  new Map<TendyId, Place>([
    [HOME, { kind: "here", name: "home", starter: startingBoard("home") }],
    [FERN, { kind: "here", name: "fern", starter: startingBoard("garden") }],
    [REED, { kind: "ended", name: "reed" }],
  ]);

const opened = async (
  fake: FakeWorld,
  places: Map<TendyId, Place>,
  root: { readonly heard: TendyId | null } = { heard: HOME },
): Promise<Bench> => {
  const answer = await openWriter(fake.world, DIR, "boards test");
  if (answer.kind !== "opened")
    throw new Error(`the state folder did not open: ${JSON.stringify(answer)}`);
  let touched = 0;
  const proposers: TendyId[][] = [];
  const bench: Bench = {
    fake,
    writer: answer.writer,
    places,
    touches: () => touched,
    proposers,
    catalogue: STOCKED,
    boards: boards({
      writer: answer.writer,
      world: fake.world,
      root: () => root.heard,
      place: (tendy) => places.get(tendy) ?? { kind: "unknown" },
      catalogue: () => bench.catalogue,
      touched: () => {
        touched += 1;
      },
      forget: forgotten,
      drawnIn,
      proposed: (tendies) => {
        proposers.push([...tendies]);
      },
    }),
    board: (tendy) => {
      const placed = places.get(tendy);
      if (placed?.kind !== "here") throw new Error(`${tendy} is not here`);
      return shownBoard(answer.writer.doc(), tendy, placed.starter);
    },
  };
  return bench;
};

const bench = (): Promise<Bench> => opened(fakeWorld(FAKE_START), PLACES());

const reopened = async (old: Bench): Promise<Bench> => {
  await old.writer.close();
  return opened(old.fake, old.places);
};

const PERSON: Proposer = { kind: "person" };
const BY_FERN: Proposer = { kind: "tendy", tendy: FERN };

const proposalOf = async (
  on: Bench,
  board: Subject,
  region: Region,
  by: Proposer,
): Promise<string> => {
  const answer = await on.boards.propose(board, { kind: "add", region }, by);
  if (answer.kind !== "proposed") throw new Error(answer.reasons.join(" "));
  return answer.proposal;
};

const ids = (regions: readonly Region[]): readonly string[] =>
  regions.map((region) => region.id);

const boardParts = (writer: Writer): readonly string[] =>
  writer
    .doc()
    .keys()
    .filter((key) => key.startsWith("boards/"));

describe("a kept board", () => {
  test("a proposal waits on the board by the person, stamped from the world's clock with an id minted from its ids, and the template is left as it was", async () => {
    const on = await bench();
    const id = await proposalOf(on, HOME_BOARD, running, PERSON);
    const board = on.board(HOME);
    expect(ids(board.template.regions)).toEqual(["gardens", "asks", "looks"]);
    expect(board.proposals).toEqual([
      {
        id,
        edit: { kind: "add", region: running },
        by: { kind: "person" },
        at: new Date(FAKE_START).toISOString(),
      },
    ]);
    expect(id).toStartWith("proposal-");
    expect(ids(shownRegions(board))).toContain("running");
    expect(on.touches()).toBe(1);
  });

  test("two proposals get two ids", async () => {
    const on = await bench();
    const first = await proposalOf(on, HOME_BOARD, running, PERSON);
    const second = await proposalOf(on, HOME_BOARD, pantry, PERSON);
    expect(first).not.toBe(second);
  });

  test("Home's subject and the tendy subject naming Home's Tendy change the same board", async () => {
    const on = await bench();
    const first = await proposalOf(on, HOME_BOARD, running, PERSON);
    const second = await proposalOf(
      on,
      { kind: "tendy", tendy: HOME },
      pantry,
      PERSON,
    );
    expect(on.board(HOME).proposals.map((one) => one.id)).toEqual([
      first,
      second,
    ]);
    expect(await on.boards.lock({ kind: "tendy", tendy: HOME })).toEqual({
      kind: "changed",
    });
    expect(ids(on.board(HOME).template.regions)).toEqual([
      "gardens",
      "asks",
      "looks",
      "running",
      "pantry",
    ]);
  });

  test("Home's subject is the root's board, read at use: with no root heard it is refused in words and nothing is written, and once heard it is the root's", async () => {
    const root: { heard: TendyId | null } = { heard: null };
    const on = await opened(fakeWorld(FAKE_START), PLACES(), root);
    const before = on.writer.doc().revision;
    const unheard = await on.boards.lock(HOME_BOARD);
    const revision = on.writer.doc().revision;
    root.heard = HOME;
    const first = await proposalOf(on, HOME_BOARD, running, PERSON);
    expect([unheard, revision]).toEqual([
      {
        kind: "refused",
        reasons: [
          "Home's board is the root's, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it.",
        ],
      },
      before,
    ]);
    expect(on.board(HOME).proposals.map((one) => one.id)).toEqual([first]);
  });

  test("lock applies every waiting proposal to the template and leaves none", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, running, PERSON);
    await proposalOf(on, HOME_BOARD, pantry, PERSON);
    expect(await on.boards.lock(HOME_BOARD)).toEqual({ kind: "changed" });
    const board = on.board(HOME);
    expect(board.template.regions).toContainEqual(running);
    expect(board.template.regions).toContainEqual(pantry);
    expect(board.proposals).toEqual([]);
  });

  test("lock is refused while a proposal no longer applies, in the helper's words, and the board is left as it was", async () => {
    const on = await bench();
    const id = await proposalOf(on, HOME_BOARD, pantry, PERSON);
    on.catalogue = CORE;
    const answer = await on.boards.lock(HOME_BOARD);
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" ? answer.reasons.join(" ") : "").toBe(
      'The proposal that adds "Pantry" no longer applies: what it shows can no longer be drawn on this board. Drop it, then lock.',
    );
    expect(answer.kind === "refused" ? answer.reasons.join(" ") : "").toEndWith(
      "Drop it, then lock.",
    );
    expect(on.board(HOME).proposals.map((one) => one.id)).toEqual([id]);
  });

  test("a locked region whose tool is later dropped still loads", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, pantry, PERSON);
    await on.boards.lock(HOME_BOARD);
    on.catalogue = CORE;
    const again = await reopened(on);
    expect(again.board(HOME).template.regions).toContainEqual(pantry);
  });

  test("a proposal that does not apply is refused in the helper's words and nothing is written", async () => {
    const on = await bench();
    const answer = await on.boards.propose(
      HOME_BOARD,
      { kind: "add", region: twice },
      PERSON,
    );
    expect(answer).toEqual({
      kind: "refused",
      reasons: ['The proposal does not apply: Two regions are called "asks".'],
    });
    expect(boardParts(on.writer)).toEqual([]);
    expect(on.touches()).toBe(0);
  });

  test("drop removes one proposal by its id; a gone one is refused in the helper's words", async () => {
    const on = await bench();
    const first = await proposalOf(on, HOME_BOARD, running, PERSON);
    const second = await proposalOf(on, HOME_BOARD, pantry, PERSON);
    expect(await on.boards.drop(HOME_BOARD, first)).toEqual({
      kind: "changed",
    });
    expect(on.board(HOME).proposals.map((one) => one.id)).toEqual([second]);
    expect(await on.boards.drop(HOME_BOARD, first)).toEqual({
      kind: "refused",
      reasons: ["That proposal is no longer waiting on this board."],
    });
    await on.boards.drop(HOME_BOARD, second);
    expect(await on.boards.drop(HOME_BOARD, second)).toEqual({
      kind: "refused",
      reasons: ["That proposal is no longer waiting on this board."],
    });
  });

  test("keep makes one proposal part of the board at once and leaves the others waiting; a gone one is refused in the helper's words", async () => {
    const on = await bench();
    const first = await proposalOf(on, HOME_BOARD, running, PERSON);
    const second = await proposalOf(on, HOME_BOARD, pantry, BY_FERN);
    expect(await on.boards.keep(HOME_BOARD, second)).toEqual({
      kind: "changed",
    });
    const board = on.board(HOME);
    expect([
      ids(board.template.regions),
      board.proposals.map((one) => one.id),
    ]).toEqual([["gardens", "asks", "looks", "pantry"], [first]]);
    expect(await on.boards.keep(HOME_BOARD, second)).toEqual({
      kind: "refused",
      reasons: ["That proposal is no longer waiting on this board."],
    });
    expect(on.touches()).toBe(3);
  });

  test("whatever changes a board's waiting proposals names the Tendies who proposed on it, and a person's proposal names nobody", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, running, PERSON);
    const fern = await proposalOf(on, HOME_BOARD, pantry, BY_FERN);
    await on.boards.keep(HOME_BOARD, fern);
    await on.boards.lock(HOME_BOARD);
    expect([
      on.proposers,
      on.boards.kept(HOME)?.proposals ?? null,
      on.boards.kept(FERN),
    ]).toEqual([[[FERN], [FERN]], [], null]);
  });

  test("keep is refused for a proposal that no longer applies, in the helper's words, and the board is left as it was", async () => {
    const on = await bench();
    const id = await proposalOf(on, HOME_BOARD, pantry, PERSON);
    on.catalogue = CORE;
    const answer = await on.boards.keep(HOME_BOARD, id);
    expect(
      answer.kind === "refused" ? answer.reasons.join(" ") : answer.kind,
    ).toBe(
      'The proposal that adds "Pantry" no longer applies: what it shows can no longer be drawn on this board. Drop it.',
    );
    expect(
      answer.kind === "refused" ? answer.reasons.join(" ") : answer.kind,
    ).toEndWith("Drop it.");
    expect(on.board(HOME).proposals.map((one) => one.id)).toEqual([id]);
  });

  test("keep on an ended Tendy's board, or an unknown one's, is refused in words and writes nothing", async () => {
    const on = await bench();
    expect(
      await on.boards.keep({ kind: "tendy", tendy: REED }, "proposal-1"),
    ).toEqual({
      kind: "refused",
      reasons: [
        "reed has ended, so its board is not changed: restore reed first.",
      ],
    });
    expect(
      await on.boards.keep({ kind: "tendy", tendy: GONE }, "proposal-1"),
    ).toEqual({
      kind: "refused",
      reasons: ["No Tendy t-gone is kept here, so it has no board to change."],
    });
    expect(boardParts(on.writer)).toEqual([]);
  });

  test("discard removes every proposal and leaves the template", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, running, PERSON);
    await on.boards.lock(HOME_BOARD);
    await proposalOf(on, HOME_BOARD, pantry, PERSON);
    expect(await on.boards.discard(HOME_BOARD)).toEqual({ kind: "changed" });
    const board = on.board(HOME);
    expect(ids(board.template.regions)).toEqual([
      "gardens",
      "asks",
      "looks",
      "running",
    ]);
    expect(board.proposals).toEqual([]);
  });

  test("a Tendy's own board changes the same way, apart from Home's", async () => {
    const on = await bench();
    await proposalOf(on, FERN_BOARD, running, PERSON);
    await on.boards.lock(FERN_BOARD);
    expect(ids(on.board(FERN).template.regions)).toEqual([
      "canvas",
      "asks",
      "looks",
      "conversation",
      "running",
    ]);
    expect(ids(on.board(HOME).template.regions)).toEqual([
      "gardens",
      "asks",
      "looks",
    ]);
  });

  test("a Tendy's terminal has no board, and a change to it is refused in words", async () => {
    const on = await bench();
    expect(await on.boards.lock({ kind: "terminal", tendy: FERN })).toEqual({
      kind: "refused",
      reasons: [
        "A terminal has no board to change: a board is Home's or a Tendy's.",
      ],
    });
    expect(boardParts(on.writer)).toEqual([]);
  });

  test("the settings, archive, health and kit pages, an unknown Tendy and an ended one are refused in words, naming the Tendy", async () => {
    const on = await bench();
    const edit = { kind: "add", region: running } as const;
    expect(await on.boards.propose({ kind: "settings" }, edit, PERSON)).toEqual(
      {
        kind: "refused",
        reasons: [
          "The settings page has no board to change: a board is Home's or a Tendy's.",
        ],
      },
    );
    expect(await on.boards.lock({ kind: "archive" })).toEqual({
      kind: "refused",
      reasons: [
        "The archive has no board to change: a board is Home's or a Tendy's.",
      ],
    });
    expect(await on.boards.lock({ kind: "health" })).toEqual({
      kind: "refused",
      reasons: [
        "The health page has no board to change: a board is Home's or a Tendy's.",
      ],
    });
    expect(await on.boards.lock({ kind: "kit" })).toEqual({
      kind: "refused",
      reasons: [
        "The kit page has no board to change: a board is Home's or a Tendy's.",
      ],
    });
    expect(await on.boards.discard({ kind: "tendy", tendy: GONE })).toEqual({
      kind: "refused",
      reasons: ["No Tendy t-gone is kept here, so it has no board to change."],
    });
    expect(
      await on.boards.drop({ kind: "tendy", tendy: REED }, "proposal-1"),
    ).toEqual({
      kind: "refused",
      reasons: [
        "reed has ended, so its board is not changed: restore reed first.",
      ],
    });
    expect(boardParts(on.writer)).toEqual([]);
  });

  test("a board kept before the daemon stops reads the same after it opens again", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, running, PERSON);
    await on.boards.lock(HOME_BOARD);
    const waiting = await proposalOf(on, HOME_BOARD, pantry, PERSON);
    const before = on.board(HOME);
    const again = await reopened(on);
    expect(again.board(HOME)).toEqual(before);
    expect(again.board(HOME).proposals.map((one) => one.id)).toEqual([waiting]);
  });

  test("a read never writes a starter board: until a change, the board is the role's starter as it stands; once written, the kept board stays whatever the starter becomes", async () => {
    const on = await bench();
    on.board(HOME);
    on.board(FERN);
    expect(boardParts(on.writer)).toEqual([]);
    on.places.set(FERN, {
      kind: "here",
      name: "fern",
      starter: startingBoard("blank"),
    });
    expect(on.board(FERN).template.id).toBe("board.blank");
    await proposalOf(on, FERN_BOARD, running, PERSON);
    await on.boards.lock(FERN_BOARD);
    on.places.set(FERN, {
      kind: "here",
      name: "fern",
      starter: startingBoard("home"),
    });
    expect(ids(on.board(FERN).template.regions)).toEqual(["running"]);
    expect(boardParts(on.writer)).toEqual([boardKey(FERN)]);
  });

  test("a board whose proposals are all discarded or dropped, left as it started, keeps nothing, so it follows whatever its start becomes", async () => {
    const on = await bench();
    await proposalOf(on, FERN_BOARD, running, PERSON);
    await on.boards.discard(FERN_BOARD);
    const dropped = await proposalOf(on, HOME_BOARD, running, PERSON);
    await on.boards.drop(HOME_BOARD, dropped);
    const parts = boardParts(on.writer);
    on.places.set(FERN, {
      kind: "here",
      name: "fern",
      starter: startingBoard("blank"),
    });
    on.places.set(HOME, {
      kind: "here",
      name: "home",
      starter: startingBoard("garden"),
    });
    expect([parts, on.board(FERN), on.board(HOME)]).toEqual([
      [],
      startingBoard("blank"),
      startingBoard("garden"),
    ]);
  });

  test("a change that leaves the board as it was writes nothing, so the board stays the role's starter", async () => {
    const on = await bench();
    expect(await on.boards.discard(HOME_BOARD)).toEqual({ kind: "changed" });
    expect(await on.boards.lock(HOME_BOARD)).toEqual({ kind: "changed" });
    expect(boardParts(on.writer)).toEqual([]);
    expect(on.touches()).toBe(0);
  });

  test("a board kept in a shape this version cannot read shows the role's starter, and a change to it is refused in words", async () => {
    const on = await bench();
    await on.writer.commit(
      () =>
        new Map<ReturnType<typeof boardKey>, Json | null>([
          [boardKey(HOME), { template: "torn" }],
        ]),
    );
    expect(on.board(HOME)).toEqual(startingBoard("home"));
    expect(
      await on.boards.propose(
        HOME_BOARD,
        { kind: "add", region: running },
        PERSON,
      ),
    ).toEqual({
      kind: "refused",
      reasons: [
        "home's board is kept in a shape this version cannot read, so it is left as it is.",
      ],
    });
  });

  test("a board kept in the shape main writes, its template named home, reads as it was, and still changes", async () => {
    const on = await bench();
    const kept = {
      template: { id: "home", regions: startingBoard("home").template.regions },
      proposals: [],
      places: [],
    };
    await on.writer.commit(
      () =>
        new Map<ReturnType<typeof boardKey>, Json | null>([
          [boardKey(HOME), kept],
        ]),
    );
    expect([on.board(HOME), troublesOf(on.board(HOME), CORE)]).toEqual([
      kept,
      [],
    ]);
    await proposalOf(on, HOME_BOARD, running, PERSON);
    expect(await on.boards.lock(HOME_BOARD)).toEqual({ kind: "changed" });
    expect([
      on.board(HOME).template.id,
      ids(on.board(HOME).template.regions),
    ]).toEqual(["home", ["gardens", "asks", "looks", "running"]]);
  });

  test("a kept board with a region naming a component this version does not draw reads as it was: that one region is in trouble in words, and the rest of the board still changes", async () => {
    const on = await bench();
    const kept = {
      template: {
        id: "home",
        regions: [...startingBoard("home").template.regions, queue],
      },
      proposals: [],
      places: [],
    };
    await on.writer.commit(
      () =>
        new Map<ReturnType<typeof boardKey>, Json | null>([
          [boardKey(HOME), kept],
        ]),
    );
    expect(on.board(HOME)).toEqual(kept);
    expect(troublesOf(on.board(HOME), CORE)).toEqual([
      {
        region: "queue",
        why: "pr-queue is a component this version of Tend does not draw.",
      },
    ]);
    await proposalOf(on, HOME_BOARD, running, PERSON);
    expect(await on.boards.lock(HOME_BOARD)).toEqual({ kind: "changed" });
    expect(ids(on.board(HOME).template.regions)).toEqual([
      "gardens",
      "asks",
      "looks",
      "queue",
      "running",
    ]);
  });

  test("a kept proposal to add a region naming a component this version does not draw reads with its board: that region is in trouble, the board is not its starter, and once the proposal is dropped the board changes", async () => {
    const on = await bench();
    const kept = {
      template: { id: "home", regions: startingBoard("home").template.regions },
      proposals: [
        {
          id: "p-queue",
          edit: { kind: "add", region: queue },
          by: { kind: "person" },
          at: new Date(FAKE_START).toISOString(),
        },
      ],
      places: [],
    };
    await on.writer.commit(
      () =>
        new Map<ReturnType<typeof boardKey>, Json | null>([
          [boardKey(HOME), kept],
        ]),
    );
    expect([on.board(HOME), troublesOf(on.board(HOME), CORE)]).toEqual([
      kept as never,
      [
        {
          region: "queue",
          why: "pr-queue is a component this version of Tend does not draw.",
        },
      ],
    ]);
    expect(await on.boards.drop(HOME_BOARD, "p-queue")).toEqual({
      kind: "changed",
    });
    await proposalOf(on, HOME_BOARD, running, PERSON);
    expect(await on.boards.lock(HOME_BOARD)).toEqual({ kind: "changed" });
    expect(ids(on.board(HOME).template.regions)).toEqual([
      "gardens",
      "asks",
      "looks",
      "running",
    ]);
  });

  test("the person adds a component a toolkit declared to a live board as one region, kept by its name alone; a name nothing declares is refused naming the loaded ones", async () => {
    const on = await bench();
    on.catalogue = {
      ...STOCKED,
      components: {
        "shelf.small": { params: [], regions: [pantry] },
        "shelf.wide": { params: [], regions: [] },
      },
    };
    const shows: Region = {
      id: "small",
      title: "Small",
      component: ComponentId.spelled("shelf.small"),
    };
    expect(
      await on.boards.propose(
        FERN_BOARD,
        {
          kind: "add",
          region: { ...shows, component: ComponentId.spelled("shelf.smal") },
        },
        PERSON,
      ),
    ).toEqual({
      kind: "refused",
      reasons: [
        'The proposal does not apply: Region "small": no loaded toolkit declares the component "shelf.smal": the components declared are shelf.small, shelf.wide.',
      ],
    });
    await proposalOf(on, FERN_BOARD, shows, PERSON);
    expect(await on.boards.lock(FERN_BOARD)).toEqual({ kind: "changed" });
    expect([
      on.board(FERN).template.regions.at(-1),
      on.writer.doc().part(boardKey(FERN)),
    ]).toEqual([
      shows,
      {
        template: {
          ...startingBoard("garden").template,
          regions: [...startingBoard("garden").template.regions, shows],
        },
        proposals: [],
        places: [],
      },
    ]);
  });

  test("a region whose source no loaded toolkit publishes is the one region in trouble, saying so", async () => {
    const on = await bench();
    await proposalOf(on, HOME_BOARD, pantry, PERSON);
    await on.boards.lock(HOME_BOARD);
    expect([
      troublesOf(on.board(HOME), STOCKED),
      troublesOf(on.board(HOME), CORE),
    ]).toEqual([
      [],
      [
        {
          region: "pantry",
          why: "pantry.stocked is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.",
        },
      ],
    ]);
  });

  test("templates main saved in the state document are removed on first start, and every other part is kept", async () => {
    const on = await bench();
    const saved = {
      template: { id: "billing", regions: [] },
      from: null,
      first: 0,
    };
    await on.writer.commit(
      () =>
        new Map<ReturnType<typeof boardKey>, Json | null>([
          [partKey(["templates", "billing"]), saved],
          [partKey(["templates", "desk"]), { ...saved, first: 1 }],
        ]),
    );
    await proposalOf(on, HOME_BOARD, running, PERSON);
    await forgetSavedTemplates(on.writer);
    const again = await reopened(on);
    expect(
      again.writer
        .doc()
        .keys()
        .filter(
          (key) => key.startsWith("templates/") || key.startsWith("boards/"),
        ),
    ).toEqual([boardKey(HOME)]);
  });

  test("a board the state document cannot take is refused in words", async () => {
    const on = await bench();
    await on.writer.close();
    const answer = await on.boards.propose(
      HOME_BOARD,
      { kind: "add", region: running },
      PERSON,
    );
    expect(answer.kind).toBe("refused");
    expect(
      answer.kind === "refused" ? answer.reasons.join(" ") : "",
    ).toStartWith("home's board could not be written: ");
    expect(on.touches()).toBe(0);
  });
});

describe("what the boards kept here show", () => {
  test("a toolkit reading a starter receives its own copy of the shared template", async () => {
    const on = await bench();
    const first = on.boards.read(FERN);
    const second = on.boards.read(FERN);
    if (first.kind !== "board" || second.kind !== "board")
      throw new Error("missing starter");
    expect(second.kept).toEqual(first.kept);
    expect(second.kept).not.toBe(first.kept);
  });

  test("a board reuses its source bindings only until its catalogue changes", async () => {
    const on = await bench();
    await proposalOf(on, FERN_BOARD, pantry, PERSON);
    const sources = (catalogue: Catalogue) =>
      boardsShown(
        on.writer.doc(),
        [FERN],
        (id) => on.places.get(id)!,
        catalogue,
      )[0]!.sources;
    const first = sources(STOCKED);
    expect(sources(STOCKED)).toBe(first);
    expect(sources(CORE)).toEqual([]);
    expect(sources(STOCKED)).toEqual([{ name: "pantry.stocked", params: {} }]);
  });
  test("each garden whose board is kept here lists the toolkit sources its board shows, a proposed region among them; a garden ended or unknown here lists none", async () => {
    const on = await bench();
    const shownOn = () =>
      boardsShown(
        on.writer.doc(),
        [HOME, FERN, REED, GONE],
        (tendy) => on.places.get(tendy) ?? { kind: "unknown" },
        STOCKED,
      );
    const before = shownOn();
    await proposalOf(on, FERN_BOARD, pantry, PERSON);
    expect([before, shownOn()]).toEqual([
      [
        { garden: HOME, sources: [] },
        { garden: FERN, sources: [] },
      ],
      [
        { garden: HOME, sources: [] },
        { garden: FERN, sources: [{ name: "pantry.stocked", params: {} }] },
      ],
    ]);
  });
});

describe("a Tendy's proposal", () => {
  const ownRegion = (index: number): Region => ({
    ...running,
    id: `r${index}`,
  });

  test("waits on its board stamped by the Tendy who made it, not the person", async () => {
    const on = await bench();
    const id = await proposalOf(on, FERN_BOARD, running, BY_FERN);
    expect(on.board(FERN).proposals).toEqual([
      {
        id,
        edit: { kind: "add", region: running },
        by: BY_FERN,
        at: new Date(FAKE_START).toISOString(),
      },
    ]);
    expect(on.touches()).toBe(1);
  });

  test("the person drops one Tendy's proposal and locks another into the template, as their own", async () => {
    const on = await bench();
    const dropped = await proposalOf(on, FERN_BOARD, running, BY_FERN);
    await proposalOf(on, FERN_BOARD, pantry, BY_FERN);
    expect(await on.boards.drop(FERN_BOARD, dropped)).toEqual({
      kind: "changed",
    });
    expect(await on.boards.lock(FERN_BOARD)).toEqual({ kind: "changed" });
    expect(ids(on.board(FERN).template.regions)).toEqual([
      "canvas",
      "asks",
      "looks",
      "conversation",
      "pantry",
    ]);
    expect(on.board(FERN).proposals).toEqual([]);
  });

  test("is held to the same cap on waiting proposals, in the rule's words, and nothing is written", async () => {
    const on = await bench();
    for (const index of Array.from(
      { length: PROPOSALS_PER_BOARD },
      (_, at) => at,
    ))
      await proposalOf(on, FERN_BOARD, ownRegion(index), BY_FERN);
    const answer = await on.boards.propose(
      FERN_BOARD,
      { kind: "add", region: running },
      BY_FERN,
    );
    expect(answer).toEqual({
      kind: "refused",
      reasons: [
        `The board already holds ${PROPOSALS_PER_BOARD} waiting proposals, the most it takes. Drop or lock some first.`,
      ],
    });
    expect(on.board(FERN).proposals.length).toBe(PROPOSALS_PER_BOARD);
  });

  test("a proposal to take a region off its board waits, and the person's lock takes the region off", async () => {
    const on = await bench();
    expect(
      (
        await on.boards.propose(
          FERN_BOARD,
          { kind: "remove", region: "asks" },
          BY_FERN,
        )
      ).kind,
    ).toBe("proposed");
    expect(await on.boards.lock(FERN_BOARD)).toEqual({ kind: "changed" });
    expect(ids(on.board(FERN).template.regions)).toEqual([
      "canvas",
      "looks",
      "conversation",
    ]);
  });
});

const noop = async () => ({
  kind: "refused" as const,
  refusal: { kind: { kind: "invalid" as const }, why: "unused" },
});

const toolkitWith = (id: string, publishes: Readonly<Record<string, string>>) =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      look: {
        says: "Looks.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: noop,
      },
    },
    listens: [],
    words: {},
    publishes: Object.fromEntries(
      Object.entries(publishes).map(([name, shape]) => [
        name,
        { shape, every: 60_000, read: async () => null },
      ]),
    ),
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const BOARD_KIT = defineToolkit({
  id: "board",
  name: "Board",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: { garden: [] },
  results: [],
  ended: async () => {},
});

const roleWith = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const registryOf = async (
  modules: Readonly<Record<string, unknown>>,
): Promise<Registry> => {
  const files = memFiles();
  await files.createDirAll("/code/toolkits");
  await files.createDirAll("/code/roles");
  const all: Readonly<Record<string, unknown>> = {
    "/code/toolkits/board.ts": { default: BOARD_KIT },
    ...modules,
  };
  for (const path of Object.keys(all))
    await files.writeAtomic(path, new Uint8Array());
  const loaded = await loadRegistry(
    files,
    async (path) => all[path],
    ["/code"],
    [],
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return loaded.registry;
};

describe("the catalogue a region may bind to", () => {
  test("holds the core garden sources and what the tools some loaded role picks publish, not a toolkit no role picks; a toolkit's source never stands over a core one", async () => {
    const registry = await registryOf({
      "/code/toolkits/pantry.ts": {
        default: toolkitWith("pantry", { stocked: "list" }),
      },
      "/code/toolkits/attic.ts": {
        default: toolkitWith("attic", { boxes: "list" }),
      },
      "/code/toolkits/garden.ts": {
        default: toolkitWith("garden", { tendy: "list", beds: "list" }),
      },
      "/code/roles/gardener.ts": {
        default: roleWith(GARDENER, ["pantry.look", "garden.look"]),
      },
    });
    const catalogue = catalogueOf(registry, toolkitsPicked(registry));
    expect(Object.keys(catalogue.sources).sort()).toEqual(
      [...Object.keys(CORE_SOURCES), "garden.beds", "pantry.stocked"].sort(),
    );
    expect(catalogue.sources["pantry.stocked"]).toEqual({
      shape: "list",
      params: [],
    });
    expect(catalogue.sources["garden.tendy"]).toEqual(
      CORE_SOURCES["garden.tendy"]!,
    );
  });

  test("a component a toolkit declared whose regions bind a toolkit no role carries is refused at propose, in the words a region of the board gets; one whose toolkit is carried is proposed", async () => {
    const shelfOf = (id: string, source: string): Region => ({
      id,
      title: null,
      component: "bound-list",
      source: { name: source, params: {} },
    });
    const registry = await registryOf({
      "/code/toolkits/pantry.ts": {
        default: {
          ...toolkitWith("pantry", { stocked: "list" }),
          components: {
            shelf: {
              params: [],
              regions: [shelfOf("stocked", "pantry.stocked")],
            },
          },
        },
      },
      "/code/toolkits/attic.ts": {
        default: {
          ...toolkitWith("attic", { boxes: "list" }),
          components: {
            shelf: { params: [], regions: [shelfOf("boxes", "attic.boxes")] },
          },
        },
      },
      "/code/roles/gardener.ts": {
        default: roleWith(GARDENER, ["pantry.look"]),
      },
    });
    const catalogue = catalogueOf(registry, toolkitsPicked(registry));
    const showing = (component: string): Json => ({
      kind: "add",
      region: { id: "shelf", title: null, component },
    });
    const proposed = (component: string) =>
      withProposal(
        startingBoard("garden"),
        showing(component),
        { id: "p1", by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" },
        catalogue,
      );
    const attic = proposed("attic.shelf");
    expect([
      proposed("pantry.shelf").kind,
      attic.kind === "refused" ? attic.reasons : [],
    ]).toEqual([
      "board",
      [
        `The proposal does not apply: Region "shelf": attic.shelf's region "boxes": "attic.boxes" is not a source. The sources are: ${Object.keys(catalogue.sources).sort().join(", ")}.`,
      ],
    ]);
  });
});

describe("a region of a source or a component that takes parameters", () => {
  const notes = defineToolkit({
    id: "notes",
    name: "Notes",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      look: {
        says: "Looks.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("looked", 0),
      },
    },
    listens: [],
    words: {},
    publishes: {
      kept: {
        shape: "list",
        every: 60_000,
        params: ["kind"],
        read: async () => null,
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {
      kind: {
        params: ["kind"],
        regions: [
          {
            id: "list",
            title: null,
            component: "bound-list",
            source: { name: "notes.kept", params: { kind: "{kind}" } },
          },
        ],
      },
    },
    results: [],
    ended: async () => {},
  });
  const proposing = async (region: Json) => {
    const registry = await registryOf({
      "/code/toolkits/notes.ts": { default: notes },
      "/code/roles/gardener.ts": {
        default: roleWith(GARDENER, ["notes.look"]),
      },
    });
    return withProposal(
      startingBoard("garden"),
      { kind: "add", region },
      { id: "p1", by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" },
      catalogueOf(registry, toolkitsPicked(registry)),
    );
  };

  test("is the source's parameters in the catalogue, and a proposal that gives each is taken", async () => {
    const registry = await registryOf({
      "/code/toolkits/notes.ts": { default: notes },
      "/code/roles/gardener.ts": {
        default: roleWith(GARDENER, ["notes.look"]),
      },
    });
    expect(
      catalogueOf(registry, toolkitsPicked(registry)).sources["notes.kept"],
    ).toEqual({ shape: "list", params: ["kind"] });
    expect(
      (
        await proposing({
          id: "todo",
          title: null,
          component: "notes.kind",
          params: { kind: "todo" },
        })
      ).kind,
    ).toBe("board");
    expect(
      (
        await proposing({
          id: "todo",
          title: null,
          component: "bound-list",
          source: { name: "notes.kept", params: { kind: "todo" } },
        })
      ).kind,
    ).toBe("board");
  });

  test("a proposal that does not give one, or gives one not taken, is refused in words naming what is needed", async () => {
    expect(
      await proposing({ id: "todo", title: null, component: "notes.kind" }),
    ).toEqual({
      kind: "refused",
      reasons: [
        'The proposal does not apply: Region "todo": notes.kind needs kind. Missing: kind.',
      ],
    });
    expect(
      await proposing({
        id: "todo",
        title: null,
        component: "bound-list",
        source: { name: "notes.kept", params: { shelf: "top" } },
      }),
    ).toEqual({
      kind: "refused",
      reasons: [
        'The proposal does not apply: Region "todo": notes.kept needs kind. Missing: kind. Region "todo": notes.kept needs kind. Not taken: shelf.',
      ],
    });
  });
});

describe("the stock board a Fixer gets", () => {
  const ROOT = resolve(import.meta.dir, "../../../..");
  const MAY_MERGE = {
    from: "Pull requests",
    groups: [
      { name: "Waits on you", waits: true },
      { name: "Draft", waits: false },
      { name: "Checks", waits: false },
      { name: "Reviews", waits: false },
      { name: "Queue", waits: false },
    ],
    items: [
      {
        id: "o/r#1",
        title: "Teach the kettle to whistle",
        end: "abc1234",
        word: "ready to merge",
        tone: "waits" as const,
        group: "Waits on you",
        tags: [],
        progress: null,
      },
    ],
  };

  test("shows the pull requests in columns by stage as pr lists them, with nothing set by the person", async () => {
    const loaded = await loadRegistry(
      realWorld().files,
      (path) => import(path),
      [ROOT],
      DERIVED_PROVIDED,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const board = startedBoard(loaded.registry, RoleId.spelled("fixer"), []);
    const region = board.template.regions
      .filter(bindsSource)
      .find((one) => one.source.name === "pr.pipeline");
    expect([
      region?.title,
      region?.component,
      parseTemplate(
        board.template,
        catalogueOf(loaded.registry, toolkitsPicked(loaded.registry)),
        "board",
      ).kind,
    ]).toEqual(["Pull requests", "bound-columns", "template"]);
    const data = fixture();
    const owner = data.tendies[1]!;
    const shown = fillBoard(
      { kind: "tendy", tendy: owner.id },
      board,
      {
        ...data,
        tendies: data.tendies.map((each) =>
          each.id === owner.id
            ? {
                ...each,
                readings: [
                  {
                    source: { name: "pr.pipeline", params: {} },
                    every: 60_000,
                    read: {
                      at: "2026-11-11T11:30:00.000Z",
                      kind: "read" as const,
                      value: MAY_MERGE,
                    },
                  },
                ],
              }
            : each,
        ),
      },
      FIXTURE_NOW,
    );
    expect(
      shown.regions.find((one) => one.region.id === "pipeline")?.view,
    ).toEqual({
      shape: "list",
      view: {
        from: MAY_MERGE.from,
        groups: MAY_MERGE.groups,
        items: MAY_MERGE.items.map((item) => ({
          ...item,
          reference: item.id,
          press: null,
          also: null,
          address: null,
          opens: null,
          asks: null,
        })),
        on: {
          board: { kind: "tendy", tendy: owner.id },
          region: RegionId.spelled("pipeline"),
        },
        unpressed: null,
        here: true,
        read: {
          source: { name: "pr.pipeline", params: {} },
          at: "2026-11-11T11:30:00.000Z",
          failed: null,
          quiet: null,
        },
      },
    });
  });
});

describe("what each Tendy holds, as a garden's board reads it", () => {
  const kit = (id: string, name: string, base: boolean): Toolkit =>
    defineToolkit({
      id,
      name,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", 0),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
  const toolkits = [
    kit("hours", "Hours", false),
    kit("lamp", "Lamp", false),
    kit("bell", "Bell", false),
    kit("garden", "Garden", true),
  ];
  const keeper = defineRole({
    id: "keeper",
    tools: ["garden.look", "lamp.look", "ghost.haunt"],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.blank",
    helpers: [],
    carries: ["hours"],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });
  const code: Code = {
    role: (id) => (id === keeper.id ? keeper : null),
    toolkit: (id) => toolkits.find((one) => one.id === id) ?? null,
  };
  const entry: RosterEntry = {
    id: FERN,
    name: "Fern",
    role: keeper.id,
    parent: HOME,
    machine: localMachine(),
    worktree: null,
    state: { kind: "idle" },
    helping: null,
    reach: "all",
    kept: { kind: "none" },
    turns: 0,
    result: null,
    runsOn: null,
    snooze: { kind: "awake" },
    owing: "nothing",
    generation: 0,
    stall: null,
  };
  const ran: readonly ListenerRan[] = [
    {
      of: { kind: "toolkit", toolkit: ToolkitId.spelled("bell"), id: "nudge" },
      every: 60_000,
      looked: "2026-11-24T10:00:00.000Z",
      acted: null,
      failed: {
        at: "2026-11-24T09:00:00.000Z",
        what: "crashed",
        why: "no pull request",
      },
    },
  ];

  test("each toolkit once, by its name, with every reason it is held: the role's file, every role, or the nearest garden that adds it; and each listener with what it last did", () => {
    const kept: readonly KeptCarry[] = [
      { role: keeper.id, toolkit: ToolkitId.spelled("bell"), at: FERN },
      { role: keeper.id, toolkit: ToolkitId.spelled("bell"), at: HOME },
    ];
    const held = holding(
      () => code,
      () => kept,
    ).holds(entry);
    expect(
      heldShown(code, held, ran, { kind: "stopped", garden: HOME }),
    ).toEqual({
      toolkits: [
        {
          toolkit: ToolkitId.spelled("garden"),
          name: "Garden",
          from: [{ kind: "base" }],
        },
        {
          toolkit: ToolkitId.spelled("lamp"),
          name: "Lamp",
          from: [{ kind: "role" }],
        },
        {
          toolkit: ToolkitId.spelled("hours"),
          name: "Hours",
          from: [{ kind: "role" }],
        },
        {
          toolkit: ToolkitId.spelled("bell"),
          name: "Bell",
          from: [{ kind: "garden", at: FERN }],
        },
      ],
      listeners: ran,
      looking: { kind: "stopped", garden: HOME },
    });
  });

  test("a toolkit held for two reasons is one row with both, and a Tendy holding nothing is listed with nothing", () => {
    const both: Held = {
      ...NOTHING_HELD,
      toolkits: [ToolkitId.spelled("lamp")],
      why: [
        { toolkit: ToolkitId.spelled("lamp"), from: { kind: "role" } },
        {
          toolkit: ToolkitId.spelled("lamp"),
          from: { kind: "garden", at: HOME },
        },
      ],
    };
    expect(heldShown(code, both, [], { kind: "looks" }).toolkits).toEqual([
      {
        toolkit: ToolkitId.spelled("lamp"),
        name: "Lamp",
        from: [{ kind: "role" }, { kind: "garden", at: HOME }],
      },
    ]);
    expect(heldShown(code, NOTHING_HELD, [], { kind: "looks" })).toEqual({
      toolkits: [],
      listeners: [],
      looking: { kind: "looks" },
    });
  });
});

test("a child reference uses the board proposal, keep, restart and unlink lifecycle without storing child content", async () => {
  const on = await bench();
  const catalogue: Catalogue = {
    ...STOCKED,
    components: { "board.link": { params: ["garden", "region"], regions: [] } },
  };
  on.catalogue = catalogue;
  const link: Region = {
    id: "progress",
    title: null,
    component: ComponentId.spelled("board.link"),
    params: { garden: "t-moss", region: "plan" },
  };
  const first = await proposalOf(on, FERN_BOARD, link, BY_FERN);
  expect(
    on.board(FERN).template.regions.some((one) => one.id === "progress"),
  ).toBe(false);
  expect((await on.boards.drop(FERN_BOARD, first)).kind).toBe("changed");
  const second = await proposalOf(on, FERN_BOARD, link, BY_FERN);
  expect((await on.boards.keep(FERN_BOARD, second)).kind).toBe("changed");
  const again = await reopened(on);
  again.catalogue = catalogue;
  const kept = again.board(FERN);
  expect(kept.template.regions.find((one) => one.id === "progress")).toEqual(
    link,
  );
  const initial = fixture();
  const data = {
    ...initial,
    tendies: initial.tendies.map((one) =>
      one.id === "t-moss"
        ? { ...one, parent: FERN }
        : one.id === FERN
          ? {
              ...one,
              board: kept,
              components: [
                {
                  id: ComponentId.spelled("board.link"),
                  params: ["garden", "region"],
                  regions: [],
                  troubles: [],
                },
              ],
            }
          : one,
    ),
  };
  const view = (next: typeof data) =>
    fillBoard(FERN_BOARD, kept, next, FIXTURE_NOW).regions.find(
      (one) => one.region.id === "progress",
    )!;
  expect(JSON.stringify(view(data))).toContain("2 of 6 slices shipped.");
  const updated = {
    ...data,
    drawn: data.drawn.map((one) =>
      one.by === "t-moss"
        ? {
            ...one,
            view: { kind: "prose" as const, markdown: "All six shipped" },
          }
        : one,
    ),
  };
  expect(JSON.stringify(view(updated))).toContain("All six shipped");
  expect(
    view({
      ...updated,
      tendies: updated.tendies.filter((one) => one.id !== "t-moss"),
    }).view,
  ).toBeNull();
  expect(JSON.stringify(view({ ...updated }))).toContain("All six shipped");
  expect((await again.boards.remove(FERN, "progress")).kind).toBe("changed");
  expect(
    again.board(FERN).template.regions.some((one) => one.id === "progress"),
  ).toBe(false);
  expect(data.tendies.find((one) => one.id === "t-moss")!.board).toEqual(
    initial.tendies.find((one) => one.id === "t-moss")!.board,
  );
  await again.writer.close();
});
