import { describe, expect, test } from "bun:test";

import {
  decodeWith,
  defineRole,
  defineToolkit,
  done,
  getTendy,
  isRecord,
  json,
  list,
  nullable,
  queued,
  refused,
  stampOf,
  struct,
  text,
  whole,
  TOOL_DEADLINE_MS,
  workWords,
  type Answer,
  type CommitId,
  type Json,
  type ResultId,
  type Tend,
  type TendyId,
  type WorkState,
} from "tend";
import { garden, type Garden } from "tend/testing";

import {
  assigningWith,
  LETTERS_HANG,
  pressAsReviewer,
  startedAgain,
  WAITS_SLOWLY,
} from "./fixtures";
import review, {
  behindWords,
  KEEP,
  reviewCodec,
  type Receiver,
  CHANGES_NEED_FINDINGS,
  EMPTY_SUMMARY,
  FINDING_WORDS,
  NO_ASSIGNMENT,
  notAssignedWords,
  notTheNewestWords,
  otherRepositoryWords,
  otherReviewWords,
  receivingWords,
  roleWords,
  startingWords,
  STANDS_BY_APPROVED,
  STANDS_BY_CHANGES,
} from "./index";

const RECEIVE: Receiver = { kind: "tool", tool: "seam.receive" };

const REMOTE = "https://github.com/o/r.git";

const BASE = "b".repeat(40);

const received: Json[] = [];

const refusing = { now: false };

const held: { gate: Promise<void> | null } = { gate: null };

const waits: { why: string | null } = { why: null };

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    go: {
      says: "Assigns a change through review.",
      input: {
        key: "string",
        role: "string",
        change: { type: "schema", schema: {} },
        round: "number",
        revision: { type: "string", optional: true },
        against: "string",
        then: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.call("review.assign", input as unknown as Json),
    },
    look: {
      says: "Looks after a round it gave before, as a look does.",
      input: { reviewer: "string", head: "string", round: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.call("review.deliver", input),
    },
    follow: {
      says: "Says whether a change is still open, as a look does.",
      input: { open: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.call("review.follow", { key: "shelf", open: input.open }),
    },
    receive: {
      says: "Receives a review.",
      input: {
        key: "string",
        change: { type: "schema", schema: {} },
        round: "number",
        review: { type: "schema", schema: {} },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (held.gate !== null) await held.gate;
        if (refusing.now) return refused("invalid", "the seam is not ready");
        if (waits.why !== null) return done("reviewWait", waits.why);
        received.push({
          input: input as unknown as Json,
          by: tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null,
        });
        return done("received", input.round);
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const role = (
  id: string,
  tools: readonly string[],
  worksIn: "reading" | "folder",
) =>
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
    worksIn: { kind: worksIn },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const planted = (): Garden => {
  received.length = 0;
  refusing.now = false;
  held.gate = null;
  waits.why = null;
  const g = garden({
    toolkits: [review, SEAM],
    roles: [
      role("reviewer", ["review.post"], "reading"),
      role("desk", ["review.post"], "folder"),
      role("glancer", [], "reading"),
      role(
        "lead",
        ["seam.go", "seam.look", "seam.follow", "review.reviewed"],
        "folder",
      ),
    ],
  });
  g.choose("repository", REMOTE);
  g.has(REMOTE, BASE as CommitId);
  return g;
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const reviewerOf = (answered: Answer): TendyId => {
  if (answered.kind !== "done")
    throw new Error(`not assigned: ${JSON.stringify(answered)}`);
  return String(answered.done["reviewer"]) as TendyId;
};

const kindOf = (answered: Answer): string =>
  answered.kind === "refused" ? answered.refusal.kind.kind : answered.kind;

const why = (answered: Answer): string =>
  answered.kind === "refused" ? answered.refusal.why : "";

type Offered = { readonly commit: string; readonly ref: string };

const changeAt = (offered: Offered, repository = REMOTE): Json => ({
  repository,
  base: BASE,
  head: offered.commit,
  from: { kind: "remote", refs: [offered.ref] },
});

const assigned = (
  lead: Tend,
  offered: Offered,
  round: number,
  then: Receiver,
  against = "https://github.com/o/r/pull/1",
  revision?: string,
): Promise<Answer> =>
  lead.call("seam.go", {
    key: "shelf",
    role: "reviewer",
    change: changeAt(offered),
    round,
    against,
    ...(revision === undefined ? {} : { revision }),
    then: then as unknown as Json,
  });

const LOST_MS = 5 * TOOL_DEADLINE_MS;

const DAY = 24 * 60 * 60_000;

const FINDING = {
  path: "src/shelf.ts",
  line: 4,
  body: "It drops the lid when the jar is full.",
};

const posted = (
  tend: Tend,
  head: string,
  verdict: string,
  findings: readonly Json[],
  summary = "Ran the shelf tests.",
): Promise<Answer> =>
  tend.call("review.post", { head, verdict, summary, findings });

const reviewers = (g: Garden) =>
  g.record().starts.filter((one) => String(one.role) === "reviewer");

const keptOf = async (lead: Tend): Promise<Json> => {
  const read = await lead.call("review.reviewed", { key: "shelf" });
  return read.kind === "done" ? read.done["reviewed"]! : null;
};

const legacyRounds = list(
  struct({
    head: text,
    round: whole,
    review: nullable(reviewCodec),
    answered: json,
  }),
);

type LegacyWrite = (
  record: Readonly<Record<string, Json>>,
  rounds: readonly Json[],
) => Json;

const earlierWrite = async (g: Garden, change: LegacyWrite) => {
  const earlier = {
    ...review,
    tools: {
      ...review.tools,
      earlier: {
        says: "Writes an assignment as the previous version did.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend: Tend) => {
          const raw = await tend.store.get("assigned/shelf");
          if (!isRecord(raw)) throw new Error("No assignment");
          const read = decodeWith(legacyRounds, raw.rounds);
          if (read.kind !== "decoded") throw new Error(read.why);
          await tend.store.put("assigned/shelf", change(raw, read.value));
          return done("written", true);
        },
      },
    },
  } as typeof review;
  g.swap({ kind: "toolkit", toolkit: earlier });
  const written = await g.press(g.home).call("review.earlier", {});
  if (written.kind !== "done") throw new Error(why(written));
  g.swap({ kind: "toolkit", toolkit: review });
  g.restart();
};

describe("rounds across a rollback", () => {
  for (const revision of [undefined, "terms A"]) {
    test(`the previous reader can answer and append to ${revision ? "versioned" : "unversioned"} rounds without losing findings`, async () => {
      const g = planted();
      const lead = g.wear("lead");
      const first = g.offer(REMOTE);
      const next = g.offer(REMOTE);
      const reviewer = reviewerOf(
        await assigned(lead, first, 1, KEEP, "first", revision),
      );
      expect(
        (await posted(g.tendOf(reviewer), first.commit, "changes", [FINDING]))
          .kind,
      ).toBe("done");
      await assigned(lead, next, 2, KEEP, "second", revision);
      const approval = {
        verdict: "approve",
        summary: "Read both shelves.",
        findings: [],
      };
      await earlierWrite(g, (record, rounds) => {
        const last = rounds.at(-1);
        if (!isRecord(last)) throw new Error("No round to answer");
        return {
          ...record,
          against: "third",
          rounds: [
            ...rounds.slice(0, -1),
            { ...last, review: approval, answered: { reviewed: approval } },
            { head: next.commit, round: 3, review: null, answered: null },
          ],
        };
      });
      expect(await keptOf(lead)).toMatchObject({
        reviewer,
        rounds: [
          { head: first.commit, review: { findings: [FINDING] } },
          { head: next.commit, review: approval },
          { round: 3, review: null },
        ],
      });
      expect(JSON.stringify(await keptOf(lead))).not.toContain("terms A");
      expect(
        (await posted(g.tendOf(reviewer), next.commit, "changes", [FINDING]))
          .kind,
      ).toBe("done");
      expect(
        reviewerOf(await assigned(lead, next, 4, KEEP, "fourth", "terms D")),
      ).toBe(reviewer);
      expect(await keptOf(lead)).toMatchObject({
        rounds: [
          { review: { findings: [FINDING] } },
          { review: approval },
          { review: { findings: [FINDING] } },
          { revision: "terms D", round: 4 },
        ],
      });
    });
  }

  test("an older writer replacing a pending assignment at the same head and round cannot reuse its revision", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(
      await assigned(lead, offered, 1, KEEP, "first", "terms A"),
    );
    await earlierWrite(g, (record) => ({ ...record, against: "replacement" }));
    expect(
      (await posted(g.tendOf(reviewer), offered.commit, "approve", [])).kind,
    ).toBe("done");
    expect(await keptOf(lead)).toEqual({
      reviewer,
      change: changeAt(offered),
      rounds: [
        {
          head: offered.commit,
          round: 1,
          review: {
            verdict: "approve",
            summary: "Ran the shelf tests.",
            findings: [],
          },
        },
      ],
    });
  });

  test("a refused letter removes its revision before an older writer reuses the slot", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(
      await assigned(lead, offered, 1, KEEP, "first", "terms A"),
    );
    g.breakOnce("mail", 0);
    expect(
      kindOf(await assigned(lead, offered, 2, KEEP, "second", "terms B")),
    ).toBe("unreachable");
    expect(await keptOf(lead)).toMatchObject({
      rounds: [{ round: 1, revision: "terms A" }],
    });
    await earlierWrite(g, (record, rounds) => ({
      ...record,
      against: "second",
      rounds: [
        ...rounds,
        { head: offered.commit, round: 2, review: null, answered: null },
      ],
    }));
    expect(
      (await posted(g.tendOf(reviewer), offered.commit, "approve", [])).kind,
    ).toBe("done");
    expect(JSON.stringify(await keptOf(lead))).not.toContain("terms B");
  });
});

describe("review.assign gives a change to one Reviewer under a key", () => {
  test("it starts one Tendy in the named role under the caller, its checkout at the head, telling nobody, briefed with the base, the head and what the change is for, and nothing goes over http", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(
      await assigned(lead, offered, 1, KEEP, "Teach the shelf to hold jars."),
    );
    const brief = reviewers(g)[0]?.brief ?? "";
    expect([
      getTendy(lead.roster(), reviewer)?.parent,
      getTendy(lead.roster(), reviewer)?.role,
      g.standsAt(reviewer),
      reviewers(g).map((one) => one.tells),
      getTendy(lead.roster(), reviewer)?.owing,
      g.world.http.sent(),
    ]).toEqual([
      idOf(lead),
      "reviewer",
      offered.commit,
      ["nobody"],
      "open",
      [],
    ] as never);
    expect([
      brief.includes(BASE),
      brief.includes(offered.commit),
      brief.includes("Teach the shelf to hold jars."),
      brief.includes("review.post"),
    ]).toEqual([true, true, true, true]);
  });

  test("a repository other than the garden's, a role that does not pick review.post, and one that reads no checkout are refused, and nothing starts", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const elsewhere = await lead.call("seam.go", {
      key: "shelf",
      role: "reviewer",
      change: changeAt(offered, "https://github.com/x/r.git"),
      round: 1,
      against: "",
      then: KEEP as unknown as Json,
    });
    const glancing = await lead.call("seam.go", {
      key: "shelf",
      role: "glancer",
      change: changeAt(offered),
      round: 1,
      against: "",
      then: KEEP as unknown as Json,
    });
    const folder = await lead.call("seam.go", {
      key: "shelf",
      role: "desk",
      change: changeAt(offered),
      round: 1,
      against: "",
      then: KEEP as unknown as Json,
    });
    expect([
      [kindOf(elsewhere), why(elsewhere)],
      [kindOf(glancing), why(glancing)],
      kindOf(folder),
      g.record().starts.length,
    ]).toEqual([
      ["denied", otherRepositoryWords("https://github.com/x/r.git", REMOTE)],
      ["invalid", roleWords("glancer")],
      "invalid",
      0,
    ] as never);
  });

  test("from a Tendy's own turn it is refused, as no role picks it, and nothing starts", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const own = await lead.call("review.assign", {
      key: "shelf",
      role: "reviewer",
      change: changeAt(g.offer(REMOTE)),
      round: 1,
      against: "",
      then: KEEP as unknown as Json,
    });
    expect([kindOf(own), why(own), g.record().starts.length]).toEqual([
      "denied",
      "lead does not pick review.assign",
      0,
    ]);
  });

  test("the same key, head and round, assigned twice, twice at once and by two callers, start one Reviewer and answer the same id", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    const offered = g.offer(REMOTE);
    const both = await Promise.all([
      assigned(lead, offered, 1, KEEP),
      assigned(lead, offered, 1, KEEP),
    ]);
    const later = await assigned(lead, offered, 1, KEEP);
    const theirs = await assigned(other, offered, 1, KEEP);
    expect(
      [...both, later, theirs]
        .map(reviewerOf)
        .filter((one) => one !== reviewerOf(both[0]!)),
    ).toEqual([]);
    expect([reviewers(g).length, g.record().mails]).toEqual([1, []] as never);
  });

  test("a new head under the same key keeps its Reviewer: its checkout stands at the new head, it gets one letter naming its earlier findings, its owed round opens again, and nothing starts", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(reviewer), first.commit, "changes", [FINDING]);
    const owedAfterPost = getTendy(lead.roster(), reviewer)?.owing;
    const second = g.offer(REMOTE);
    const again = reviewerOf(await assigned(lead, second, 2, KEEP));
    const mails = g.record().mails.filter((one) => one.to === reviewer);
    expect([
      again,
      g.standsAt(reviewer),
      mails.length,
      mails[0]?.body.includes(`src/shelf.ts:4: ${FINDING.body}`),
      mails[0]?.body.includes(second.commit),
      owedAfterPost,
      getTendy(lead.roster(), reviewer)?.owing,
      reviewers(g).length,
    ]).toEqual([
      reviewer,
      second.commit,
      1,
      true,
      true,
      "nothing",
      "open",
      1,
    ] as never);
  });

  test("the letter for a new head asks for each earlier finding's kind of mistake beside its fix, not only its line", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(reviewer), first.commit, "changes", [FINDING]);
    await assigned(lead, g.offer(REMOTE), 2, KEEP);
    const letter = g.record().mails.find((one) => one.to === reviewer)?.body;
    expect(letter).toContain(
      "Your earlier findings on it. Check each at this head first, then look for the same kind of mistake beside its fix and anywhere else in the change:",
    );
  });

  test("an unreachable head sends no new assignment and the same round can be retried", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(reviewer), first.commit, "approve", []);
    const missing = { ...first, commit: "9".repeat(40) };
    const failed = await assigned(lead, missing, 2, KEEP);
    expect([
      kindOf(failed),
      g.standsAt(reviewer),
      g.record().mails.length,
      getTendy(lead.roster(), reviewer)?.owing,
    ]).toEqual(["unreachable", first.commit, 0, "nothing"]);
    const second = g.offer(REMOTE);
    expect(reviewerOf(await assigned(lead, second, 2, KEEP))).toBe(reviewer);
    expect(g.standsAt(reviewer)).toBe(second.commit);
    expect(g.record().mails).toHaveLength(1);
  });

  test("an older head and round assigned again after a newer one starts nothing, sends no letter and leaves the checkout at the newer head", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    const second = g.offer(REMOTE);
    await assigned(lead, second, 1, KEEP);
    const late = reviewerOf(await assigned(lead, first, 1, KEEP));
    const rounds = (
      (await keptOf(lead)) as {
        readonly rounds: readonly { readonly head: string }[];
      }
    ).rounds.map((one) => one.head);
    expect([
      late,
      g.record().mails.filter((one) => one.to === reviewer).length,
      g.standsAt(reviewer),
      rounds,
    ]).toEqual([
      reviewer,
      1,
      second.commit,
      [first.commit, second.commit],
    ] as never);
  });

  test("a base that moved while its Reviewer works is put beside the head by the first post, which keeps nothing, and the next one is received", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, offered, 1, RECEIVE));
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      state: { kind: "working", verb: "reading", silentFor: null },
    });
    const base = g.moveMain(REMOTE);
    const again = await lead.call("seam.go", {
      key: "shelf",
      role: "reviewer",
      change: { ...(changeAt(offered) as object), base },
      round: 2,
      against: "https://github.com/o/r/pull/1",
      then: RECEIVE as unknown as Json,
    });
    const posts = () =>
      posted(g.tendOf(reviewer), offered.commit, "approve", []);
    const before = lead.readingOf(reviewer);
    const behind = await posts();
    const after = lead.readingOf(reviewer);
    expect(again.kind).toBe("done");
    expect([before, after]).toMatchObject([{ base: BASE }, { base }]);
    expect(why(behind)).toBe(behindWords(offered.commit, base));
    expect(await posts()).toEqual(done("received", 2));
  });

  test("a new head given while its Reviewer works leaves its checkout and says so; a post naming that head moves it there and asks for the review again, which is then received", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, RECEIVE));
    const entry = getTendy(g.roster.roster(), reviewer)!;
    g.roster.put({
      ...entry,
      state: { kind: "working", verb: "reading", silentFor: null },
    });
    const second = g.offer(REMOTE);
    await assigned(lead, second, 1, RECEIVE);
    const letter =
      g.record().mails.find((one) => one.to === reviewer)?.body ?? "";
    const stood = g.standsAt(reviewer);
    const behind = await posted(
      g.tendOf(reviewer),
      second.commit,
      "approve",
      [],
    );
    const moved = g.standsAt(reviewer);
    const again = await posted(
      g.tendOf(reviewer),
      second.commit,
      "approve",
      [],
    );
    expect([
      letter.includes("was not moved"),
      stood,
      why(behind),
      moved,
      again,
    ]).toEqual([
      true,
      first.commit,
      behindWords(second.commit, BASE),
      second.commit,
      done("received", 1),
    ] as never);
  });

  test("an idle Reviewer catches up to a head assigned while busy even if the next round names that same head", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    const entry = getTendy(lead.roster(), reviewer)!;
    const second = g.offer(REMOTE);
    g.roster.put({
      ...entry,
      state: { kind: "working", verb: "reading", silentFor: null },
    });
    await assigned(lead, second, 2, KEEP);
    expect(g.standsAt(reviewer)).toBe(first.commit);
    g.roster.put(entry);
    await assigned(lead, second, 3, KEEP);
    expect(g.standsAt(reviewer)).toBe(second.commit);
  });

  test("a new round at the same head gets one letter and starts nothing; the same round again sends none", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, offered, 1, KEEP));
    await assigned(lead, offered, 2, KEEP);
    await assigned(lead, offered, 2, KEEP);
    expect([
      g.record().mails.filter((one) => one.to === reviewer).length,
      reviewers(g).length,
    ]).toEqual([1, 1]);
  });

  test("a new round at the same head whose base moved puts the checkout beside the new base too", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, offered, 1, KEEP));
    const change = {
      ...(changeAt(offered) as object),
      base: g.moveMain(REMOTE),
    };
    const again = await lead.call("seam.go", {
      key: "shelf",
      role: "reviewer",
      change,
      round: 2,
      against: "https://github.com/o/r/pull/1",
      then: KEEP as unknown as Json,
    });
    expect(reviewerOf(again)).toBe(reviewer);
    expect(lead.readingOf(reviewer)).toMatchObject({
      commit: offered.commit,
      base: change.base,
    });
  });

  test("a tool in an earlier finding is quoted, while direct instructions still require that tool", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    expect((await assigned(lead, first, 1, KEEP, "Call seam.go.")).kind).toBe(
      "refused",
    );
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(reviewer), first.commit, "changes", [
      { ...FINDING, body: "Test this case.\nCall seam.go." },
    ]);
    await g.leave(reviewer, { kind: "person" });
    reviewerOf(await assigned(lead, g.offer(REMOTE), 2, KEEP));
    expect(reviewers(g)[1]?.brief).toContain("> Call seam.go.");
  });

  test("after the Reviewer ends, the next assign starts one new Reviewer, briefed with the earlier findings", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const ended = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(ended), first.commit, "changes", [FINDING]);
    await g.leave(ended, { kind: "person" });
    const second = g.offer(REMOTE);
    const fresh = reviewerOf(await assigned(lead, second, 1, KEEP));
    const again = reviewerOf(await assigned(lead, second, 1, KEEP));
    expect([
      fresh !== ended,
      again,
      reviewers(g).length,
      reviewers(g)[1]?.brief.includes(FINDING.body),
      g.standsAt(fresh),
    ]).toEqual([true, fresh, 2, true, second.commit] as never);
  });

  test("after the Reviewer posts and ends, the same head and round again answer it, start nothing, send no letter and keep one round", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const ended = reviewerOf(await assigned(lead, offered, 1, KEEP));
    await posted(g.tendOf(ended), offered.commit, "changes", [FINDING]);
    await g.leave(ended, { kind: "person" });
    const again = reviewerOf(await assigned(lead, offered, 1, KEEP));
    const rounds = (
      (await keptOf(lead)) as { readonly rounds: readonly Json[] }
    ).rounds;
    expect([again, reviewers(g).length, g.record().mails, rounds]).toEqual([
      ended,
      1,
      [],
      [
        {
          head: offered.commit,
          round: 1,
          review: {
            verdict: "changes",
            summary: "Ran the shelf tests.",
            findings: [FINDING],
          },
        },
      ],
    ] as never);
  });

  test("a new head whose letter is refused keeps the change and the round as they were, and a post naming the old head is received", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, RECEIVE));
    g.breakOnce("mail", 0);
    const refusedNow = await assigned(
      lead,
      g.offer(REMOTE),
      1,
      RECEIVE,
      "Something else.",
    );
    const kept = await keptOf(lead);
    const left = await posted(g.tendOf(reviewer), first.commit, "approve", []);
    expect([kindOf(refusedNow), kept, left, received.length]).toEqual([
      "unreachable",
      {
        reviewer,
        change: changeAt(first),
        rounds: [{ head: first.commit, round: 1, review: null }],
      },
      done("received", 1),
      1,
    ] as never);
  });

  test("a start whose Reviewer was not kept holds off another caller until it is lost, and then one new Reviewer starts", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    const offered = g.offer(REMOTE);
    g.breakOnce({ keep: "review" }, 2);
    const lost = await assigned(lead, offered, 1, KEEP);
    const held = await assigned(other, offered, 1, KEEP);
    g.clock.advance(LOST_MS);
    const taken = reviewerOf(await assigned(other, offered, 1, KEEP));
    const again = reviewerOf(await assigned(lead, offered, 1, KEEP));
    expect([
      kindOf(lost),
      why(held),
      again,
      reviewers(g).length,
      g.standsAt(taken),
    ]).toEqual([
      "unreachable",
      startingWords("shelf"),
      taken,
      2,
      offered.commit,
    ] as never);
  });
});

type Step = "moveReading" | "unpromise" | "assign" | "start";

type Around = "before" | "after";

/** From here on review.assign stands still right before or right after one of its steps, until it is let go. */
const standsStillAt = (g: Garden, step: Step, around: Around) => {
  const there = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const still = async (): Promise<void> => {
    there.resolve();
    await gate.promise;
  };
  const slowed = (tend: Tend): Tend => ({
    ...tend,
    [step]: async (...given: readonly unknown[]): Promise<Answer> => {
      if (around === "before") await still();
      const answer = await (
        tend[step] as (...given: readonly unknown[]) => Promise<Answer>
      )(...given);
      if (around === "after") await still();
      return answer;
    },
  });
  g.swap({
    kind: "toolkit",
    toolkit: assigningWith((tend, input) =>
      review.tools.assign.call(slowed(tend), input),
    ),
  });
  return {
    there: there.promise,
    goesOn: () => {
      g.swap({ kind: "toolkit", toolkit: review });
      gate.resolve();
    },
  };
};

const restarts = (g: Garden): void => {
  g.swap({ kind: "toolkit", toolkit: startedAgain() });
  g.restart();
};

const letters = (g: Garden, reviewer: TendyId): readonly string[] =>
  g
    .record()
    .mails.filter((one) => one.to === reviewer)
    .map((one) => one.body);

/** A Reviewer that approved a first head and stands by for the next. */
const standingBy = async (then: Receiver = KEEP) => {
  const g = planted();
  const lead = g.wear("lead");
  const first = g.offer(REMOTE);
  const reviewer = reviewerOf(await assigned(lead, first, 1, then));
  await posted(g.tendOf(reviewer), first.commit, "approve", []);
  return { g, lead, first, reviewer, next: g.offer(REMOTE) };
};

/** Tend cuts the call that gives the round at one of its steps, as on a machine too busy to answer. */
const cutAt = async (
  g: Garden,
  step: Step,
  around: Around,
  give: () => Promise<Answer>,
): Promise<void> => {
  const slow = standsStillAt(g, step, around);
  const cut = give();
  await slow.there;
  g.clock.advance(TOOL_DEADLINE_MS);
  expect(why(await cut)).toContain("cancelled");
  slow.goesOn();
  await g.settle();
};

const STEPS: readonly (readonly [Step, Around])[] = [
  ["moveReading", "before"],
  ["moveReading", "after"],
  ["unpromise", "before"],
  ["unpromise", "after"],
  ["assign", "before"],
  ["assign", "after"],
];

describe("a round that is kept reaches its Reviewer once", () => {
  test.each(STEPS)(
    "cut at %s, %s it, the round given again reaches the Reviewer at its head, and a third time sends nothing",
    async (step, around) => {
      const { g, lead, reviewer, next } = await standingBy();
      const give = () => assigned(lead, next, 2, KEEP);
      await cutAt(g, step, around, give);
      expect(reviewerOf(await give())).toBe(reviewer);
      expect(reviewerOf(await give())).toBe(reviewer);
      expect([
        letters(g, reviewer).length,
        letters(g, reviewer)[0]?.includes(next.commit),
        g.standsAt(reviewer),
        getTendy(lead.roster(), reviewer)?.owing,
        g.promised(reviewer),
        reviewers(g).length,
      ]).toEqual([1, true, next.commit, "open", [], 1] as never);
      expect(
        (await posted(g.tendOf(reviewer), next.commit, "approve", [])).kind,
      ).toBe("done");
    },
  );

  test.each(STEPS)(
    "two calls at once, the first slow at %s, %s it, send one letter",
    async (step, around) => {
      const { g, lead, reviewer, next } = await standingBy();
      const slow = standsStillAt(g, step, around);
      const first = assigned(lead, next, 2, KEEP);
      await slow.there;
      const second = assigned(lead, next, 2, KEEP);
      slow.goesOn();
      expect([reviewerOf(await first), reviewerOf(await second)]).toEqual([
        reviewer,
        reviewer,
      ]);
      expect(letters(g, reviewer)).toHaveLength(1);
    },
  );

  test("a call that waits for one Tend cut sends nothing more where that letter still came, though Tend has not counted it yet", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const before = getTendy(lead.roster(), reviewer)!;
    const slow = standsStillAt(g, "assign", "after");
    const cut = assigned(lead, next, 2, KEEP);
    await slow.there;
    g.clock.advance(TOOL_DEADLINE_MS);
    expect(why(await cut)).toContain("cancelled");
    g.roster.put(before);
    const again = assigned(lead, next, 2, KEEP);
    slow.goesOn();
    expect(reviewerOf(await again)).toBe(reviewer);
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("while a letter hangs, the same round is answered for at once and a newer head goes out, each once", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    g.swap({ kind: "toolkit", toolkit: LETTERS_HANG });
    const hangs = assigned(lead, next, 2, KEEP);
    await g.settle();
    g.clock.advance(TOOL_DEADLINE_MS);
    expect(why(await hangs)).toContain("cancelled");
    g.swap({ kind: "toolkit", toolkit: review });
    expect(reviewerOf(await assigned(lead, next, 2, KEEP))).toBe(reviewer);
    expect(letters(g, reviewer)).toEqual([]);
    const newest = g.offer(REMOTE);
    expect(reviewerOf(await assigned(lead, newest, 3, KEEP))).toBe(reviewer);
    await assigned(lead, newest, 3, KEEP);
    expect(letters(g, reviewer)).toHaveLength(1);
    expect(letters(g, reviewer)[0]).toContain(newest.commit);
  });

  test("of two calls at once, the second gives the round where the first one's letter is refused", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const slow = standsStillAt(g, "assign", "before");
    g.breakOnce("mail", 0);
    const first = assigned(lead, next, 2, KEEP);
    await slow.there;
    const second = assigned(lead, next, 2, KEEP);
    slow.goesOn();
    expect(kindOf(await first)).toBe("unreachable");
    expect(reviewerOf(await second)).toBe(reviewer);
    expect(letters(g, reviewer)).toHaveLength(1);
    expect(await keptOf(lead)).toMatchObject({ rounds: [{}, { round: 2 }] });
  });

  test.each(["moveReading", "unpromise", "assign"] as const)(
    "a round whose %s breaks off with an error is given at the next try, once",
    async (step) => {
      const { g, lead, reviewer, next } = await standingBy();
      const give = () => assigned(lead, next, 2, KEEP);
      const breaks = async (): Promise<Answer> => {
        throw new Error("git was stopped");
      };
      g.swap({
        kind: "toolkit",
        toolkit: assigningWith((tend, input) =>
          review.tools.assign.call({ ...tend, [step]: breaks }, input),
        ),
      });
      expect(why(await give())).toContain("git was stopped");
      g.swap({ kind: "toolkit", toolkit: review });
      await give();
      await give();
      expect(letters(g, reviewer)).toHaveLength(1);
    },
  );

  test("a look at a round another call gives at that moment does not wait for it", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const slow = standsStillAt(g, "assign", "before");
    const first = assigned(lead, next, 2, KEEP);
    await slow.there;
    const looked = await lead.call("seam.look", {
      reviewer,
      head: next.commit,
      round: 2,
    });
    expect(looked.kind).toBe("done");
    slow.goesOn();
    await first;
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("cut before its letter, a round is given after Tend started again; cut after it, it is not given twice", async () => {
    for (const around of ["before", "after"] as const) {
      const { g, lead, reviewer, next } = await standingBy();
      const give = () => assigned(lead, next, 2, KEEP);
      await cutAt(g, "assign", around, give);
      restarts(g);
      await give();
      restarts(g);
      await give();
      expect(letters(g, reviewer)).toHaveLength(1);
    }
  });

  test("a Reviewer ended and restored, whose work Tend counts from nothing, is not given the round again at each start of Tend", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP);
    await give();
    for (let start = 0; start < 3; start++) {
      g.roster.put({
        ...getTendy(g.roster.roster(), reviewer)!,
        owing: "nothing",
        generation: 0,
      });
      restarts(g);
      await give();
    }
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("a second try cut too leaves the round for the third", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP);
    await cutAt(g, "moveReading", "before", give);
    await cutAt(g, "unpromise", "after", give);
    expect(letters(g, reviewer)).toEqual([]);
    await give();
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("cut while its checkout moves, a Reviewer still says it waits for the next head", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    await cutAt(g, "moveReading", "before", () =>
      assigned(lead, next, 2, KEEP),
    );
    expect(g.promised(reviewer).map((one) => one.words)).toEqual([
      STANDS_BY_APPROVED,
    ]);
  });

  test("a letter refused at the second try is refused in words and keeps the round, which the next try gives", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP);
    await cutAt(g, "unpromise", "after", give);
    g.breakOnce("mail", 0);
    expect(kindOf(await give())).toBe("unreachable");
    expect(await keptOf(lead)).toMatchObject({ rounds: [{}, { round: 2 }] });
    expect(reviewerOf(await give())).toBe(reviewer);
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("a round whose letter is refused leaves what is known of the one before it: a Reviewer let rest there is not woken", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      owing: "nothing",
      result: {
        id: "r-rest" as ResultId,
        outcome: "stopped",
        words: "The person let it rest.",
        at: stampOf(g.clock.now()),
      },
    });
    g.breakOnce("mail", 0);
    expect(kindOf(await assigned(lead, g.offer(REMOTE), 2, KEEP))).toBe(
      "unreachable",
    );
    await assigned(lead, first, 1, KEEP);
    expect(letters(g, reviewer)).toEqual([]);
  });

  test("a letter that waits for its Reviewer, as while it compacts its context, is on its way: the round stays, and it is not sent again", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    g.swap({
      kind: "toolkit",
      toolkit: assigningWith((tend, input) =>
        review.tools.assign.call(
          {
            ...tend,
            assign: async (...letter) => {
              const sent = await tend.assign(...letter);
              return sent.kind === "done"
                ? queued(
                    `${reviewer} to finish compacting its context`,
                    "tendy",
                  )
                : sent;
            },
          },
          input,
        ),
      ),
    });
    expect(reviewerOf(await assigned(lead, next, 2, KEEP))).toBe(reviewer);
    expect(reviewerOf(await assigned(lead, next, 2, KEEP))).toBe(reviewer);
    expect([letters(g, reviewer).length, g.standsAt(reviewer)]).toEqual([
      1,
      next.commit,
    ]);
  });

  test("a Reviewer in a turn on an earlier round is given the next one once, and is told its checkout was not moved", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      state: { kind: "working", verb: "reading", silentFor: null },
    });
    const next = g.offer(REMOTE);
    const give = () => assigned(lead, next, 2, KEEP);
    await cutAt(g, "assign", "before", give);
    await give();
    await give();
    expect(letters(g, reviewer)).toHaveLength(1);
    expect(letters(g, reviewer)[0]).toContain("was not moved");
    expect(g.standsAt(reviewer)).toBe(first.commit);
  });

  test("new terms at the same head, cut on their way, reach the Reviewer as they were first given", async () => {
    const { g, lead, first, reviewer } = await standingBy();
    const give = (against: string, terms: string) =>
      assigned(lead, first, 2, KEEP, against, terms);
    await cutAt(g, "assign", "before", () => give("Hold jars.", "terms B"));
    await give("Hold lids.", "terms C");
    expect(letters(g, reviewer)).toHaveLength(1);
    expect(letters(g, reviewer)[0]).toContain("Hold jars.");
    expect(await keptOf(lead)).toMatchObject({
      rounds: [{}, { round: 2, revision: "terms B", review: null }],
    });
  });

  test("a round another head took the place of meanwhile is never sent, only the newest", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    await cutAt(g, "assign", "before", () => assigned(lead, next, 2, KEEP));
    const newest = g.offer(REMOTE);
    await cutAt(g, "assign", "before", () => assigned(lead, newest, 3, KEEP));
    await assigned(lead, next, 2, KEEP);
    expect(letters(g, reviewer)).toEqual([]);
    await assigned(lead, newest, 3, KEEP);
    expect(letters(g, reviewer)).toHaveLength(1);
    expect(letters(g, reviewer)[0]).toContain(newest.commit);
    expect(g.standsAt(reviewer)).toBe(newest.commit);
  });

  test("where the Reviewer ended after the cut, one new Reviewer starts with the round, and gets no letter besides", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP);
    await cutAt(g, "assign", "before", give);
    await g.leave(reviewer, { kind: "person" });
    const fresh = reviewerOf(await give());
    expect(reviewerOf(await give())).toBe(fresh);
    expect([
      reviewers(g).length,
      reviewers(g)[1]?.brief.includes(next.commit),
      letters(g, fresh),
      letters(g, reviewer),
    ]).toEqual([2, true, [], []] as never);
  });

  test.each(["before", "after"] as const)(
    "a start cut right %s it is asked for again under the same key: one Reviewer, with one brief and no letter",
    async (around) => {
      const g = planted();
      const lead = g.wear("lead");
      const first = g.offer(REMOTE);
      const give = () => assigned(lead, first, 1, KEEP);
      await cutAt(g, "start", around, give);
      const reviewer = reviewerOf(await give());
      expect(reviewerOf(await give())).toBe(reviewer);
      expect([
        reviewers(g).length,
        g.standsAt(reviewer),
        letters(g, reviewer),
      ]).toEqual([1, first.commit, []] as never);
    },
  );
});

/** What the released version, Tend 0.0.25, reads and writes of an assignment. It refuses a record with one field more. */
const released = struct({
  key: text,
  role: text,
  change: struct({
    repository: text,
    base: text,
    head: text,
    from: json,
  }),
  against: text,
  then: json,
  reviewer: nullable(text),
  starts: whole,
  starting: json,
  receiving: json,
  rounds: legacyRounds,
});

/** Runs with review's own store, as review of any version would. */
const inStore = async (
  g: Garden,
  work: (tend: Tend) => Promise<Json>,
): Promise<Json> => {
  const looks = {
    ...review,
    tools: {
      ...review.tools,
      look: {
        says: "Reads and writes review's store.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend: Tend) => done("seen", await work(tend)),
      },
    },
  } as typeof review;
  g.swap({ kind: "toolkit", toolkit: looks });
  const seen = await g.press(g.home).call("review.look", {});
  g.swap({ kind: "toolkit", toolkit: review });
  if (seen.kind !== "done") throw new Error(why(seen));
  return seen.done["seen"]!;
};

describe("a round an earlier version kept and never delivered", () => {
  /** The earlier version kept round 2 and was cut before its letter, and took back what its Reviewer stood by for. */
  const stuck = async (then: Receiver = KEEP) => {
    const at = await standingBy(then);
    await strand(at.g, at.next, 2);
    const look = () =>
      at.lead.call("seam.look", {
        reviewer: at.reviewer,
        head: at.next.commit,
        round: 2,
      });
    return { ...at, look };
  };

  const strand = async (g: Garden, offered: Offered, round: number) => {
    await earlierWrite(g, (record, rounds) => ({
      ...record,
      change: changeAt(offered),
      rounds: [
        ...rounds,
        { head: offered.commit, round, review: null, answered: null },
      ],
    }));
  };

  test("the next look gives it to its Reviewer with no new round, and later looks and another start of Tend send nothing more", async () => {
    const { g, lead, reviewer, next, look } = await stuck();
    expect((await look()).kind).toBe("done");
    expect((await look()).kind).toBe("done");
    restarts(g);
    expect((await look()).kind).toBe("done");
    expect([
      letters(g, reviewer).length,
      letters(g, reviewer)[0]?.includes(next.commit),
      g.standsAt(reviewer),
      getTendy(lead.roster(), reviewer)?.owing,
    ]).toEqual([1, true, next.commit, "open"] as never);
    expect(await keptOf(lead)).toMatchObject({
      rounds: [{ round: 1 }, { round: 2, review: null }],
    });
  });

  test("given again with review.assign it reaches its Reviewer once as well", async () => {
    const { g, lead, reviewer, next } = await stuck();
    await assigned(lead, next, 2, KEEP);
    await assigned(lead, next, 2, KEEP);
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("a look is not where a round is reviewed, gave way to a newer one, was never kept, or its Reviewer ended", async () => {
    const { g, lead, first, reviewer, next, look } = await stuck();
    const lookAt = (head: string, round: number) =>
      lead.call("seam.look", { reviewer, head, round });
    await lookAt(first.commit, 1);
    await lookAt(next.commit, 3);
    expect(letters(g, reviewer)).toEqual([]);
    await look();
    await posted(g.tendOf(reviewer), next.commit, "approve", []);
    await look();
    const newest = g.offer(REMOTE);
    await strand(g, newest, 3);
    await look();
    expect(letters(g, reviewer)).toHaveLength(1);
    await g.leave(reviewer, { kind: "person" });
    expect((await lookAt(newest.commit, 3)).kind).toBe("done");
    expect([letters(g, reviewer).length, reviewers(g).length]).toEqual([1, 1]);
  });

  /** A Reviewer's first round, as an earlier version started it. */
  const startedEarlier = async (then: Receiver = KEEP) => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, then));
    await inStore(g, async (tend) => {
      await tend.store.remove("letter/shelf");
      return null;
    });
    const look = (head: string, round: number) =>
      lead.call("seam.look", { reviewer, head, round });
    return { g, lead, first, reviewer, look };
  };

  test("a Reviewer that still owes the round has its letter and gets no second one", async () => {
    const { g, reviewer, look } = await stuck();
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      owing: "open",
    });
    await look();
    expect(letters(g, reviewer)).toEqual([]);
  });

  test("a Reviewer whose first round the person let rest, with nothing left yet, is not woken", async () => {
    const { g, first, reviewer, look } = await startedEarlier();
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      owing: "nothing",
    });
    expect((await look(first.commit, 1)).kind).toBe("done");
    expect(letters(g, reviewer)).toEqual([]);
  });

  test("a Reviewer whose round is reviewed is not given it again", async () => {
    const { g, first, reviewer, look } = await startedEarlier();
    await posted(g.tendOf(reviewer), first.commit, "approve", []);
    await look(first.commit, 1);
    expect(letters(g, reviewer)).toEqual([]);
  });

  test("a Reviewer whose review waits at the round's head is left waiting; one that waited at an earlier head is given the round", async () => {
    const { g, first, reviewer, look } = await startedEarlier(RECEIVE);
    waits.why = "Its checks are still running.";
    expect(
      why(await posted(g.tendOf(reviewer), first.commit, "approve", [])),
    ).toBe(waits.why);
    await look(first.commit, 1);
    expect(letters(g, reviewer)).toEqual([]);
    const next = g.offer(REMOTE);
    await strand(g, next, 2);
    await look(next.commit, 2);
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("a Reviewer an earlier version started in place of one that ended has the round as its brief, whatever was noted of the one before", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP);
    await cutAt(g, "assign", "before", give);
    const noted = await inStore(g, (tend) => tend.store.get("letter/shelf"));
    await g.leave(reviewer, { kind: "person" });
    const fresh = reviewerOf(await give());
    await inStore(g, async (tend) => {
      await tend.store.put("letter/shelf", noted);
      return null;
    });
    await give();
    expect(letters(g, fresh)).toEqual([]);
  });

  test("a Reviewer let rest after its letter came is not woken by later looks", async () => {
    const { g, reviewer, look } = await stuck();
    await look();
    restarts(g);
    g.roster.put({
      ...getTendy(g.roster.roster(), reviewer)!,
      owing: "nothing",
    });
    await look();
    expect(letters(g, reviewer)).toHaveLength(1);
  });

  test("a Tendy review never gave a change is refused in words", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = idOf(g.wear("reviewer"));
    expect(
      why(
        await lead.call("seam.look", { reviewer: other, head: BASE, round: 1 }),
      ),
    ).toBe(notAssignedWords(other));
  });

  test("the released version still reads the record after a cut, after the letter and after the review, and what it writes back is read here", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const give = () => assigned(lead, next, 2, KEEP, "Hold jars.", "terms B");
    const readByReleased = async (): Promise<string> =>
      decodeWith(
        released,
        await inStore(g, (tend) => tend.store.get("assigned/shelf")),
      ).kind;
    await cutAt(g, "unpromise", "after", give);
    const read = [await readByReleased()];
    await give();
    read.push(await readByReleased());
    await posted(g.tendOf(reviewer), next.commit, "approve", []);
    read.push(await readByReleased());
    expect(read).toEqual(["decoded", "decoded", "decoded"]);
    const newest = g.offer(REMOTE);
    await strand(g, newest, 3);
    await assigned(lead, newest, 3, KEEP);
    await assigned(lead, newest, 3, KEEP);
    expect(letters(g, reviewer)).toHaveLength(2);
  });
});

describe("review.post is the Reviewer's one way out", () => {
  test("its words say a finding is one example of a kind of mistake, and that it names the kind and every place it holds", () => {
    expect(review.tools.post.says).toContain(
      "A finding is one example of a kind of mistake: ask what made it possible, and name in its body that kind and every place in the change where it holds.",
    );
  });

  const onChange = async (then: Receiver) => {
    const g = planted();
    const lead = g.wear("lead");
    const offered = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, offered, 1, then));
    return { g, lead, offered, reviewer, as: g.tendOf(reviewer) };
  };

  for (const then of [KEEP, RECEIVE]) {
    test(`the assigned Reviewer submits its own review for ${then.kind}`, async () => {
      const { g, lead, offered, reviewer, as } = await onChange(then);
      const head = offered.commit;
      const input = {
        head,
        verdict: "approve",
        summary: "Read the change.",
        findings: [],
      };
      const choice = await pressAsReviewer(g, SEAM, reviewer, {
        tool: "review.post",
        input,
      });
      expect(await keptOf(lead)).toMatchObject({
        rounds: [{ head, round: 1, review: null }],
      });
      expect(received).toEqual([]);
      expect([kindOf(choice), why(choice)]).toEqual([
        "denied",
        "Ask the assigned Reviewer to submit its own review.",
      ]);
      expect((await posted(as, head, "changes", [FINDING])).kind).toBe("done");
      expect(await keptOf(lead)).toMatchObject({
        rounds: [{ head, round: 1, review: { verdict: "changes" } }],
      });
    });
  }

  test("each review in the wrong shape is refused in its own words and keeps nothing", async () => {
    const { g, lead, offered, as } = await onChange(RECEIVE);
    const head = offered.commit;
    const answers = [
      await posted(as, head, "approved", []),
      await posted(as, head, "changes", []),
      await posted(as, head, "changes", [{ ...FINDING, path: " " }]),
      await posted(as, head, "changes", [{ ...FINDING, line: 0 }]),
      await posted(as, head, "changes", [{ ...FINDING, body: "" }]),
      await posted(as, head, "approve", [], "  "),
      await posted(g.wear("reviewer"), head, "approve", []),
    ];
    expect(answers.slice(1).map(why)).toEqual([
      CHANGES_NEED_FINDINGS,
      FINDING_WORDS,
      FINDING_WORDS,
      FINDING_WORDS,
      EMPTY_SUMMARY,
      NO_ASSIGNMENT,
    ]);
    expect([
      kindOf(answers[0]!),
      why(answers[0]!).includes('"approve", "changes"'),
      received,
      await keptOf(lead),
    ]).toEqual([
      "invalid",
      true,
      [],
      {
        reviewer: idOf(as),
        change: changeAt(offered),
        rounds: [{ head, round: 1, review: null }],
      },
    ] as never);
  });

  test("a head that is not the newest assigned is refused in words that say where its checkout stands now, and it stands there", async () => {
    const { g, lead, offered, reviewer, as } = await onChange(RECEIVE);
    const newer = g.offer(REMOTE);
    await assigned(lead, newer, 1, RECEIVE);
    const old = await posted(as, offered.commit, "approve", []);
    expect([kindOf(old), why(old), g.standsAt(reviewer), received]).toEqual([
      "invalid",
      notTheNewestWords(offered.commit, newer.commit),
      newer.commit,
      [],
    ] as never);
  });

  test("then receives { key, change, round, review } as the Reviewer, once: the same review again answers the same and a different one is refused in words", async () => {
    const { offered, reviewer, as } = await onChange(RECEIVE);
    const first = await posted(as, offered.commit, "changes", [FINDING]);
    const again = await posted(as, offered.commit, "changes", [FINDING]);
    const other = await posted(as, offered.commit, "approve", []);
    expect([first, again, why(other), received]).toEqual([
      done("received", 1),
      done("received", 1),
      otherReviewWords(offered.commit, 1),
      [
        {
          input: {
            key: "shelf",
            change: changeAt(offered),
            round: 1,
            review: {
              verdict: "changes",
              summary: "Ran the shelf tests.",
              findings: [FINDING],
            },
          },
          by: reviewer,
        },
      ],
    ] as never);
  });

  const pendingApproval = (as: Tend, head: string) => {
    const gate = Promise.withResolvers<void>();
    held.gate = gate.promise;
    return { first: posted(as, head, "approve", []), release: gate.resolve };
  };

  test("two posts at once while then still receives the first run then once, and the second is refused in words saying it is being received", async () => {
    const { offered, as } = await onChange(RECEIVE);
    const { first, release } = pendingApproval(as, offered.commit);
    const second = await posted(as, offered.commit, "changes", [FINDING]);
    release();
    expect([await first, why(second), received.length]).toEqual([
      done("received", 1),
      receivingWords(offered.commit, 1),
      1,
    ] as never);
  });

  test("a cancelled receipt can be retried at the tool deadline without finishing the round twice", async () => {
    const { g, offered, as } = await onChange(RECEIVE);
    const { first, release } = pendingApproval(as, offered.commit);
    expect(why(await posted(as, offered.commit, "approve", []))).toBe(
      receivingWords(offered.commit, 1),
    );
    g.clock.advance(TOOL_DEADLINE_MS);
    expect(why(await first)).toContain("cancelled");
    held.gate = null;
    const retry = await posted(as, offered.commit, "changes", [FINDING]);
    release();
    expect(retry).toEqual(done("received", 1));
    expect(why(await posted(as, offered.commit, "approve", []))).toBe(
      otherReviewWords(offered.commit, 1),
    );
  });

  for (const change of ["new head", "new round at the same head"] as const) {
    test(`a delayed post for the previous assignment cannot finish a ${change}`, async () => {
      const { g, lead, offered, reviewer, as } = await onChange(RECEIVE);
      const { first, release } = pendingApproval(as, offered.commit);
      expect(why(await posted(as, offered.commit, "approve", []))).toBe(
        receivingWords(offered.commit, 1),
      );
      const next = change === "new head" ? g.offer(REMOTE) : offered;
      const round = change === "new head" ? 1 : 2;
      await assigned(lead, next, round, RECEIVE);
      release();
      expect(await first).toEqual(done("received", 1));
      expect(getTendy(lead.roster(), reviewer)?.owing).toBe("open");
      expect(await posted(as, next.commit, "approve", [])).toEqual(
        done("received", round),
      );
      expect(getTendy(lead.roster(), reviewer)?.owing).toBe("nothing");
    });
  }

  test("a transient failure saving a receipt retries only the local write", async () => {
    const { g, offered, as } = await onChange(RECEIVE);
    g.breakOnce({ keep: "review" }, 1);
    const first = await posted(as, offered.commit, "approve", []);
    const again = await posted(as, offered.commit, "approve", []);
    expect([first, again, received.length]).toEqual([
      done("received", 1),
      done("received", 1),
      1,
    ] as never);
  });

  test("a refusal from then reaches the Reviewer and keeps nothing, and the next post is received", async () => {
    const { lead, offered, as } = await onChange(RECEIVE);
    refusing.now = true;
    const refusedNow = await posted(as, offered.commit, "approve", []);
    const keptMeanwhile = await keptOf(lead);
    refusing.now = false;
    const again = await posted(as, offered.commit, "approve", []);
    expect([
      why(refusedNow),
      (keptMeanwhile as { readonly rounds: readonly Json[] }).rounds,
      again,
    ]).toEqual([
      "the seam is not ready",
      [{ head: offered.commit, round: 1, review: null }],
      done("received", 1),
    ] as never);
  });

  test("with then null the review is kept and left as the Reviewer's result", async () => {
    const { lead, offered, reviewer, as } = await onChange(KEEP);
    const left = await posted(as, offered.commit, "approve", []);
    const result = getTendy(lead.roster(), reviewer)?.result;
    expect([
      kindOf(left),
      [result?.outcome, result?.words],
      ((await keptOf(lead)) as { readonly rounds: readonly Json[] }).rounds,
    ]).toEqual([
      "done",
      ["approve", "Ran the shelf tests."],
      [
        {
          head: offered.commit,
          round: 1,
          review: {
            verdict: "approve",
            summary: "Ran the shelf tests.",
            findings: [],
          },
        },
      ],
    ] as never);
  });

  test("a review kept whose result could not be left is left by the same post again", async () => {
    const { g, lead, offered, reviewer, as } = await onChange(KEEP);
    g.breakOnce("leaveResult", 0);
    const broke = await posted(as, offered.commit, "approve", []);
    const owedBetween = getTendy(lead.roster(), reviewer)?.owing;
    const again = await posted(as, offered.commit, "approve", []);
    const entry = getTendy(lead.roster(), reviewer);
    expect([
      kindOf(broke),
      owedBetween,
      kindOf(again),
      entry?.owing,
      [entry?.result?.outcome, entry?.result?.words],
    ]).toEqual([
      "unreachable",
      "open",
      "done",
      "nothing",
      ["approve", "Ran the shelf tests."],
    ] as never);
  });

  test("garden.leaveResult from a Reviewer is refused in words naming review.post", async () => {
    const { as } = await onChange(KEEP);
    const left = await as.leaveResult("approved", "Fine.");
    expect([kindOf(left), why(left)]).toEqual([
      "denied",
      "the result your work owes is left with review.post, in that call, and no other way",
    ]);
  });
});

describe("a Reviewer that posted stands by for the next head, through review's promise", () => {
  test("an approving post promises the Reviewer the next head, a post asking changes says so, and the next head given ends it", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    const before = g.promised(reviewer);
    await posted(g.tendOf(reviewer), first.commit, "approve", []);
    const approved = g.promised(reviewer).map((one) => one.words);
    const second = g.offer(REMOTE);
    await assigned(lead, second, 2, KEEP);
    const given = g.promised(reviewer);
    await posted(g.tendOf(reviewer), second.commit, "changes", [FINDING]);
    expect([
      before,
      approved,
      given,
      g.promised(reviewer).map((one) => one.words),
    ]).toEqual([[], [STANDS_BY_APPROVED], [], [STANDS_BY_CHANGES]] as never);
  });

  test("its line reads as one sentence", () => {
    expect(
      [STANDS_BY_APPROVED, STANDS_BY_CHANGES].map((forStep) =>
        workWords({ kind: "waits", forStep }),
      ),
    ).toEqual([
      "waits for the next commit, as it approved this one",
      "waits for the next commit, as it asked for changes to this one",
    ]);
  });

  const seen = (lead: Tend, reviewer: TendyId, head: string, round: number) =>
    lead.call("seam.look", { reviewer, head, round });

  const reads = (g: Garden, reviewer: TendyId, state: WorkState): void =>
    g.roster.put({ ...getTendy(g.roster.roster(), reviewer)!, state });

  test("a wait that ran out is promised again at the next look, and one that still holds is left as it is", async () => {
    const { g, lead, first, reviewer } = await standingBy();
    const until = () =>
      g.promised(reviewer).map((one) => Date.parse(one.until));
    const [promised] = until();
    g.clock.advance(DAY);
    reads(g, reviewer, { kind: "waits", forStep: STANDS_BY_APPROVED });
    await seen(lead, reviewer, first.commit, 1);
    const holding = until();
    reads(g, reviewer, { kind: "idle" });
    await seen(lead, reviewer, first.commit, 1);
    expect([holding, until()]).toEqual([[promised!], [promised! + DAY]]);
    expect(letters(g, reviewer)).toEqual([]);
  });

  test("a next round given while a look says its change is open leaves it waiting for nothing", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    const there = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    g.swap({
      kind: "toolkit",
      toolkit: WAITS_SLOWLY(async () => {
        there.resolve();
        await gate.promise;
      }),
    });
    const looks = lead.call("seam.follow", { open: true });
    await there.promise;
    const given = assigned(lead, next, 2, KEEP);
    // Room for the whole call, were it not to wait its turn.
    for (let turn = 0; turn < 20; turn += 1) await g.settle();
    gate.resolve();
    await looks;
    expect(reviewerOf(await given)).toBe(reviewer);
    expect(g.promised(reviewer)).toEqual([]);
  });

  test.each([false, true])(
    "a busy wait followed with open=%s settles with the right wait",
    async (open) => {
      const { g, lead, reviewer } = await standingBy();
      const there = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      g.swap({
        kind: "toolkit",
        toolkit: WAITS_SLOWLY(async () => {
          there.resolve();
          await gate.promise;
        }),
      });
      const waiting = lead.call("seam.follow", { open: true });
      await there.promise;
      expect((await lead.call("seam.follow", { open })).kind).toBe("done");
      gate.resolve();
      expect((await waiting).kind).toBe("done");
      expect(g.promised(reviewer).map((one) => one.words)).toEqual(
        open ? [STANDS_BY_APPROVED] : [],
      );
    },
  );

  test.each([false, true])(
    "follow with open=%s during the next checkout returns without blocking it",
    async (open) => {
      const { g, lead, reviewer, next } = await standingBy();
      const cleared: number[] = [];
      g.swap({
        kind: "toolkit",
        toolkit: assigningWith((tend, input) =>
          review.tools.assign.call(
            {
              ...tend,
              moveReading: async (...args) => {
                expect(
                  (await tend.call("review.follow", { key: input.key, open }))
                    .kind,
                ).toBe("done");
                cleared.push(g.promised(reviewer).length);
                return tend.moveReading(...args);
              },
            },
            input,
          ),
        ),
      });
      expect(reviewerOf(await assigned(lead, next, 2, KEEP))).toBe(reviewer);
      expect(cleared).toEqual([open ? 1 : 0]);
      expect(g.promised(reviewer)).toEqual([]);
      expect(g.standsAt(reviewer)).toBe(next.commit);
    },
  );

  test("a look is answered at once while a letter hangs", async () => {
    const { g, lead, reviewer, next } = await standingBy();
    g.swap({ kind: "toolkit", toolkit: LETTERS_HANG });
    const hangs = assigned(lead, next, 2, KEEP);
    await g.settle();
    expect((await lead.call("seam.follow", { open: true })).kind).toBe("done");
    expect(g.promised(reviewer)).toEqual([]);
    g.clock.advance(TOOL_DEADLINE_MS);
    await hangs;
  });

  test.each([
    "approved, waits for the next head",
    "asked for changes, waits for the next head",
  ])(
    "a Reviewer an earlier version left waiting for “%s” still gets its checkout moved with the next round",
    async (forStep) => {
      const { g, lead, reviewer, next } = await standingBy();
      reads(g, reviewer, { kind: "waits", forStep });
      await assigned(lead, next, 2, KEEP);
      expect(g.standsAt(reviewer)).toBe(next.commit as CommitId);
    },
  );
});

describe("review.reviewed reads the kept reviews", () => {
  test("it answers each head and round with its review in order, after the Reviewer ends, and null for a key never assigned", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = g.offer(REMOTE);
    const reviewer = reviewerOf(await assigned(lead, first, 1, KEEP));
    await posted(g.tendOf(reviewer), first.commit, "changes", [FINDING]);
    const second = g.offer(REMOTE);
    await assigned(lead, second, 1, KEEP);
    await posted(g.tendOf(reviewer), second.commit, "approve", []);
    await g.leave(reviewer, { kind: "person" });
    const never = await lead.call("review.reviewed", { key: "lamp" });
    expect([await keptOf(lead), never]).toEqual([
      {
        reviewer,
        change: changeAt(second),
        rounds: [
          {
            head: first.commit,
            round: 1,
            review: {
              verdict: "changes",
              summary: "Ran the shelf tests.",
              findings: [FINDING],
            },
          },
          {
            head: second.commit,
            round: 1,
            review: {
              verdict: "approve",
              summary: "Ran the shelf tests.",
              findings: [],
            },
          },
        ],
      },
      done("reviewed", null),
    ] as never);
  });
});
