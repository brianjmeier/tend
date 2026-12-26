import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  done,
  isRecord,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import branch from "../branch/index";
import github from "../github/index";
import {
  answer,
  armsOf,
  detailOf,
  filesOf,
  GRAPHQL,
  kindOf,
  ok,
  pull,
  onGitHub,
  startOf,
  TEND,
  why,
  showsPull,
  isListing,
  listsOpen,
  readsSent,
  type Answered,
  status,
} from "../github/fixtures";
import { allSent, doneOf, graphqlOk, ONE, PROOF, REST } from "./fixtures";
import pr from "./index";
import { keyOf } from "./record";
import { WATCH_LOOK_MS } from "./watch";
import { branchKey } from "./agreement";
import { OPEN_PULLS_LOOK_MS } from "./open-pulls";
import { AFTERS_LOOK_MS } from "./until";
import { keepOurReview } from "./agreeing";
import { LISTED_SHORT } from "./hazards";
import { MOST_FILE_PAGES } from "./reads";
import {
  NOT_YET,
  notYetWords,
  ONLY_THE_PERSON,
  unreadWords,
  YES,
  yesKey,
} from "./yes";

const REMOTE = "https://github.com/o/r.git";

const LINK = "https://github.com/o/r/pull/1";

// pr with one more tool, which keeps a hold on the pull request as an earlier version wrote it.
const EARLIER = {
  ...pr,
  tools: {
    ...pr.tools,
    plantHold: {
      says: "Keeps a hold as it was once kept.",
      input: { set: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly set: string }) => {
        const set = JSON.parse(input.set) as Json;
        await tend.store.update(keyOf(ONE), (raw) =>
          isRecord(raw)
            ? {
                ...raw,
                blocked: {
                  blocks: [set],
                  proofs: [],
                  unmet: [isRecord(set) ? (set.block ?? null) : null],
                  judgedAt: null,
                  drafted: false,
                  requeue: false,
                  requeueMethod: null,
                  merged: [],
                  noted: null,
                  answeredNo: [],
                },
              }
            : raw,
        );
        return done("kept", true);
      },
    },
    plantNewer: {
      says: "Keeps an agreement as a later version would write it.",
      input: { branch: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly branch: string }) => {
        await tend.store.put(branchKey("o", "r", input.branch), {
          version: "later",
        });
        return done("kept", true);
      },
    },
    plantReview: {
      says: "Says where the garden's own Reviewer stands, as Build and land does.",
      input: { branch: "string", head: "string", kind: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: {
          readonly branch: string;
          readonly head: string;
          readonly kind: "asked" | "accepted";
        },
      ) => {
        await keepOurReview(
          tend,
          { owner: "o", repo: "r", branch: input.branch },
          { kind: input.kind, head: input.head, round: 1, by: "t-2" },
        );
        return done("kept", true);
      },
    },
  },
} as typeof pr;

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

const role = roleWith(
  "fixer",
  Object.keys(EARLIER.tools).map((name) => `pr.${name}`),
);

// Reads in the garden and holds no tool of pr.
const reader = roleWith("reader", ["branch.status"]);

const LOOK = {
  why: "choice",
  what: "a new look for the shelf",
  look: "the demo at the top of the pull request",
  files: ["docs/**"],
} as const;

type Shows = {
  readonly draft?: boolean;
  readonly closed?: boolean;
  readonly approved?: boolean;
  readonly autoMerge?: boolean;
  readonly requested?: readonly string[];
  readonly files?: readonly string[];
  readonly more?: boolean;
  readonly renamed?: boolean;
  readonly queue?: "open" | "joined";
  /** What GitHub logged of its arming so far, oldest first. */
  readonly arms?: readonly string[];
  readonly labels?: readonly string[];
};

const MIGRATION = "db/migrations/7-shelves.sql";

const startedBy = async (g: Garden, head: Tend): Promise<Tend> =>
  g.tendOf(
    String(
      doneOf(
        await head.start({
          role: "fixer",
          parent: actsFor(head.caller),
          name: "Fern",
          brief: "Fix the lid.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ).started,
    ) as TendyId,
  );

// needsYou null leaves the change with nothing agreed on it; under a head, it stands in that head's garden.
const planted = async (
  needsYou: readonly Json[] | null,
  settings: { readonly [id: string]: string | boolean } = {},
  headed = false,
) => {
  const g = garden({
    toolkits: [github, EARLIER, branch],
    roles: [role, reader],
  });
  Object.entries(settings).forEach(([id, value]) => g.choose(id, value));
  onGitHub(g.world, "t0ken");
  const fixer = headed ? await startedBy(g, g.wear("fixer")) : g.wear("fixer");
  if (fixer.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  const me: TendyId = fixer.caller.who.tendy;
  g.worktree(me, REMOTE);
  const at = { head: g.commitIn(me) };
  const shownAs = (now: Shows): Answered =>
    detailOf(
      {
        ...pull(1, 1),
        id: "PR1",
        title: "Teach the shelf to sing",
        headRefOid: at.head,
        headRefName: me,
        isDraft: now.draft ?? false,
        state: now.closed === true ? "CLOSED" : "OPEN",
        labels: {
          nodes: (now.labels ?? []).map((name) => ({ name })),
        },
        arms: armsOf(now.arms ?? []),
        files: filesOf(
          now.files ?? ["src/shelf.ts"],
          now.more,
          now.renamed === true ? "RENAMED" : "MODIFIED",
        ),
        ...(now.queue === undefined
          ? {}
          : {
              isMergeQueueEnabled: true,
              mergeQueueEntry: now.queue === "joined" ? { position: 1 } : null,
            }),
        ...(now.autoMerge === true
          ? { autoMergeRequest: { mergeMethod: "SQUASH" } }
          : {}),
        reviewRequests: {
          nodes: (now.requested ?? []).map((login) => ({
            requestedReviewer: { __typename: "User", login },
          })),
        },
        reviews: startOf(
          now.approved === false
            ? []
            : [
                {
                  id: "R9",
                  author: { __typename: "User", login: "ana" },
                  authorAssociation: "MEMBER",
                  state: "APPROVED",
                  body: "",
                  commit: { oid: at.head },
                },
              ],
        ),
      },
      { login: TEND },
    );
  const showing: { now: Shows } = { now: {} };
  const shows = (now: Shows = {}): void => {
    showing.now = now;
  };
  const failing = { now: false };
  const fails = (now: boolean): void => {
    failing.now = now;
  };
  const left = { calls: 3_999, until: "2026-01-05T10:00:00Z" };
  const leaves = (calls: number, until: number): void => {
    left.calls = calls;
    left.until = new Date(until).toISOString();
  };
  const leaving = (shown: Answered): Answered =>
    shown.kind !== "response"
      ? shown
      : {
          ...shown,
          body: new TextEncoder().encode(
            new TextDecoder()
              .decode(shown.body)
              .replace('"remaining":3999', `"remaining":${left.calls}`)
              .replace("2026-01-05T10:00:00Z", left.until),
          ),
        };
  showsPull(g.world.http, () =>
    failing.now ? status(502, [], "") : leaving(shownAs(showing.now)),
  );
  shows();
  doneOf(await fixer.call("pr.take", ONE));
  const proves = async (): Promise<void> => {
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: needsYou as Json,
        safe: [],
      }),
    );
    doneOf(
      await fixer.call("pr.proved", {
        what: PROOF,
        head: at.head,
        evidence: "12 pass",
      }),
    );
  };
  if (needsYou !== null) await proves();
  const look = async (now: Shows = {}): Promise<void> => {
    shows(now);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
  };
  const answered = new Set<string>();
  // Those open now, whoever closed the others: Tend, or the person by a press elsewhere.
  const cards = () => {
    const open = g.tendOf(g.home).openAsks();
    const ids = open.kind === "asks" ? open.asks.map((one) => one.ask) : [];
    return g
      .record()
      .asks.filter((one) => one.key === yesKey(ONE) && ids.includes(one.id));
  };
  const says = async (label: string): Promise<void> => {
    const card = cards()[0]!;
    shows();
    await g.answer(card.id, label);
    answered.add(card.id);
  };
  // GitHub lists a file by the id of its content, which a rebase keeps and an edit changes.
  const lists = (id: string, sql = "drop table shelf;"): void => {
    const lines = sql.split("\n");
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1/files?per_page=100&page=1`,
      ok([
        {
          filename: MIGRATION,
          sha: id,
          status: "added",
          additions: lines.length,
          deletions: 0,
          patch: [
            `@@ -0,0 +1,${lines.length} @@`,
            ...lines.map((line) => `+${line}`),
            "\\ No newline at end of file",
          ].join("\n"),
        },
      ]),
    );
  };
  const reviewedAs = async (kind: "asked" | "accepted"): Promise<void> => {
    doneOf(
      await g.press(g.home).call("pr.plantReview", {
        branch: me,
        head: at.head,
        kind,
      }),
    );
  };
  const merging = async (tend: Tend, now: Shows = {}) => {
    shows(now);
    return tend.call("pr.merge", {
      ...ONE,
      how: "squash",
      head: at.head,
    });
  };
  const pushes = (): void => {
    at.head = g.commitIn(me);
  };
  return {
    g,
    fixer,
    me,
    at,
    look,
    cards,
    says,
    fails,
    leaves,
    lists,
    shows,
    reviewedAs,
    merging,
    pushes,
    proves,
  };
};

const mutations = (g: Parameters<typeof allSent>[0]): readonly string[] =>
  allSent(g).flatMap((sent) => {
    const query =
      sent.url === GRAPHQL
        ? String((sent.body as { readonly query: Json }).query)
        : "";
    return [
      "convertPullRequestToDraft",
      "markPullRequestReadyForReview",
      "disablePullRequestAutoMerge",
      "dequeuePullRequest",
    ].filter((name) => query.includes(name));
  });

describe("a change that needs the person's yes", () => {
  test("stays ready for the people asked to review it while the yes is open: the yes never makes it a draft", async () => {
    const { g, look, cards } = await planted([LOOK]);
    await look({ approved: false, requested: ["kim"] });
    await look({ approved: false, requested: ["kim"] });
    expect([mutations(g), cards().length]).toEqual([[], 1]);
  });

  test("never merges without the yes, whoever but the person asks, and merges after it", async () => {
    const { g, fixer, look, cards, says, merging, at } = await planted([LOOK]);
    const refused = await merging(fixer);
    await look();
    await says(YES);
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    expect([
      why(refused),
      kindOf(await merging(fixer)),
      cards().length,
    ]).toEqual([
      "#1 does not land yet: your yes: a new look for the shelf",
      "done",
      0,
    ]);
  });

  test("its card says what to look at and what proves it, and is raised on a draft only once nothing but the yes is left", async () => {
    const { look, cards } = await planted([LOOK]);
    await look({ draft: true, approved: false });
    const early = cards().length;
    await look();
    const [card] = cards();
    expect([
      early,
      card?.wants.kind === "answer" ? card.wants.questions[0]?.question : null,
      card?.context.includes(
        "- a new look for the shelf. Look at the demo at the top of the pull request.",
      ),
      card?.context.includes(`- ${PROOF}: 12 pass`),
    ]).toEqual([0, "May “Teach the shelf to sing” (o/r#1) land?", true, true]);
  });

  test("not yet tells its tender, asks nothing more at that head, and asks again at the next", async () => {
    const { g, me, look, cards, says, pushes, proves } = await planted([LOOK]);
    await look();
    await says(NOT_YET);
    await look();
    const same = cards().length;
    pushes();
    await proves();
    await look();
    expect([
      g
        .record()
        .mails.filter((mail) => mail.to === me)
        .map((mail) => mail.body)
        .includes(notYetWords(LINK, [LOOK.what])),
      same,
      cards().length,
    ]).toEqual([true, 0, 1]);
  });

  test("a yes to a choice is to the files it is in: a push that leaves them alone asks nothing, one that changes them asks again", async () => {
    const shelf = { files: ["src/shelf.ts", "src/lid.ts"] };
    const { g, look, cards, says, pushes, proves } = await planted([
      { ...LOOK, files: ["src/shelf.ts"] },
    ]);
    const holds = (id: string): void =>
      g.world.http.respond(
        "GET",
        `${REST}/pulls/1/files?per_page=100&page=1`,
        ok([
          {
            filename: "src/shelf.ts",
            sha: id,
            status: "modified",
            additions: 1,
            deletions: 1,
            patch: "@@ -1 +1 @@\n-a\n+b",
          },
        ]),
      );
    holds("a1");
    await look(shelf);
    await says(YES);
    pushes();
    await proves();
    holds("a1");
    await look(shelf);
    const elsewhere = cards().length;
    pushes();
    await proves();
    holds("b2");
    await look(shelf);
    expect([elsewhere, cards().length]).toEqual([0, 1]);
  });

  test("a bot that turns auto-merge on while the yes is open is undone within five minutes, each time", async () => {
    const { g, look, shows } = await planted([LOOK]);
    await look();
    const before = mutations(g).length;
    const undone = (): number => mutations(g).length - before;
    const seen: number[] = [];
    for (const _ of [1, 2]) {
      shows({ autoMerge: true });
      answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
      await g.advance(AFTERS_LOOK_MS);
      await g.acted();
      seen.push(undone());
    }
    expect(seen).toEqual([1, 2]);
  });

  test("a bot's auto-merge is undone as soon while few calls are left, though the looks that only tell wait", async () => {
    const { g, look, shows, leaves } = await planted([LOOK]);
    await look();
    const before = mutations(g).length;
    leaves(450, g.clock.now() + 45 * 60_000);
    await g.press(g.home).call("pr.view", { ...ONE, reading: "whole" });
    shows({ autoMerge: true });
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect(mutations(g).slice(before)).toEqual(["disablePullRequestAutoMerge"]);
  });

  test("an ADR that waits for the yes, with nothing agreed on it, has auto-merge turned off within five minutes", async () => {
    const { g, fixer, look, shows } = await planted(null);
    const adr = { labels: ["adr"] };
    await look(adr);
    shows({ ...adr, autoMerge: true });
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect([mutations(g), fixer.caller.kind]).toEqual([
      ["disablePullRequestAutoMerge"],
      "tendy",
    ]);
  });

  test("once its Tendy ended, the head of its garden's clock turns auto-merge off while the yes is open", async () => {
    const { g, me, look, shows } = await planted([LOOK], {}, true);
    await look();
    await g.leave(me, { kind: "person" });
    // The look for pull requests nobody tends reads it once, too.
    shows({ autoMerge: true });
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect(mutations(g)).toEqual(["disablePullRequestAutoMerge"]);
  });

  test("what the person merges themselves stays in the merge queue: their press is their yes, and passes our Reviewer at that head", async () => {
    const { g, look, shows, reviewedAs, at } = await planted([LOOK]);
    await reviewedAs("asked");
    await look();
    shows({ queue: "open" });
    answer(
      g.world.http,
      graphqlOk({ enqueuePullRequest: { mergeQueueEntry: { position: 1 } } }),
    );
    const joined = await g.press(g.home).call("pr.merge", {
      ...ONE,
      how: "queue",
      head: at.head,
    });
    shows({ queue: "joined" });
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect([kindOf(joined), mutations(g)]).toEqual(["done", []]);
  });

  const ON = "AutoMergeEnabled";

  const OFF = "AutoMergeDisabled";

  const HELD_AGAIN =
    "#1 does not land yet: round 1; your yes: a new look for the shelf";

  // GitHub takes the next write.
  const takes = ({ g }: Awaited<ReturnType<typeof planted>>) => {
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
  };

  const pressing = async (
    made: Awaited<ReturnType<typeof planted>>,
    on: boolean,
    now: Shows,
  ): Promise<void> => {
    made.shows(now);
    takes(made);
    doneOf(
      await made.g.press(made.g.home).call("pr.autoMerge", { ...ONE, on }),
    );
  };

  // The person turns auto-merge on in Tend while our Reviewer reads and the yes is open.
  const pressedOn = async () => {
    const made = await planted([LOOK]);
    await made.reviewedAs("asked");
    await made.look();
    await pressing(made, true, {});
    return made;
  };

  test.each([
    ["auto-merge", { autoMerge: true, arms: [ON] }],
    [
      "a place in the merge queue it became",
      { queue: "joined", arms: [ON, "AddedToMergeQueue"] },
    ],
  ] as const)(
    "while GitHub holds the person's own arming as %s, Tend leaves it on",
    async (_name, now) => {
      const { g, look } = await pressedOn();
      const before = mutations(g).length;
      await look(now);
      expect(mutations(g).slice(before)).toEqual([]);
    },
  );

  test("a press made after an earlier arming ended is known by the arming that came after it", async () => {
    const made = await planted([LOOK]);
    const { g, look, reviewedAs } = made;
    await reviewedAs("asked");
    await look({ arms: [ON, OFF] });
    await pressing(made, true, { arms: [ON, OFF] });
    const before = mutations(g).length;
    await look({ autoMerge: true, arms: [ON, OFF, ON] });
    expect(mutations(g).slice(before)).toEqual([]);
  });

  test("turned off in Tend, the change is held as before", async () => {
    const made = await pressedOn();
    await pressing(made, false, { autoMerge: true, arms: [ON] });
    expect(why(await made.merging(made.fixer, { arms: [ON, OFF] }))).toBe(
      HELD_AGAIN,
    );
  });

  test("turned off in Tend once it has joined the merge queue, the change leaves the queue and is held as before", async () => {
    const made = await pressedOn();
    const { g, fixer, merging } = made;
    const before = mutations(g).length;
    const joined = [ON, "AddedToMergeQueue"];
    await pressing(made, false, { queue: "joined", arms: joined });
    expect([
      mutations(g).slice(before),
      why(
        await merging(fixer, {
          queue: "open",
          arms: [...joined, "RemovedFromMergeQueue"],
        }),
      ),
    ]).toEqual([["dequeuePullRequest"], HELD_AGAIN]);
  });

  // GitHub logs nothing of a press it did not carry out, so the log alone would leave it standing.
  const refusesPress = async (
    { g, shows }: Awaited<ReturnType<typeof planted>>,
    tool: "pr.autoMerge" | "pr.draft",
    now: Shows,
  ): Promise<void> => {
    shows(now);
    answer(
      g.world.http,
      ok({ errors: [{ type: "UNPROCESSABLE", message: "not now" }] }),
    );
    const said = await g
      .press(g.home)
      .call(tool, tool === "pr.draft" ? ONE : { ...ONE, on: false });
    expect(said.kind).toBe("refused");
  };

  test.each(["pr.autoMerge", "pr.draft"] as const)(
    "when GitHub refuses the person's own way out by %s, the clock takes auto-merge off within five minutes",
    async (tool) => {
      const made = await pressedOn();
      const { g, shows } = made;
      const armed = { autoMerge: true, arms: [ON] };
      await refusesPress(made, tool, armed);
      const before = mutations(g).length;
      shows(armed);
      takes(made);
      await g.advance(AFTERS_LOOK_MS);
      await g.acted();
      expect(mutations(g).slice(before)).toEqual([
        "disablePullRequestAutoMerge",
      ]);
    },
  );

  // The person pressed on, and then the agreement was written by a later version.
  const unreadable = async () => {
    const made = await pressedOn();
    doneOf(
      await made.g
        .press(made.g.home)
        .call("pr.plantNewer", { branch: made.me }),
    );
    return made;
  };

  const WAYS_OUT = [
    ["pr.autoMerge", { ...ONE, on: false }],
    ["pr.draft", ONE],
  ] as const;

  test.each([
    ["pr.autoMerge", { autoMerge: true }, "disablePullRequestAutoMerge"],
    ["pr.draft", { autoMerge: true }, "convertPullRequestToDraft"],
    ["pr.autoMerge", { queue: "joined" }, "dequeuePullRequest"],
  ] as const)(
    "the person's own way out by %s from %p reaches GitHub though what was agreed cannot be read",
    async (tool, now, sent) => {
      const made = await unreadable();
      const { g, shows } = made;
      const before = mutations(g).length;
      shows({ ...now, arms: [ON] });
      takes(made);
      const input = WAYS_OUT.find(([name]) => name === tool)![1];
      const said = await g.press(g.home).call(tool, input);
      expect([said.kind, mutations(g).slice(before)]).toEqual(["done", [sent]]);
    },
  );

  test("auto-merge is not turned on over an agreement that cannot be read, even where GitHub has it on", async () => {
    const { g, shows } = await unreadable();
    shows({ autoMerge: true, arms: [ON] });
    const said = await g
      .press(g.home)
      .call("pr.autoMerge", { ...ONE, on: true });
    expect(why(said)).toContain("does not read as this version's agreement");
  });

  test.each(WAYS_OUT)(
    "with nothing to end on GitHub, %s says that what was agreed cannot be read, as the press may still stand",
    async (tool, input) => {
      const { g, shows } = await unreadable();
      shows({ draft: true });
      const said = await g.press(g.home).call(tool, input);
      expect(why(said)).toContain("does not read as this version's agreement");
    },
  );

  test("a press GitHub never heard of, turned off again, leaves nothing for a later arming to pass on", async () => {
    const made = await pressedOn();
    const { g, fixer, shows, merging } = made;
    shows({});
    doneOf(await g.press(g.home).call("pr.autoMerge", { ...ONE, on: false }));
    expect(why(await merging(fixer, { autoMerge: true, arms: [ON] }))).toBe(
      HELD_AGAIN,
    );
  });

  test("turning auto-merge off on a change with nothing agreed keeps nothing of it, so the clock does not start to read it", async () => {
    const { g, shows } = await planted(null);
    shows();
    doneOf(await g.press(g.home).call("pr.autoMerge", { ...ONE, on: false }));
    const before = allSent(g).length;
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect(allSent(g).length).toBe(before);
  });

  test("a merge into the queue GitHub refuses leaves the person's auto-merge as they set it", async () => {
    const made = await pressedOn();
    const { g, at, shows, look } = made;
    const armed = { autoMerge: true, arms: [ON] };
    shows({ ...armed, queue: "open" });
    answer(
      g.world.http,
      ok({ errors: [{ type: "UNPROCESSABLE", message: "not now" }] }),
    );
    const merged = await g
      .press(g.home)
      .call("pr.merge", { ...ONE, how: "queue", head: at.head });
    const before = mutations(g).length;
    await look(armed);
    expect([merged.kind, mutations(g).slice(before)]).toEqual(["refused", []]);
  });

  test("turned off on GitHub, the change is held as before and the card comes back", async () => {
    const { look, cards, fixer, merging } = await pressedOn();
    const gone = { arms: [ON, OFF] };
    await look({ autoMerge: true, arms: [ON] });
    const during = cards().length;
    await look(gone);
    expect([during, cards().length, why(await merging(fixer, gone))]).toEqual([
      0,
      1,
      HELD_AGAIN,
    ]);
  });

  test.each([
    ["turned off on GitHub", [ON, OFF, ON]],
    ["made a draft", [ON, "ConvertToDraft", ON]],
    ["closed and opened again", [ON, "Closed", ON]],
    [
      "out of the merge queue",
      [ON, "AddedToMergeQueue", "RemovedFromMergeQueue", ON],
    ],
  ])(
    "once %s, another arming at the same head is not the person's: it is undone, and nothing merges",
    async (_name, arms) => {
      const { g, fixer, shows, merging } = await pressedOn();
      const before = mutations(g).length;
      shows({ autoMerge: true, arms });
      answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
      await g.advance(AFTERS_LOOK_MS);
      await g.acted();
      expect([
        mutations(g).slice(before),
        why(await merging(fixer, { autoMerge: true, arms })),
      ]).toEqual([["disablePullRequestAutoMerge"], HELD_AGAIN]);
    },
  );

  test("on, off after a push, on and off again: no yes is left behind, even once our Reviewer accepts", async () => {
    const made = await planted([]);
    const { fixer, look, merging, lists, pushes, proves, reviewedAs } = made;
    const files = [MIGRATION];
    await reviewedAs("asked");
    lists("a1");
    await look({ files });
    await pressing(made, true, { files });
    pushes();
    await proves();
    lists("a1");
    await look({ files, arms: [ON, OFF] });
    await pressing(made, true, { files, arms: [ON, OFF] });
    const on = [ON, OFF, ON];
    await pressing(made, false, { files, autoMerge: true, arms: on });
    await reviewedAs("asked");
    await reviewedAs("accepted");
    expect(why(await merging(fixer, { files, arms: [...on, OFF] }))).toBe(
      `#1 does not land yet: your yes: it changes ${MIGRATION}`,
    );
  });

  test("a yes given on the card outlives a press that is taken back", async () => {
    const made = await planted([LOOK]);
    await made.look();
    await made.says(YES);
    await made.reviewedAs("asked");
    await pressing(made, true, {});
    expect(why(await made.merging(made.fixer, { arms: [ON, OFF] }))).toBe(
      "#1 does not land yet: round 1",
    );
  });

  test("a press GitHub refused is no press: a later arming is not taken for it", async () => {
    const { g, fixer, look, reviewedAs, shows, merging } = await planted([
      LOOK,
    ]);
    await reviewedAs("asked");
    await look();
    shows();
    answer(
      g.world.http,
      ok({ errors: [{ type: "UNPROCESSABLE", message: "not now" }] }),
    );
    const pressed = await g
      .press(g.home)
      .call("pr.autoMerge", { ...ONE, on: true });
    expect([
      pressed.kind,
      why(await merging(fixer, { autoMerge: true, arms: [ON] })),
    ]).toEqual(["refused", HELD_AGAIN]);
  });

  test("our Reviewer holds nothing once the garden that asked it has ended", async () => {
    const { g, fixer, merging, at, me } = await planted([]);
    const other = g.wear("fixer");
    doneOf(
      await other.call("pr.plantReview", {
        branch: me,
        head: at.head,
        kind: "asked",
      }),
    );
    const during = why(await merging(fixer));
    if (other.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    await g.leave(other.caller.who.tendy, { kind: "person" });
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    expect([during, kindOf(await merging(fixer))]).toEqual([
      "#1 does not land yet: round 1",
      "done",
    ]);
  });

  test("not yet, once nobody is on the change, goes to the head of its garden", async () => {
    const { g, me, look, says } = await planted([LOOK]);
    await look();
    await g.leave(me, { kind: "person" });
    await says(NOT_YET);
    expect(
      g
        .record()
        .mails.filter((mail) => mail.to === g.home)
        .map((mail) => mail.body),
    ).toEqual([notYetWords(LINK, [LOOK.what])]);
  });

  test("a Tendy cannot say it for them", async () => {
    const { fixer, at } = await planted([LOOK]);
    const said = await fixer.call("pr.sayYes", {
      ...ONE,
      head: at.head,
      covers: ["choice:a new look for the shelf"],
    });
    expect([kindOf(said), why(said)]).toEqual(["denied", ONLY_THE_PERSON]);
  });

  test("a change whose terms no longer need them closes the card by itself", async () => {
    const { fixer, look, cards } = await planted([LOOK]);
    await look();
    const before = cards().length;
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [],
        safe: [],
      }),
    );
    await look();
    expect([before, cards().length]).toEqual([1, 0]);
  });
});

test("a change that needs nobody's yes asks nothing and merges once it is proved", async () => {
  const { g, fixer, look, cards, merging, at } = await planted([]);
  await look();
  g.world.http.respond(
    "PUT",
    `${REST}/pulls/1/merge`,
    ok({ merged: true, sha: at.head }),
  );
  expect([cards().length, kindOf(await merging(fixer))]).toEqual([0, "done"]);
});

describe("a hazard code spots in the files", () => {
  const HELD = { files: ["src/shelf.ts", MIGRATION] };

  test("a later push that adds a migration to a change that needed nobody holds its merge and asks", async () => {
    const { fixer, look, cards, merging, pushes, proves, lists } =
      await planted([]);
    await look();
    const before = cards().length;
    pushes();
    await proves();
    lists("a1");
    await look(HELD);
    expect([before, cards().length, why(await merging(fixer, HELD))]).toEqual([
      0,
      1,
      `#1 does not land yet: your yes: it changes ${MIGRATION}`,
    ]);
  });

  test("a yes covers the file as it was seen: a rebase asks nothing, an edit asks again", async () => {
    const { look, cards, says, pushes, proves, lists } = await planted([]);
    lists("a1");
    await look(HELD);
    await says(YES);
    pushes();
    await proves();
    lists("a1");
    await look(HELD);
    const rebased = cards().length;
    pushes();
    await proves();
    lists("b2");
    await look(HELD);
    expect([rebased, cards().length]).toEqual([0, 1]);
  });

  test("while its files cannot be read nothing merges, and nobody is asked about what is not known", async () => {
    const { fixer, look, cards, merging } = await planted([]);
    await look(HELD);
    expect([cards().length, why(await merging(fixer, HELD))]).toEqual([
      0,
      expect.stringContaining(
        "#1 does not land yet: its changed files could not be read",
      ),
    ]);
  });

  const ADDS = "alter table shelf add column lid text;";

  const WHY = "the column may be empty, and nothing reads it yet";

  // One look after the change gave its reason and our Reviewer accepted it, then a merge.
  const landsWith = async (
    sql: string,
    how: {
      readonly reason: boolean;
      readonly reviewed: boolean;
      readonly setting: boolean;
    },
  ) => {
    const made = await planted([], {
      "pr.reviewerClearsAddOnly": how.setting,
    });
    const { g, fixer, look, cards, lists, reviewedAs, merging, at } = made;
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [],
        safe: how.reason ? [{ path: MIGRATION, why: WHY }] : [],
      }),
    );
    if (how.reviewed) await reviewedAs("accepted");
    lists("a1", sql);
    await look(HELD);
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    return {
      ...made,
      asked: cards().map((one) => one.context),
      merged: kindOf(await merging(fixer, HELD)),
    };
  };

  const CLEARED = { reason: true, reviewed: true, setting: true } as const;

  test("a migration that only adds lands on our Reviewer's word, and its reason stands on the change", async () => {
    const { asked, merged } = await landsWith(ADDS, CLEARED);
    expect([asked, merged]).toEqual([[], "done"]);
    const { g, fixer, look, lists, reviewedAs, shows } = await planted([]);
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [],
        safe: [{ path: MIGRATION, why: WHY }],
      }),
    );
    await reviewedAs("accepted");
    lists("a1", ADDS);
    await look(HELD);
    shows(HELD);
    const card = await g.wordDetail(g.home, LINK);
    expect(JSON.stringify(card)).toContain(
      `${MIGRATION} only adds, so our Reviewer clears it: ${WHY}`,
    );
  });

  test.each([
    ["one that drops", "alter table shelf drop column lid;", CLEARED],
    [
      "one that adds and then changes rows",
      `${ADDS}\nupdate shelf set lid = '';`,
      CLEARED,
    ],
    ["one that only adds, with no reason", ADDS, { ...CLEARED, reason: false }],
    [
      "one that only adds, which none of our Reviewers read",
      ADDS,
      { ...CLEARED, reviewed: false },
    ],
    [
      "any at all, where the person wants to see each",
      ADDS,
      { ...CLEARED, setting: false },
    ],
  ])(
    "%s asks for the yes and does not merge without it",
    async (_name, sql, how) => {
      const { asked, merged } = await landsWith(sql, how);
      expect([asked.length, merged]).toEqual([1, "denied"]);
    },
  );

  test("the card names the first statement that does more than add", async () => {
    const { asked } = await landsWith(`${ADDS}\ndrop table lids;`, CLEARED);
    expect(asked[0]).toContain(
      `what ${MIGRATION} does when it is deployed, first of all: drop table lids`,
    );
  });

  const listing = (g: Garden, files: readonly Json[]): void =>
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1/files?per_page=100&page=1`,
      ok(files),
    );

  const movedTo = (filename: string, from: string): Json => ({
    filename,
    previous_filename: from,
    sha: "a1",
    status: "renamed",
    additions: 0,
    deletions: 0,
  });

  test.each([
    ["infra/main.tf.off", "infra/main.tf"],
    ["db/old/7-shelves.sql", MIGRATION],
  ])(
    "a file moved out of a watched path, to %s, asks for the yes and does not merge without it",
    async (now, was) => {
      const { g, fixer, look, cards, merging } = await planted([]);
      const moved = { files: [now], renamed: true };
      listing(g, [movedTo(now, was)]);
      await look(moved);
      expect([
        cards().map((one) => one.context.includes(`it moves ${was} to ${now}`)),
        kindOf(await merging(fixer, moved)),
      ]).toEqual([[true], "denied"]);
    },
  );

  test("a yes to a file does not cover the same content once it is moved", async () => {
    const { g, look, cards, says, pushes, proves, lists } = await planted([]);
    lists("a1");
    await look(HELD);
    await says(YES);
    pushes();
    await proves();
    const now = "db/old/7-shelves.sql";
    listing(g, [movedTo(now, MIGRATION)]);
    await look({ files: [now], renamed: true });
    expect(cards()).toHaveLength(1);
  });

  test("a yes to a change GitHub lists only in part is to that head alone", async () => {
    const { g, look, cards, says, pushes, proves } = await planted([]);
    const cut = { files: ["src/shelf.ts"], more: true };
    const lists300Pages = (): void => {
      const page = Array.from({ length: 100 }, (_, at) => ({
        filename: `src/${at}.ts`,
        sha: `s${at}`,
        status: "modified",
        additions: 1,
        deletions: 1,
      }));
      for (let at = 1; at <= MOST_FILE_PAGES; at += 1)
        g.world.http.respond(
          "GET",
          `${REST}/pulls/1/files?per_page=100&page=${at}`,
          ok(page),
        );
    };
    lists300Pages();
    await look(cut);
    await says(YES);
    pushes();
    await proves();
    lists300Pages();
    await look(cut);
    expect(cards()).toHaveLength(1);
  });

  test("a file GitHub names as changed and then does not list is not taken for no hazard", async () => {
    const { g, fixer, merging } = await planted([]);
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1/files?per_page=100&page=1`,
      ok([]),
    );
    expect(why(await merging(fixer, HELD))).toBe(
      `#1 does not land yet: ${unreadWords(LISTED_SHORT)}`,
    );
  });
});

describe("a change that waits only for the yes stays a draft until it is there, as nothing else stops a merge on GitHub", () => {
  const DRAFT: Shows = { draft: true };

  const readied = (g: Garden): boolean =>
    mutations(g).includes("markPullRequestReadyForReview");

  // Each ready Tend sends goes through.
  const goesThrough = (g: Garden): void =>
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));

  test("its Tendy's pr.ready sends nothing, the person is asked while it is a draft, and Tend marks it ready on their yes", async () => {
    const { g, fixer, look, cards, says, shows } = await planted([LOOK]);
    shows(DRAFT);
    const pressed = doneOf(await fixer.call("pr.ready", ONE));
    await look(DRAFT);
    const waiting = [pressed.sent, readied(g), cards().length];
    await says(YES);
    shows(DRAFT);
    goesThrough(g);
    await g.advance(AFTERS_LOOK_MS);
    await g.acted();
    expect([waiting, readied(g)]).toEqual([[false, false, 1], true]);
  });

  test("while an approval is still missing it leaves draft, so people can review it", async () => {
    const { g, fixer, shows } = await planted([LOOK]);
    shows({ ...DRAFT, approved: false });
    goesThrough(g);
    const pressed = doneOf(await fixer.call("pr.ready", ONE));
    expect([pressed.sent, readied(g)]).toEqual([true, true]);
  });

  test("not yet keeps it a draft at that head", async () => {
    const { g, fixer, look, says, shows } = await planted([LOOK]);
    await look(DRAFT);
    await says(NOT_YET);
    shows(DRAFT);
    expect([why(await fixer.call("pr.ready", ONE)), readied(g)]).toEqual([
      `#1 does not leave draft, so it stays one: you said not yet: ${LOOK.what}`,
      false,
    ]);
  });

  test("a draft the person made asks them for no yes", async () => {
    const { g, look, cards, shows } = await planted([LOOK]);
    shows(DRAFT);
    doneOf(await g.press(g.home).call("pr.draft", ONE));
    await look(DRAFT);
    expect(cards()).toEqual([]);
  });
});

describe("a hold an earlier version kept stands beside what the change agrees", () => {
  const PASSES_ON = "passes on the person's yes to the merge";

  const doneBy = (doer: string, what: string, by: string): Json => ({
    block: { kind: "action", doer, what, startedBy: null },
    reasons: [{ kind: "hand", by, at: 1 }],
  });

  // The change agreed its terms, and its record still keeps what an earlier version held it for.
  const holding = async (
    setOf: (fern: TendyId, fixer: TendyId) => Json,
    terms: readonly Json[] | null = [],
  ) => {
    const all = await planted(terms);
    const { g, fixer, me, at } = all;
    const fern = await startedBy(g, fixer);
    if (fern.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    await g.press(g.home).call("pr.plantHold", {
      set: JSON.stringify(setOf(fern.caller.who.tendy, me)),
    });
    const lands = async (): Promise<string> => {
      g.world.http.respond(
        "PUT",
        `${REST}/pulls/1/merge`,
        ok({ merged: true, sha: at.head }),
      );
      const answered = await all.merging(fixer);
      return answered.kind === "done" ? "lands" : why(answered);
    };
    const lifts = (tend: Tend, by: string) =>
      tend.call("pr.unblock", { ...ONE, by });
    const agrees = async (proof: string) =>
      doneOf(
        await fixer.call("pr.agree", {
          proof: [{ kind: "shown", what: proof }],
          needsYou: [],
          safe: [],
        }),
      );
    return { ...all, fern, lands, lifts, agrees };
  };

  test("one for the person holds the merge, not the draft, and their yes ends it", async () => {
    const { g, look, cards, says, lands } = await holding(() =>
      doneBy("person", "legal agrees", "tendy:t-gone"),
    );
    await look();
    const waiting = [await lands(), cards().length, mutations(g)];
    await says(YES);
    expect([waiting, await lands()]).toEqual([
      ["#1 does not land yet: your yes: legal agrees", 1, []],
      "lands",
    ]);
  });

  test("one another Tendy was to clear is ended by no agreement, only by that Tendy", async () => {
    const { fixer, fern, lands, lifts } = await holding((one) =>
      doneBy(`tendy:${one}`, PASSES_ON, "tendy:t-gone"),
    );
    const held = `Fern: ${PASSES_ON}`;
    const before = await lands();
    const byTheChange = kindOf(await lifts(fixer, held));
    const still = await lands();
    const byFern = kindOf(await lifts(fern, held));
    expect([before, byTheChange, still, byFern, await lands()]).toEqual([
      `#1 does not land yet: after ${held}`,
      "denied",
      `#1 does not land yet: after ${held}`,
      "done",
      "lands",
    ]);
  });

  test("the person lifts one another Tendy was to clear", async () => {
    const { g, lands, lifts } = await holding((one) =>
      doneBy(`tendy:${one}`, PASSES_ON, "tendy:t-gone"),
    );
    const lifted = kindOf(await lifts(g.press(g.home), `Fern: ${PASSES_ON}`));
    expect([lifted, await lands()]).toEqual(["done", "lands"]);
  });

  test("one the change's own Tendy was to clear outlives its agreement too, until that Tendy lifts it", async () => {
    const { g, fixer, me, lands, lifts } = await holding((_, own) =>
      doneBy(`tendy:${own}`, PASSES_ON, `tendy:${own}`),
    );
    const named = `${
      g
        .tendOf(g.home)
        .roster()
        .entries.find((one) => one.id === me)?.name
    }: ${PASSES_ON}`;
    const before = await lands();
    const lifted = kindOf(await lifts(fixer, named));
    expect([before, lifted, await lands()]).toEqual([
      `#1 does not land yet: after ${named}`,
      "done",
      "lands",
    ]);
  });

  test("one whose Tendy has ended asks for the person's yes, which ends it", async () => {
    const { look, cards, says, lands } = await holding(() =>
      doneBy("tendy:t-gone", PASSES_ON, "tendy:t-gone"),
    );
    await look();
    const waiting = [await lands(), cards().length];
    await says(YES);
    expect([waiting, await lands()]).toEqual([
      [
        `#1 does not land yet: your yes: ${PASSES_ON}, which a Tendy that has ended was to clear`,
        1,
      ],
      "lands",
    ]);
  });

  test("a proof it waited for is owed until it is shown at the head by that name, or whoever set it lifts it", async () => {
    const preview = (by: string): Json => ({
      block: { kind: "preview" },
      reasons: [{ kind: "hand", by, at: 1 }],
    });
    const shown = await holding(() => preview("person"));
    const owed = await shown.lands();
    const barred = kindOf(await shown.lifts(shown.fixer, "a preview round"));
    await shown.agrees("a preview round");
    doneOf(
      await shown.fixer.call("pr.proved", {
        what: "a preview round",
        head: shown.at.head,
        evidence: "12 pass",
      }),
    );
    const set = await holding((_, own) => preview(`tendy:${own}`));
    const own = kindOf(await set.lifts(set.fixer, "a preview round"));
    expect([owed, barred, await shown.lands(), own, await set.lands()]).toEqual(
      [
        "#1 does not land yet: owes its proof: a preview round",
        "denied",
        "lands",
        "done",
        "lands",
      ],
    );
  });

  test("one outlives a close by the change's own Tendy, so a reopened change is held as before", async () => {
    const { g, fixer, lands, agrees } = await holding((one) =>
      doneBy(`tendy:${one}`, PASSES_ON, "person"),
    );
    g.world.http.respond("PATCH", `${REST}/pulls/1`, ok({ html_url: LINK }));
    doneOf(await fixer.call("pr.close", { ...ONE, comment: null }));
    doneOf(await fixer.call("pr.take", ONE));
    await agrees(PROOF);
    expect(await lands()).toBe(
      `#1 does not land yet: after Fern: ${PASSES_ON}`,
    );
  });

  test("a proof several asked for is not one of theirs to lift alone, only the person's", async () => {
    const { g, fixer, lands, lifts } = await holding((_, own) => ({
      block: { kind: "preview" },
      reasons: [
        { kind: "hand", by: `tendy:${own}`, at: 1 },
        { kind: "hand", by: "person", at: 2 },
      ],
    }));
    const byOne = kindOf(await lifts(fixer, "a preview round"));
    const still = await lands();
    const byPerson = kindOf(await lifts(g.press(g.home), "a preview round"));
    expect([byOne, still, byPerson, await lands()]).toEqual([
      "denied",
      "#1 does not land yet: owes its proof: a preview round",
      "done",
      "lands",
    ]);
  });

  test("a proof shown and then left out of the terms is owed again, as no Reviewer would read it", async () => {
    const { fixer, at, lands, agrees } = await holding(() => ({
      block: { kind: "preview" },
      reasons: [{ kind: "hand", by: "person", at: 1 }],
    }));
    await agrees("a preview round");
    doneOf(
      await fixer.call("pr.proved", {
        what: "a preview round",
        head: at.head,
        evidence: "seen",
      }),
    );
    await agrees(PROOF);
    expect(await lands()).toBe(
      "#1 does not land yet: owes its proof: a preview round",
    );
  });

  test.each([
    [
      "set it",
      (fern: TendyId) => doneBy("tendy:t-gone", PASSES_ON, `tendy:${fern}`),
    ],
    [
      "was to clear it",
      (fern: TendyId) => doneBy(`tendy:${fern}`, PASSES_ON, "person"),
    ],
  ])(
    "with nobody on the change any more, the Tendy that %s still looks, so a bot's auto-merge is turned off",
    async (_name, setOf) => {
      const { g, me, shows } = await planted([]);
      const keeper = g.wear("fixer");
      if (keeper.caller.who.kind !== "tendy") throw new Error("not a Tendy");
      await g.press(g.home).call("pr.plantHold", {
        set: JSON.stringify(setOf(keeper.caller.who.tendy)),
      });
      await g.leave(me, { kind: "person" });
      const before = mutations(g).length;
      shows({ autoMerge: true });
      answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
      await g.advance(AFTERS_LOOK_MS);
      await g.acted();
      expect(mutations(g).slice(before)).toEqual([
        "disablePullRequestAutoMerge",
      ]);
    },
  );

  const armedByABot = async (
    { g, shows }: Awaited<ReturnType<typeof planted>>,
    looks: number,
  ): Promise<readonly string[]> => {
    const before = mutations(g).length;
    shows({ autoMerge: true });
    answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));
    for (let look = 0; look < looks; look += 1) {
      await g.advance(AFTERS_LOOK_MS);
      await g.acted();
    }
    return mutations(g).slice(before);
  };

  test("a closed one is read whole once an hour, not at each look, and at once when it is open again", async () => {
    const { g, shows } = await holding((one) =>
      doneBy(`tendy:${one}`, PASSES_ON, "person"),
    );
    const reads = async (looks: number): Promise<number> => {
      const wholes = (): number =>
        readsSent(g.world).filter(
          (one) =>
            !isListing(one) &&
            new TextDecoder().decode(one.body).includes("reviewThreads"),
        ).length;
      const before = wholes();
      for (let at = 0; at < looks; at += 1) {
        await g.advance(AFTERS_LOOK_MS);
        await g.acted();
      }
      return wholes() - before;
    };
    listsOpen(g.world.http, []);
    shows({ closed: true });
    await reads(12);
    const closed = await reads(12);
    shows();
    listsOpen(g.world.http, [pull(1, 1)]);
    expect([closed, (await reads(1)) > 0]).toEqual([1, true]);
  });

  test("a Tendy with no tools of pr that was to clear it is passed over for the head of the garden", async () => {
    const all = await planted([], {}, true);
    const { g, me } = all;
    const { who } = g.wear("reader").caller;
    if (who.kind !== "tendy") throw new Error("not a Tendy");
    await g.press(g.home).call("pr.plantHold", {
      set: JSON.stringify(doneBy(`tendy:${who.tendy}`, PASSES_ON, "person")),
    });
    await g.leave(me, { kind: "person" });
    expect(await armedByABot(all, 1)).toEqual(["disablePullRequestAutoMerge"]);
  });

  test("with everyone it names ended, whoever reads the repository's open pull requests looks after it", async () => {
    const all = await planted([], { repository: REMOTE });
    const { g, me } = all;
    g.wear("fixer");
    await g.press(g.home).call("pr.plantHold", {
      set: JSON.stringify(doneBy("tendy:t-gone", PASSES_ON, "tendy:t-gone")),
    });
    await g.leave(me, { kind: "person" });
    listsOpen(g.world.http, [pull(1, 1)]);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(await armedByABot(all, 1)).toEqual(["disablePullRequestAutoMerge"]);
  });

  test("pr.agree names each that still stands on its pull request and what ends it, and pr.view lists it as pr.unblock takes it", async () => {
    const { fixer, agrees } = await holding(
      (one) => doneBy(`tendy:${one}`, PASSES_ON, "person"),
      null,
    );
    const stands = {
      by: `Fern: ${PASSES_ON}`,
      ends: "Fern lifts it with pr.unblock once it is done, or the person does",
    };
    const viewed = doneOf(
      await fixer.call("pr.view", { ...ONE, reading: "whole" }),
    );
    expect([(await agrees(PROOF)).olderHolds, viewed.blocked]).toEqual([
      [{ on: "o/r#1", ...stands }],
      [
        {
          ...stands,
          setBy: "the person",
          reasons: ["the person set it"],
          at: "1970-01-01T00:00:00.001Z",
          keepsDraft: true,
        },
      ],
    ] as never);
  });
});

test("a merge reads the files itself where no look has, so a migration is never merged unseen", async () => {
  const { fixer, merging, lists } = await planted([]);
  lists("a1");
  expect(why(await merging(fixer, { files: [MIGRATION] }))).toBe(
    `#1 does not land yet: your yes: it changes ${MIGRATION}`,
  );
});

test("a merged change leaves no agreement: the next one on its branch names its own proof", async () => {
  const { g, fixer, merging, at } = await planted([]);
  g.world.http.respond(
    "PUT",
    `${REST}/pulls/1/merge`,
    ok({ merged: true, sha: at.head }),
  );
  const merged = await merging(fixer);
  const proved = await fixer.call("pr.proved", {
    what: PROOF,
    head: at.head,
    evidence: "12 pass",
  });
  expect([kindOf(merged), kindOf(proved)]).toEqual(["done", "invalid"]);
});

test("an ADR asks for the yes at each head, whatever case its label is in, and an empty label asks for none", async () => {
  const adr: Shows = { labels: ["ADR"] };
  const { look, cards, says, pushes, proves } = await planted([]);
  await look(adr);
  await says(YES);
  await look(adr);
  const answered = cards().length;
  pushes();
  await proves();
  await look(adr);
  const moved = cards().length;
  const off = await planted([], { "pr.adrLabel": "" });
  await off.look(adr);
  expect([answered, moved, off.cards().length]).toEqual([0, 1, 0]);
});

describe("a wait until a time", () => {
  const MINUTE_MS = 60_000;

  // Pr looks three minutes after the time, and again five minutes later.
  test.each([
    ["the look after it", 0, 3],
    ["the look after one that fails", 1, 8],
  ])(
    "stays promised past its time until %s ends it, so its tender is never told the time will not come",
    async (_name, failed, ends) => {
      const { g, fixer, me, shows, fails } = await planted(null);
      const comes = g.world.clock.now() + 62 * MINUTE_MS;
      g.world.http.respond(
        "POST",
        `${REST}/issues/1/comments`,
        ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
      );
      shows({ draft: true });
      doneOf(
        await fixer.call("pr.waitFor", {
          ...ONE,
          on: `until ${new Date(comes).toISOString().slice(0, 19)}Z`,
        }),
      );
      const holds = () =>
        g
          .promised(me)
          .some((one) => Date.parse(one.until) > g.world.clock.now());
      await g.advance(comes - g.world.clock.now());
      await g.acted();
      fails(failed > 0);
      let held = 0;
      for (let minute = 0; minute < 10; minute += 1) {
        if (minute === failed * 5) fails(false);
        if (holds()) held += 1;
        await g.advance(MINUTE_MS);
        await g.acted();
      }
      expect([held, g.promised(me)]).toEqual([ends, []] as never);
    },
  );
});

describe("nothing without me", () => {
  test("every change waits for a yes, once for each change", async () => {
    const { look, cards, says, pushes, proves } = await planted([], {
      "pr.nothingWithoutYou": "always",
    });
    await look();
    const first = cards().length;
    await says(YES);
    pushes();
    await proves();
    await look();
    expect([first, cards().length]).toEqual([1, 0]);
  });

  test("until a time, it ends by itself, and the card with it", async () => {
    const { look, cards } = await planted([], {
      "pr.nothingWithoutYou": "until 2026-01-05T09:20:00Z",
    });
    await look();
    const during = cards().length;
    await look();
    expect([during, cards().length]).toEqual([1, 0]);
  });

  test("anything but never, always or a time is refused", () => {
    const refuses = pr.settings.find(
      (one) => one.id === "pr.nothingWithoutYou",
    )!.refuses;
    expect(
      ["never", "always", "until 2026-01-05T09:20:00Z", "until Friday"].map(
        (said) => refuses(said) === null,
      ),
    ).toEqual([true, true, true, false]);
  });
});
