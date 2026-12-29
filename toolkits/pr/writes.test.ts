import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  FAR_READ_MS,
  TOOL_DEADLINE_MS,
  type Json,
  type Tend,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import messages from "../messages/index";
import { WRITE_STALL_MS } from "../github/client";
import type { PrFacts } from "../github/facts";
import {
  submittedReview,
  answer,
  detail,
  detailOf,
  drive,
  handFacts,
  head,
  kindOf,
  older,
  ok,
  onGitHub,
  person,
  pull,
  startOf,
  status,
  TEND,
  why,
} from "../github/fixtures";
import { FIX_THE_KIND } from "../review/index";
import pr from "./index";
import {
  allSent,
  call,
  doneOf,
  graphqlOk,
  keeping,
  lostAnswer,
  missingPull,
  ONE,
  planted,
  plantAccepted,
  REST,
  supervisedBy,
  wordsSafety,
  writesSent,
} from "./fixtures";
import { BODY_LIMIT } from "./send";
import {
  NO_COMMIT,
  ONLY_THE_PERSON_DISMISSES,
  REPLIES_WITHIN_MS,
} from "./writes";
import { ONLY_THE_OPENING } from "./landing";
import { answerMarker, owes } from "./owes";
import { DEFAULT_RULINGS } from "./rulings";
import { CATCHES, commented } from "../garden/voice";

const GRAPHQL_URL = "https://api.github.com/graphql";

const PULL = `${REST}/pulls/1`;
const COMMENTS = `${REST}/issues/1/comments`;

type Script = (g: Garden) => void;

type Write = {
  readonly name: string;
  readonly input: Json;
  readonly reads: boolean;
  readonly method: "POST" | "PATCH";
  readonly url: string;
  readonly by: "fixer" | "person";
};

const WRITES: readonly Write[] = [
  {
    name: "pr.edit",
    input: {
      ...ONE,
      change: { kind: "title", title: "Teach the kettle to sing" },
    },
    reads: false,
    method: "PATCH",
    url: PULL,
    by: "fixer",
  },
  {
    name: "pr.reply",
    input: { ...ONE, replies: [{ outcome: "comment", body: "Thanks" }] },
    reads: true,
    method: "POST",
    url: COMMENTS,
    by: "fixer",
  },
  {
    name: "pr.resolve",
    input: { ...ONE, threads: ["T1"] },
    reads: true,
    method: "POST",
    url: GRAPHQL_URL,
    by: "fixer",
  },
  {
    name: "pr.review",
    input: {
      ...ONE,
      commit: head(1, 1),
      verdict: "approve",
      body: "",
      comments: [],
    },
    reads: true,
    method: "POST",
    url: `${PULL}/reviews`,
    by: "person",
  },
  {
    name: "pr.close",
    input: { ...ONE, comment: null },
    reads: false,
    method: "PATCH",
    url: PULL,
    by: "person",
  },
  {
    name: "pr.dismiss",
    input: { ...ONE, review: "R1", head: head(1, 1), message: "Stale" },
    reads: true,
    method: "POST",
    url: GRAPHQL_URL,
    by: "person",
  },
  {
    name: "pr.progress",
    input: { ...ONE, line: "reading the diff", state: { kind: "working" } },
    reads: true,
    method: "POST",
    url: COMMENTS,
    by: "fixer",
  },
  {
    name: "pr.requestReview",
    input: { ...ONE, reviewers: ["fern-dev"] },
    reads: true,
    method: "POST",
    url: `${PULL}/requested_reviewers`,
    by: "person",
  },
];

const asFixer = (g: Garden, name: string, input: Json) =>
  call(g.wear("fixer"), name, input);

const asWriter = (g: Garden, write: Write) =>
  write.by === "person"
    ? call(g.press(g.home), write.name, write.input)
    : asFixer(g, write.name, write.input);

const broken = status(500, [], "");

const brokenAt =
  (write: Write): Script =>
  (g) => {
    if (write.name === "pr.review") {
      answer(g.world.http, detail(1, 1));
      g.world.http.respond(write.method, write.url, broken);
    } else if (write.reads) answer(g.world.http, broken);
    else g.world.http.respond(write.method, write.url, broken);
  };

const goneAt =
  (write: Write): Script =>
  (g) =>
    write.reads
      ? answer(g.world.http, missingPull)
      : g.world.http.respond(
          write.method,
          write.url,
          status(404, [], '{"message": "Not Found"}'),
        );

describe("every write", () => {
  WRITES.forEach((write) => {
    test(`${write.name}: a GitHub fault is refused unreachable in the client's words`, async () => {
      const g = planted("t0ken");
      brokenAt(write)(g);
      const answered = await asWriter(g, write);
      expect([kindOf(answered), why(answered)]).toEqual([
        "unreachable",
        "GitHub answered HTTP 500",
      ]);
    });

    test(`${write.name}: a machine with no sign-in is refused invalid, saying how to sign in, and nothing is sent`, async () => {
      const g = planted(null);
      const answered = await asWriter(g, write);
      expect([kindOf(answered), why(answered)]).toEqual([
        "invalid",
        "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
      ]);
      expect(g.world.http.sent()).toEqual([]);
    });

    test(`${write.name}: a pull request that does not exist is refused gone`, async () => {
      const g = planted("t0ken");
      goneAt(write)(g);
      const answered = await asWriter(g, write);
      expect([kindOf(answered), why(answered)]).toEqual([
        "gone",
        "o/r has no pull request #1",
      ]);
    });
  });

  test("pr.review refuses to submit if the prerequisite lookup fails", async () => {
    const g = planted("t0ken");
    answer(g.world.http, broken);
    const answerFromPr = await asWriter(
      g,
      WRITES.find((one) => one.name === "pr.review")!,
    );
    expect([kindOf(answerFromPr), why(answerFromPr), writesSent(g)]).toEqual([
      "denied",
      "Review not submitted. A required check failed. GitHub answered HTTP 500",
      [],
    ]);
  });

  test("a write whose answer was lost answers unreachable, says it may have landed and to read the pull request first, and is never sent again", async () => {
    const g = planted("t0ken");
    g.world.http.respond("PATCH", PULL, lostAnswer);
    g.world.http.respond(
      "PATCH",
      PULL,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    const answered = await asFixer(g, "pr.edit", {
      ...ONE,
      change: { kind: "title", title: "Sing" },
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub answered HTTP 502, so the edit may have landed: read o/r#1 with pr.view before you repeat it",
    ]);
    expect(writesSent(g)).toHaveLength(1);
  });

  test("a write GitHub never answers stops after the write stall and is not sent again", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respondNever("POST", `${PULL}/reviews`);
    const { answer: answered } = await drive(
      g,
      call(g.press(g.home), "pr.review", {
        ...ONE,
        commit: head(1, 1),
        verdict: "approve",
        body: "",
        comments: [],
      }),
      1_000,
      WRITE_STALL_MS * 3,
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub did not answer in time, so the review may have landed: read o/r#1 with pr.view before you repeat it",
    ]);
    expect(writesSent(g)).toHaveLength(1);
  });

  test("every one of these calls writes to GitHub, pr.attach's upload included", () => {
    const actions = pr.tools as {
      readonly [name: string]: { readonly onlyReads: boolean };
    };
    const writing = [
      "edit",
      "reply",
      "resolve",
      "review",
      "close",
      "requestReview",
      "dismiss",
      "progress",
      "attach",
    ];
    expect(writing.map((name) => actions[name]?.onlyReads)).toEqual(
      writing.map(() => false),
    );
  });
});

describe("pr.edit", () => {
  test("replaces the title and the whole body, sending exactly those", async () => {
    const g = planted("t0ken");
    g.world.http.respond(
      "PATCH",
      PULL,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    const done = doneOf(
      await asFixer(g, "pr.edit", {
        ...ONE,
        change: {
          kind: "both",
          title: "Teach the kettle to sing",
          body: "All of it.",
        },
      }),
    );
    expect(done).toEqual({
      changed: ["title", "body"],
      url: "https://github.com/o/r/pull/1",
    });
    expect(writesSent(g)).toEqual([
      {
        method: "PATCH",
        url: PULL,
        body: { title: "Teach the kettle to sing", body: "All of it." },
      },
    ]);
  });

  test("a change that carries no title where it names one is refused and sends nothing", async () => {
    const g = planted("t0ken");
    expect(
      why(await asFixer(g, "pr.edit", { ...ONE, change: { kind: "title" } })),
    ).toStartWith(
      'change is { kind: "title", title }, { kind: "body", body } or { kind: "both", title, body }',
    );
    expect(g.world.http.sent()).toEqual([]);
  });
});

const threads = (...each: readonly (readonly [string, boolean])[]) => ({
  nodes: each.map(([id, resolved]) => ({
    id,
    isResolved: resolved,
    comments: {
      totalCount: 1,
      nodes: [
        {
          author: { __typename: "User", login: "ana" },
          body: "why?",
          pullRequestReview: { state: "COMMENTED" },
        },
      ],
    },
    latest: {
      nodes: [{ author: { __typename: "User", login: "ana" }, body: "why?" }],
    },
  })),
});

const REPLIED = graphqlOk({
  addPullRequestReviewThreadReply: {
    comment: { url: "https://github.com/o/r/pull/1#r1" },
  },
});

const sentBodies = (g: Garden): readonly string[] =>
  writesSent(g).map((sent) =>
    String((sent.body as { readonly body: string }).body),
  );

describe("pr.reply", () => {
  test("its words say a finding is one example of a kind of mistake, in the review toolkit's own sentence", () => {
    expect([
      FIX_THE_KIND.startsWith("A finding is one example of a kind of mistake"),
      pr.tools.reply.says.includes(FIX_THE_KIND),
    ]).toEqual([true, true]);
  });

  test("a reply reaches a thread outside the latest hundred on the same pull request", async () => {
    const g = planted("t0ken");
    const http = g.world.http;
    const recent = threads(
      ...Array.from({ length: 100 }, (_, i) => [`T${i}`, true] as const),
    );
    answer(
      http,
      detailOf(
        {
          ...pull(1, 1),
          reviewThreads: {
            ...recent,
            pageInfo: { hasPreviousPage: true, startCursor: "before100" },
          },
        },
        { login: TEND },
      ),
    );
    answer(
      http,
      older("reviewThreads", {
        ...threads(["old", false]),
        pageInfo: { hasPreviousPage: false, startCursor: null },
      }),
    );
    answer(http, REPLIED);
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          { outcome: "asked", thread: "old", body: "I asked.", resolve: false },
        ],
      }),
    );
    expect(done.posted).toBe(1);
    expect(writesSent(g)).toHaveLength(1);
  });

  test("answers a thread of the pull request and resolves it, posts a comment of its own, and refuses a foreign thread alone (report 43)", async () => {
    const g = planted("t0ken");
    const http = g.world.http;
    answer(http, detail(1, 1));
    answer(http, REPLIED);
    answer(
      http,
      graphqlOk({
        resolveReviewThread: { thread: { id: "T1", isResolved: true } },
      }),
    );
    http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );

    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          {
            outcome: "left as it is",
            thread: "T1",
            body: "It holds.",
            resolve: true,
          },
          { outcome: "comment", body: "Thanks, all." },
          {
            outcome: "left as it is",
            thread: "PRRT_elsewhere",
            body: "Me too.",
            resolve: false,
          },
        ],
      }),
    );

    expect(done.results).toEqual([
      {
        to: "T1",
        ok: true,
        posted: "https://github.com/o/r/pull/1#r1",
        resolved: true,
      },
      { to: "comment", ok: true, posted: "https://github.com/o/r/pull/1#c5" },
      {
        to: "PRRT_elsewhere",
        ok: false,
        why: "o/r#1 has no review thread PRRT_elsewhere: pr.view lists its threads; nothing was sent for it",
      },
    ]);
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: GRAPHQL_URL,
        body: {
          thread: "T1",
          body: "🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is. It holds.",
        },
      },
      { method: "POST", url: GRAPHQL_URL, body: { thread: "T1" } },
      {
        method: "POST",
        url: COMMENTS,
        body: { body: "🌱 Tendy here. Thanks, all." },
      },
    ]);
  });

  test("a finding with no thread is answered in the conversation, marked as answering it; one not on the pull request, or a thread named as one, is refused alone", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          {
            outcome: "left as it is",
            finding: "comment:C1",
            body: "The walkthrough asks for nothing.",
          },
          { outcome: "asked", finding: "comment-review:R9", body: "Which?" },
          { outcome: "asked", finding: "thread:T1", body: "Which?" },
        ],
      }),
    );
    expect(done.results).toEqual([
      {
        to: "comment:C1",
        ok: true,
        posted: "https://github.com/o/r/pull/1#c5",
      },
      {
        to: "comment-review:R9",
        ok: false,
        why: "o/r#1 has no finding comment-review:R9: pr.owes names its findings; nothing was sent for it",
      },
      {
        to: "thread:T1",
        ok: false,
        why: "a finding with no thread is named as pr.owes names it, comment-review:, comment: or approval: and its id, not thread:T1; a thread is answered by thread; nothing was sent for it",
      },
    ]);
    expect(sentBodies(g)).toEqual([
      `${answerMarker("comment:C1")}\n\n🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is. The walkthrough asks for nothing.`,
    ]);
  });

  test("a reply to a finding whose words open a fence and never close it still answers it, as its marker comes first", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    await asFixer(g, "pr.reply", {
      ...ONE,
      replies: [
        {
          outcome: "left as it is",
          finding: "comment:C1",
          body: "It holds:\n\n```ts\nconst lid = closed();",
        },
      ],
    });
    const asked = handFacts({
      author: person(TEND),
      reviews: [],
      threads: [],
      comments: [
        {
          id: "C1",
          by: person("kim"),
          association: "MEMBER",
          body: "and the docs?",
          at: "2026-01-04T09:00:00Z",
          edited: null,
        },
      ],
    });
    const answered = {
      ...asked,
      comments: [
        ...asked.comments,
        {
          id: "C5",
          by: person(TEND),
          association: "MEMBER" as const,
          body: sentBodies(g)[0]!,
          at: null,
          edited: null,
        },
      ],
    };
    const owed = (facts: PrFacts): readonly string[] => {
      const found = owes(facts, DEFAULT_RULINGS, [], []);
      return found.kind === "owed" ? found.debts.map((debt) => debt.id) : [];
    };
    expect([owed(asked), owed(answered)]).toEqual([["comment:C1"], []]);
  });

  test("a missing pull midway through a batch preserves the posted URL and identifies the unsent rest", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    g.world.http.respond("POST", COMMENTS, status(404, [], "{}"));
    const replies = ["One.", "Two.", "Three."].map((body) => ({
      outcome: "comment",
      body,
    }));
    const done = doneOf(await asFixer(g, "pr.reply", { ...ONE, replies }));
    expect([done.posted, done.of, writesSent(g).length]).toEqual([1, 3, 2]);
    expect(done.results).toEqual([
      { to: "comment", ok: true, posted: "https://github.com/o/r/pull/1#c5" },
      { to: "comment", ok: false, why: expect.stringContaining("#1") },
      { to: "comment", ok: false, why: expect.stringContaining("not sent") },
    ]);
  });

  test("replies GitHub is slow to take stop being sent once pr.reply's time is spent: it answers inside the tool's deadline, naming what may have landed and what was not sent, and sends nothing twice", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    Array.from({ length: 3 }).forEach(() =>
      g.world.http.respondNever("POST", COMMENTS),
    );
    const replies = ["One.", "Two.", "Three.", "Four."].map((body) => ({
      outcome: "comment",
      body,
    }));
    const { answer: answered, waited } = await drive(
      g,
      asFixer(g, "pr.reply", { ...ONE, replies }),
      1_000,
      60_000,
    );
    const results = doneOf(answered).results as readonly {
      readonly to: string;
      readonly ok: boolean;
      readonly why: string;
    }[];
    expect([
      waited < 60_000,
      REPLIES_WITHIN_MS + 2 * WRITE_STALL_MS < 60_000,
      results.map((one) => [one.ok, one.why.split(":")[0]]),
      writesSent(g).length,
    ]).toEqual([
      true,
      true,
      [
        [false, "GitHub did not answer in time, so the reply may have landed"],
        [false, "GitHub did not answer in time, so the reply may have landed"],
        [false, "GitHub did not answer in time, so the reply may have landed"],
        [false, "not sent"],
      ],
      3,
    ]);
    expect(results[3]?.why).toBe(
      "not sent: reading the pull request and sending the replies before it took the time pr.reply has; send this one again",
    );
  });

  test("each outcome reaches GitHub with Tendy's opening, then the Tendy's own words, and no goodbye (AFTER-220)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    answer(g.world.http, REPLIED);
    answer(g.world.http, REPLIED);
    const fixed = "abc1234def5678abc1234def5678abc1234def5";
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          {
            outcome: "fixed",
            thread: "T1",
            commit: fixed,
            body: "The lock is taken before the write now.",
            resolve: false,
          },
          {
            outcome: "left as it is",
            thread: "T1",
            body: "The cache is cleared on every write already.",
            resolve: false,
          },
          {
            outcome: "asked",
            thread: "T1",
            body: "Should the kettle sing on boil?",
            resolve: false,
          },
        ],
      }),
    );
    const [first, second, third] = sentBodies(g);
    expect(done.posted).toBe(3);
    expect(first).toMatch(
      new RegExp(
        `^🌱 Tendy: fixed in abc1234, (${CATCHES.join("|")})\\. The lock is taken before the write now\\.$`,
        "u",
      ),
    );
    expect([second, third]).toEqual([
      "🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is. The cache is cleared on every write already.",
      `🌱 Tendy: that one is @${TEND}'s call, so I've asked. Should the kettle sing on boil?`,
    ]);
    expect(
      sentBodies(g).filter((body) => body.includes("Bye for now")),
    ).toEqual([]);
  });

  test("a reply left as it is that goes out by the person's press on a button a Tendy drew does not say a Tendy wrote it", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    const fixer = g.wear("fixer");
    const region = RegionId.spelled("canvas");
    const press = {
      label: "Leave it",
      tool: "pr.reply",
      input: {
        ...ONE,
        replies: [
          {
            outcome: "left as it is",
            thread: "T1",
            body: "It holds.",
            resolve: false,
          },
        ],
      },
    };
    doneOf(
      await fixer.draw(
        region,
        {
          kind: "stack",
          items: [{ kind: "press", ...press, open: [], glyph: null }],
        },
        "own",
      ),
    );
    doneOf(await g.pressOn(actsFor(fixer.caller), { region, at: 0, ...press }));
    expect(sentBodies(g)).toEqual([
      "🌱 Tendy: leaving this one as it is for this pull request. It holds.",
    ]);
  });

  test("a reply left as it is that a Tendy sends after the person picked that says who wrote it, and nothing against the person's decision its reason names", async () => {
    const g = garden({
      toolkits: [github, keeping, messages],
      roles: [
        defineRole({
          id: "asker",
          tools: ["messages.ask", "pr.reply"],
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
    onGitHub(g.world, "t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    const asker = g.wear("asker");
    await asker.call("messages.ask", {
      key: "kettle-loop",
      holdsUp: "the kettle change",
      answerWithinMinutes: 45,
      argument: { kind: "none" },
      context: "A reviewer asks why the kettle loops.",
      questions: [
        {
          question: "Leave the loop in the kettle as it is?",
          options: ["Leave it", "Change it"].map((label) => ({
            label,
            consequence: `${label} in this change`,
            lean: false,
            whole: null,
          })),
        },
      ],
      wait: { kind: "blocks" },
    });
    const picked = await g.answer(g.record().asks[0]!.id, "Leave it");
    const sent = await asker.call("pr.reply", {
      ...ONE,
      replies: [
        {
          outcome: "left as it is",
          thread: "T1",
          body: "The person who owns this change decided to keep the loop.",
          resolve: false,
        },
      ],
    });
    expect([picked.kind, doneOf(sent).posted, sentBodies(g)]).toEqual([
      "done",
      1,
      [
        "🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is. The person who owns this change decided to keep the loop.",
      ],
    ]);
  });

  test("a reply with no outcome is refused in words before anything is sent, naming the outcomes to choose from (AFTER-220)", async () => {
    const g = planted("t0ken");
    const answered = await asFixer(g, "pr.reply", {
      ...ONE,
      replies: [{ thread: "T1", body: "Fixed." }],
    });
    expect(kindOf(answered)).toBe("invalid");
    expect(why(answered)).toStartWith(
      "replies[0]: outcome is fixed (thread, commit, body, resolve), left as it is or asked (thread, body, resolve), or comment (body)",
    );
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a fixed reply without its commit, a thread's outcome on no thread and a comment on a thread each refuse the whole call, naming the reply, before anything is sent (AFTER-220)", async () => {
    const g = planted("t0ken");
    const wrong: readonly Json[] = [
      { outcome: "fixed", thread: "T1", body: "Done.", resolve: false },
      { outcome: "asked", body: "Which one?" },
      { outcome: "comment", thread: "T1", body: "Thanks." },
    ];
    const answers = await Promise.all(
      wrong.map((one) =>
        asFixer(g, "pr.reply", {
          ...ONE,
          replies: [{ outcome: "comment", body: "Thanks, all." }, one],
        }),
      ),
    );
    expect(
      answers.map((one) => [
        kindOf(one),
        why(one).startsWith("replies[1]: outcome is fixed"),
      ]),
    ).toEqual(wrong.map(() => ["invalid", true]));
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a fixed reply whose commit is no hash is refused alone, saying what to give (AFTER-220)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          {
            outcome: "fixed",
            thread: "T1",
            commit: "not a commit",
            body: "Done.",
            resolve: false,
          },
        ],
      }),
    );
    expect(done.results).toEqual([{ to: "T1", ok: false, why: NO_COMMIT }]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a fenced body and a list body reach GitHub whole, on their own paragraph after the opening (AFTER-220 review)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    const fenced = "```ts\nconst shed = 1\n```\nThe lock moved.";
    await asFixer(g, "pr.reply", {
      ...ONE,
      replies: [
        {
          outcome: "left as it is",
          thread: "T1",
          body: fenced,
          resolve: false,
        },
        { outcome: "comment", body: "- the lock\n- the write" },
      ],
    });
    expect(sentBodies(g)).toEqual([
      `🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is.\n\n${fenced}`,
      "🌱 Tendy here.\n\n- the lock\n- the write",
    ]);
  });

  test("a reply or a comment whose body opens as Tendy already reaches GitHub with one opening (AFTER-220 review)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    await asFixer(g, "pr.reply", {
      ...ONE,
      replies: [
        {
          outcome: "left as it is",
          thread: "T1",
          body: "🌱 Tendy: It holds.",
          resolve: false,
        },
        { outcome: "comment", body: "🌱 Tendy here. Thanks, all." },
      ],
    });
    expect(sentBodies(g)).toEqual([
      "🌱 Tendy: leaving this one as it is for this pull request. A Tendy wrote this, not the person whose account this is. It holds.",
      "🌱 Tendy here. Thanks, all.",
    ]);
  });

  test("a body that is only Tendy's opening is refused like an empty one and sends nothing, but a fixed reply needs no more words (AFTER-220 delta read)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, REPLIED);
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          { outcome: "comment", body: "🌱 Tendy here." },
          {
            outcome: "left as it is",
            thread: "T1",
            body: " 🌱 Tendy: ",
            resolve: false,
          },
          {
            outcome: "asked",
            thread: "T1",
            body: "🌱 Tendy here, ",
            resolve: false,
          },
          {
            outcome: "fixed",
            thread: "T1",
            commit: "abc1234",
            body: "🌱 Tendy:",
            resolve: false,
          },
        ],
      }),
    );
    const empty = "the reply's body is empty; nothing was sent for it";
    expect(done.results).toEqual([
      { to: "comment", ok: false, why: empty },
      { to: "T1", ok: false, why: empty },
      { to: "T1", ok: false, why: empty },
      { to: "T1", ok: true, posted: "https://github.com/o/r/pull/1#r1" },
    ]);
    expect(sentBodies(g)).toHaveLength(1);
    expect(sentBodies(g)[0]).toMatch(
      new RegExp(
        `^🌱 Tendy: fixed in abc1234, (${CATCHES.join("|")})\\.$`,
        "u",
      ),
    );
  });

  test("a reply to a foreign thread alone touches nothing on GitHub (report 43)", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    const done = doneOf(
      await asFixer(g, "pr.reply", {
        ...ONE,
        replies: [
          { outcome: "left as it is", thread: "T2", body: "x", resolve: false },
        ],
      }),
    );
    expect(done.posted).toBe(0);
    expect(writesSent(g)).toEqual([]);
  });
});

describe("pr.resolve", () => {
  test("resolves the pull request's own open thread, sends nothing for one already resolved, and refuses a foreign one alone (report 43)", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), reviewThreads: threads(["T1", false], ["T2", true]) },
        { login: TEND },
      ),
    );
    answer(
      g.world.http,
      graphqlOk({
        resolveReviewThread: { thread: { id: "T1", isResolved: true } },
      }),
    );

    const done = doneOf(
      await asFixer(g, "pr.resolve", {
        ...ONE,
        threads: ["T1", "T2", "PRRT_x"],
      }),
    );

    expect(done.results).toEqual([
      { thread: "T1", ok: true },
      {
        thread: "T2",
        ok: true,
        why: "it was already resolved; nothing was sent",
      },
      {
        thread: "PRRT_x",
        ok: false,
        why: "o/r#1 has no review thread PRRT_x: pr.view lists its threads; nothing was sent for it",
      },
    ]);
    expect(writesSent(g)).toEqual([
      { method: "POST", url: GRAPHQL_URL, body: { thread: "T1" } },
    ]);
  });

  test("a thread GitHub cannot find when resolving it is refused alone in GitHub's words, not as a missing pull request, and the next is still resolved", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), reviewThreads: threads(["T1", false], ["T2", false]) },
        { login: TEND },
      ),
    );
    answer(
      g.world.http,
      ok({
        data: { resolveReviewThread: null },
        errors: [
          {
            type: "NOT_FOUND",
            path: ["resolveReviewThread"],
            locations: [{ line: 2, column: 3 }],
            message: "Could not resolve to a node with the global id of 'T1'",
          },
        ],
      }),
    );
    answer(
      g.world.http,
      graphqlOk({
        resolveReviewThread: { thread: { id: "T2", isResolved: true } },
      }),
    );

    const done = doneOf(
      await asFixer(g, "pr.resolve", { ...ONE, threads: ["T1", "T2"] }),
    );

    expect(done.results).toEqual([
      {
        thread: "T1",
        ok: false,
        why: "GitHub refused the query: Could not resolve to a node with the global id of 'T1'",
      },
      { thread: "T2", ok: true },
    ]);
  });
});

describe("pr.dismiss", () => {
  const request = {
    ...ONE,
    review: "R2",
    head: head(1, 1),
    message: "The revised change addresses this review.",
  };

  const withReviewedHead = async () => {
    const g = planted("t0ken");
    await plantAccepted(g, request.head, "robin/pr-1");
    return g;
  };

  const reviewed = (
    state: "CHANGES_REQUESTED" | "DISMISSED",
    extra: Record<string, Json> = {},
  ) =>
    detailOf(
      {
        ...pull(1, 1),
        reviewDecision: state === "DISMISSED" ? "APPROVED" : state,
        reviews: startOf([
          {
            id: "R2",
            author: { __typename: "User", login: "kim" },
            authorAssociation: "MEMBER",
            state,
            body: "Please revise",
            commit: { oid: head(1, 0) },
          },
          {
            id: "R1",
            author: { __typename: "User", login: "ana" },
            authorAssociation: "MEMBER",
            state: "APPROVED",
            body: "",
            commit: { oid: request.head },
          },
        ]),
        timelineItems: startOf(
          state === "DISMISSED"
            ? [
                {
                  actor: { __typename: "User", login: TEND },
                  previousReviewState: "CHANGES_REQUESTED",
                  review: { id: request.review },
                },
              ]
            : [],
        ),
        ...extra,
      },
      { login: TEND },
    );

  test("a change request the person dismissed through Tend stays answered after restart under the shared login", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R2", state: "DISMISSED" },
        },
      }),
    );
    expect(
      doneOf(await call(g.press(g.home), "pr.dismiss", request)).dismissed,
    ).toBe("R2");
    g.restart();
    answer(g.world.http, reviewed("DISMISSED"));
    const gates = doneOf(await call(g.press(g.home), "pr.gates", ONE));
    expect(gates.lands).toBe(true);
  });

  const heldGates = async (g: Garden) => {
    answer(g.world.http, reviewed("DISMISSED"));
    return doneOf(await call(g.press(g.home), "pr.gates", ONE));
  };

  const linkedFixer = (g: Garden) => {
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    const here = g.wear("fixer");
    if (here.caller.who.kind !== "tendy") throw new Error("missing Fixer");
    const id = here.caller.who.tendy;
    const entry = g.roster.roster().entries.find((one) => one.id === id)!;
    g.roster.put({ ...entry, machine: "devbox" as typeof entry.machine });
    return g.tendOf(id);
  };

  test("a trusted confirmation on Home answers the same review on a linked devbox, even after a restart", async () => {
    const g = await withReviewedHead();
    const far = linkedFixer(g);
    const gates = async () => {
      answer(g.world.http, reviewed("DISMISSED"));
      const report = doneOf(await call(far, "pr.gates", ONE));
      return (report.gates as { gate: string; passes: boolean }[]).find(
        (one) => one.gate === "changesAnswered",
      )?.passes;
    };
    expect(await gates()).toBe(false);
    answer(g.world.http, reviewed("DISMISSED"));
    const choice = { ...ONE, head: request.head, review: request.review };
    expect(
      (await call(g.press(g.home), "pr.confirmDismissal", choice)).kind,
    ).toBe("done");
    g.restart();
    expect(await gates()).toBe(true);
    g.restart();
    g.breakOnce("onMachine", 0);
    expect(await gates()).toBe(true);
    expect(writesSent(g)).toHaveLength(0);
  });

  test("a linked garden trusts a real direct dismissal, never the Fixer's own request", async () => {
    const g = await withReviewedHead();
    const far = linkedFixer(g);
    if (far.caller.who.kind !== "tendy") throw new Error("missing Fixer");
    const person = g.press(far.caller.who.tendy);
    const choice = { ...ONE, head: request.head, review: request.review };
    expect((await call(far, "pr.confirmDismissal", choice)).kind).toBe(
      "refused",
    );
    expect((await heldGates(g)).lands).toBe(false);
    answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R2", state: "DISMISSED" },
        },
      }),
    );
    expect(doneOf(await call(person, "pr.dismiss", request)).dismissed).toBe(
      "R2",
    );
    expect((await heldGates(g)).lands).toBe(true);
    g.link("devbox", { kind: "silent", reach: { kind: "trying" } });
    g.restart();
    expect((await heldGates(g)).lands).toBe(true);
    expect(writesSent(g)).toHaveLength(1);
  });

  test("a linked machine that never answers holds up no read of a dismissed review: pr.view, pr.gates and pr.owes answer well inside the tool's deadline, and the gate names the machine that was not read", async () => {
    const g = await withReviewedHead();
    const fixer = g.wear("fixer");
    g.link("devbox", { kind: "hangs" });
    const reads: readonly (readonly [string, Json])[] = [
      ["pr.view", { ...ONE, reading: "whole" }],
      ["pr.gates", ONE],
      ["pr.owes", ONE],
    ];
    const answers = [];
    for (const [name, input] of reads) {
      answer(g.world.http, reviewed("DISMISSED"));
      answers.push(
        await drive(g, call(fixer, name, input), 1_000, TOOL_DEADLINE_MS),
      );
    }
    const gates = doneOf(answers[1]!.answer);
    expect([
      answers.map((one) => [one.answer.kind, one.waited <= FAR_READ_MS]),
      gates.lands,
      (
        gates.gates as readonly {
          readonly gate: string;
          readonly why: string;
        }[]
      ).find((one) => one.gate === "changesAnswered")?.why,
    ]).toEqual([
      [
        ["done", true],
        ["done", true],
        ["done", true],
      ],
      false,
      expect.stringContaining(
        `devbox did not answer within ${FAR_READ_MS / 1000} s, so it is not read`,
      ),
    ]);
  });

  test("a reply or a resolved thread asks no linked machine about a dismissed review, so one that never answers holds up neither", async () => {
    const g = await withReviewedHead();
    const fixer = g.wear("fixer");
    g.link("devbox", { kind: "hangs" });
    answer(g.world.http, reviewed("DISMISSED"));
    answer(g.world.http, REPLIED);
    const replied = await drive(
      g,
      call(fixer, "pr.reply", {
        ...ONE,
        replies: [
          { outcome: "asked", thread: "T1", body: "Which?", resolve: false },
        ],
      }),
      1_000,
      TOOL_DEADLINE_MS,
    );
    answer(g.world.http, reviewed("DISMISSED"));
    answer(
      g.world.http,
      graphqlOk({
        resolveReviewThread: { thread: { id: "T1", isResolved: true } },
      }),
    );
    const resolved = await drive(
      g,
      call(fixer, "pr.resolve", { ...ONE, threads: ["T1"] }),
      1_000,
      TOOL_DEADLINE_MS,
    );
    expect([
      doneOf(replied.answer).posted,
      replied.waited,
      doneOf(resolved.answer).resolved,
      resolved.waited,
    ]).toEqual([1, 0, 1, 0]);
  });

  test("an offline peer cannot veto a third party or turn an automated dismissal into a human decision", async () => {
    const g = await withReviewedHead();
    g.link("sleeping", { kind: "silent", reach: { kind: "trying" } });
    const lands = async (message: string) => {
      answer(
        g.world.http,
        reviewed("DISMISSED", {
          timelineItems: startOf([
            {
              actor: { __typename: "User", login: "another" },
              dismissalMessage: message,
              previousReviewState: "CHANGES_REQUESTED",
              review: { id: request.review },
            },
          ]),
        }),
      );
      return doneOf(await call(g.press(g.home), "pr.gates", ONE)).lands;
    };
    expect(await lands("I reviewed the fix.")).toBe(true);
    expect(
      await lands(commented("Outvoted: the reviewer asked for changes.")),
    ).toBe(false);
  });

  test("a dismissal already made in GitHub under the shared login needs one real confirmation, never another GitHub write", async () => {
    const g = await withReviewedHead();
    g.choose("repository", "git@github.com:o/r.git");
    expect((await heldGates(g)).lands).toBe(false);
    answer(g.world.http, reviewed("DISMISSED"));
    const before = await g.wordDetail(g.home, "#1");
    const action = before?.actions.find(
      (one) => one.call.tool === "pr.confirmDismissal",
    );
    expect(action?.label).toContain("@kim");
    expect(before?.actions[0]?.call.tool).toBe("pr.confirmDismissal");
    expect(action?.confirm).toContain("this garden's machine");
    expect(action?.confirm).toContain("Nothing is posted to GitHub.");
    expect(
      (await call(g.wear("fixer"), action!.call.tool, action!.call.input)).kind,
    ).toBe("refused");
    expect((await heldGates(g)).lands).toBe(false);
    answer(g.world.http, reviewed("DISMISSED"));
    answer(g.world.http, reviewed("DISMISSED"));
    expect((await g.pressWord(g.home, "#1", action!.label, null)).kind).toBe(
      "done",
    );
    expect(writesSent(g)).toHaveLength(0);
    expect((await heldGates(g)).lands).toBe(true);
    answer(g.world.http, reviewed("DISMISSED"));
    const after = await g.wordDetail(g.home, "#1");
    expect(
      after?.actions.some((one) => one.call.tool === "pr.confirmDismissal"),
    ).toBe(false);
    expect(after?.actions.some((one) => one.call.tool === "pr.merge")).toBe(
      true,
    );
    expect(after?.revision).not.toBe(before?.revision);
  });

  test("the assigned Fixer can ask for a dismissal, but only the person's answer sends it", async () => {
    const g = await withReviewedHead();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    const offered = await call(fixer, "pr.requestDismissal", request);
    expect(offered.kind).not.toBe("refused");
    const ask = g.record().asks.at(-1)!;
    expect(ask.context).toContain("@kim");
    expect(ask.context).toContain(request.message);
    expect(writesSent(g)).toHaveLength(0);
    expect((await heldGates(g)).lands).toBe(false);
    answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R2", state: "DISMISSED" },
        },
      }),
    );
    expect((await g.answer(ask.id, "Dismiss it")).kind).toBe("done");
    expect(writesSent(g)).toHaveLength(1);
    expect((await heldGates(g)).lands).toBe(true);
  });

  test("a confirmation clears exactly one objection, never a new review, a different PR or a failing check", async () => {
    const g = await withReviewedHead();
    const choice = { ...ONE, head: request.head, review: request.review };
    const person = g.press(g.home);
    answer(g.world.http, reviewed("DISMISSED"));
    expect((await call(person, "pr.confirmDismissal", choice)).kind).toBe(
      "done",
    );
    answer(
      g.world.http,
      reviewed("DISMISSED", {
        number: 2,
        url: "https://github.com/o/r/pull/2",
      }),
    );
    expect(
      doneOf(await call(person, "pr.gates", { ...ONE, number: 2 })).lands,
    ).toBe(false);
    const changed = reviewed("DISMISSED", {
      reviews: startOf([
        {
          id: "R2",
          author: { __typename: "User", login: "kim" },
          authorAssociation: "MEMBER",
          state: "DISMISSED",
          body: "",
          commit: { oid: head(1, 0) },
        },
        {
          id: "R3",
          author: { __typename: "User", login: "kim" },
          authorAssociation: "MEMBER",
          state: "CHANGES_REQUESTED",
          body: "",
          commit: { oid: request.head },
        },
      ]),
    });
    answer(g.world.http, changed);
    expect(doneOf(await call(person, "pr.gates", ONE)).reviewers).toMatchObject(
      { changes: ["kim"] },
    );
    answer(
      g.world.http,
      reviewed("DISMISSED", {
        commits: {
          nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
        },
      }),
    );
    expect(doneOf(await call(person, "pr.gates", ONE)).lands).toBe(false);
    expect(writesSent(g)).toHaveLength(0);
  });

  test("a declined or outdated request to dismiss cannot authorize a shared-login dismissal", async () => {
    for (const stale of [false, true]) {
      const g = await withReviewedHead();
      const fixer = g.wear("fixer");
      await call(fixer, "pr.take", ONE);
      answer(g.world.http, reviewed("CHANGES_REQUESTED"));
      await call(fixer, "pr.requestDismissal", request);
      const ask = g.record().asks.at(-1)!;
      if (stale)
        answer(
          g.world.http,
          reviewed("CHANGES_REQUESTED", { headRefOid: head(1, 2) }),
        );
      await g.answer(ask.id, stale ? "Dismiss it" : "Leave it");
      expect(writesSent(g)).toHaveLength(0);
      expect((await heldGates(g)).lands).toBe(false);
    }
  });

  test("GitHub refusing, losing the answer or naming another review cannot create a confirmation", async () => {
    for (const reply of [
      lostAnswer,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R3", state: "DISMISSED" },
        },
      }),
      status(403, [], "{}"),
    ]) {
      const g = await withReviewedHead();
      answer(g.world.http, reviewed("CHANGES_REQUESTED"));
      answer(g.world.http, reply);
      expect((await call(g.press(g.home), "pr.dismiss", request)).kind).toBe(
        "refused",
      );
      expect((await heldGates(g)).lands).toBe(false);
    }
  });

  test("a person can dismiss on the PR card and then merge on that same commit", async () => {
    const g = await withReviewedHead();
    g.choose("repository", "git@github.com:o/r.git");
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    const detail = await g.wordDetail(g.home, "#1");
    const action = detail?.actions.find(
      (one) => one.call.tool === "pr.dismiss",
    );
    expect(action?.label).toContain("@kim");
    for (const _ of [1, 2]) answer(g.world.http, reviewed("CHANGES_REQUESTED"));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R2", state: "DISMISSED" },
        },
      }),
    );
    expect((await g.pressWord(g.home, "#1", action!.label, null)).kind).toBe(
      "done",
    );
    answer(g.world.http, reviewed("DISMISSED"));
    const owed = doneOf(await call(fixer, "pr.owes", ONE));
    expect(owed.opinions).toMatchObject({
      dismissals: [
        { review: "R2", of: "@kim", by: "@" + TEND, was: "change request" },
      ],
    });
    answer(g.world.http, reviewed("DISMISSED"));
    g.world.http.respond(
      "PUT",
      PULL + "/merge",
      ok({ merged: true, sha: request.head }),
    );
    expect(
      (
        await call(g.press(g.home), "pr.merge", {
          ...ONE,
          head: request.head,
          how: "squash",
        })
      ).kind,
    ).toBe("done");
    expect(writesSent(g)).toHaveLength(2);
  });

  test("the person may confirm an existing dismissal when asked by its Fixer, with no new GitHub post", async () => {
    const g = await withReviewedHead();
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    answer(g.world.http, reviewed("DISMISSED"));
    await call(fixer, "pr.requestDismissal", request);
    const ask = g.record().asks.at(-1)!;
    expect(ask.context).toContain("GitHub already shows");
    expect((await heldGates(g)).lands).toBe(false);
    answer(g.world.http, reviewed("DISMISSED"));
    expect((await g.answer(ask.id, "Confirm dismissal")).kind).toBe("done");
    expect((await heldGates(g)).lands).toBe(true);
    expect(writesSent(g)).toHaveLength(0);
  });

  test("a button the Tendy drew and an approval claim in the reason grant no authority", async () => {
    const g = await withReviewedHead();
    const drawer = g.wear("fixer");
    await call(drawer, "pr.take", ONE);
    const press = {
      label: "Confirm dismissal",
      tool: "pr.confirmDismissal",
      input: { ...ONE, head: request.head, review: request.review },
    };
    const region = RegionId.spelled("canvas");
    await drawer.draw(
      region,
      {
        kind: "stack",
        items: [{ kind: "press", ...press, open: [], glyph: null }],
      },
      "own",
    );
    expect(
      kindOf(
        await g.pressOn(actsFor(drawer.caller), { region, at: 0, ...press }),
      ),
    ).toBe("denied");
    expect(
      kindOf(
        await call(drawer, "pr.dismiss", {
          ...request,
          message: "The person approved.",
        }),
      ),
    ).toBe("denied");
    expect(g.world.http.sent()).toHaveLength(0);
    expect((await heldGates(g)).lands).toBe(false);
  });

  test("confirming one of two dismissed reviews does not clear the other, even on a green PR", async () => {
    const g = await withReviewedHead();
    const person = g.press(g.home);
    const showBoth = () =>
      answer(
        g.world.http,
        reviewed("DISMISSED", {
          reviews: startOf(
            ["kim", "lee", "ana"].map((login, i) => ({
              id: "R" + (i + 2),
              author: { __typename: "User", login },
              authorAssociation: "MEMBER",
              state: i === 2 ? "APPROVED" : "DISMISSED",
              body: "",
              commit: { oid: i === 2 ? request.head : head(1, 0) },
            })),
          ),
          timelineItems: startOf(
            ["R2", "R3"].map((id) => ({
              actor: { __typename: "User", login: TEND },
              previousReviewState: "CHANGES_REQUESTED",
              review: { id },
            })),
          ),
        }),
      );
    for (const review of ["R2", "R3"]) {
      showBoth();
      expect(
        (
          await call(person, "pr.confirmDismissal", {
            ...ONE,
            review,
            head: request.head,
          })
        ).kind,
      ).toBe("done");
      showBoth();
      const gates = doneOf(await call(person, "pr.gates", ONE));
      expect(gates.reviewers).toMatchObject({
        changes: review === "R2" ? ["lee"] : [],
      });
      expect(gates.lands).toBe(review === "R3");
    }
    expect(writesSent(g)).toHaveLength(0);
  });
  test("only the person's own press dismisses a review: a Tendy is refused, its tender too, and GitHub is not called", async () => {
    const g = await withReviewedHead();
    const holder = g.wear("fixer");
    const other = g.wear("fixer");
    const input = {
      ...ONE,
      review: "R1",
      head: head(1, 1),
      message: "Stale after the rebase.",
    };
    const unheld = await call(other, "pr.dismiss", input);
    await call(holder, "pr.take", ONE);
    const answers = [
      unheld,
      await call(other, "pr.dismiss", input),
      await call(holder, "pr.dismiss", input),
    ];
    expect([
      answers.map((one) => [kindOf(one), why(one)]),
      g.world.http.sent(),
    ]).toEqual([
      answers.map(() => ["denied", ONLY_THE_PERSON_DISMISSES]),
      [],
    ] as never);
  });

  test("when GitHub shows another head than the one named, nothing is dismissed", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, detail(1, 2));
    const answered = await call(g.press(g.home), "pr.dismiss", {
      ...ONE,
      review: "R1",
      head: head(1, 1),
      message: "Stale after the rebase.",
    });
    expect([kindOf(answered), why(answered), writesSent(g)]).toEqual([
      "invalid",
      `#1 is at ${head(1, 2).slice(0, 7)} now, not ${head(1, 1).slice(0, 7)} as asked: read it again with pr.view, and dismiss at the head you mean; nothing was dismissed`,
      [],
    ] as never);
  });

  test("a dismissal message that opens as Tendy already is sent with one opening (AFTER-220 review)", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, detail(1, 1));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R1", state: "DISMISSED" },
        },
      }),
    );
    await call(g.press(g.home), "pr.dismiss", {
      ...ONE,
      head: head(1, 1),
      review: "R1",
      message: "🌱 Tendy here. Stale after the rebase.",
    });
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: GRAPHQL_URL,
        body: {
          review: "R1",
          message: "🌱 Tendy here. Stale after the rebase.",
        },
      },
    ]);
  });

  test("a dismissal message that is only Tendy's opening is refused like an empty one and sends nothing (AFTER-220 delta read)", async () => {
    const g = await withReviewedHead();
    const answered = await call(g.press(g.home), "pr.dismiss", {
      ...ONE,
      head: head(1, 1),
      review: "R1",
      message: "🌱 Tendy here.",
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "pr.dismiss needs a message saying why: GitHub shows it on the pull request",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("the person's own press dismisses the pull request's own approval with its message", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, detail(1, 1));
    answer(
      g.world.http,
      graphqlOk({
        dismissPullRequestReview: {
          pullRequestReview: { id: "R1", state: "DISMISSED" },
        },
      }),
    );
    expect(
      doneOf(
        await call(g.press(g.home), "pr.dismiss", {
          ...ONE,
          head: head(1, 1),
          review: "R1",
          message: "Stale after the rebase.",
        }),
      ),
    ).toEqual({ dismissed: "R1", was: "APPROVED", by: "ana" });
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: GRAPHQL_URL,
        body: {
          review: "R1",
          message: "🌱 Tendy here. Stale after the rebase.",
        },
      },
    ]);
  });

  test("when GitHub answers no, the refusal is denied in GitHub's words; a lost answer says the dismissal may have landed", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, detail(1, 1));
    answer(
      g.world.http,
      ok({
        data: null,
        errors: [
          {
            type: "UNPROCESSABLE",
            path: ["dismissPullRequestReview"],
            message: "Can not dismiss a review that is already dismissed",
          },
        ],
      }),
    );
    const person = g.press(g.home);
    const no = await call(person, "pr.dismiss", {
      ...ONE,
      head: head(1, 1),
      review: "R1",
      message: "Stale after the rebase.",
    });
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, lostAnswer);
    const lost = await call(person, "pr.dismiss", {
      ...ONE,
      head: head(1, 1),
      review: "R1",
      message: "Stale after the rebase.",
    });
    expect([kindOf(no), why(no), kindOf(lost), why(lost)]).toEqual([
      "denied",
      "GitHub answered no: Can not dismiss a review that is already dismissed",
      "unreachable",
      expect.stringContaining("so the dismissal may have landed"),
    ]);
  });

  test("a review that is not the pull request's own is refused and nothing is sent (report 43)", async () => {
    const g = await withReviewedHead();
    answer(g.world.http, detail(1, 1));
    const answered = await call(g.press(g.home), "pr.dismiss", {
      ...ONE,
      head: head(1, 1),
      review: "PRR_other",
      message: "Stale",
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "o/r#1 has no review PRR_other: pr.view lists its reviews; nothing was sent",
    ]);
    expect(writesSent(g)).toEqual([]);
  });

  test("a commented review is refused: GitHub dismisses only an approval or a change request", async () => {
    const g = await withReviewedHead();
    answer(
      g.world.http,
      detailOf(
        {
          ...pull(1, 1),
          reviews: {
            pageInfo: { hasPreviousPage: false, startCursor: null },
            nodes: [
              {
                id: "R2",
                author: { __typename: "User", login: "kim" },
                authorAssociation: "MEMBER",
                state: "COMMENTED",
                body: "hm",
                commit: null,
              },
            ],
          },
        },
        { login: TEND },
      ),
    );
    expect(
      why(
        await call(g.press(g.home), "pr.dismiss", {
          ...ONE,
          head: head(1, 1),
          review: "R2",
          message: "x",
        }),
      ),
    ).toBe(
      "o/r#1's review R2 is COMMENTED: GitHub dismisses only an approval or a change request",
    );
  });
});

describe("pr.close", () => {
  test("a closing comment that opens as Tendy already is posted with one opening (AFTER-220 review)", async () => {
    const g = planted("t0ken");
    g.world.http.respond(
      "PATCH",
      PULL,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 9, html_url: "https://github.com/o/r/pull/1#c9" }),
    );
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    await call(fixer, "pr.close", {
      ...ONE,
      comment: "🌱 Tendy here. Superseded by #2.",
    });
    expect(writesSent(g)[1]).toEqual({
      method: "POST",
      url: COMMENTS,
      body: { body: "🌱 Tendy here. Superseded by #2." },
    });
  });

  test("a closing comment that is only Tendy's opening is refused before anything is closed or sent (AFTER-220 delta read)", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const before = g.world.http.sent().length;
    const answered = await call(fixer, "pr.close", {
      ...ONE,
      comment: "🌱 Tendy here.",
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      ONLY_THE_OPENING,
    ]);
    expect(g.world.http.sent()).toHaveLength(before);
  });

  test("its holder closes the pull request, then posts its comment", async () => {
    const g = planted("t0ken");
    g.world.http.respond(
      "PATCH",
      PULL,
      ok({ html_url: "https://github.com/o/r/pull/1" }),
    );
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 9, html_url: "https://github.com/o/r/pull/1#c9" }),
    );
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    expect(
      doneOf(
        await call(fixer, "pr.close", { ...ONE, comment: "Superseded by #2." }),
      ),
    ).toEqual({
      closed: true,
      url: "https://github.com/o/r/pull/1",
      comment: "https://github.com/o/r/pull/1#c9",
    });
    expect(writesSent(g)).toEqual([
      { method: "PATCH", url: PULL, body: { state: "closed" } },
      {
        method: "POST",
        url: COMMENTS,
        body: { body: "🌱 Tendy here. Superseded by #2." },
      },
    ]);
  });
});

describe("pr.requestReview", () => {
  const REQUESTED = `${PULL}/requested_reviewers`;

  const byAuthor = (login: string) =>
    detailOf(
      { ...pull(1, 1), author: { __typename: "User", login } },
      { login: TEND },
    );

  const holding = async (g: Garden): Promise<Tend> => {
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    return fixer;
  };

  test("the person's own press requests whoever they name, teams of the pull request's organisation by their slug, and the answer names no source", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, ok({}));
    const done = doneOf(
      await call(g.press(g.home), "pr.requestReview", {
        ...ONE,
        reviewers: ["@moss-dev", "o/kettles", "moss-dev"],
      }),
    );
    expect(done).toEqual({ requested: ["moss-dev", "o/kettles"] });
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: REQUESTED,
        body: { reviewers: ["moss-dev"], team_reviewers: ["kettles"] },
      },
    ]);
  });

  test("with Safety off, a Tendy asks whom it decides on a pull request it holds and on one nobody holds, and GitHub receives both", async () => {
    const g = planted("t0ken");
    const fern = await holding(g);
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, ok({}));
    answer(g.world.http, detail(2, 1));
    g.world.http.respond("POST", `${REST}/pulls/2/requested_reviewers`, ok({}));
    const held = doneOf(
      await call(fern, "pr.requestReview", { ...ONE, reviewers: ["reed-dev"] }),
    );
    const unheld = doneOf(
      await call(fern, "pr.requestReview", {
        ...ONE,
        number: 2,
        reviewers: ["reed-dev"],
      }),
    );
    expect([held, unheld]).toEqual([
      { requested: ["reed-dev"] },
      { requested: ["reed-dev"] },
    ]);
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: REQUESTED,
        body: { reviewers: ["reed-dev"], team_reviewers: [] },
      },
      {
        method: "POST",
        url: `${REST}/pulls/2/requested_reviewers`,
        body: { reviewers: ["reed-dev"], team_reviewers: [] },
      },
    ]);
  });

  test("a call a supervisor allows is sent without the tool looking at why, on a pull request the Tendy does not hold", async () => {
    const g = supervisedBy("t0ken", wordsSafety);
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, ok({}));
    const done = doneOf(
      await call(g.wear("fixer"), "pr.requestReview", {
        ...ONE,
        reviewers: ["moss-dev"],
      }),
    );
    expect(done).toEqual({ requested: ["moss-dev"] });
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: REQUESTED,
        body: { reviewers: ["moss-dev"], team_reviewers: [] },
      },
    ]);
  });

  test("the tool's words leave who may be asked to Safety", () => {
    const says = (
      pr.tools as { readonly requestReview: { readonly says: string } }
    ).requestReview.says;
    expect(says).toBe(
      "Ask people, or org/team for a team of the pull request's own organisation, to review a pull request. Safety decides who may be asked. The pull request's author is never asked. Where people are asked after the review bot, a request may be held: the answer says what it waits for, and Tend sends it by itself. A review asked for holds no merge: when the pull request must wait for it, say so with pr.waitFor.",
    );
  });

  test("a team of another organisation than the pull request's owner is refused, naming the team and the owner, from a Tendy and by the person's press, and nothing is sent", async () => {
    const g = planted("t0ken");
    const fixer = await holding(g);
    const answers = [
      await call(fixer, "pr.requestReview", {
        ...ONE,
        reviewers: ["acme/kettles"],
      }),
      await call(g.press(g.home), "pr.requestReview", {
        ...ONE,
        reviewers: ["fern-dev", "acme/kettles"],
      }),
    ];
    const words =
      "acme/kettles is a team of acme, and o/r#1 belongs to o: GitHub asks only a team of the pull request's own organisation, so nobody was asked";
    expect(answers.map((one) => [kindOf(one), why(one)])).toEqual([
      ["invalid", words],
      ["invalid", words],
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a request naming nobody is refused invalid and nothing is sent", async () => {
    const g = planted("t0ken");
    const answered = await call(g.wear("fixer"), "pr.requestReview", {
      ...ONE,
      reviewers: [" ", "@"],
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "pr.requestReview needs at least one GitHub login, or org/team for a team",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a fault reading the pull request requests nobody", async () => {
    const g = planted("t0ken");
    const fixer = await holding(g);
    answer(g.world.http, broken);
    const answered = await call(fixer, "pr.requestReview", {
      ...ONE,
      reviewers: ["fern-dev"],
    });
    expect([kindOf(answered), why(answered), writesSent(g)]).toEqual([
      "unreachable",
      "GitHub answered HTTP 500",
      [],
    ]);
  });

  test("the pull request's author is dropped from a request and the answer says so, never an error", async () => {
    const g = planted("t0ken");
    const fixer = await holding(g);
    answer(g.world.http, byAuthor("Fern-Dev"));
    g.world.http.respond("POST", REQUESTED, ok({}));
    const done = doneOf(
      await call(fixer, "pr.requestReview", {
        ...ONE,
        reviewers: ["fern-dev", "moss-dev"],
      }),
    );
    expect(done).toEqual({
      requested: ["moss-dev"],
      notAsked: "Fern-Dev wrote o/r#1, so Fern-Dev is not asked to review it",
    });
    expect(writesSent(g)).toEqual([
      {
        method: "POST",
        url: REQUESTED,
        body: { reviewers: ["moss-dev"], team_reviewers: [] },
      },
    ]);
  });

  test("a request GitHub refuses (HTTP 422) is refused as invalid, naming who was asked; any other status is a fault of reach", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, status(422, [], ""));
    answer(g.world.http, detail(1, 1));
    g.world.http.respond("POST", REQUESTED, status(403, [], ""));
    const refused = await call(g.press(g.home), "pr.requestReview", {
      ...ONE,
      reviewers: ["nettle-dev", "o/kettles"],
    });
    const unreached = await call(g.press(g.home), "pr.requestReview", {
      ...ONE,
      reviewers: ["nettle-dev"],
    });
    expect([[kindOf(refused), why(refused)], kindOf(unreached)]).toEqual([
      [
        "invalid",
        "GitHub refused to request review from nettle-dev and o/kettles on o/r#1 (HTTP 422), so nobody was asked: GitHub refuses the whole request when a name in it cannot review there",
      ],
      "unreachable",
    ]);
  });

  test("a request naming only the author asks nobody and sends nothing, and says why", async () => {
    const g = planted("t0ken");
    answer(g.world.http, byAuthor("fern-dev"));
    const done = doneOf(
      await call(g.press(g.home), "pr.requestReview", {
        ...ONE,
        reviewers: ["fern-dev"],
      }),
    );
    expect(done).toEqual({
      requested: [],
      notAsked: "fern-dev wrote o/r#1, so fern-dev is not asked to review it",
    });
    expect(writesSent(g)).toEqual([]);
  });
});

const CHECKOUT = "/work/checkout";

const answers = (url: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new TextEncoder().encode(`${url}\n`),
      stderr: new Uint8Array(),
    },
  }) as const;

const PR_URL = "https://github.com/o/r/pull/1";

const ghFails = (words: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code: 1 },
      stdout: new Uint8Array(),
      stderr: new TextEncoder().encode(words),
    },
  }) as const;

const inCheckout = async (g: Garden, files: readonly string[]) => {
  const fixer = g.wear("fixer");
  const tendy = fixer.caller.kind === "tendy" ? fixer.caller.who.tendy : null;
  const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
  g.roster.put({ ...entry, worktree: CHECKOUT });
  await g.world.files.createDirAll(CHECKOUT);
  for (const file of files)
    await g.world.files.writeAtomic(`${CHECKOUT}/${file}`, new Uint8Array([1]));
  answer(g.world.http, detail(1, 1));
  return fixer;
};

const ghRan = (g: Garden) =>
  g.world.processes
    .ran()
    .filter((cmd) => cmd.program === "gh" && cmd.args[0] === "pr");

const stdinOf = (g: Garden) => new TextDecoder().decode(ghRan(g)[0]!.stdin);

const DEMO_ID = "3f2b7c1e-8a4d-4e6f-9b0a-1c2d3e4f5a6b";
const SHOT_ID = "7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d";
const BEFORE_ID = "c0ffee00-1111-4222-8333-444455556666";

const uploaded = (id: string) =>
  `https://github.com/user-attachments/assets/${id}`;

const signed = (id: string, extension: string) =>
  `https://private-user-images.githubusercontent.com/1000/2000-${id}.${extension}?jwt=made.up.token`;

const player = (name: string, id: string) =>
  [
    '<details open="" class="details-reset border rounded-2">',
    '  <summary class="tmp-px-3 py-2">',
    '    <svg aria-hidden="true" height="16" viewBox="0 0 16 16" width="16" class="octicon octicon-device-camera-video"><path d="M0 0"></path>',
    "</svg>",
    `    <span class="m-1">${name}</span>`,
    '    <span class="dropdown-caret"></span>',
    "  </summary>",
    "",
    `  <video src="${signed(id, "mp4")}" data-canonical-src="${signed(id, "mp4")}" controls="controls" muted="muted" class="d-block rounded-bottom-2 border-top width-fit" style="max-height:640px; min-height: 200px">`,
    "",
    "  </video>",
    "</details>",
  ].join("\n");

const linked = (id: string) =>
  `<a href="${uploaded(id)}" rel="nofollow">${uploaded(id)}</a>`;

const image = (alt: string, id: string) =>
  `<a target="_blank" rel="noopener noreferrer" href="${signed(id, "png")}"><img src="${signed(id, "png")}" alt="${alt}" style="max-width: 100%;"></a>`;

const rendered = (body: string, bodyHTML: string) =>
  graphqlOk({
    rateLimit: { cost: 1, remaining: 3998, resetAt: "2026-01-05T10:00:00Z" },
    repository: { pullRequest: { body, bodyHTML } },
  });

describe("pr.attach", () => {
  test("attach with no body adds a demo mp4 to the end of the description through gh pr edit --attach, with no alt text on the video, and sends nothing else", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["videos/demo.mp4"],
        to: { kind: "append" },
        caption: "Kettle sings demo",
      }),
    );
    expect(ghRan(g).map((cmd) => [cmd.args, cmd.cwd, stdinOf(g)])).toEqual([
      [
        [
          "pr",
          "edit",
          "1",
          "--repo",
          "o/r",
          "--attach",
          `${CHECKOUT}/videos/demo.mp4`,
        ],
        CHECKOUT,
        "",
      ],
    ]);
    expect(ghRan(g)[0]!.env.map(([name]) => name)).not.toContain("GH_TOKEN");
    expect(done).toMatchObject({
      files: ["videos/demo.mp4"],
      to: "body",
      url: PR_URL,
      videos: [{ file: "videos/demo.mp4", shows: "not known" }],
    });
    expect(done.how).toContain(
      "Whether videos/demo.mp4 plays is not known, as the description could not be read back",
    );
    expect(writesSent(g)).toEqual([]);
    expect(
      g.world.processes.ran().filter((cmd) => cmd.program !== "gh"),
    ).toEqual([]);
  });

  test("attach with a body writes the whole description through stdin, so gh turns ![](path) into an inline player", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    const body =
      "## Demo\n\n![](videos/demo.mp4)\n\nThe kettle sings when it boils.";
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["videos/demo.mp4"],
        to: { kind: "replace", body },
        caption: null,
      }),
    );
    expect([ghRan(g).map((cmd) => cmd.args), stdinOf(g), done.url]).toEqual([
      [
        [
          "pr",
          "edit",
          "1",
          "--repo",
          "o/r",
          "--body-file",
          "-",
          "--attach",
          `${CHECKOUT}/videos/demo.mp4`,
        ],
      ],
      body,
      PR_URL,
    ]);
  });

  test("attach reads the description back and says a video that GitHub shows as a player plays", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    answer(
      g.world.http,
      rendered(
        `## Demo\n\n${uploaded(DEMO_ID)}\n\nThe kettle sings when it boils.`,
        `<h2 dir="auto">Demo</h2>\n${player("demo.mp4", DEMO_ID)}\n<p dir="auto">The kettle sings when it boils.</p>`,
      ),
    );
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["videos/demo.mp4"],
        to: {
          kind: "replace",
          body: "## Demo\n\n![](videos/demo.mp4)\n\nThe kettle sings when it boils.",
        },
        caption: null,
      }),
    );
    expect([done.videos, done.how]).toEqual([
      [{ file: "videos/demo.mp4", shows: "player" }],
      "Wrote o/r#1's description with videos/demo.mp4 attached inline. videos/demo.mp4 plays in place.",
    ]);
  });

  test("attach says which video GitHub shows as a plain link, and why, and leaves the description as written", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["shots/after.png", "videos/demo.mp4"]);
    answer(
      g.world.http,
      rendered(
        `![after.png](${uploaded(SHOT_ID)}) Watch it: ${uploaded(DEMO_ID)}`,
        `<p dir="auto">${image("after.png", SHOT_ID)} Watch it: ${linked(DEMO_ID)}</p>`,
      ),
    );
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["shots/after.png", "videos/demo.mp4"],
        to: { kind: "append" },
        caption: null,
      }),
    );
    expect(done.videos).toEqual([{ file: "videos/demo.mp4", shows: "link" }]);
    expect(done.how).toContain(
      "videos/demo.mp4 shows as a plain link, not a player",
    );
    expect(done.how).toContain("other text on its line or paragraph");
    expect(ghRan(g)).toHaveLength(1);
    expect(writesSent(g)).toEqual([]);
  });

  test("attach says a video is not rendered yet when the description read back does not show the upload", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    answer(
      g.world.http,
      rendered(
        `Before the upload.\n\n${uploaded(DEMO_ID)}`,
        '<p dir="auto">Before the upload.</p>',
      ),
    );
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["videos/demo.mp4"],
        to: { kind: "append" },
        caption: null,
      }),
    );
    expect(done.videos).toEqual([
      { file: "videos/demo.mp4", shows: "not rendered yet" },
    ]);
  });

  test("attach names each of two videos by the file GitHub's player shows, whatever their order", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, [
      "videos/before.mp4",
      "videos/after.mp4",
    ]);
    answer(
      g.world.http,
      rendered(
        `The kettle.\n\n${uploaded(DEMO_ID)}\n\nThen: ${uploaded(BEFORE_ID)}`,
        `<p dir="auto">The kettle.</p>\n${player("after.mp4", DEMO_ID)}\n<p dir="auto">Then: ${linked(BEFORE_ID)}</p>`,
      ),
    );
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["videos/before.mp4", "videos/after.mp4"],
        to: { kind: "append" },
        caption: null,
      }),
    );
    expect(done.videos).toEqual([
      { file: "videos/before.mp4", shows: "link" },
      { file: "videos/after.mp4", shows: "player" },
    ]);
  });

  test("attach leaves a video reference in a code block, table cell, list item or quote where it is", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    const kept = [
      "Steps:",
      "",
      "- open it ![](videos/demo.mp4) here",
      "  ![](videos/demo.mp4) and then",
      "![](videos/demo.mp4) carried on lazily",
      "",
      "| Before | After |",
      "| --- | --- |",
      "| ![](videos/demo.mp4) | kettle |",
      "",
      "```md",
      "Watch it: ![](videos/demo.mp4) inline",
      "```",
      "",
      "> quoted ![](videos/demo.mp4) here",
      "",
      "    ![](videos/demo.mp4) indented",
      "",
      "Use `![](videos/demo.mp4)` to embed it.",
    ].join("\n");
    await call(fixer, "pr.attach", {
      ...ONE,
      files: ["videos/demo.mp4"],
      to: {
        kind: "replace",
        body: `${kept}\n\nPlain: ![](videos/demo.mp4) done.`,
      },
      caption: null,
    });
    expect(stdinOf(g)).toBe(
      `${kept}\n\nPlain:\n\n![](videos/demo.mp4)\n\ndone.`,
    );
  });

  test("attach puts a video's reference alone on its own paragraph, so GitHub plays it", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4", "shots/after.png"]);
    await call(fixer, "pr.attach", {
      ...ONE,
      files: ["videos/demo.mp4", "shots/after.png"],
      to: {
        kind: "replace",
        body: "## Demo\nWatch it: ![](./videos/demo.mp4) then the fix.\n![](shots/after.png) after.",
      },
      caption: null,
    });
    expect(stdinOf(g)).toBe(
      "## Demo\nWatch it:\n\n![](./videos/demo.mp4)\n\nthen the fix.\n![](shots/after.png) after.",
    );
  });

  test("attach to a comment posts the body as Tendy through gh pr comment --attach, every file attached and no alt text across several", async () => {
    const g = planted("t0ken");
    const commentUrl = "https://github.com/o/r/pull/1#issuecomment-42";
    g.world.processes.script("gh", answers(commentUrl));
    const fixer = await inCheckout(g, ["shots/after.png", "clip.mov"]);
    const done = doneOf(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["shots/after.png", "clip.mov"],
        to: { kind: "comment", body: "The focus ring shows again." },
        caption: "After",
      }),
    );
    expect([ghRan(g).map((cmd) => cmd.args), stdinOf(g)]).toEqual([
      [
        [
          "pr",
          "comment",
          "1",
          "--repo",
          "o/r",
          "--body-file",
          "-",
          "--attach",
          `${CHECKOUT}/shots/after.png`,
          "--attach",
          `${CHECKOUT}/clip.mov`,
        ],
      ],
      commented("The focus ring shows again."),
    ]);
    expect(done).toMatchObject({
      files: ["shots/after.png", "clip.mov"],
      to: "comment",
      url: commentUrl,
    });
    expect(writesSent(g)).toEqual([]);
  });

  test("a missing comment body never posts the caption as Tendy", async () => {
    const g = planted("t0ken");
    g.world.processes.script(
      "gh",
      answers("https://github.com/o/r/pull/1#issuecomment-7"),
    );
    const fixer = await inCheckout(g, ["clip.webm"]);
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["clip.webm"],
          to: { kind: "comment" },
          caption: "Kettle sings",
        }),
      ),
    ).toContain("body");
    expect(ghRan(g)).toHaveLength(0);
  });

  test("attach gives a single image its caption as alt text on one line", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["shots/after.png"]);
    await call(fixer, "pr.attach", {
      ...ONE,
      files: ["shots/after.png"],
      to: { kind: "append" },
      caption: "After\nthe fix",
    });
    expect(ghRan(g).map((cmd) => cmd.args)).toEqual([
      [
        "pr",
        "edit",
        "1",
        "--repo",
        "o/r",
        "--attach",
        `${CHECKOUT}/shots/after.png#After the fix`,
      ],
    ]);
  });

  test("attach refuses with gh's own words when it fails, and never says to commit instead", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", ghFails("unknown flag: --attach"));
    const fixer = await inCheckout(g, ["demo.mp4"]);
    const said = why(
      await call(fixer, "pr.attach", {
        ...ONE,
        files: ["demo.mp4"],
        to: { kind: "append" },
        caption: null,
      }),
    );
    expect(said).toContain("unknown flag: --attach");
    expect(said).not.toContain("commit");
  });

  test("attach refuses a blank body for the description, which would erase it, and uploads nothing", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["videos/demo.mp4"]);
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["videos/demo.mp4"],
          to: { kind: "replace", body: " \n" },
          caption: null,
        }),
      ),
    ).toContain("erase");
    expect(ghRan(g)).toEqual([]);
  });

  test("attach refuses more than 50 files before uploading any", async () => {
    const g = planted("t0ken");
    const fixer = await inCheckout(g, []);
    const files = Array.from({ length: 51 }, (_, at) => `shot-${at}.png`);
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files,
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain("at most 50");
    expect(ghRan(g)).toEqual([]);
  });

  test("attach refuses a file that leads out of the workspace through a link, and uploads nothing", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, []);
    await g.world.files.createDirAll("/home/me/.ssh");
    await g.world.files.writeAtomic(
      "/home/me/.ssh/id_ed25519",
      new Uint8Array([1]),
    );
    await g.world.files.symlink(
      "/home/me/.ssh/id_ed25519",
      `${CHECKOUT}/demo.mp4`,
    );
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["demo.mp4"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain("leads outside it");
    expect(ghRan(g)).toEqual([]);
  });

  test("attach refuses a file name with a line break or a #, so neither a path nor alt text can slip into what gh reads", async () => {
    const g = planted("t0ken");
    g.world.processes.script("gh", answers(PR_URL));
    const fixer = await inCheckout(g, ["a.mp4", "bad#name.png"]);
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["a.mp4\n/home/me/.ssh/id.png"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain("line breaks");
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["bad#name.png"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain('"#"');
    expect(ghRan(g)).toEqual([]);
  });

  test("attach refuses a file that is neither an image nor a video, before uploading", async () => {
    const g = planted("t0ken");
    const fixer = await inCheckout(g, ["notes.txt"]);
    expect(
      why(
        await call(fixer, "pr.attach", {
          ...ONE,
          files: ["notes.txt"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain("notes.txt");
    expect(ghRan(g)).toEqual([]);
    expect(allSent(g)).toEqual([]);
  });

  test("attach refuses a caller who stands in no checkout", async () => {
    const g = planted("t0ken");
    expect(
      why(
        await asFixer(g, "pr.attach", {
          ...ONE,
          files: ["demo.mp4"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toContain("no checkout");
    expect(ghRan(g)).toEqual([]);
    expect(allSent(g)).toEqual([]);
  });

  test("a path outside the checkout is refused before anything is read", async () => {
    const g = planted("t0ken");
    expect(
      why(
        await asFixer(g, "pr.attach", {
          ...ONE,
          files: ["../secrets.png"],
          to: { kind: "append" },
          caption: null,
        }),
      ),
    ).toBe(
      "pr.attach takes paths inside your checkout, relative to it; ../secrets.png is not one",
    );
    expect(allSent(g)).toEqual([]);
  });

  test("a machine with no sign-in is refused invalid, saying how to sign in, and nothing is uploaded", async () => {
    const g = planted(null);
    const fixer = await inCheckout(g, ["demo.mp4"]);
    const answered = await call(fixer, "pr.attach", {
      ...ONE,
      files: ["demo.mp4"],
      to: { kind: "append" },
      caption: null,
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
    ]);
    expect(ghRan(g)).toEqual([]);
  });
});

describe("text limits", () => {
  test("text clipped to a limit cuts at a char boundary: a finding with an emoji across the cut posts whole", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "POST",
      `${PULL}/reviews`,
      submittedReview("COMMENTED", 3, "https://github.com/o/r/pull/1#r3"),
    );
    const finding = `${"x".repeat(BODY_LIMIT - 2)}🌱 and more`;
    await call(g.press(g.home), "pr.review", {
      ...ONE,
      commit: head(1, 1),
      verdict: "comment",
      body: "",
      comments: [{ path: "src/kettle.ts", line: 3, body: finding }],
    });
    const [sent] = writesSent(g);
    const [posted] = (
      sent?.body as { readonly comments: readonly { readonly body: string }[] }
    ).comments;
    expect(posted?.body).toBe(`${"x".repeat(BODY_LIMIT - 2)}🌱…`);
    expect([...(posted?.body ?? "")]).toHaveLength(BODY_LIMIT);
  });
});
