import { describe, expect, test } from "bun:test";
import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import { graphedOf } from "../../packages/view/src/graphed";
import github from "../github/index";
import {
  answer,
  detailOf,
  flush,
  handFacts,
  ok,
  pull,
  signedIn,
  TEND,
} from "../github/fixtures";
import { doneOf, keeping, REST } from "./fixtures";
import type { PrFacts } from "../github/facts";
import { NONE } from "./asking";
import type { Names } from "./blocks";
import {
  EMPTY,
  keyOf,
  NOT_BLOCKED,
  setOf,
  type Block,
  type PrRecord,
} from "./record";
import { DEFAULT_RULINGS } from "./rulings";
import type { Train } from "./train";
import { arrowsOf } from "./depends";
import { drawTrain, TRAIN_NAME, TRAIN_NONE, type Seen } from "./train-graph";
import { waitsOf } from "./waits";

const ref = (number: number) => ({ owner: "o", repo: "r", number });

const member = (number: number): Train["members"][number] => ({
  pull: ref(number),
  by: "tendy:t-fern",
  at: 0,
  merges: { kind: "waitsForPerson" },
});

const edge = (
  from: number,
  to: number,
  kind: "after" | "stacked",
): Train["edges"][number] => ({
  from: ref(from),
  to: ref(to),
  kind,
  steps: [],
  by: "tendy:t-fern",
  at: 0,
});

const NAMES: Names = (hand) => (hand === "person" ? "the person" : "Fern");

const blockedBy = (...blocks: readonly Block[]): PrRecord => ({
  ...EMPTY,
  blocked: {
    ...NOT_BLOCKED,
    blocks: blocks.map((block) =>
      setOf(block, [{ kind: "hand", by: "tendy:t-fern", at: 0 }]),
    ),
    unmet: blocks,
  },
});

const after = (...numbers: readonly number[]): PrRecord =>
  blockedBy(...numbers.map((pr): Block => ({ kind: "pr", pr })));

const drawnAfter = (...numbers: readonly number[]): PrRecord => ({
  ...EMPTY,
  blocked: {
    ...NOT_BLOCKED,
    blocks: numbers.map((pr) =>
      setOf({ kind: "pr", pr }, [
        { kind: "train", by: "tendy:t-fern", at: pr, steps: [] },
      ]),
    ),
    unmet: numbers.map((pr): Block => ({ kind: "pr", pr })),
  },
});

const facts = (
  number: number,
  title: string,
  changes: Partial<PrFacts>,
): PrFacts =>
  handFacts({
    number,
    title,
    url: `https://github.com/o/r/pull/${number}`,
    headRef: `robin/pr-${number}`,
    ...changes,
  });

const seen = (
  number: number,
  title: string,
  tender: string,
  changes: Partial<PrFacts>,
  record: PrRecord,
): Seen => {
  const read = facts(number, title, changes);
  return {
    pull: ref(number),
    facts: read,
    record,
    reads: true,
    tender,
    waits: waitsOf(
      read,
      record,
      DEFAULT_RULINGS,
      { bot: null, asked: NONE, own: [] },
      0,
      null,
      NAMES,
    ),
  };
};

const graphOf = (train: Train, seen: readonly Seen[]): Json =>
  drawTrain(
    train,
    arrowsOf(
      train,
      (pull) =>
        seen.find((one) => keyOf(one.pull) === keyOf(pull))?.record ?? null,
    ),
    seen,
    NAMES,
  );

const FIVE: Train = {
  members: [1, 2, 3, 4, 5].map(member),
  edges: [{ ...edge(3, 4, "stacked"), at: 3 }],
};

const FIVE_SEEN: readonly Seen[] = [
  seen(1, "Add the tray API", "Fern", { state: "merged" }, EMPTY),
  seen(2, "Rename the soil table", "Moss", {}, EMPTY),
  seen(3, "Water on a timer", "Sage", { draft: true }, drawnAfter(1, 2)),
  seen(
    4,
    "Timer settings page",
    "Sage",
    { draft: true, baseRef: "robin/pr-3" },
    EMPTY,
  ),
  seen(5, "Tray API docs", "Fern", { queuePosition: 1 }, drawnAfter(1)),
];

describe("the train is drawn (PULL-10)", () => {
  test("the five pull requests of the map are drawn as a graph: each node says where it stands in a few words with its tone, under a line naming its tender and what blocks it, and its title opens the pull request; only what waits on the person takes the waits tone, and only a stacked edge is named; the after edges are read from the waits the train drew, in the order they were drawn", () => {
    const drawn = graphOf(FIVE, FIVE_SEEN);
    expect(drawn).toEqual({
      name: TRAIN_NAME,
      none: TRAIN_NONE,
      nodes: [
        [
          "pr-1",
          "#1 Add the tray API",
          "Fern tends",
          ["merged", "good"],
          "",
          "https://github.com/o/r/pull/1",
        ],
        [
          "pr-2",
          "#2 Rename the soil table",
          "Moss tends",
          ["ready to merge", "waits"],
          "",
          "https://github.com/o/r/pull/2",
        ],
        [
          "pr-3",
          "#3 Water on a timer",
          "Sage tends · waits for #2",
          ["waits for #2", "plain"],
          "",
          "https://github.com/o/r/pull/3",
        ],
        [
          "pr-4",
          "#4 Timer settings page",
          "Sage tends",
          ["stacked on #3", "plain"],
          "",
          "https://github.com/o/r/pull/4",
        ],
        [
          "pr-5",
          "#5 Tray API docs",
          "Fern tends",
          ["1st in queue", "good"],
          "",
          "https://github.com/o/r/pull/5",
        ],
      ],
      edges: [
        ["pr-1", "pr-3", ""],
        ["pr-1", "pr-5", ""],
        ["pr-2", "pr-3", ""],
        ["pr-3", "pr-4", "stacked"],
      ],
    });
    expect(graphedOf(drawn).kind).toBe("graph");
  });

  test("where a pull request stands, in the words its node says", () => {
    const one = (changes: Partial<PrFacts>, record: PrRecord): Json =>
      (
        graphOf({ members: [member(1)], edges: [] }, [
          seen(1, "Add the tray API", "Fern", changes, record),
        ]) as { readonly nodes: readonly (readonly Json[])[] }
      ).nodes[0]![3]!;
    const unread: Seen = {
      pull: ref(1),
      facts: null,
      record: EMPTY,
      reads: true,
      tender: null,
      waits: [],
    };
    expect([
      one({ state: "closed" }, EMPTY),
      one(
        {},
        blockedBy({
          kind: "action",
          doer: "person",
          what: "release the Draft press hold",
          startedBy: null,
        }),
      ),
      one(
        {},
        blockedBy({ kind: "check", check: "deploy" }, { kind: "pr", pr: 9 }),
      ),
      one({ ci: "red" }, EMPTY),
      one({ ci: "running" }, EMPTY),
      one({ reviews: [] }, EMPTY),
      one({ mergeable: "CONFLICTING" }, EMPTY),
      one({ baseRef: "robin/elsewhere" }, EMPTY),
      one({}, after(9)),
      one({}, blockedBy({ kind: "check", check: "deploy" })),
      one({}, blockedBy({ kind: "approvals", count: 2 })),
      one(
        {},
        blockedBy(
          {
            kind: "action",
            doer: "tendy:t-fern",
            what: "rebase it",
            startedBy: null,
          },
          { kind: "pr", pr: 9 },
        ),
      ),
      (
        graphOf({ members: [member(1)], edges: [] }, [unread]) as {
          readonly nodes: readonly (readonly Json[])[];
        }
      ).nodes[0],
    ]).toEqual([
      ["closed unmerged", "warn"],
      ["needs the person", "waits"],
      ["needs a check", "plain"],
      ["CI red", "warn"],
      ["CI running", "plain"],
      ["needs approval", "plain"],
      ["conflicts with main", "warn"],
      ["stacked", "plain"],
      ["waits for #9", "plain"],
      ["needs a check", "plain"],
      ["needs 2 approvals", "plain"],
      ["needs a Tendy", "plain"],
      ["pr-1", "o/r#1", "nobody tends", ["cannot be read", "warn"], "", ""],
    ]);
  });

  test("a node's line counts every wait before naming them, so the count stays when the names are cut", () => {
    const line = (record: PrRecord): Json =>
      (
        graphOf({ members: [member(1)], edges: [] }, [
          seen(1, "Add the tray API", "Fern", {}, record),
        ]) as { readonly nodes: readonly (readonly Json[])[] }
      ).nodes[0]![2]!;
    expect([
      line(after(9)),
      line(
        blockedBy({ kind: "check", check: "deploy" }, { kind: "pr", pr: 9 }),
      ),
      line(after(9, 10, 11, 12, 13)),
    ]).toEqual([
      "Fern tends · waits for #9",
      "Fern tends · 2 waits: check: deploy, #9",
      "Fern tends · 5 waits: #9, #10, #11,…",
    ]);
  });

  test("a train at the most a graph draws, 40 pull requests and 80 edges, with long titles and long names, reads as a graph with no reason given", () => {
    const numbers = Array.from({ length: 40 }, (_, at) => at + 1);
    const edges = numbers
      .flatMap((n) =>
        [n + 1, n + 2, n + 3]
          .filter((to) => to <= 40)
          .map((to) => edge(n, to, "after")),
      )
      .slice(0, 80);
    const long =
      "Teach the greenhouse irrigation controller to water every tray on a timer the person sets each spring";
    const train: Train = { members: numbers.map(member), edges };
    const all = numbers.map((n) =>
      seen(
        n,
        `${long} ${"x".repeat(60)}`,
        "Fernwood the gardener of the north beds",
        {},
        after(
          ...edges
            .filter((one) => one.to.number === n)
            .map((one) => one.from.number),
        ),
      ),
    );
    const drawn = graphOf(train, all);
    const read = graphedOf(drawn);
    const shown = drawn as {
      readonly nodes: readonly Json[];
      readonly edges: readonly Json[];
    };
    expect([
      shown.nodes.length,
      shown.edges.length,
      read.kind === "wrong" ? read.why : read.kind,
    ]).toEqual([40, 80, "graph"]);
  });

  test("an empty train draws nothing and says so in one line", () => {
    const drawn = graphOf({ members: [], edges: [] }, []);
    expect([drawn, graphedOf(drawn).kind]).toEqual([
      { name: TRAIN_NAME, none: TRAIN_NONE, nodes: [], edges: [] },
      "graph",
    ]);
  });
});

describe("the train on the head's board", () => {
  const CALLS = [
    ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
    "github.pulls",
  ];
  const head = (board: string) =>
    defineRole({
      id: "gardener",
      tools: CALLS,
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board,
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "home",
      offeredFirst: false,
    });
  const planted = (board: string): Garden => {
    const g = garden({ toolkits: [github, keeping], roles: [head(board)] });
    signedIn(g.world.processes, "t0ken");
    return g;
  };
  const shows = (g: Garden, n: number): void =>
    answer(
      g.world.http,
      detailOf({ ...pull(n, 1), id: `PR_tray_${n}` }, { login: TEND }),
    );
  const add = async (g: Garden, tend: Tend, n: number): Promise<void> => {
    shows(g, n);
    await tend.call("pr.take", ref(n));
    const added = await tend.call("pr.trainAdd", ref(n));
    if (added.kind !== "done") throw new Error(JSON.stringify(added));
  };

  test("once the person keeps the proposed region, the head's board reads the train every five minutes as the graph of what the garden's train holds", async () => {
    const g = planted("board.garden");
    const home = g.tendOf(g.home);
    await add(g, home, 1);
    await add(g, home, 2);
    const kept = g.lock(g.home);
    shows(g, 1);
    shows(g, 2);
    await g.advance(0);
    await flush();
    await g.advance(5 * 60_000);
    const read = g.reading(g.home, "pr.train", {});
    const value = read !== null && read.kind === "read" ? read.value : null;
    const graphed = value === null ? null : graphedOf(value);
    expect([
      kept.kind,
      graphed?.kind,
      (value as { readonly nodes: readonly Json[] } | null)?.nodes.length,
      g.board(g.home).template.regions.filter((region) => region.id === "train")
        .length,
    ]).toEqual(["done", "graph", 2, 1]);
  });

  test("an arrow the head draws reaches its board from the wait it set, though the train keeps no arrow", async () => {
    const g = planted("board.garden");
    const home = g.tendOf(g.home);
    await add(g, home, 1);
    await add(g, home, 2);
    answer(
      g.world.http,
      detailOf(
        { ...pull(2, 1), id: "PR_tray_2", isDraft: true },
        { login: TEND },
      ),
    );
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1`,
      ok({ number: 1, merged: false, state: "open" }),
    );
    g.world.http.respond(
      "POST",
      `${REST}/issues/2/comments`,
      ok({ id: 1, html_url: "https://github.com/o/r/pull/2#issuecomment-1" }),
    );
    const drawn = await home.call("pr.trainEdge", {
      from: ref(1),
      to: ref(2),
      kind: "after",
      steps: [],
    });
    g.lock(g.home);
    shows(g, 1);
    shows(g, 2);
    await g.advance(0);
    await flush();
    await g.advance(5 * 60_000);
    const read = g.reading(g.home, "pr.train", {});
    const value =
      read !== null && read.kind === "read"
        ? (read.value as { readonly edges: Json })
        : null;
    expect([drawn.kind, value?.edges]).toEqual([
      "done",
      [["pr-1", "pr-2", ""]],
    ]);
  });

  test("an arrow an older version kept into a record that does not read shows the same on the board as in pr.train", async () => {
    const g = planted("board.garden");
    const home = g.tendOf(g.home);
    await add(g, home, 1);
    await add(g, home, 2);
    const key = `train:${home.caller.garden}`;
    const train = doneOf(await home.call("pr.peek", { key })).value as {
      readonly members: Json;
    };
    const arrow = {
      from: ref(1),
      to: ref(2),
      kind: "after",
      steps: [],
      by: "tendy:t-fern",
      at: 3,
    };
    await home.call("pr.plant", {
      key,
      value: JSON.stringify({ members: train.members, edges: [arrow] }),
    });
    await home.call("pr.plant", {
      key: keyOf(ref(2)),
      value: JSON.stringify({ garbled: true }),
    });
    const listed = doneOf(await home.call("pr.train", {})).edges as readonly {
      readonly from: Json;
      readonly to: Json;
    }[];
    g.lock(g.home);
    shows(g, 1);
    shows(g, 2);
    await g.advance(0);
    await flush();
    await g.advance(5 * 60_000);
    const read = g.reading(g.home, "pr.train", {});
    const value =
      read !== null && read.kind === "read"
        ? (read.value as { readonly edges: Json })
        : null;
    expect([listed.map((one) => [one.from, one.to]), value?.edges]).toEqual([
      [["o/r#1", "o/r#2"]],
      [["pr-1", "pr-2", ""]],
    ]);
  });

  test("an arrow drawn from a wait whose record no longer reads is not dropped in silence: pr.train and the board both say that record does not read", async () => {
    const g = planted("board.garden");
    const home = g.tendOf(g.home);
    await add(g, home, 1);
    await add(g, home, 2);
    answer(
      g.world.http,
      detailOf(
        { ...pull(2, 1), id: "PR_tray_2", isDraft: true },
        { login: TEND },
      ),
    );
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1`,
      ok({ number: 1, merged: false, state: "open" }),
    );
    g.world.http.respond(
      "POST",
      `${REST}/issues/2/comments`,
      ok({ id: 1, html_url: "https://github.com/o/r/pull/2#issuecomment-1" }),
    );
    const drawn = await home.call("pr.trainEdge", {
      from: ref(1),
      to: ref(2),
      kind: "after",
      steps: [],
    });
    await home.call("pr.plant", {
      key: keyOf(ref(2)),
      value: JSON.stringify({ garbled: true }),
    });
    const listed = doneOf(await home.call("pr.train", {}));
    g.lock(g.home);
    shows(g, 1);
    shows(g, 2);
    await g.advance(0);
    await flush();
    await g.advance(5 * 60_000);
    const read = g.reading(g.home, "pr.train", {});
    const value =
      read !== null && read.kind === "read"
        ? (read.value as { readonly nodes: readonly (readonly Json[])[] })
        : null;
    expect([drawn.kind, listed.unread, value?.nodes[1]?.[3]]).toEqual([
      "done",
      "what pr keeps for o/r#2 does not read as this version's record, so the arrows into it cannot be shown",
      ["record does not read", "warn"],
    ]);
  });

  test("a head whose board does not show the train gets it proposed by its first add, once, after what the board holds", async () => {
    const g = planted("board.garden");
    const home = g.tendOf(g.home);
    await add(g, home, 1);
    const first = g.board(g.home).proposals.map((proposal) => proposal.edit);
    await add(g, home, 2);
    expect([first, g.board(g.home).proposals.length]).toEqual([
      [
        {
          kind: "add",
          region: {
            id: "train",
            title:
              "The merge train: each pull request, what it waits on and where it stands",
            component: "pr.train",
          },
        },
      ],
      1,
    ] as never);
  });

  test("a Tendy that is not the head adds to the train and proposes nothing", async () => {
    const g = garden({
      toolkits: [github, keeping],
      roles: [
        head("board.garden"),
        defineRole({
          id: "fixer",
          tools: CALLS,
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
        }),
      ],
    });
    signedIn(g.world.processes, "t0ken");
    const fixer = g.wear("fixer");
    await add(g, fixer, 1);
    const id = (fixer.caller.who as { readonly tendy: TendyId }).tendy;
    expect([
      g.board(g.home).proposals.length,
      g.board(id).proposals.length,
    ]).toEqual([0, 0]);
  });

  test("a Tendy's add to the train of the garden above it proposes nothing, and that garden's head proposes the train on its own look, once", async () => {
    const g = garden({
      toolkits: [github, keeping],
      roles: [
        head("board.garden"),
        defineRole({
          id: "fixer",
          tools: CALLS,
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
        }),
      ],
    });
    signedIn(g.world.processes, "t0ken");
    g.automate(g.home, "on");
    await add(g, g.wear("fixer"), 1);
    const before = g.board(g.home).proposals.length;
    await g.advance(5 * 60_000);
    await g.acted();
    const once = g
      .board(g.home)
      .proposals.map(
        (proposal) => proposal.edit.kind === "add" && proposal.edit.region.id,
      );
    await g.advance(10 * 60_000);
    await g.acted();
    expect([before, once, g.board(g.home).proposals.length]).toEqual([
      0,
      ["train"],
      1,
    ]);
  });
});
