import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import type { Garden } from "tend/testing";

import { decodeWith, listed } from "../../packages/protocol/src/index";

import {
  answer,
  detailOf,
  showsPull,
  drive,
  GRAPHQL,
  handFacts,
  head,
  HEAD,
  ok,
  person,
  pull,
  reviewed,
  status,
  startOf,
  TEND,
  type Pull,
  listsOpen,
  readsSent,
  isListing,
} from "../github/fixtures";
import type { Names } from "./blocks";
import { OPEN_PULLS_LOOK_MS } from "./open-pulls";
import {
  BETWEEN_TENDIES,
  NOBODY_HAS_IT,
  NOT_READ_YET,
  PEOPLE_CAN_LOOK,
  PIPELINE,
  PIPELINE_EVERY_MS,
  pipelineOf,
} from "./pipeline";
import { hasNow, standOf } from "./stand";
import { ONE, plantAccepted, planted, REST } from "./fixtures";
import pr from "./index";
import { EMPTY, NOT_BLOCKED, setOf, type Block, type PrRecord } from "./record";
import { DEFAULT_RULINGS } from "./rulings";
import { NONE as ASKED_NONE } from "./asking";
import { READY, waitsOf } from "./waits";
import { WATCH_LOOK_MS } from "./watch";

const NAMES: Names = (hand) => (hand === "person" ? "the person" : hand);

const holding = async (): Promise<Garden> => {
  const g = planted("t0ken");
  await plantAccepted(g, head(1, 1), "robin/pr-1");
  await g.wear("fixer").call("pr.take", { owner: "o", repo: "r", number: 1 });
  return g;
};

const look = async (g: Garden, shown: Pull): Promise<Json> => {
  await plantAccepted(g, String(shown.headRefOid), String(shown.headRefName));
  showsPull(g.world.http, () => detailOf(shown, { login: TEND }));
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
  await g.advance(60_000);
  return g.published(`pr.${PIPELINE}`);
};

const readByABoard = (rows: Json): string => {
  const read = decodeWith(listed, rows);
  return read.kind === "refused" ? read.why : "read";
};

const row = (
  version: number,
  word: string,
  tone: string,
  group: string,
  has: string,
): Json => ({
  id: "o/r#1",
  title: "PR 1",
  end: head(1, version).slice(0, 7),
  word,
  tone,
  group,
  tags: [{ word: has, tone: "plain" }],
  progress: null,
});

const line = (version: number): Json =>
  pipelineOf(
    [row(version, READY.short, READY.tone, "Waits on you", "you")],
    [],
  );

const NONE: Json = pipelineOf([], []);

const pushed = (version: number, approved: boolean): Pull => ({
  ...pull(1, version),
  reviews: startOf(
    approved
      ? [
          {
            id: "R9",
            author: { __typename: "User", login: "ana" },
            authorAssociation: "MEMBER",
            state: "APPROVED",
            body: "",
            commit: { oid: head(1, version) },
          },
        ]
      : [],
  ),
});

describe("the held pull requests stand in a pipeline, by code", () => {
  test("pr publishes the pipeline and ready lists and what each holder is known by", () => {
    expect(pr.publishes.map((one) => [String(one.name), one.shape])).toEqual([
      [PIPELINE, "list"],
      ["landable", "list"],
      ["knownBy", "known-by"],
    ]);
  });

  test("a pull request whose every gate and merge rule holds at its head waits on the person to merge it, by code: no letter, ask or start", async () => {
    const g = await holding();
    const first = await look(g, pull(1, 1));
    const again = await look(g, pull(1, 1));
    const { mails, asks, starts } = g.record();
    expect([first, again, mails, asks, starts]).toEqual([
      line(1),
      line(1),
      [],
      [],
      [],
    ]);
  });

  test("a new head with no approval moves it back to reviews, and once approved at that head it waits on the person again", async () => {
    const g = await holding();
    const seen = [
      await look(g, pull(1, 1)),
      await look(g, pushed(2, false)),
      await look(g, pushed(2, true)),
    ];
    expect(seen).toEqual([
      line(1),
      pipelineOf(
        [
          row(
            2,
            "needs approval",
            "plain",
            PEOPLE_CAN_LOOK,
            "people on GitHub",
          ),
        ],
        [],
      ),
      line(2),
    ]);
  });

  test("a pull request the person merges is taken off at once, before the next look", async () => {
    const g = await holding();
    const listed = await look(g, pull(1, 1));
    answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
    g.world.http.respond(
      "PUT",
      "https://api.github.com/repos/o/r/pulls/1/merge",
      ok({ merged: true, sha: head(1, 1) }),
    );
    const merged = await g.press(g.home).call("pr.merge", {
      owner: "o",
      repo: "r",
      number: 1,
      how: "squash",
      head: head(1, 1),
    });
    await g.advance(60_000);
    expect([listed, merged.kind, g.published(`pr.${PIPELINE}`)]).toEqual([
      line(1),
      "done",
      NONE,
    ]);
  });

  test("a slow watch yields to the next pull request and resumes without failing the listener", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    for (const number of [1, 2, 3])
      await fixer.call("pr.take", { owner: "o", repo: "r", number });
    for (const _ of [1, 2, 3]) g.world.http.respondNever("POST", GRAPHQL);
    for (const _ of [1, 2, 3]) {
      await g.advance(WATCH_LOOK_MS);
      const { waited } = await drive(g, g.acted(), 500, 100_000);
      expect(waited).toBeLessThan(60_000);
    }
    expect(
      readsSent(g.world).map(
        (one) =>
          JSON.parse(new TextDecoder().decode(one.body)).variables.number,
      ),
    ).toEqual([1, 2, 3]);
    expect(
      (await g.acted())
        .filter((one) => one.listener === "watch")
        .map((one) => one.outcome.kind),
    ).toEqual(["settled", "settled", "settled"]);
  });

  test.each(["MERGED", "CLOSED"])(
    "the regular watch stops reading a %s pull request",
    async (state) => {
      const g = await holding();
      await look(g, { ...pull(1, 1), state });
      const count = g.world.http.sent().length;
      expect(count).toBeGreaterThan(0);
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      expect(g.world.http.sent()).toHaveLength(count);
    },
  );

  test("a merged pull request is taken off", async () => {
    const g = await holding();
    expect([
      await look(g, pull(1, 1)),
      await look(g, { ...pull(1, 1), state: "MERGED" }),
    ]).toEqual([line(1), NONE]);
  });

  test("a pull request whose holder ended is taken off, though nothing read it since", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", { owner: "o", repo: "r", number: 1 });
    const listed = await look(g, pull(1, 1));
    if (fixer.caller.who.kind !== "tendy")
      throw new Error("the Fixer is not a Tendy");
    await g.leave(fixer.caller.who.tendy, { kind: "tendy", tendy: g.home });
    await g.advance(60_000);
    expect([listed, g.published(`pr.${PIPELINE}`)]).toEqual([line(1), NONE]);
  });

  test("a pull request no Tendy holds is never listed", async () => {
    const g = planted("t0ken");
    await g.wear("fixer").leaveResult("fixed", "abc1234: the lid stays on.");
    expect(await look(g, pull(1, 1))).toEqual(NONE);
  });
});

type Listed = {
  readonly id: string;
  readonly title: string;
  readonly word: string;
  readonly group: string;
  readonly tags: readonly { readonly word: string }[];
};

describe("every open pull request Tend opened is on the list, whoever has it", () => {
  const node = (number: number, title: string, isDraft: boolean): Json => ({
    number,
    title,
    author: { login: TEND },
    isDraft,
    baseRefName: "main",
    mergeable: "MERGEABLE",
    headRefOid: head(number, 1),
    updatedAt: "2026-01-04T00:00:00Z",
  });
  const listed = (g: Garden): readonly (readonly Json[])[] =>
    (
      g.published(`pr.${PIPELINE}`) as { readonly items: readonly Listed[] }
    ).items.map(({ id, title, word, group, tags }) => [
      id,
      title,
      word,
      group,
      tags.map((tag) => tag.word),
    ]);
  const inRepository = (): Garden => {
    const g = planted("t0ken");
    g.choose("repository", "https://github.com/o/r.git");
    return g;
  };
  const looked = async (g: Garden): Promise<void> => {
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    await g.advance(PIPELINE_EVERY_MS);
  };

  test("a board reads every row, whether a Tendy has looked at its pull request, only tends it, or nobody has it", async () => {
    const g = inRepository();
    await g.wear("fixer").call("pr.take", ONE);
    listsOpen(g.world.http, [
      node(1, "Close the lid", true),
      node(2, "Open the drawer", false),
    ]);
    await looked(g);
    const unlooked = g.published(`pr.${PIPELINE}`);
    const held = await look(await holding(), pull(1, 1));
    expect(
      [unlooked, held].map((rows) => [
        (rows as { readonly items: readonly Json[] }).items.length > 0,
        readByABoard(rows),
      ]),
    ).toEqual([
      [true, "read"],
      [true, "read"],
    ]);
  });

  test("one card lists manual changes together, and the next look does not repeat it", async () => {
    const g = inRepository();
    const who = g.wear("fixer");
    await who.call("pr.take", ONE);
    listsOpen(g.world.http, [
      node(1, "Close the lid", true),
      node(2, "Open the drawer", false),
    ]);
    await looked(g);
    await looked(g);
    const cards = g
      .record()
      .asks.filter((one) => one.context.includes("Close the lid"));
    expect(cards).toHaveLength(1);
    expect(cards[0]?.context).toContain("Open the drawer");
    await g.answer(cards[0]!.id, "Tend");
    expect(g.record().mails.some((one) => one.body.includes("pr.agree"))).toBe(
      true,
    );
  });

  test("a draft nobody tends is listed by its title among those between Tendies, and one that is ready among those people can look at", async () => {
    const g = inRepository();
    g.wear("fixer");
    listsOpen(g.world.http, [
      node(7, "Keep the lid on", true),
      node(8, "Oil the hinge", false),
      {
        ...(node(9, "Fix the latch", false) as object),
        author: { login: "kim" },
      },
    ]);
    await looked(g);
    expect(listed(g)).toEqual([
      ["o/r#7", "Keep the lid on", NOBODY_HAS_IT, BETWEEN_TENDIES, []],
      ["o/r#8", "Oil the hinge", NOBODY_HAS_IT, PEOPLE_CAN_LOOK, []],
    ]);
  });

  test("one a Tendy tends is listed once, and says it is not read yet until its first look", async () => {
    const g = inRepository();
    await g.wear("fixer").call("pr.take", ONE);
    listsOpen(g.world.http, [node(1, "Keep the lid on", true)]);
    await looked(g);
    expect(listed(g)).toEqual([
      [
        "o/r#1",
        "Keep the lid on",
        NOT_READ_YET,
        BETWEEN_TENDIES,
        ["its Tendy"],
      ],
    ]);
  });

  test("those past the hundred it shows are said, not dropped", async () => {
    const g = inRepository();
    g.wear("fixer");
    listsOpen(
      g.world.http,
      Array.from({ length: 112 }, (_, at) => node(at + 1, "Oil it", true)),
    );
    await looked(g);
    expect(listed(g).at(-1)).toEqual([
      "o/r",
      "12 more open pull requests",
      "read on GitHub",
      PEOPLE_CAN_LOOK,
      [],
    ]);
  });

  test("a repository with more open pull requests than a look lists is searched for the ones Tend opened, however long ago they were touched", async () => {
    const g = inRepository();
    g.wear("fixer");
    let pages = 0;
    g.world.http.respondAlways((request) =>
      isListing(request)
        ? ok({
            data: {
              viewer: { login: TEND },
              repository: {
                defaultBranchRef: { name: "main" },
                pullRequests: {
                  pageInfo: {
                    hasNextPage: true,
                    endCursor: `after ${(pages += 1)}`,
                  },
                  nodes: [],
                },
              },
            },
          })
        : null,
    );
    answer(
      g.world.http,
      ok({
        data: {
          search: {
            issueCount: 1,
            nodes: [
              {
                number: 7,
                title: "Keep the lid on",
                url: "https://github.com/o/r/pull/7",
                author: { login: TEND },
                isDraft: true,
                headRefName: "work-7",
                baseRefName: "main",
                headRefOid: head(7, 1),
                updatedAt: "2025-01-04T00:00:00Z",
                labels: { nodes: [] },
              },
            ],
          },
        },
      }),
    );
    await looked(g);
    expect(listed(g)).toEqual([
      ["o/r#7", "Keep the lid on", NOBODY_HAS_IT, BETWEEN_TENDIES, []],
    ]);
  });

  test("the list goes with the Tendy that read it", async () => {
    const g = inRepository();
    const reader = g.wear("fixer");
    listsOpen(g.world.http, [node(7, "Keep the lid on", true)]);
    await looked(g);
    const before = listed(g).length;
    if (reader.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    await g.leave(reader.caller.who.tendy, { kind: "person" });
    await g.advance(PIPELINE_EVERY_MS);
    expect([before, listed(g)]).toEqual([1, []]);
  });
});

describe("what the bar is", () => {
  const facts = handFacts({});
  const atBar = (read: typeof facts, record: typeof EMPTY): boolean =>
    waitsOf(
      read,
      record,
      DEFAULT_RULINGS,
      { bot: null, asked: ASKED_NONE, own: [], draftBy: "none" },
      0,
      null,
      NAMES,
    ).includes(READY);

  test("every gate GitHub judges holds for the person's own merge, no merge rule is unmet, no named gate stands and the person does not hold it", () => {
    expect(atBar(facts, EMPTY)).toBe(true);
  });

  test("each alone keeps it below: CI not green, no approval at the head, a check, approvals still to come, and not being open", () => {
    const blockedBy = (block: Block): PrRecord => ({
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [setOf(block, [{ kind: "hand", by: "person", at: 1 }])],
        unmet: [block],
      },
    });
    const gated = blockedBy({ kind: "check", check: "deploy" });
    const ruled = blockedBy({ kind: "approvals", count: 9 });
    expect([
      atBar(handFacts({ ci: "running" }), EMPTY),
      atBar(
        handFacts({
          reviews: [reviewed("R1", person("ana"), "APPROVED", "b".repeat(40))],
        }),
        EMPTY,
      ),
      atBar(facts, gated),
      atBar(facts, ruled),
      atBar(handFacts({ state: "merged" }), EMPTY),
    ]).toEqual([false, false, false, false, false]);
    expect(HEAD).toBe(facts.head);
  });
});

describe("where a pull request stands", () => {
  const stood = (changes: Parameters<typeof handFacts>[0]) => {
    const facts = handFacts(changes);
    const stand = standOf(
      "t-fern",
      0,
      facts,
      DEFAULT_RULINGS,
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        { bot: null, asked: ASKED_NONE, own: [], draftBy: "none" },
        0,
        null,
        NAMES,
      ),
    );
    return stand === null ? null : [stand.stage, stand.short, stand.yours];
  };

  test("each stage by what it waits on: a draft, red CI or a conflict, a missing approval, the queue, and at the bar", () => {
    expect([
      stood({ draft: true }),
      stood({ ci: "red" }),
      stood({ ci: "red", approvalChecks: ["approvals"] }),
      stood({ mergeable: "CONFLICTING" }),
      stood({ reviews: [] }),
      stood({ queuePosition: 1 }),
      stood({}),
      stood({ state: "merged" }),
    ]).toEqual([
      ["draft", "draft", false],
      ["checks", "CI red", false],
      ["checks", "an approvals check is red", false],
      ["checks", "conflicts with main", false],
      ["reviews", "needs approval", false],
      ["queue", "1st in queue", false],
      ["queue", "ready to merge", true],
      null,
    ]);
  });

  test("its words are the first thing it waits on, and it is the person's when that wait is", () => {
    const facts = handFacts({ ci: "red" });
    const stand = standOf("t-fern", 0, facts, DEFAULT_RULINGS, [
      {
        who: "person",
        tone: "waits",
        short: "the person's hold",
        line: "The person holds it.",
        then: null,
      },
    ]);
    expect([stand?.stage, stand?.short, stand?.tone, stand?.yours]).toEqual([
      "checks",
      "the person's hold",
      "waits",
      true,
    ]);
  });

  test("a change that needs the person is theirs even while a reviewer is asked, too", () => {
    const facts = handFacts({
      requestedReviewers: ["marco"],
      reviews: [],
    });
    const waits = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      {
        bot: null,
        asked: ASKED_NONE,
        own: [{ who: "person", line: "your yes: an ADR", holds: "merge" }],
        draftBy: "none",
      },
      0,
      null,
      NAMES,
    );
    const stand = standOf("t-fern", 0, facts, DEFAULT_RULINGS, waits);
    expect(hasNow(stand!)).toBe("you");
    expect([waits[0]?.short, stand?.yours]).toEqual(["your yes: an ADR", true]);
  });
});

describe("who has a pull request now", () => {
  test("proof its Tendy owes is its Tendy's, never the person's", () => {
    const facts = handFacts({ draft: true });
    const stand = standOf(
      "t-fern",
      0,
      facts,
      DEFAULT_RULINGS,
      waitsOf(
        facts,
        EMPTY,
        DEFAULT_RULINGS,
        {
          bot: null,
          asked: ASKED_NONE,
          own: [
            { who: "tender", line: "owes its proof: a demo", holds: "draft" },
          ],
          draftBy: "none",
        },
        0,
        null,
        NAMES,
      ),
    )!;
    expect([hasNow(stand), stand.short, stand.yours]).toEqual([
      "its Tendy",
      "owes its proof: a demo",
      false,
    ]);
  });
});

describe("the saved ready-to-land column", () => {
  const source = "pr.landable";
  const name = "Ready at last check";
  const shown = (g: Garden) => {
    const read = g.reading(g.home, source, {});
    if (read?.kind !== "read") throw Error(JSON.stringify(read));
    return read.value;
  };
  const column = async (g: Garden) => {
    const proposal = await g.tendOf(g.home).propose({
      kind: "add",
      region: {
        id: "landable",
        title: "Pull requests ready to land",
        component: "bound-columns",
        source: { name: source, params: {} },
      },
    });
    if (proposal.kind !== "done") throw new Error(JSON.stringify(proposal));
    expect(g.lock(g.home).kind).toBe("done");
    await g.advance(0);
  };
  const ready = (items: Json[]) => ({
    from: "Pull requests",
    groups: [{ name, waits: true }],
    items,
  });

  test("the existing watch supplies a ready head on a board that asks for it, without polling again or offering actions", async () => {
    const g = await holding();
    expect(await look(g, pull(1, 1))).toEqual(line(1));
    expect(g.reading(g.home, source, {})).toBeNull();
    const before = [g.world.http.sent().length, g.world.processes.ran().length];
    await column(g);
    await g.advance(60_000);
    expect(shown(g)).toEqual(
      ready([row(1, READY.short, READY.tone, name, "you")]),
    );
    expect([
      g.world.http.sent().length,
      g.world.processes.ran().length,
    ]).toEqual(before);
    expect(g.published("pr.pipeline")).toEqual(line(1));
    await look(g, pushed(2, false));
    expect(shown(g)).toEqual(ready([]));
    await look(g, pushed(2, true));
    expect(shown(g)).toEqual(
      ready([row(2, READY.short, READY.tone, name, "you")]),
    );
    await look(g, { ...pull(1, 2), state: "MERGED" });
    expect(shown(g)).toEqual(ready([]));
  });

  test("a draft, checks, a conflict, open reviews, an ADR, a stack or a queue position never count as ready", async () => {
    const g = await holding();
    await column(g);
    expect(shown(g)).toEqual(ready([]));
    const blocked: Pull[] = [
      { isDraft: true },
      {
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
        },
      },
      { mergeable: "CONFLICTING" },
      { mergeable: "UNKNOWN" },
      { reviews: startOf([]) },
      { labels: { nodes: [{ name: "adr" }] } },
      { baseRefName: "stack" },
      { mergeQueueEntry: { position: 2 } },
    ];
    for (const changes of blocked) {
      await look(g, { ...pull(1, 1), ...changes });
      expect(shown(g)).toEqual(ready([]));
    }
  });

  test("a new local block takes precedence over a ready snapshot before the next watch", async () => {
    const g = await holding();
    await column(g);
    await look(g, pull(1, 1));
    showsPull(g.world.http, () =>
      detailOf({ ...pull(1, 1), isDraft: true, id: "PR1" }, { login: TEND }),
    );
    g.world.http.respond(
      "POST",
      REST + "/issues/1/comments",
      ok({ id: 1, html_url: "https://github.com/o/r/pull/1#issuecomment-1" }),
    );
    const blocked = await g
      .press(g.home)
      .call("pr.waitFor", { ...ONE, on: "approvals: 9" });
    if (blocked.kind !== "done") throw Error(JSON.stringify(blocked));
    await g.advance(60_000);
    expect(g.published("pr.pipeline")).toEqual(line(1));
    expect(shown(g)).toEqual(ready([]));
  });

  test("both lists drop a departed holder and ignore its ready result when someone else takes over", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", ONE);
    if (fixer.caller.who.kind !== "tendy") throw new Error("missing Fixer");
    await column(g);
    await look(g, pull(1, 1));
    expect(shown(g)).toEqual(
      ready([row(1, READY.short, READY.tone, name, "you")]),
    );
    await g.leave(fixer.caller.who.tendy, { kind: "tendy", tendy: g.home });
    await g.advance(60_000);
    expect([g.published("pr.pipeline"), shown(g)]).toEqual([NONE, ready([])]);
    expect((await g.wear("reviewer").call("pr.take", ONE)).kind).toBe("done");
    await g.advance(60_000);
    expect([g.published("pr.pipeline"), shown(g)]).toEqual([NONE, ready([])]);
  });

  test("a ready row lasts through the scheduled watch and expires at the next board refresh if the watch missed it", async () => {
    const g = await holding();
    await column(g);
    answer(g.world.http, detailOf(pull(1, 1), { login: TEND }));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    const listed = ready([row(1, READY.short, READY.tone, name, "you")]);
    answer(g.world.http, status(502, [], ""));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(shown(g)).toEqual(listed);
    await g.advance(PIPELINE_EVERY_MS - 1);
    expect(shown(g)).toEqual(listed);
    await g.advance(1);
    expect(shown(g)).toEqual(ready([]));
    answer(g.world.http, status(502, [], ""));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(shown(g)).toEqual(ready([]));
  });
});
