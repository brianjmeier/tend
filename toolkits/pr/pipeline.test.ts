import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import type { Garden } from "tend/testing";

import {
  answer,
  detailOf,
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
} from "../github/fixtures";
import type { Names } from "./blocks";
import { PIPELINE, PIPELINE_EVERY_MS, pipelineOf } from "./pipeline";
import { standOf } from "./stand";
import { ONE, planted, REST } from "./fixtures";
import pr from "./index";
import { EMPTY, NOT_BLOCKED, setOf, type Block, type PrRecord } from "./record";
import { DEFAULT_RULINGS } from "./rulings";
import { NONE as ASKED_NONE } from "./asking";
import { READY, waitsOf } from "./waits";
import { WATCH_LOOK_MS } from "./watch";

const NAMES: Names = (hand) => (hand === "person" ? "the person" : hand);

const holding = async (): Promise<Garden> => {
  const g = planted("t0ken");
  await g.wear("fixer").call("pr.take", { owner: "o", repo: "r", number: 1 });
  return g;
};

const look = async (g: Garden, shown: Pull): Promise<Json> => {
  answer(g.world.http, detailOf(shown, { login: TEND }));
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
  await g.advance(60_000);
  return g.published(`pr.${PIPELINE}`);
};

const row = (
  version: number,
  word: string,
  tone: string,
  group: string,
): Json => ({
  id: "o/r#1",
  title: "PR 1",
  end: head(1, version).slice(0, 7),
  word,
  tone,
  group,
  tags: [],
  progress: null,
});

const line = (version: number): Json =>
  pipelineOf([row(version, READY.short, READY.tone, "Waits on you")], []);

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
  test("pr publishes the pipeline and ready lists, the train graph and what each holder is known by", () => {
    expect(pr.publishes.map((one) => [String(one.name), one.shape])).toEqual([
      [PIPELINE, "list"],
      ["landable", "list"],
      ["train", "graph"],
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
      pipelineOf([row(2, "needs approval", "plain", "Reviews")], []),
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
      adr: false,
      expectedTender: null,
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
      g.world.http
        .sent()
        .map(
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

describe("what the bar is", () => {
  const facts = handFacts({});
  const atBar = (read: typeof facts, record: typeof EMPTY): boolean =>
    waitsOf(
      read,
      record,
      DEFAULT_RULINGS,
      { bot: null, asked: ASKED_NONE, own: [] },
      0,
      null,
      NAMES,
    ).includes(READY);

  test("every gate GitHub judges holds for the person's own merge, no merge rule is unmet, no named gate stands and the person does not hold it", () => {
    expect(atBar(facts, EMPTY)).toBe(true);
  });

  test("an ADR waits on nothing but the person's consent, their own merge or their pick of Merge it so Tend merges it", () => {
    expect(
      waitsOf(
        handFacts({ labels: ["adr"] }),
        EMPTY,
        DEFAULT_RULINGS,
        { bot: null, asked: ASKED_NONE, own: [] },
        0,
        null,
        NAMES,
      ).map((one) => [one.who, one.short, one.then]),
    ).toEqual([
      [
        "person",
        "ADR: the person's",
        "The person merges it, or picks Merge it on its build-and-land ask and Tend merges it.",
      ],
    ]);
  });

  test("each alone keeps it below: CI not green, no approval at the head, a check, a preview, an action for the person, and not being open", () => {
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
    const held = blockedBy({
      kind: "action",
      doer: "person",
      what: "release the Draft press hold",
      startedBy: null,
    });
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
      atBar(facts, held),
      atBar(handFacts({ state: "merged" }), EMPTY),
    ]).toEqual([false, false, false, false, false, false]);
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
        { bot: null, asked: ASKED_NONE, own: [] },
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
      stood({ mergeable: "CONFLICTING" }),
      stood({ reviews: [] }),
      stood({ queuePosition: 1 }),
      stood({}),
      stood({ state: "merged" }),
    ]).toEqual([
      ["draft", "draft", false],
      ["checks", "CI red", false],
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

  test("an ADR waits on the person even when a reviewer or the bot comes first in what it waits on", () => {
    const facts = handFacts({
      labels: ["adr"],
      requestedReviewers: ["marco"],
      reviews: [],
    });
    const waits = waitsOf(
      facts,
      EMPTY,
      DEFAULT_RULINGS,
      { bot: null, asked: ASKED_NONE, own: [] },
      0,
      null,
      NAMES,
    );
    const stand = standOf("t-fern", 0, facts, DEFAULT_RULINGS, waits);
    expect([waits[0]?.short, stand?.yours]).toEqual(["marco requested", true]);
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
    expect(shown(g)).toEqual(ready([row(1, READY.short, READY.tone, name)]));
    expect([
      g.world.http.sent().length,
      g.world.processes.ran().length,
    ]).toEqual(before);
    expect(g.published("pr.pipeline")).toEqual(line(1));
    await look(g, pushed(2, false));
    expect(shown(g)).toEqual(ready([]));
    await look(g, pushed(2, true));
    expect(shown(g)).toEqual(ready([row(2, READY.short, READY.tone, name)]));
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
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), isDraft: true, id: "PR1" }, { login: TEND }),
    );
    g.world.http.respond(
      "POST",
      REST + "/issues/1/comments",
      ok({ id: 1, html_url: "https://github.com/o/r/pull/1#issuecomment-1" }),
    );
    const blocked = await g
      .press(g.home)
      .call("pr.block", { ...ONE, by: "approvals: 9" });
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
    expect(shown(g)).toEqual(ready([row(1, READY.short, READY.tone, name)]));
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
    const listed = ready([row(1, READY.short, READY.tone, name)]);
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
