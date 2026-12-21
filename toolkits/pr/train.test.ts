import { describe, expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detailOf,
  head,
  ok,
  pull,
  signedIn,
  status,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import { doneOf, planted, REST } from "./fixtures";
import github from "../github/index";
import pr from "./index";
import { UNDRAWN_WORDS } from "./acting";

const A = { owner: "o", repo: "r", number: 1 };
const B = { owner: "o", repo: "r", number: 2 };

const GRAPHQL = "https://api.github.com/graphql";

const DRAFT: Pull = { isDraft: true };

const shows = (g: Garden, n: number, ...changes: readonly Pull[]): void =>
  answer(
    g.world.http,
    detailOf(Object.assign({ ...pull(n, 1), id: `PR_tray_${n}` }, ...changes), {
      login: TEND,
    }),
  );

const comments = (g: Garden, n: number, times: number): void =>
  Array.from({ length: times }).forEach((_, at) =>
    g.world.http.respond(
      "POST",
      `${REST}/issues/${n}/comments`,
      ok({
        id: at + 1,
        html_url: `https://github.com/o/r/pull/${n}#issuecomment-${at + 1}`,
      }),
    ),
  );

const stands = (g: Garden, number: number, merged: boolean): void =>
  g.world.http.respond(
    "GET",
    `${REST}/pulls/${number}`,
    ok({ number, merged, state: merged ? "closed" : "open" }),
  );

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const nameOf = (g: Garden, tend: Tend): string =>
  g.roster.roster().entries.find((entry) => entry.id === idOf(tend))?.name ??
  "";

const add = async (g: Garden, tend: Tend, n: number): Promise<Answer> => {
  if (tend.caller.who.kind === "tendy")
    await tend.call("pr.take", { owner: "o", repo: "r", number: n });
  shows(g, n);
  return tend.call("pr.trainAdd", { owner: "o", repo: "r", number: n });
};

const after = async (
  g: Garden,
  tend: Tend,
  from: number,
  to: number,
): Promise<Answer> => {
  shows(g, to, DRAFT);
  stands(g, from, false);
  comments(g, to, 1);
  return tend.call("pr.trainEdge", {
    from: { owner: "o", repo: "r", number: from },
    to: { owner: "o", repo: "r", number: to },
    kind: "after",
    steps: [],
  });
};

const edge = (
  tend: Tend,
  from: number,
  to: number,
  kind: "after" | "stacked",
  steps: readonly Json[],
): Promise<Answer> =>
  tend.call("pr.trainEdge", {
    from: { owner: "o", repo: "r", number: from },
    to: { owner: "o", repo: "r", number: to },
    kind,
    steps,
  });

const unedge = (
  g: Garden,
  tend: Tend,
  from: number,
  to: number,
): Promise<Answer> => {
  shows(g, to, DRAFT);
  comments(g, to, 1);
  return tend.call("pr.trainUnedge", {
    from: { owner: "o", repo: "r", number: from },
    to: { owner: "o", repo: "r", number: to },
  });
};

const blocksOf = async (
  g: Garden,
  tend: Tend,
  ref: typeof A,
): Promise<readonly Json[]> => {
  shows(g, ref.number, DRAFT);
  return (
    doneOf(await tend.call("pr.gates", ref)).blocked as readonly {
      readonly by: Json;
    }[]
  ).map((one) => one.by);
};

const refusal = (answered: Answer): readonly string[] => [
  answered.kind,
  why(answered),
];

const trainOf = async (
  tend: Tend,
): Promise<{
  readonly members: readonly Json[];
  readonly edges: readonly Json[];
}> => doneOf(await tend.call("pr.train", {})) as never;

const twoOn = async (): Promise<{
  readonly g: Garden;
  readonly fern: Tend;
  readonly moss: Tend;
}> => {
  const g = planted("t0ken");
  const fern = g.wear("fixer");
  const moss = g.wear("fixer");
  doneOf(await add(g, fern, 1));
  doneOf(await add(g, fern, 2));
  return { g, fern, moss };
};

describe("the train holds pull requests and edges (PULL-10)", () => {
  test("Fern adds A and B and draws A→B: B is blocked by #A, set by Fern; Moss's removal is refused in words; the person's removal goes through; a Tendy's add waits for the person", async () => {
    const { g, fern, moss } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    shows(g, 2, DRAFT);
    const blocked = doneOf(await fern.call("pr.gates", B)).blocked;
    const train = await trainOf(moss);
    const refused = await unedge(g, moss, 1, 2);
    const person = g.press(g.home);
    const removed = await unedge(g, person, 1, 2);
    expect([
      blocked,
      train,
      refusal(refused),
      removed.kind,
      await blocksOf(g, fern, B),
      (await trainOf(moss)).edges,
    ]).toEqual([
      [expect.objectContaining({ by: "#1", setBy: nameOf(g, fern) })],
      {
        members: [
          {
            pull: "o/r#1",
            link: "https://github.com/o/r/pull/1",
            addedBy: nameOf(g, fern),
            merges: "waits for you",
          },
          {
            pull: "o/r#2",
            link: "https://github.com/o/r/pull/2",
            addedBy: nameOf(g, fern),
            merges: "waits for you",
          },
        ],
        edges: [
          {
            from: "o/r#1",
            to: "o/r#2",
            kind: "after",
            steps: [],
            drawnBy: nameOf(g, fern),
          },
        ],
      },
      [
        "refused",
        `${nameOf(g, fern)} drew o/r#1→o/r#2: keep it, or ask the person`,
      ],
      "done",
      [],
      [],
    ] as never);
  });

  const pressed = async (
    g: Garden,
    drawer: Tend,
    tool: string,
    input: Json,
  ): Promise<Answer> => {
    const press = { label: "Go", tool, input };
    await drawer.draw(
      RegionId.spelled("canvas"),
      {
        kind: "stack",
        items: [{ kind: "press", ...press, open: [], glyph: null }],
      },
      "own",
    );
    return g.pressOn(idOf(drawer), {
      region: RegionId.spelled("canvas"),
      at: 0,
      ...press,
    });
  };

  test("a press Fern drew acts as Fern: the person pressing it adds and draws as Fern, so Moss cannot take the arrow off while Fern itself can", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(fern))!;
    g.roster.put({
      ...entry,
      id: "t-moss" as TendyId,
      name: "Moss",
      parent: idOf(fern),
    });
    const moss = g.tendOf("t-moss" as TendyId);
    await moss.call("pr.take", A);
    shows(g, 1);
    doneOf(await pressed(g, fern, "pr.trainAdd", A));
    doneOf(await add(g, fern, 2));
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    comments(g, 2, 1);
    doneOf(
      await pressed(g, fern, "pr.trainEdge", {
        from: A,
        to: B,
        kind: "after",
        steps: [],
      }),
    );
    shows(g, 2, DRAFT);
    const blocked = doneOf(await moss.call("pr.gates", B)).blocked;
    const train = await trainOf(moss);
    const refused = await unedge(g, moss, 1, 2);
    const removed = await unedge(g, fern, 1, 2);
    expect([
      blocked,
      train.members[0],
      train.edges,
      refusal(refused),
      removed.kind,
      await blocksOf(g, fern, B),
    ]).toEqual([
      [expect.objectContaining({ by: "#1", setBy: nameOf(g, fern) })],
      expect.objectContaining({ pull: "o/r#1", addedBy: nameOf(g, fern) }),
      [
        {
          from: "o/r#1",
          to: "o/r#2",
          kind: "after",
          steps: [],
          drawnBy: nameOf(g, fern),
        },
      ],
      [
        "refused",
        `${nameOf(g, fern)} drew o/r#1→o/r#2: keep it, or ask the person`,
      ],
      "done",
      [],
    ] as never);
  });

  test("a press another toolkit publishes acts for nobody: its add is refused in words, and the train stays empty", async () => {
    const ROWS = {
      id: "rows",
      title: "Rows",
      component: "bound-list",
      source: { name: "shelf.rows", params: {} },
    } as const;
    const shelf = defineToolkit({
      id: "shelf",
      name: "Shelf",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {
        rows: {
          shape: "list",
          every: 60_000,
          params: [],
          read: async () => ({
            from: "shelf",
            groups: [],
            items: [
              {
                id: "A",
                reference: null,
                title: "A",
                end: "",
                word: null,
                tone: "plain",
                press: {
                  label: "Add",
                  tool: "pr.trainAdd",
                  input: A,
                  open: [],
                  glyph: "play",
                },
                group: null,
                tags: [],
                progress: null,
              },
            ],
          }),
        },
      },
      base: false,
      supervises: null,
      skills: [],
      components: { rows: [ROWS] },
      results: [],
      ended: async () => {},
    });
    const lead = defineRole({
      id: "lead",
      tools: ["pr.train"],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "shelf.rows",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = garden({ toolkits: [github, pr, shelf], roles: [lead] });
    const tendy = g.wear("lead");
    await g.advance(60_000);
    await g.acted();
    const added = await g.pressOn(idOf(tendy), {
      region: RegionId.spelled("rows"),
      at: 0,
      label: "Add",
      tool: "pr.trainAdd",
      input: A,
    });
    expect([refusal(added), (await trainOf(tendy)).members]).toEqual([
      ["refused", UNDRAWN_WORDS],
      [],
    ] as never);
  });

  test("the person's add waits for the person too, and the drawer itself removes its edge with the block", async () => {
    const g = planted("t0ken");
    const person = g.press(g.home);
    const fern = g.wear("fixer");
    await fern.call("pr.take", A);
    doneOf(await add(g, person, 1));
    doneOf(await add(g, fern, 2));
    doneOf(await after(g, fern, 1, 2));
    const removed = await unedge(g, fern, 1, 2);
    expect([
      (await trainOf(fern)).members.map(
        (one) => (one as { readonly merges: string }).merges,
      ),
      removed.kind,
      await blocksOf(g, fern, B),
    ]).toEqual([["waits for you", "waits for you"], "done", []] as never);
  });

  test("a pull request already on the train is refused, saying so", async () => {
    const { g, fern } = await twoOn();
    expect(refusal(await add(g, fern, 1))).toEqual([
      "refused",
      "o/r#1 is on this garden's train already",
    ]);
  });

  test("the train holds 40 pull requests at most, the most a graph draws", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    for (const n of Array.from({ length: 40 }, (_, at) => at + 1))
      doneOf(await add(g, fern, n));
    expect(refusal(await add(g, fern, 41))).toEqual([
      "refused",
      "the train holds 40 pull requests, the most a graph draws",
    ]);
  });

  test("a closed pull request is refused", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    await fern.call("pr.take", B);
    shows(g, 2, { state: "CLOSED" });
    expect(refusal(await fern.call("pr.trainAdd", B))).toEqual([
      "refused",
      "o/r#2 is closed",
    ]);
  });

  test("an edge from a pull request to itself is refused", async () => {
    const { fern } = await twoOn();
    expect(refusal(await edge(fern, 1, 1, "after", []))).toEqual([
      "refused",
      "an edge from o/r#1 to o/r#1 waits on itself",
    ]);
  });

  test("an edge that closes a loop is refused, naming the pull request it loops through", async () => {
    const { g, fern } = await twoOn();
    doneOf(await add(g, fern, 3));
    doneOf(await after(g, fern, 1, 2));
    doneOf(await after(g, fern, 2, 3));
    expect(refusal(await edge(fern, 3, 1, "after", []))).toEqual([
      "refused",
      "o/r#1 cannot wait for o/r#3: o/r#3 waits for o/r#2, which waits for o/r#1, so that would close a loop",
    ]);
  });

  test("a stacked edge whose waiting pull request is not based on the other's branch is refused", async () => {
    const { g, fern } = await twoOn();
    shows(g, 1);
    shows(g, 2);
    expect(refusal(await edge(fern, 1, 2, "stacked", []))).toEqual([
      "refused",
      "stacked: o/r#2's base is not o/r#1's branch",
    ]);
  });

  test("a stacked edge whose waiting pull request is based on the other's branch is drawn, and writes no block", async () => {
    const { g, fern } = await twoOn();
    shows(g, 1);
    shows(g, 2, { baseRefName: "robin/pr-1" });
    g.world.http.respond(
      "GET",
      `${REST}/commits/${head(2, 1)}/check-runs?per_page=100&page=1`,
      ok({ total_count: 0, check_runs: [] }),
    );
    doneOf(await edge(fern, 1, 2, "stacked", []));
    expect([(await trainOf(fern)).edges, await blocksOf(g, fern, B)]).toEqual([
      [
        {
          from: "o/r#1",
          to: "o/r#2",
          kind: "stacked",
          steps: [],
          drawnBy: nameOf(g, fern),
        },
      ],
      [],
    ] as never);
  });

  test("a step that merges or releases a merge is refused at drawing (ruling 6)", async () => {
    const { fern } = await twoOn();
    const calls = [
      "pr.merge",
      "pr.autoMerge",
      "pr.ready",
      "pr.unblock",
      "pr.keepBlocks",
      "pr.proved",
      "pr.trainUnedge",
      "pr.trainOff",
      "pr.dismiss",
      "pr.confirmDismissal",
      "pr.resolve",
      "pr.Merge",
      "PR.keepblocks",
    ];
    const refused = await Promise.all(
      calls.map((call) =>
        edge(fern, 1, 2, "after", [
          { call, input: { owner: "o", repo: "r", number: 2 } },
        ]),
      ),
    );
    expect(refused.map(refusal)).toEqual(
      calls.map(() => [
        "refused",
        "a step merges or releases a merge: pr.merge, pr.autoMerge, pr.ready, pr.unblock, pr.keepBlocks, pr.proved, pr.trainUnedge, pr.trainOff, pr.dismiss, pr.confirmDismissal and pr.resolve are not steps",
      ]),
    );
  });

  test("a step whose input is over 2,000 characters of JSON is refused, saying how long it is", async () => {
    const { fern } = await twoOn();
    const input = { owner: "o", repo: "r", number: 2, body: "x".repeat(2_000) };
    expect(
      refusal(await edge(fern, 1, 2, "after", [{ call: "pr.comment", input }])),
    ).toEqual([
      "refused",
      `a step's input is at most 2000 characters of JSON, and pr.comment's is ${JSON.stringify(input).length}`,
    ]);
  });

  test("an edge with steps from a pull request that merged already is refused", async () => {
    const { g, fern } = await twoOn();
    shows(g, 1, { state: "MERGED" });
    expect(
      refusal(
        await edge(fern, 1, 2, "after", [
          { call: "pr.view", input: { owner: "o", repo: "r", number: 2 } },
        ]),
      ),
    ).toEqual(["refused", "o/r#1 merged already: its steps would never run"]);
  });

  test("steps are stored with the edge and nothing runs them", async () => {
    const { g, fern } = await twoOn();
    shows(g, 1);
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    comments(g, 2, 1);
    const step = {
      call: "pr.view",
      input: { owner: "o", repo: "r", number: 2 },
    };
    doneOf(await edge(fern, 1, 2, "after", [step]));
    const sent = g.world.http.sent().length;
    await g.advance(4 * 60_000);
    await g.acted();
    expect([
      (await trainOf(fern)).edges,
      g.world.http
        .sent()
        .slice(sent)
        .filter(
          (one) =>
            one.method !== "GET" &&
            (one.url !== GRAPHQL ||
              JSON.stringify(one.body ?? null).includes("mutation")),
        )
        .map((one) => one.url),
    ]).toEqual([
      [
        {
          from: "o/r#1",
          to: "o/r#2",
          kind: "after",
          steps: [step],
          drawnBy: nameOf(g, fern),
        },
      ],
      [],
    ] as never);
  });

  test("a draw whose GitHub writes fail keeps the edge and its block and says what failed and when a look tries again", async () => {
    const { g, fern } = await twoOn();
    answer(
      g.world.http,
      detailOf(
        {
          ...pull(2, 1),
          id: "PR_tray_2",
          autoMergeRequest: {
            enabledAt: "2026-01-04T00:00:00Z",
            mergeMethod: "SQUASH",
          },
        },
        { login: TEND },
      ),
    );
    stands(g, 1, false);
    answer(g.world.http, status(502, [], ""));
    answer(g.world.http, status(502, [], ""));
    comments(g, 2, 1);
    const drawn = await edge(fern, 1, 2, "after", []);
    expect([
      drawn.kind,
      why(drawn).startsWith(
        "o/r#1→o/r#2 is drawn and o/r#2 waits on o/r#1, but",
      ),
      why(drawn).endsWith(
        "a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears",
      ),
      (await trainOf(fern)).edges.length,
      (await blocksOf(g, fern, B)).length,
    ]).toEqual(["refused", true, true, 1, 1]);
  });

  test("a draw the store cannot keep keeps neither the arrow nor its wait and says so, and drawing it again keeps one arrow with one reason", async () => {
    const { g, fern } = await twoOn();
    g.breakOnce({ keep: "pr" }, 1);
    const broken = await after(g, fern, 1, 2);
    const between = [(await trainOf(fern)).edges, await blocksOf(g, fern, B)];
    doneOf(await after(g, fern, 1, 2));
    const again = await after(g, fern, 1, 2);
    shows(g, 2, DRAFT);
    const reasons = (
      doneOf(await fern.call("pr.gates", B)).blocked as readonly {
        readonly reasons: Json;
      }[]
    ).map((one) => one.reasons);
    expect([
      refusal(broken),
      between,
      refusal(again),
      (await trainOf(fern)).edges.length,
      reasons,
    ]).toEqual([
      [
        "refused",
        "the call ended before pr could keep o/r#2; nothing was kept",
      ],
      [[], []],
      ["refused", "o/r#1→o/r#2 is drawn already"],
      1,
      [[`${nameOf(g, fern)} drew it on the merge train`]],
    ] as never);
  });

  test("taking an arrow off, or a pull request off the train, that the store cannot keep changes nothing and says so", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    g.breakOnce({ keep: "pr" }, 0);
    const unedged = await unedge(g, fern, 1, 2);
    g.breakOnce({ keep: "pr" }, 0);
    const off = await fern.call("pr.trainOff", A);
    const train = await trainOf(fern);
    expect([
      refusal(unedged),
      refusal(off),
      train.members.length,
      train.edges.length,
      (await blocksOf(g, fern, B)).length,
    ]).toEqual([
      [
        "refused",
        "the call ended before pr could keep o/r#2; nothing was kept",
      ],
      [
        "refused",
        "the call ended before pr could keep o/r#1; nothing was kept",
      ],
      2,
      1,
      1,
    ]);
  });

  test("two Tendies drawing A→B and B→A at once: one is drawn with its block, the other is refused as a loop and writes no block", async () => {
    const { g, fern, moss } = await twoOn();
    shows(g, 2, DRAFT);
    shows(g, 1, DRAFT);
    stands(g, 1, false);
    stands(g, 2, false);
    comments(g, 2, 1);
    comments(g, 1, 1);
    const both = await Promise.all([
      edge(fern, 1, 2, "after", []),
      edge(moss, 2, 1, "after", []),
    ]);
    const kinds = both.map((one) => one.kind).sort();
    expect([
      kinds,
      (await trainOf(fern)).edges.length,
      (await blocksOf(g, fern, A)).length + (await blocksOf(g, fern, B)).length,
    ]).toEqual([["done", "refused"], 1, 1]);
  });

  test("a wait written outside the train counts toward a loop: B already waiting on A by pr.block refuses A waiting on B", async () => {
    const { g, fern } = await twoOn();
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    stands(g, 1, false);
    comments(g, 2, 1);
    doneOf(await g.press(g.home).call("pr.block", { ...B, by: "#1" }));
    expect(refusal(await edge(fern, 2, 1, "after", []))).toEqual([
      "refused",
      "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop",
    ]);
  });

  test("taking a pull request off is refused when a stacked edge with steps that another drew touches it", async () => {
    const { g, fern, moss } = await twoOn();
    shows(g, 1);
    shows(g, 2, { baseRefName: "robin/pr-1" });
    g.world.http.respond(
      "GET",
      `${REST}/commits/${head(2, 1)}/check-runs?per_page=100&page=1`,
      ok({ total_count: 0, check_runs: [] }),
    );
    doneOf(
      await edge(fern, 1, 2, "stacked", [
        { call: "pr.view", input: { owner: "o", repo: "r", number: 2 } },
      ]),
    );
    expect(refusal(await moss.call("pr.trainOff", A))).toEqual([
      "refused",
      `taking o/r#1 off removes o/r#1→o/r#2, which ${nameOf(g, fern)} drew: ask the person`,
    ]);
  });

  test("an edge needs both pull requests on the train, and a stacked edge off it is refused before GitHub is read", async () => {
    const { g, fern } = await twoOn();
    const read = g.world.http.sent().length;
    expect(refusal(await edge(fern, 1, 3, "after", []))).toEqual([
      "refused",
      "o/r#3 is not on this garden's train: add it with pr.trainAdd first",
    ]);
    expect(refusal(await edge(fern, 1, 3, "stacked", []))).toEqual([
      "refused",
      "o/r#3 is not on this garden's train: add it with pr.trainAdd first",
    ]);
    expect(g.world.http.sent().length).toBe(read);
  });

  test("an edge drawn already is refused", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    expect(refusal(await edge(fern, 1, 2, "after", []))).toEqual([
      "refused",
      "o/r#1→o/r#2 is drawn already",
    ]);
  });

  test("taking a pull request off removes its edges and their blocks; one whose edge another drew is refused", async () => {
    const { g, fern, moss } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    const refused = await moss.call("pr.trainOff", A);
    shows(g, 2, DRAFT);
    comments(g, 2, 1);
    const off = await fern.call("pr.trainOff", A);
    expect([
      refusal(refused),
      off.kind,
      (await trainOf(fern)).members.length,
      (await trainOf(fern)).edges,
      await blocksOf(g, fern, B),
    ]).toEqual([
      [
        "refused",
        `taking o/r#1 off removes o/r#1→o/r#2, which ${nameOf(g, fern)} drew: ask the person`,
      ],
      "done",
      1,
      [],
      [],
    ] as never);
  });

  test("a Tendy with Tendies under it acts on the train of the garden it heads, and one with none on the train of the garden it stands in", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    const moss = g.wear("fixer");
    doneOf(await add(g, fern, 1));
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(fern))!;
    g.roster.put({
      ...entry,
      id: "t-sprout" as TendyId,
      name: "Sprout",
      parent: idOf(fern),
    });
    doneOf(await add(g, fern, 2));
    const pulls = async (tend: Tend): Promise<readonly Json[]> =>
      (await trainOf(tend)).members.map(
        (one) => (one as { readonly pull: Json }).pull,
      );
    expect([
      await pulls(fern),
      await pulls(g.tendOf("t-sprout" as TendyId)),
      await pulls(moss),
    ]).toEqual([["o/r#2"], ["o/r#2"], ["o/r#1"]]);
  });

  test("a pull request tended by nobody, or by a Tendy of another garden, is refused in words that say who takes it; one tended by a Tendy of this garden is added", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    const moss = g.wear("fixer");
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(moss))!;
    g.roster.put({
      ...entry,
      id: "t-sprout" as TendyId,
      name: "Sprout",
      parent: idOf(moss),
    });
    const nobody = await fern.call("pr.trainAdd", A);
    await moss.call("pr.take", B);
    shows(g, 2);
    const sibling = await fern.call("pr.trainAdd", B);
    await g
      .tendOf("t-sprout" as TendyId)
      .call("pr.take", { owner: "o", repo: "r", number: 3 });
    const outside = await fern.call("pr.trainAdd", {
      owner: "o",
      repo: "r",
      number: 3,
    });
    expect([refusal(nobody), sibling.kind, refusal(outside)]).toEqual([
      [
        "refused",
        "nobody tends o/r#1: a Tendy of this garden takes it with pr.take first",
      ],
      "done",
      [
        "refused",
        "Sprout tends o/r#3, in another garden: a train takes only pull requests tended in its own garden",
      ],
    ]);
  });

  test("a pull request on another garden's train is refused, naming that garden", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    doneOf(await add(g, fern, 1));
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(fern))!;
    g.roster.put({
      ...entry,
      id: "t-sprout" as TendyId,
      name: "Sprout",
      parent: idOf(fern),
    });
    shows(g, 1);
    const home =
      g.roster.roster().entries.find((one) => one.id === g.home)?.name ?? "";
    expect(refusal(await fern.call("pr.trainAdd", A))).toEqual([
      "refused",
      `o/r#1 is on the train of ${home}'s garden: a pull request rides one train`,
    ]);
  });

  test("a loop through a pull request that is not on the train is refused: A waits on C and C on B by blocks, so B waiting on A is refused", async () => {
    const { g, fern } = await twoOn();
    await fern.call("pr.take", { owner: "o", repo: "r", number: 3 });
    shows(g, 1, DRAFT);
    stands(g, 3, false);
    stands(g, 3, false);
    comments(g, 1, 1);
    doneOf(await fern.call("pr.block", { ...A, by: "#3" }));
    shows(g, 3, DRAFT);
    stands(g, 2, false);
    stands(g, 2, false);
    comments(g, 3, 1);
    doneOf(
      await fern.call("pr.block", {
        owner: "o",
        repo: "r",
        number: 3,
        by: "#2",
      }),
    );
    expect(refusal(await edge(fern, 1, 2, "after", []))).toEqual([
      "refused",
      "o/r#2 cannot wait for o/r#1: o/r#1 waits for o/r#3, which waits for o/r#2, so that would close a loop",
    ]);
  });

  test("a pull request block removed with pr.unblock takes its edge off the train too", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    shows(g, 2, DRAFT);
    comments(g, 2, 1);
    doneOf(await g.press(g.home).call("pr.unblock", { ...B, by: "#1" }));
    expect((await trainOf(fern)).edges).toEqual([]);
  });
});

describe("pull requests cannot wait on each other through different tools", () => {
  const tools = ["pr.trainEdge", "pr.block", "pr.draft"] as const;
  const waitFor = async (
    g: Garden,
    tool: (typeof tools)[number],
    pull: number,
    dependency: number,
  ): Promise<Answer> => {
    const person = g.press(g.home);
    if (tool === "pr.trainEdge") return after(g, person, dependency, pull);
    if (tool === "pr.draft") shows(g, pull, DRAFT);
    shows(g, pull, DRAFT);
    stands(g, dependency, false);
    stands(g, dependency, false);
    comments(g, pull, 1);
    if (tool === "pr.draft")
      return person.call("pr.draft", {
        owner: "o",
        repo: "r",
        number: pull,
        blockedBy: "#" + dependency,
      });
    return person.call("pr.block", {
      owner: "o",
      repo: "r",
      number: pull,
      by: "#" + dependency,
    });
  };

  for (const first of tools) {
    for (const second of tools) {
      test(
        first +
          " makes B wait for A, then " +
          second +
          " refuses to make A wait for B",
        async () => {
          const { g, fern } = await twoOn();
          doneOf(await waitFor(g, first, B.number, A.number));
          expect(await blocksOf(g, fern, B)).toEqual(["#1"]);
          const before = await trainOf(fern);
          const reverse = await waitFor(g, second, A.number, B.number);
          const a = await blocksOf(g, fern, A);
          const b = await blocksOf(g, fern, B);
          expect([a, b, await trainOf(fern)]).toEqual([[], ["#1"], before]);
          const reason =
            reverse.kind === "done" && second === "pr.draft"
              ? reverse.done.notBlocked
              : why(reverse);
          expect(reason).toMatch(/loop|cycle/i);
        },
      );
    }
  }
});

describe("concurrent changes to the same dependency", () => {
  for (const first of ["pr.trainEdge", "pr.block"] as const) {
    test(
      first +
        " races the opposite wait through the other tool and only one takes effect",
      async () => {
        const { g, fern } = await twoOn();
        const person = g.press(g.home);
        for (const number of [1, 2]) {
          shows(g, number, DRAFT);
          stands(g, number, false);
          comments(g, number, 1);
        }
        stands(g, 2, false);
        const train = () => edge(person, 1, 2, "after", []);
        const block = () => person.call("pr.block", { ...A, by: "#2" });
        const writes =
          first === "pr.trainEdge" ? [train, block] : [block, train];
        const answers = await Promise.all(writes.map((write) => write()));
        const a = await blocksOf(g, fern, A);
        const b = await blocksOf(g, fern, B);
        expect(answers.map((one) => one.kind).sort()).toEqual([
          "done",
          "refused",
        ]);
        expect(a.length + b.length).toBe(1);
        expect((await trainOf(fern)).edges.length).toBe(b.length);
      },
    );
  }
});

describe("one wait between two pull requests can have several reasons", () => {
  const blockB = async (g: Garden, tend: Tend): Promise<Answer> => {
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    stands(g, 1, false);
    comments(g, 2, 1);
    return tend.call("pr.block", { ...B, by: "#1" });
  };

  test("the person blocks B on A, Fern draws the same wait on the train, then takes only the train's reason off: B still waits on A", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await after(g, fern, 1, 2));
    doneOf(await unedge(g, fern, 1, 2));
    expect([await blocksOf(g, fern, B), (await trainOf(fern)).edges]).toEqual([
      ["#1"],
      [],
    ]);
  });

  test("Fern taking its arrow off while the person's reason stands is answered with who still holds the wait", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await after(g, fern, 1, 2));
    expect(doneOf(await unedge(g, fern, 1, 2)).stillWaits).toBe(
      "o/r#2 still waits for #1: the person set it",
    );
  });

  test("Fern draws A→B first, the person then blocks B on A, and Fern taking the edge off leaves the person's wait", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await unedge(g, fern, 1, 2));
    expect([await blocksOf(g, fern, B), (await trainOf(fern)).edges]).toEqual([
      ["#1"],
      [],
    ]);
  });

  const unblockB = (g: Garden, tend: Tend): Promise<Answer> => {
    shows(g, 2, DRAFT);
    comments(g, 2, 1);
    return tend.call("pr.unblock", { ...B, by: "#1" });
  };

  test("a person's direct reason survives the Tendy lifting its own earlier direct reason", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, fern));
    doneOf(await blockB(g, g.press(g.home)));
    await unblockB(g, fern);
    expect(await blocksOf(g, fern, B)).toEqual(["#1"]);
  });

  test("Fern lifting its own reason while the person's stands is answered with who still holds the wait", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, fern));
    doneOf(await blockB(g, g.press(g.home)));
    stands(g, 1, false);
    expect(doneOf(await unblockB(g, fern)).stillWaits).toBe(
      "o/r#2 still waits for #1: the person set it",
    );
  });

  test("Fern blocking B on A twice keeps one reason, so its one pr.unblock lifts the wait", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, fern));
    doneOf(await blockB(g, fern));
    doneOf(await unblockB(g, fern));
    expect(await blocksOf(g, fern, B)).toEqual([]);
  });

  test("Fern draws A→B, the person then blocks B on A, and once Fern takes the edge off the wait is the person's: Fern cannot lift it", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await unedge(g, fern, 1, 2));
    const lift = await unblockB(g, fern);
    expect([lift.kind, why(lift)]).toEqual([
      "refused",
      expect.stringContaining("only the person"),
    ]);
    expect(await blocksOf(g, fern, B)).toEqual(["#1"]);
  });

  test("the person blocks B on A and Fern draws the same wait: Fern's pr.unblock cannot lift the person's reason, and the edge stays", async () => {
    const { g, fern } = await twoOn();
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await after(g, fern, 1, 2));
    const lift = await unblockB(g, fern);
    expect([lift.kind, why(lift)]).toEqual([
      "refused",
      expect.stringContaining("only the person"),
    ]);
    expect([
      await blocksOf(g, fern, B),
      (await trainOf(fern)).edges.length,
    ]).toEqual([["#1"], 1]);
  });

  test("a wait only the train draws is lifted by taking its arrow off, not by pr.unblock, which says so", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    const lift = await unblockB(g, fern);
    expect([lift.kind, why(lift)]).toEqual([
      "refused",
      "o/r#2 waits for #1 only because sprout 1 drew it on the merge train: take the arrow off with pr.trainUnedge",
    ]);
    expect([
      await blocksOf(g, fern, B),
      (await trainOf(fern)).edges.length,
    ]).toEqual([["#1"], 1]);
  });

  const blockedAndDrawn = async (
    blockFirst: boolean,
  ): Promise<{ readonly g: Garden; readonly fern: Tend }> => {
    const { g, fern } = await twoOn();
    if (blockFirst) doneOf(await blockB(g, fern));
    doneOf(await after(g, fern, 1, 2));
    if (!blockFirst) doneOf(await blockB(g, fern));
    return { g, fern };
  };

  test("Fern's own pr.block and Fern's own arrow on the same wait are two reasons, in either order: taking the arrow off leaves the block, and lifting the block leaves the arrow", async () => {
    for (const blockFirst of [true, false]) {
      const unedging = await blockedAndDrawn(blockFirst);
      doneOf(await unedge(unedging.g, unedging.fern, 1, 2));
      const unblocking = await blockedAndDrawn(blockFirst);
      stands(unblocking.g, 1, false);
      doneOf(await unblockB(unblocking.g, unblocking.fern));
      expect([
        [
          await blocksOf(unedging.g, unedging.fern, B),
          (await trainOf(unedging.fern)).edges.length,
        ],
        [
          await blocksOf(unblocking.g, unblocking.fern, B),
          (await trainOf(unblocking.fern)).edges.length,
        ],
      ]).toEqual([
        [["#1"], 0],
        [["#1"], 1],
      ]);
    }
  });

  test("a wait the train alone drew goes with its edge", async () => {
    const { g, fern } = await twoOn();
    doneOf(await after(g, fern, 1, 2));
    doneOf(await unedge(g, fern, 1, 2));
    expect([await blocksOf(g, fern, B), (await trainOf(fern)).edges]).toEqual([
      [],
      [],
    ]);
  });

  test("A waits on B by block, C on B by the train and A by Draft is refused for C, as C → B → A → C would loop; nothing changes", async () => {
    const { g, fern } = await twoOn();
    doneOf(await add(g, fern, 3));
    doneOf(await blockB(g, g.press(g.home)));
    doneOf(await after(g, fern, 2, 3));
    const person = g.press(g.home);
    shows(g, 1, DRAFT);
    shows(g, 1, DRAFT);
    stands(g, 3, false);
    stands(g, 3, false);
    comments(g, 1, 1);
    const drafted = doneOf(
      await person.call("pr.draft", { ...A, blockedBy: "#3" }),
    );
    expect([
      drafted.notBlocked,
      await blocksOf(g, fern, A),
      await blocksOf(g, fern, B),
      (await trainOf(fern)).edges.length,
    ]).toEqual([
      "o/r#1 cannot wait for o/r#3: o/r#3 waits for o/r#2, which waits for o/r#1, so that would close a loop",
      [],
      ["#1"],
      1,
    ]);
  });

  test("taking A off the train while an edge from A is drawn leaves no edge to a pull request off the train and no wait without its reason", async () => {
    const { g, fern } = await twoOn();
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    comments(g, 2, 2);
    shows(g, 2, DRAFT);
    const answers = await Promise.all([
      fern.call("pr.trainOff", A),
      edge(fern, 1, 2, "after", []),
    ]);
    const train = await trainOf(fern);
    const members = train.members.map(
      (one) => (one as { readonly pull: string }).pull,
    );
    const ends = train.edges.flatMap((one) => [
      (one as { readonly from: string }).from,
      (one as { readonly to: string }).to,
    ]);
    const waits = await blocksOf(g, fern, B);
    expect([
      answers.map((one) => one.kind).includes("done"),
      ends.every((end) => members.includes(end)),
      waits.length === train.edges.length,
    ]).toEqual([true, true, true]);
  });
});

test("only one garden can acquire the same train member in a race", async () => {
  const g = planted("t0ken");
  const fern = g.wear("fixer");
  const moss = g.wear("fixer");
  doneOf(await fern.call("pr.take", A));
  const entry = g.roster.roster().entries.find((one) => one.id === idOf(fern))!;
  g.roster.put({
    ...entry,
    id: "t-sprout" as TendyId,
    name: "Sprout",
    parent: idOf(fern),
  });
  shows(g, 1);
  shows(g, 1);
  const answers = await Promise.all([
    fern.call("pr.trainAdd", A),
    moss.call("pr.trainAdd", A),
  ]);
  const total =
    (await trainOf(fern)).members.length + (await trainOf(moss)).members.length;
  expect([answers.map((a) => a.kind).sort(), total]).toEqual([
    ["done", "refused"],
    1,
  ]);
});

describe("train arrows stay acyclic independently of hard waits", () => {
  for (const first of ["after", "stacked"] as const) {
    test(
      first + " first, then the opposite arrow of the other kind",
      async () => {
        const { g, fern } = await twoOn();
        const stacked = async () => {
          shows(g, 1);
          shows(g, 2, { baseRefName: "robin/pr-1" });
          g.world.http.respond(
            "GET",
            `${REST}/commits/${head(2, 1)}/check-runs?per_page=100&page=1`,
            ok({ total_count: 0, check_runs: [] }),
          );
          return edge(fern, 1, 2, "stacked", []);
        };
        const reverse = () => after(g, fern, 2, 1);
        const [one, two] =
          first === "after"
            ? ([reverse, stacked] as const)
            : ([stacked, reverse] as const);
        doneOf(await one());
        const previous = await trainOf(fern);
        const added = await two();
        expect(why(added)).toMatch(/loop|cycle/i);
        expect([added.kind, (await trainOf(fern)).edges]).toEqual([
          "refused",
          previous.edges,
        ]);
      },
    );
  }
});

describe("an after arrow is read from the wait it stands for", () => {
  const peeking = {
    ...pr,
    tools: {
      ...pr.tools,
      peek: {
        says: "Reads a value pr keeps.",
        input: { key: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend: Tend, input: { readonly key: string }) => ({
          kind: "done",
          done: { value: await tend.store.get(input.key) },
        }),
      },
    },
  } as typeof pr;
  const kept = async (tend: Tend, key: string): Promise<Json> =>
    doneOf(await tend.call("pr.peek", { key })).value!;
  const peekingOn = async (): Promise<{
    readonly g: Garden;
    readonly fern: Tend;
  }> => {
    const calls = Object.keys(peeking.tools).map((name) => `pr.${name}`);
    const g = garden({
      toolkits: [github, peeking],
      roles: [
        defineRole({
          id: "fixer",
          tools: calls,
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
    const fern = g.wear("fixer");
    doneOf(await add(g, fern, 1));
    doneOf(await add(g, fern, 2));
    return { g, fern };
  };

  test("drawing A→B keeps no arrow on the train: B's wait keeps the train's reason with who drew it and its steps, and the train still shows the arrow", async () => {
    const { g, fern } = await peekingOn();
    shows(g, 1);
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    comments(g, 2, 1);
    const step = {
      call: "pr.view",
      input: { owner: "o", repo: "r", number: 2 },
    };
    doneOf(await edge(fern, 1, 2, "after", [step]));
    const train = (await kept(fern, "train:" + g.home)) as {
      readonly edges: Json;
    };
    const record = (await kept(fern, "pr:o/r#2")) as {
      readonly blocked: {
        readonly blocks: readonly { readonly reasons: Json }[];
      };
    };
    expect([
      train.edges,
      record.blocked.blocks.map((one) => one.reasons),
      (await trainOf(fern)).edges,
    ]).toEqual([
      [],
      [
        [
          {
            kind: "train",
            by: `tendy:${idOf(fern)}`,
            at: expect.any(Number),
            steps: [step],
          },
        ],
      ],
      [
        {
          from: "o/r#1",
          to: "o/r#2",
          kind: "after",
          steps: [step],
          drawnBy: nameOf(g, fern),
        },
      ],
    ] as never);
  });

  const reasonsOn = async (tend: Tend, n: number): Promise<Json> =>
    (
      (await kept(tend, `pr:o/r#${n}`)) as {
        readonly blocked: {
          readonly blocks: readonly {
            readonly reasons: readonly {
              readonly kind: Json;
              readonly by: Json;
            }[];
          }[];
        } | null;
      } | null
    )?.blocked?.blocks.map((one) =>
      one.reasons.map((reason) => [reason.kind, reason.by]),
    ) ?? [];

  test("the person's wait and Fern's arrow on it are two reasons on one wait, and taking the arrow off leaves the person's, with no arrow kept on the train at any point", async () => {
    const { g, fern } = await peekingOn();
    const person = g.press(g.home);
    shows(g, 2, DRAFT);
    stands(g, 1, false);
    stands(g, 1, false);
    comments(g, 2, 1);
    doneOf(await person.call("pr.block", { ...B, by: "#1" }));
    doneOf(await after(g, fern, 1, 2));
    const both = [
      await reasonsOn(fern, 2),
      ((await kept(fern, "train:" + g.home)) as { readonly edges: Json }).edges,
    ];
    doneOf(await unedge(g, fern, 1, 2));
    expect([
      both,
      await reasonsOn(fern, 2),
      ((await kept(fern, "train:" + g.home)) as { readonly edges: Json }).edges,
    ]).toEqual([
      [
        [
          [
            ["hand", "person"],
            ["train", `tendy:${idOf(fern)}`],
          ],
        ],
        [],
      ],
      [[["hand", "person"]]],
      [],
    ]);
  });
});
