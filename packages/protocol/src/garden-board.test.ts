import { describe, expect, test } from "bun:test";

import {
  declaring,
  MAIN_REGIONS,
  SAMPLE_BOARDS,
  sourcesOnly,
} from "../test-support/garden-boards";
import { CORE_SOURCES } from "./garden-starter-boards";
import { RegionId, type ComponentId } from "./ids";
import type { BoardEdit, Catalogue, Region } from "./garden-template";
import { readsOf } from "./readings";
import { decodeWith } from "./decode";
import {
  componentsShown,
  decodeEdit,
  decodeGardenBoard,
  discarded,
  keptOne,
  locked,
  lockedBoard,
  regionOf,
  shownRegions,
  troublesOf,
  withoutProposal,
  withoutRegion,
  withPlace,
  withProposal,
  cardPlace,
  type CardPlace,
  type Changed,
  type GardenBoard,
  type Proposer,
} from "./garden-board";

const CORE = sourcesOnly(CORE_SOURCES);
const PERSON: Proposer = { kind: "person" };
const LEAD: Proposer = { kind: "tendy", tendy: "lead" };
const BUILDER: Proposer = { kind: "role", role: "builder" };
const AT = "2026-11-11T10:00:00.000Z";

const widget: Region = {
  id: "widget",
  title: "Widget",
  component: "tendies",
  source: { name: "garden.tendies", params: {} },
};
const ADD: BoardEdit = { kind: "add", region: widget };
const REMOVE_WIDGET: BoardEdit = { kind: "remove", region: "widget" };
const AGAIN: BoardEdit = {
  kind: "add",
  region: { ...widget, id: "conversation" },
};
const REMOVE_CONVERSATION: BoardEdit = {
  kind: "remove",
  region: "conversation",
};

const GARDEN = lockedBoard(SAMPLE_BOARDS.garden);

const boardOf = (outcome: Changed): GardenBoard => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join(" "));
  return outcome.board;
};

const refusalOf = (outcome: Changed): string => {
  if (outcome.kind === "board") throw new Error("the change was taken");
  return outcome.reasons.join(" ");
};

const proposedAll = (
  edits: readonly (readonly [string, BoardEdit, Proposer])[],
): GardenBoard =>
  edits.reduce(
    (board, [id, edit, by]) =>
      boardOf(withProposal(board, edit, { id, by, at: AT }, CORE)),
    GARDEN,
  );

describe("a board kept while regions stood on a grid", () => {
  const refuse = (why: string): never => {
    throw new Error(why);
  };
  const gridded = (region: Region, column: number, row: number) => ({
    ...region,
    area: { column, row, columns: 4, rows: 1 },
  });
  const [tendy, asks, tendies, conversation] = GARDEN.template.regions;

  test("reads its regions in the grid's reading order with no area, drops a waiting move, keeps a waiting add without its area, and places no card", () => {
    const kept = {
      template: {
        id: GARDEN.template.id,
        regions: [
          gridded(conversation!, 1, 3),
          gridded(tendies!, 5, 2),
          gridded(tendy!, 1, 1),
          gridded(asks!, 1, 2),
        ],
      },
      proposals: [
        {
          id: "p1",
          edit: {
            kind: "move",
            region: "asks",
            area: { column: 1, row: 4, columns: 4, rows: 1 },
            displaced: [],
          },
          by: LEAD,
          at: AT,
        },
        {
          id: "p2",
          edit: { kind: "add", region: gridded(widget, 9, 4) },
          by: LEAD,
          at: AT,
        },
      ],
    };
    expect(decodeGardenBoard(kept, "board", refuse)).toEqual({
      template: {
        id: GARDEN.template.id,
        regions: [tendy, asks, tendies, conversation],
      },
      proposals: [{ id: "p2", edit: ADD, by: LEAD, at: AT }],
      places: [],
    } as never);
  });
});

describe("placing a card", () => {
  const at = (card: CardPlace["card"], x: number, y: number): CardPlace => ({
    card,
    x,
    y,
  });
  const asks = { kind: "region", region: RegionId.spelled("asks") } as const;
  const plan = { kind: "note", name: "plan" } as const;
  const NOTES = ["plan"];

  test("a card placed stands where it was put; placed again it moves, and the other cards keep their places", () => {
    const placed = [
      at(asks, 40, 120),
      at(plan, 0, 0),
      at(asks, 300, 16),
    ].reduce((board, place) => boardOf(withPlace(board, place, NOTES)), GARDEN);
    expect([placed.places, placed.template, placed.proposals]).toEqual([
      [at(plan, 0, 0), at(asks, 300, 16)],
      GARDEN.template,
      [],
    ]);
  });

  test("a region the board does not show is not placed, and the refusal names the regions it shows; a place off the board's whole pixels is not decoded", () => {
    expect([
      refusalOf(
        withPlace(
          GARDEN,
          at({ kind: "region", region: RegionId.spelled("attic") }, 0, 0),
          NOTES,
        ),
      ),
      decodeWith(cardPlace, at(plan, -4, 0)),
      decodeWith(cardPlace, at(plan, 0, 2.5)),
    ]).toEqual([
      `attic is not a region of your board: its regions are ${GARDEN.template.regions.map((one) => one.id).join(", ")}`,
      { kind: "refused", why: "value.x must be a non-negative integer" },
      { kind: "refused", why: "value.y must be a non-negative integer" },
    ]);
  });

  test("a place stays through a lock, a keep and a discard, and goes with its region when the region is taken off", () => {
    const placed = boardOf(
      withPlace(
        boardOf(
          withProposal(GARDEN, ADD, { id: "p1", by: PERSON, at: AT }, CORE),
        ),
        at(asks, 40, 120),
        NOTES,
      ),
    );
    const kept = boardOf(keptOne(placed, "p1", CORE));
    expect([
      boardOf(locked(placed, CORE)).places,
      kept.places,
      discarded(placed).places,
      boardOf(withoutRegion(kept, "asks", CORE)).places,
    ]).toEqual([
      [at(asks, 40, 120)],
      [at(asks, 40, 120)],
      [at(asks, 40, 120)],
      [],
    ]);
  });

  test("a region's place goes when a kept or locked proposal takes the region off, or when the proposal that added it is dropped or discarded; a note's place stays", () => {
    const widgetCard = {
      kind: "region",
      region: RegionId.spelled("widget"),
    } as const;
    const removing = boardOf(
      withPlace(
        boardOf(
          withPlace(
            boardOf(
              withProposal(
                GARDEN,
                { kind: "remove", region: "asks" },
                { id: "p1", by: PERSON, at: AT },
                CORE,
              ),
            ),
            at(asks, 40, 120),
            NOTES,
          ),
        ),
        at(plan, 8, 8),
        NOTES,
      ),
    );
    const adding = boardOf(
      withPlace(
        boardOf(
          withPlace(
            boardOf(
              withProposal(GARDEN, ADD, { id: "p1", by: PERSON, at: AT }, CORE),
            ),
            at(widgetCard, 40, 120),
            NOTES,
          ),
        ),
        at(plan, 8, 8),
        NOTES,
      ),
    );
    expect([
      boardOf(keptOne(removing, "p1", CORE)).places,
      boardOf(locked(removing, CORE)).places,
      boardOf(withoutProposal(adding, "p1", PERSON)).places,
      discarded(adding).places,
      boardOf(keptOne(adding, "p1", CORE)).places,
    ]).toEqual([
      [at(plan, 8, 8)],
      [at(plan, 8, 8)],
      [at(plan, 8, 8)],
      [at(plan, 8, 8)],
      [at(widgetCard, 40, 120), at(plan, 8, 8)],
    ]);
  });
});

describe("proposing", () => {
  test("a proposal waits beside the template, with who made it and when", () => {
    const board = proposedAll([["p1", ADD, LEAD]]);
    expect(board).toEqual({
      places: [],
      template: GARDEN.template,
      proposals: [{ id: "p1", edit: ADD, by: LEAD, at: AT }],
    });
  });

  test("a proposal applies on top of the ones already waiting", () => {
    const board = proposedAll([
      ["p1", ADD, PERSON],
      ["p2", REMOVE_WIDGET, PERSON],
    ]);
    expect(board.proposals.map((each) => each.edit)).toEqual([
      ADD,
      REMOVE_WIDGET,
    ]);
  });

  test.each([
    [
      "a region that is gone",
      REMOVE_CONVERSATION,
      [["p1", REMOVE_CONVERSATION, PERSON]],
      'The proposal does not apply: There is no region "conversation". The regions are: "tendy", "asks", "tendies".',
    ],
    [
      "a region already there",
      AGAIN,
      [],
      'The proposal does not apply: Two regions are called "conversation".',
    ],
  ] as const)(
    "a proposal that would not apply is refused, naming %s",
    (_name, edit, before, refusal) => {
      const board = proposedAll(before);
      expect(
        refusalOf(
          withProposal(board, edit, { id: "next", by: PERSON, at: AT }, CORE),
        ),
      ).toBe(refusal);
    },
  );

  test("a board holds 24 waiting proposals and refuses the next", () => {
    const full = proposedAll(
      Array.from(
        { length: 24 },
        (_, index) =>
          [`p${index}`, index % 2 === 0 ? ADD : REMOVE_WIDGET, LEAD] as const,
      ),
    );
    expect(full.proposals).toHaveLength(24);
    expect(
      refusalOf(withProposal(full, ADD, { id: "p24", by: LEAD, at: AT }, CORE)),
    ).toBe(
      "The board already holds 24 waiting proposals, the most it takes. Drop or lock some first.",
    );
  });
});

describe("dropping", () => {
  const board = () =>
    proposedAll([
      ["mine", ADD, LEAD],
      ["theirs", REMOVE_CONVERSATION, BUILDER],
    ]);

  test("dropping the proposal that adds a region drops with it the later ones that remove that region, since nothing shows them any more", () => {
    const from = proposedAll([
      ["p1", ADD, PERSON],
      ["p2", REMOVE_CONVERSATION, PERSON],
      ["p3", REMOVE_WIDGET, BUILDER],
    ]);
    const left = boardOf(withoutProposal(from, "p1", PERSON));
    expect(left.proposals.map((each) => each.id)).toEqual(["p2"]);
    expect(shownRegions(left).map((region) => region.id)).not.toContain(
      "widget",
    );
    expect(boardOf(locked(left, CORE)).proposals).toEqual([]);
  });

  test("a proposal on a region the board still shows stays when another on it is dropped", () => {
    const from = proposedAll([
      ["p1", ADD, PERSON],
      ["p2", REMOVE_CONVERSATION, PERSON],
      ["p3", REMOVE_WIDGET, PERSON],
    ]);
    expect(
      boardOf(withoutProposal(from, "p2", PERSON)).proposals.map(
        (each) => each.id,
      ),
    ).toEqual(["p1", "p3"]);
  });

  test.each([
    ["the Tendy that made it", "mine", LEAD, ["theirs"]],
    ["the role that made it", "theirs", BUILDER, ["mine"]],
    ["the person, whoever made it", "theirs", PERSON, ["mine"]],
  ] as const)("a proposal is dropped by %s", (_name, id, by, left) => {
    expect(
      boardOf(withoutProposal(board(), id, by)).proposals.map(
        (each) => each.id,
      ),
    ).toEqual([...left]);
  });

  test.each([
    ["a Tendy", "theirs", LEAD],
    ["a role", "mine", BUILDER],
    ["another Tendy", "mine", { kind: "tendy", tendy: "other" }],
  ] as const)(
    "%s never drops a proposal someone else made",
    (_name, id, by) => {
      expect(refusalOf(withoutProposal(board(), id, by))).toBe(
        "A proposal is dropped by the person or whoever made it.",
      );
    },
  );

  test.each([
    ["the board holds none", GARDEN],
    [
      "the board holds some",
      proposedAll([
        ["mine", ADD, LEAD],
        ["theirs", REMOVE_CONVERSATION, BUILDER],
      ]),
    ],
  ] as const)(
    "a proposal that is not waiting is refused when %s, before who may drop it",
    (_name, from) => {
      expect(refusalOf(withoutProposal(from, "gone", LEAD))).toBe(
        "That proposal is no longer waiting on this board.",
      );
    },
  );
});

describe("what is waiting", () => {
  test("the waiting proposals fold into the template they would make", () => {
    const folded = boardOf(
      locked(
        proposedAll([
          ["p1", ADD, PERSON],
          ["p2", REMOVE_CONVERSATION, PERSON],
        ]),
        CORE,
      ),
    );
    expect(folded.template.regions.map((region) => region.id)).toEqual([
      "tendy",
      "asks",
      "tendies",
      "widget",
    ]);
  });

  test("a proposal left stale by a dropped one is named by what it does, and the rest still fold", () => {
    const board = boardOf(
      withoutProposal(
        proposedAll([
          ["p1", REMOVE_CONVERSATION, PERSON],
          ["p2", AGAIN, PERSON],
          ["p3", { kind: "remove", region: "asks" }, PERSON],
        ]),
        "p1",
        PERSON,
      ),
    );
    expect(board.proposals.map((each) => each.id)).toEqual(["p2", "p3"]);
    expect(refusalOf(locked(board, CORE))).toBe(
      'The proposal that adds "Widget" no longer applies: a region it would take the place of is already on the board. Drop it, then lock.',
    );
    const beside: BoardEdit = {
      kind: "add",
      region: { ...widget, id: "beside" },
    };
    expect(
      boardOf(
        withProposal(board, beside, { id: "p4", by: PERSON, at: AT }, CORE),
      ).proposals.map((each) => each.id),
    ).toEqual(["p2", "p3", "p4"]);
  });
});

describe("keeping one proposal at once", () => {
  const REMOVE_ASKS: BoardEdit = { kind: "remove", region: "asks" };

  test("keep makes that one proposal part of the board and leaves the others waiting", () => {
    const kept = boardOf(
      keptOne(
        proposedAll([
          ["p1", ADD, LEAD],
          ["p2", REMOVE_ASKS, BUILDER],
        ]),
        "p1",
        CORE,
      ),
    );
    expect([
      kept.template.regions.some((region) => region.id === "widget"),
      kept.template.regions.some((region) => region.id === "asks"),
      kept.proposals.map((each) => each.id),
    ]).toEqual([true, true, ["p2"]]);
  });

  test("a proposal that is not waiting is refused", () => {
    expect(
      refusalOf(keptOne(proposedAll([["p1", ADD, LEAD]]), "gone", CORE)),
    ).toBe("That proposal is no longer waiting on this board.");
  });

  test("a proposal kept once is no longer waiting", () => {
    const shown = boardOf(
      keptOne(proposedAll([["p1", ADD, LEAD]]), "p1", CORE),
    );
    expect(refusalOf(keptOne(shown, "p1", CORE))).toBe(
      "That proposal is no longer waiting on this board.",
    );
  });

  test("a proposal that applies only after one waiting before it says to keep that one first, or Lock layout", () => {
    const board = proposedAll([
      ["p1", REMOVE_CONVERSATION, PERSON],
      ["p2", AGAIN, PERSON],
    ]);
    expect(refusalOf(keptOne(board, "p2", CORE))).toBe(
      'The proposal that adds "Widget" applies only after the proposals waiting before it: keep those first, or press "Lock layout".',
    );
  });

  test("a proposal that no longer applies is refused naming what it does and why, and the board stays", () => {
    const board = boardOf(
      withoutProposal(
        proposedAll([
          ["p1", REMOVE_CONVERSATION, PERSON],
          ["p2", AGAIN, PERSON],
        ]),
        "p1",
        PERSON,
      ),
    );
    expect(refusalOf(keptOne(board, "p2", CORE))).toBe(
      'The proposal that adds "Widget" no longer applies: a region it would take the place of is already on the board. Drop it.',
    );
  });
});

describe("showing a board with its waiting proposals", () => {
  test("a board with nothing waiting shows its template's regions", () => {
    expect(shownRegions(GARDEN)).toEqual(GARDEN.template.regions);
  });

  test("a waiting add is drawn in, and a waiting removal leaves the region in place", () => {
    const shown = shownRegions(
      proposedAll([
        ["p1", ADD, PERSON],
        ["p2", REMOVE_CONVERSATION, PERSON],
      ]),
    );
    expect(shown).toEqual([...GARDEN.template.regions, widget]);
  });

  test.each([
    ["an add", ADD, "widget"],
    ["a removal", REMOVE_CONVERSATION, "conversation"],
  ] as const)("%s names the region it touches", (_name, edit, region) => {
    expect(regionOf(edit)).toBe(region);
  });
});

describe("locking and discarding", () => {
  test("locking writes the folded template and clears the proposals", () => {
    const board = boardOf(
      locked(
        proposedAll([
          ["p1", ADD, PERSON],
          ["p2", REMOVE_CONVERSATION, PERSON],
        ]),
        CORE,
      ),
    );
    expect(board.proposals).toEqual([]);
    expect(board.template.regions.map((region) => region.id)).toEqual([
      "tendy",
      "asks",
      "tendies",
      "widget",
    ]);
  });

  test("locking is refused while a proposal is stale, naming it by what it does", () => {
    const board = boardOf(
      withoutProposal(
        proposedAll([
          ["p1", REMOVE_CONVERSATION, PERSON],
          ["p2", AGAIN, PERSON],
        ]),
        "p1",
        PERSON,
      ),
    );
    expect(refusalOf(locked(board, CORE))).toBe(
      'The proposal that adds "Widget" no longer applies: a region it would take the place of is already on the board. Drop it, then lock.',
    );
  });

  test("discarding drops every proposal and keeps the template", () => {
    expect(
      discarded(
        proposedAll([
          ["p1", ADD, PERSON],
          ["p2", REMOVE_CONVERSATION, LEAD],
        ]),
      ),
    ).toEqual(GARDEN);
  });
});

describe("a board that shows components a toolkit declared", () => {
  const listed: Region = {
    id: "pulls",
    title: "Pulls",
    component: "bound-list",
    source: { name: "pr.pulls", params: {} },
  };
  const named = (component: string): ComponentId => component as ComponentId;
  const showing = (id: string, component: string): Region => ({
    id,
    title: null,
    component: named(component),
  });
  const LOADED: Catalogue = {
    sources: { ...CORE_SOURCES, "pr.pulls": { shape: "list", params: [] } },
    components: declaring({
      "pr.small": [listed],
      "pr.desk": [showing("inside", "pr.small")],
    }),
  };
  const board = lockedBoard({
    id: "garden",
    regions: [showing("desk", "pr.desk"), showing("small", "pr.small")],
  });
  const refuse = (why: string): never => {
    throw new Error(why);
  };

  test("lists each component it shows once, the ones inside others too, as their toolkits declare them now", () => {
    expect(componentsShown(board, LOADED)).toEqual([
      {
        id: named("pr.desk"),
        params: [],
        regions: [showing("inside", "pr.small")],
        troubles: [],
      },
      { id: named("pr.small"), params: [], regions: [listed], troubles: [] },
    ]);
  });

  test("a component no loaded toolkit declares is that one region in trouble, in words", () => {
    const gone: Catalogue = {
      ...LOADED,
      components: { "pr.desk": LOADED.components["pr.desk"]! },
    };
    expect(troublesOf(board, gone)).toEqual([
      {
        region: "desk",
        why: 'pr.desk\'s region "inside": pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.',
      },
      {
        region: "small",
        why: "pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.",
      },
    ]);
    expect(componentsShown(board, gone)).toEqual([
      {
        id: named("pr.desk"),
        params: [],
        regions: [showing("inside", "pr.small")],
        troubles: [
          {
            region: "inside",
            why: "pr.small is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.",
          },
        ],
      },
    ]);
  });

  test("a region inside it whose source is gone puts the region that shows it in trouble, naming the inner one", () => {
    expect(troublesOf(board, { ...LOADED, sources: CORE_SOURCES })).toEqual([
      {
        region: "desk",
        why: 'pr.desk\'s region "inside": pr.small\'s region "pulls": pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.',
      },
      {
        region: "small",
        why: 'pr.small\'s region "pulls": pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.',
      },
    ]);
  });

  test("a region inside whose source is gone is listed with its component, so the component is drawn and only that region says so", () => {
    expect(
      componentsShown(board, { ...LOADED, sources: CORE_SOURCES }),
    ).toEqual([
      {
        id: named("pr.desk"),
        params: [],
        regions: [showing("inside", "pr.small")],
        troubles: [],
      },
      {
        id: named("pr.small"),
        params: [],
        regions: [listed],
        troubles: [
          {
            region: "pulls",
            why: "pr.pulls is published by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused.",
          },
        ],
      },
    ]);
  });

  test("a component that has come to nest four deep since the board was kept is that region in trouble, naming the chain", () => {
    const deep: Catalogue = {
      sources: CORE_SOURCES,
      components: declaring({
        "a.one": [showing("r", "a.two")],
        "a.two": [showing("r", "a.three")],
        "a.three": [showing("r", "a.four")],
        "a.four": [],
      }),
    };
    expect(
      troublesOf(
        lockedBoard({ id: "g", regions: [showing("deep", "a.one")] }),
        deep,
      ),
    ).toEqual([
      {
        region: "deep",
        why: "the component a.one nests 4 components deep: a.one shows a.two shows a.three shows a.four, and a component shows others at most 3 deep, counting itself.",
      },
    ]);
  });

  test("a board draws at most 96 regions: a proposal past it is refused, and a kept board past it has the region that passes it in trouble", () => {
    const big: Catalogue = {
      sources: CORE_SOURCES,
      components: declaring({
        "a.big": Array.from({ length: 47 }, (_, index) => ({
          ...widget,
          id: `w${index}`,
        })),
      }),
    };
    const two = lockedBoard({
      id: "g",
      regions: [showing("one", "a.big"), showing("two", "a.big")],
    });
    expect(
      withProposal(
        two,
        { kind: "add", region: showing("three", "a.big") },
        { id: "p1", by: PERSON, at: AT },
        big,
      ),
    ).toEqual({
      kind: "refused",
      reasons: [
        "The proposal does not apply: A board draws at most 96 regions, counting those inside the components it shows, not 144. Remove one first.",
      ],
    });
    expect(
      troublesOf(
        lockedBoard({
          id: "g",
          regions: [...two.template.regions, showing("three", "a.big")],
        }),
        big,
      ),
    ).toEqual([
      {
        region: "three",
        why: "the board draws 144 regions by this one, counting those inside the components it shows, and a board draws at most 96.",
      },
    ]);
  });

  test("a board with no trouble says none", () => {
    expect(troublesOf(board, LOADED)).toEqual([]);
  });

  test("is kept and read back as the names it shows, and an add of one is a proposal like any other", () => {
    expect(
      decodeGardenBoard(JSON.parse(JSON.stringify(board)), "board", refuse),
    ).toEqual(board);
    const added = boardOf(
      withProposal(
        GARDEN,
        { kind: "add", region: showing("more", "pr.small") },
        { id: "p1", by: PERSON, at: AT },
        LOADED,
      ),
    );
    expect(
      decodeGardenBoard(JSON.parse(JSON.stringify(added)), "board", refuse),
    ).toEqual(added);
    expect(shownRegions(added).at(-1)).toEqual(showing("more", "pr.small"));
  });

  test("a kept region that names no declared component, or one Tend draws given no source, does not read", () => {
    expect(() =>
      decodeGardenBoard(
        {
          template: {
            id: "g",
            regions: [{ ...showing("x", "pr.small"), component: "small" }],
          },
          proposals: [],
        },
        "board",
        refuse,
      ),
    ).toThrow("board.template.regions[0].component");
    expect(() =>
      decodeEdit(
        {
          kind: "add",
          region: { ...listed, source: undefined, component: "bound-list" },
        },
        "edit",
        refuse,
      ),
    ).toThrow();
    expect(
      decodeEdit(
        { kind: "add", region: showing("x", "pr.small") },
        "edit",
        refuse,
      ),
    ).toEqual({ kind: "add", region: showing("x", "pr.small") });
  });

  test("a board kept in the shape main writes today reads unchanged, in no trouble", () => {
    const mains = {
      template: { id: "board.garden", regions: MAIN_REGIONS.garden },
      proposals: [],
      places: [],
    };
    const read = decodeGardenBoard(
      JSON.parse(JSON.stringify(mains)),
      "board",
      refuse,
    );
    expect([
      read,
      troublesOf(read, sourcesOnly(CORE_SOURCES)),
      componentsShown(read, LOADED),
    ]).toEqual([mains as never, [], []]);
  });
});

describe("a kept board whose toolkit changed the parameters under it", () => {
  const named = (component: string): ComponentId => component as ComponentId;

  test("a board kept by a build before parameters, binding a toolkit's source with none and showing a component with none, reads unchanged, in no trouble, and reads that source with none", () => {
    const before = {
      template: {
        id: "g",
        regions: [
          {
            id: "leases",
            title: null,
            component: "bound-list",
            source: { name: "databases.leases", params: {} },
          },
          { id: "note", title: null, component: "greeting.note" },
        ],
      },
      proposals: [],
      places: [],
    };
    const catalogue: Catalogue = {
      sources: {
        ...CORE_SOURCES,
        "databases.leases": { shape: "list", params: [] },
      },
      components: {
        "greeting.note": {
          params: [],
          regions: [
            {
              id: "asks",
              title: null,
              component: "needs-you",
              source: { name: "garden.asks", params: {} },
            },
          ],
        },
      },
    };
    const read = decodeGardenBoard(
      JSON.parse(JSON.stringify(before)),
      "board",
      (why: string): never => {
        throw new Error(why);
      },
    );
    expect([
      read,
      troublesOf(read, catalogue),
      readsOf(read, catalogue),
    ]).toEqual([
      before as never,
      [],
      [{ name: "databases.leases", params: {} }],
    ]);
  });
  const listed: Region = {
    id: "list",
    title: null,
    component: "bound-list",
    source: { name: "notes.kept", params: { kind: "{kind}" } },
  };
  const taking = (params: readonly string[]): Catalogue => ({
    sources: { ...CORE_SOURCES, "notes.kept": { shape: "list", params } },
    components: { "notes.kind": { params: ["kind"], regions: [listed] } },
  });
  const bound: Region = {
    id: "todo",
    title: null,
    component: "bound-list",
    source: { name: "notes.kept", params: { kind: "todo" } },
  };
  const shown = {
    id: "done",
    title: null,
    component: named("notes.kind"),
    params: { kind: "done" },
  } as Region;

  test("draws in no trouble while the parameters it gives are the ones taken, and lists each component with the parameters it takes", () => {
    const board = lockedBoard({ id: "g", regions: [bound, shown] });
    expect([
      troublesOf(board, taking(["kind"])),
      componentsShown(board, taking(["kind"])),
    ]).toEqual([
      [],
      [
        {
          id: named("notes.kind"),
          params: ["kind"],
          regions: [listed],
          troubles: [],
        },
      ],
    ]);
  });

  test("a source that now takes another parameter puts only the regions that bind it in trouble, in the words a proposal is refused with", () => {
    const board = lockedBoard({ id: "g", regions: [bound, shown] });
    expect(troublesOf(board, taking(["kind", "shelf"]))).toEqual([
      { region: "todo", why: "notes.kept needs kind, shelf. Missing: shelf." },
      {
        region: "done",
        why: 'notes.kind\'s region "list": notes.kept needs kind, shelf. Missing: shelf.',
      },
    ]);
  });

  test("a component that now takes a parameter the region does not give, or no longer takes one it gives, puts that region in trouble", () => {
    const more: Catalogue = {
      ...taking(["kind"]),
      components: {
        "notes.kind": { params: ["kind", "shelf"], regions: [listed] },
      },
    };
    const none: Catalogue = {
      ...taking(["kind"]),
      components: {
        "notes.kind": {
          params: [],
          regions: [
            {
              ...listed,
              source: { name: "notes.kept", params: { kind: "todo" } },
            },
          ],
        },
      },
    };
    expect([
      troublesOf(lockedBoard({ id: "g", regions: [shown] }), more),
      troublesOf(lockedBoard({ id: "g", regions: [shown] }), none),
    ]).toEqual([
      [
        {
          region: "done",
          why: "notes.kind needs kind, shelf. Missing: shelf.",
        },
      ],
      [
        {
          region: "done",
          why: "notes.kind takes no parameters. Not taken: kind.",
        },
      ],
    ]);
  });
});
