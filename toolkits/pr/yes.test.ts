import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  done,
  getTendy,
  isRecord,
  ToolkitId,
  type Json,
  type Tend,
  type TendyId,
  type Trouble,
} from "tend";
import { gardenDescribedBy, type Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";
import { KIT_DESCRIBER, staticNote } from "../../packages/kit/src/index";
import branch from "../branch/index";
import type { MergeMethod } from "../github/facts";
import github from "../github/index";
import {
  answer,
  draftsOf,
  detailIn,
  filesOf,
  GRAPHQL,
  handFacts,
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
import {
  acceptedAt,
  allSent,
  doneOf,
  graphqlOk,
  keeping,
  oldTrain,
  ONE,
  PROOF,
  REST,
  GIVEN_BACK,
} from "./fixtures";
import pr from "./index";
import { keyOf } from "./record";
import { WATCH_LOOK_MS } from "./watch";
import { hasNow, type Stand } from "./stand";
import {
  agreementKey,
  branchKey,
  changeOf,
  decodeAgreement,
  NO_AGREEMENT,
  reviewRevision,
} from "./agreement";
import {
  askToExplain,
  explanationAt,
  explainedKey,
  explainingOf,
  LETTERS_AT_ONCE,
  LETTERS_WITHIN_MS,
} from "./explained";
import { OPEN_PULLS_LOOK_MS } from "./open-pulls";
import { ORPHAN_LOOK_MS } from "./orphans";
import { yesKey } from "./card";
import { AFTERS_LOOK_MS } from "./until";
import { carriedStaysWords } from "./landing";
import { keepOurReview } from "./agreeing";
import { LISTED_SHORT } from "./hazards";
import { MOST_FILE_PAGES } from "./reads";
import {
  askYesOn,
  sayYes,
  MOVED_ON,
  NOT_YET,
  notYetWords,
  ONLY_THE_PERSON,
  unreadWords,
  YES,
} from "./yes";

const REMOTE = "https://github.com/o/r.git";

const LINK = "https://github.com/o/r/pull/1";

const EARLIER = {
  ...pr,
  tools: {
    ...keeping.tools,
    plantHold: {
      says: "Keeps a hold as it was once kept.",
      input: { set: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly set: string }) => {
        const sets = JSON.parse(input.set) as Json[];
        await tend.store.update(keyOf(ONE), (raw) =>
          isRecord(raw)
            ? {
                ...raw,
                blocked: {
                  blocks: sets,
                  proofs: [],
                  unmet: sets.map((set) =>
                    isRecord(set) ? (set.block ?? null) : null,
                  ),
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
    askAsHead: {
      says: "Asks for the person's yes, as Build and land does at the head of a garden.",
      input: { number: { type: "number", optional: true } },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend: Tend, input: { readonly number?: number }) =>
        askYesOn(tend, { ...ONE, number: input.number ?? ONE.number }),
    },
    plantMergeCard: {
      says: "Raises the merge card as the build before one tool said who lands a change did.",
      input: { head: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend: Tend, input: { readonly head: string }) =>
        tend.gardenTrouble({
          key: `${yesKey(ONE)}:${JSON.stringify({ answers: 1, asks: "merge", head: input.head, covers: [] })}`,
          holdsUp: null,
          context: "An earlier version asks.",
          questions: [
            {
              question: "Merge it?",
              options: [
                {
                  label: "Hand back to Tend",
                  consequence: "Tend merges it.",
                  lean: false,
                  whole: null,
                  call: null,
                },
                {
                  label: NOT_YET,
                  consequence: "It waits.",
                  lean: false,
                  whole: null,
                  call: null,
                },
              ],
              several: false,
            },
          ],
          wait: { kind: "blocks" },
          answerBy: "2030-01-01T00:00:00.000Z",
        }),
    },
    plantUnrevisedMergeCard: {
      says: "Restores a version-3 merge question with its saved answer, before the next look.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend) => {
        const saved: {
          readonly raise: Tend["trouble"];
          readonly card: Trouble;
        }[] = [];
        const restore =
          (raise: Tend["trouble"]): Tend["trouble"] =>
          async (card) => {
            saved.push({
              raise,
              card: {
                ...card,
                key: card.key?.replace('"answers":4', '"answers":3') ?? null,
                questions: card.questions.map((question) => ({
                  ...question,
                  options: question.options.map((option) => {
                    const call = option.call;
                    if (call?.tool !== "pr.merge" || !isRecord(call.input))
                      return option;
                    const { revision: _revision, ...input } = call.input;
                    return { ...option, call: { ...call, input } };
                  }),
                })),
              },
            });
            return done("saved", true);
          };
        await askYesOn(
          {
            ...tend,
            trouble: restore(tend.trouble),
            gardenTrouble: restore(tend.gardenTrouble),
          },
          ONE,
        );
        const old = saved[0];
        if (old === undefined) throw new Error("no merge question to restore");
        return old.raise(old.card);
      },
    },
    plantCard: {
      says: "Raises the card in the garden its caller stands in, as an earlier version did, or in its own.",
      input: { own: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend: Tend, input: { readonly own: boolean }) =>
        (input.own ? tend.trouble : tend.gardenTrouble)({
          key: yesKey(ONE),
          holdsUp: null,
          context: "An earlier version asks.",
          questions: [
            {
              question: "May it land?",
              options: [
                {
                  label: YES,
                  consequence: "It lands.",
                  lean: false,
                  whole: null,
                  call: null,
                },
                {
                  label: NOT_YET,
                  consequence: "It waits.",
                  lean: false,
                  whole: null,
                  call: null,
                },
              ],
              several: false,
            },
          ],
          wait: { kind: "blocks" },
          answerBy: "2030-01-01T00:00:00.000Z",
        }),
    },
    plantAsk: {
      says: "Asks its caller to explain the change of a branch, and says where that stands.",
      input: { branch: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly branch: string }) => {
        const facts = handFacts({ headRef: input.branch });
        const me = actsFor(tend.caller);
        await askToExplain(tend, ONE, facts, NO_AGREEMENT, me);
        const key = explainedKey(agreementKey(changeOf(ONE, facts)));
        const now = tend.world.clock.now();
        const kept = await tend.store.get(key);
        return done(
          "explaining",
          explainingOf(kept, null, NO_AGREEMENT, facts.head, me, now).kind,
        );
      },
    },
    plantReleasedCard: {
      says: "Raises the card for a yes to every change as 0.0.32 does.",
      input: { head: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend: Tend, input: { readonly head: string }) =>
        tend.gardenTrouble({
          key: `${yesKey(ONE)}:${JSON.stringify({ answers: 3, asks: "yes", head: input.head, covers: ["every-change:1"] })}`,
          holdsUp: null,
          context: "The released version asks.",
          questions: [
            {
              question: "May it land?",
              options: [
                {
                  label: YES,
                  consequence: "It lands.",
                  lean: false,
                  whole: null,
                  call: null,
                },
                {
                  label: NOT_YET,
                  consequence: "It waits.",
                  lean: false,
                  whole: null,
                  call: {
                    tool: "pr.sayNotYet",
                    input: {
                      ...ONE,
                      head: input.head,
                      about: { kind: "change", asked: ["it lands"] },
                    },
                  },
                },
              ],
              several: false,
            },
          ],
          wait: { kind: "blocks" },
          answerBy: "2030-01-01T00:00:00.000Z",
        }),
    },
    plantReview: {
      says: "Says where the garden's own Reviewer stands, as Build and land does.",
      input: {
        number: "number",
        branch: "string",
        head: "string",
        kind: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: {
          readonly number: number;
          readonly branch: string;
          readonly head: string;
          readonly kind: "asked" | "accepted";
        },
      ) => {
        const key = branchKey("o", "r", input.branch);
        const kept = decodeAgreement(key, await tend.store.get(key));
        if (kept.kind !== "kept") throw new Error(kept.why);
        const { review, terms } = kept.agreement;
        await keepOurReview(
          tend,
          {
            owner: "o",
            repo: "r",
            number: input.number,
            branch: input.branch,
          },
          { kind: input.kind, head: input.head, round: 1, by: "t-2" },
          input.kind === "accepted" && review?.head === input.head
            ? review.terms
            : reviewRevision(
                terms,
                await explanationAt(tend, key, kept.agreement, input.head),
              ),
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

const reader = roleWith("reader", ["branch.status"]);
const agent = roleWith("agent", ["pr.view", "pr.diff"]);

const LOOK = {
  why: "choice",
  what: "a new look for the shelf",
  look: "the demo at the top of the pull request",
  files: ["docs/**"],
} as const;

const songPicture = {
  kind: "drawn",
  arrows: [
    ["Reader", "opens", "Shelf"],
    ["Shelf", "plays", "Song"],
  ],
  marks: [{ name: "Song", is: "new" }],
  risks: [{ at: "Song", could: "Might wake the house" }],
};

const WAKES = "It could sing at night and wake the house.";

const QUIET = "It plays nothing after ten in the evening.";

const fears = (risk: string) => [{ risk, prevention: null }];

const SONG = {
  changes: "The shelf sings when you open it.",
  risks: [{ risk: WAKES, prevention: QUIET }],
  checked: {
    kind: "reviewer",
    showed: "It stays silent after ten in the evening.",
  },
} as const;

const LISTENED = { checked: { kind: "shown", what: PROOF } } as const;

const SILENT = "It was left open for a night and stayed silent.";

type Shows = {
  readonly number?: number;
  readonly at?: string;
  readonly merged?: number;
  readonly allows?: readonly MergeMethod[];
  readonly draft?: boolean;
  readonly closed?: boolean;
  readonly approved?: boolean;
  readonly changesRequested?: boolean;
  readonly ci?: "SUCCESS" | "PENDING";
  readonly named?: boolean;
  readonly ran?: {
    readonly [check: string]: "SUCCESS" | "FAILURE" | "PENDING" | "SKIPPED";
  };
  readonly required?: readonly string[] | null;
  readonly twin?: string;
  readonly autoMerge?: boolean;
  readonly requested?: readonly string[];
  readonly files?: readonly string[];
  readonly more?: boolean;
  readonly renamed?: boolean;
  readonly queue?: "open" | "joined";
  readonly entry?: string | null;
  readonly position?: number;
  readonly drafts?: readonly ("ConvertToDraft" | "ReadyForReview")[];
  readonly labels?: readonly string[];
  readonly held?: boolean;
  readonly unlogged?: boolean;
  readonly quiet?: boolean;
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

const planted = async (
  needsYou: readonly Json[] | null,
  settings: { readonly [id: string]: string | boolean } = {},
  headed = false,
  toolkit: typeof pr = EARLIER,
) => {
  const g = gardenDescribedBy(
    {
      toolkits: [github, toolkit, branch],
      roles: [role, reader, agent],
    },
    KIT_DESCRIBER,
  );
  Object.entries(settings).forEach(([id, value]) => g.choose(id, value));
  onGitHub(g.world, "t0ken");
  const fixer = headed ? await startedBy(g, g.wear("fixer")) : g.wear("fixer");
  if (fixer.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  const me: TendyId = fixer.caller.who.tendy;
  g.worktree(me, REMOTE);
  const at = { head: g.commitIn(me) };
  const shownAs = (now: Shows): Answered =>
    detailIn(
      now.allows === undefined
        ? {}
        : {
            mergeCommitAllowed: now.allows.includes("MERGE"),
            squashMergeAllowed: now.allows.includes("SQUASH"),
            rebaseMergeAllowed: now.allows.includes("REBASE"),
          },
      {
        ...pull(now.number ?? 1, 1),
        id: `PR${now.number ?? 1}`,
        title: "Teach the shelf to sing",
        headRefOid: now.at ?? at.head,
        headRefName: me,
        isDraft: now.draft ?? false,
        state: now.closed === true ? "CLOSED" : "OPEN",
        ...(now.merged === undefined
          ? {}
          : {
              state: "MERGED",
              mergedAt: new Date(now.merged).toISOString(),
            }),
        commits: {
          nodes: [
            {
              commit: {
                statusCheckRollup: {
                  state:
                    now.ran === undefined ? (now.ci ?? "SUCCESS") : "FAILURE",
                  ...(now.ran === undefined
                    ? {}
                    : {
                        contexts: {
                          pageInfo: { hasNextPage: false },
                          nodes: [
                            ...Object.entries(now.ran),
                            ...(now.twin === undefined
                              ? []
                              : ([[now.twin, "SUCCESS"]] as const)),
                          ].map(([name, ran], at, all) => ({
                            ...(now.twin !== undefined && at === all.length - 1
                              ? { checkSuite: { app: { slug: "other" } } }
                              : {}),
                            __typename: "CheckRun",
                            name,
                            status:
                              ran === "PENDING" ? "IN_PROGRESS" : "COMPLETED",
                            conclusion: ran === "PENDING" ? null : ran,
                            startedAt: "2026-01-04T00:00:00Z",
                            ...(now.required == null
                              ? {}
                              : { isRequired: now.required.includes(name) }),
                          })),
                        },
                      }),
                  ...(now.named
                    ? {
                        contexts: {
                          pageInfo: { hasNextPage: false },
                          nodes: [
                            {
                              __typename: "CheckRun",
                              name: "unit",
                              status:
                                now.ci === "PENDING"
                                  ? "IN_PROGRESS"
                                  : "COMPLETED",
                              conclusion:
                                now.ci === "PENDING" ? null : "SUCCESS",
                              startedAt: "2026-01-04T00:00:00Z",
                            },
                          ],
                        },
                      }
                    : {}),
                },
              },
            },
          ],
        },
        labels: {
          nodes: (now.labels ?? []).map((name) => ({ name })),
        },
        drafts:
          now.unlogged === true
            ? {
                ...(draftsOf(now.drafts ?? []) as Record<string, Json>),
                pageInfo: { hasPreviousPage: true },
              }
            : draftsOf(now.drafts ?? []),
        ...(now.quiet === true ? { reviewThreads: startOf([]) } : {}),
        ...(now.held === true
          ? {
              comments: {
                nodes: [
                  {
                    id: "C9",
                    author: { __typename: "User", login: "kim" },
                    authorAssociation: "MEMBER",
                    body: `<!-- review:held head=${at.head} -->\nLet me look.`,
                    createdAt: "2026-01-05T09:00:00Z",
                  },
                ],
              },
            }
          : {}),
        files: filesOf(
          now.files ?? ["src/shelf.ts"],
          now.more,
          now.renamed === true ? "RENAMED" : "MODIFIED",
        ),
        ...(now.queue === undefined
          ? {}
          : {
              isMergeQueueEnabled: true,
              mergeQueueEntry:
                now.queue === "joined"
                  ? {
                      id: now.entry === undefined ? "Q1" : now.entry,
                      position: now.position ?? 1,
                    }
                  : null,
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
                  state: now.changesRequested
                    ? "CHANGES_REQUESTED"
                    : "APPROVED",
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
  const reviewedAs = async (
    kind: "asked" | "accepted",
    number = ONE.number,
  ): Promise<void> => {
    doneOf(
      await g.press(g.home).call("pr.plantReview", {
        number,
        branch: me,
        head: at.head,
        kind,
      }),
    );
  };
  const agrees = async (what = PROOF, safe: readonly Json[] = []) =>
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what }],
        needsYou: needsYou ?? [],
        safe,
      }),
    );
  const explains = (over: { readonly [part: string]: Json } = {}) =>
    fixer.call("pr.agree", {
      explain: {
        ...SONG,
        head: at.head,
        picture: { kind: "none", why: "The sentence says it all." },
        ...over,
      },
    });
  const showsProof = async (
    what = PROOF,
    evidence = "12 pass",
    result?: string,
  ) => {
    doneOf(
      await fixer.call("pr.proved", {
        what,
        head: at.head,
        evidence,
        ...(result === undefined ? {} : { result }),
      }),
    );
  };
  const proves = async (what = PROOF, evidence = "12 pass"): Promise<void> => {
    await showsProof(what, evidence);
    doneOf(await explains());
    await reviewedAs("asked");
    await reviewedAs("accepted");
  };
  if (needsYou !== null) {
    await agrees();
    await proves();
  }
  const look = async (now: Shows = {}): Promise<void> => {
    shows(now);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
  };
  const cards = () => {
    const open = g.tendOf(g.home).openAsks();
    const ids = open.kind === "asks" ? open.asks.map((one) => one.ask) : [];
    return g
      .record()
      .asks.filter(
        (one) =>
          one.key?.startsWith(yesKey(ONE)) === true &&
          !asksMerge(one) &&
          !asksWhoLands(one) &&
          ids.includes(one.id),
      );
  };
  const says = async (label: string): Promise<void> => {
    const card = cards()[0]!;
    await g.answer(card.id, label);
  };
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
  const gates = async (now: Shows = showing.now) => {
    shows(now);
    return doneOf(await fixer.call("pr.gates", ONE));
  };
  const merge = async (now: Shows = {}, manual = false) => {
    expect(await gates(now)).toMatchObject(
      manual
        ? { manual: true, blocked: [], holds: [{ who: "tender" }] }
        : { manual: false, lands: true, holds: [] },
    );
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    const merged = doneOf(
      await g.press(g.home).call("pr.merge", {
        ...ONE,
        how: "squash",
        head: at.head,
      }),
    );
    expect(merged).toMatchObject({ merged: ONE.number, head: at.head });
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
    gates,
    merge,
    agrees,
    explains,
    showsProof,
    pushes,
    proves,
  };
};

const keptOf = async (
  { g }: Pick<Awaited<ReturnType<typeof planted>>, "g">,
  key: string,
) => doneOf(await g.press(g.home).call("pr.peek", { key })).value;

type Ask = ReturnType<Garden["record"]>["asks"][number];

const asksMerge = ({ wants }: Ask): boolean =>
  wants.kind === "answer" &&
  wants.questions[0]?.question.startsWith("Merge ") === true;

const asksWhoLands = ({ key, wants }: Ask): boolean =>
  key?.startsWith(yesKey(ONE)) === true &&
  wants.kind === "answer" &&
  wants.questions[0]?.question.startsWith("Who lands ") === true;

const drawnOn = (p: { readonly cards: () => readonly Ask[] }): string => {
  const wants = p.cards()[0]?.wants;
  if (wants?.kind !== "answer" || wants.argument.kind !== "visual")
    throw new Error("nothing is drawn");
  const { statements } = wants.argument;
  expect(staticNote(statements).kind).toBe("drawn");
  return statements;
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
      "enablePullRequestAutoMerge",
      "disablePullRequestAutoMerge",
      "enqueuePullRequest",
      "dequeuePullRequest",
    ].filter((name) => query.includes(name));
  });

const takes = (g: Garden): void =>
  answer(g.world.http, graphqlOk({ done: { clientMutationId: null } }));

const tick = async (g: Garden): Promise<void> => {
  await g.advance(AFTERS_LOOK_MS);
  await g.acted();
};

const DRAFT = "convertPullRequestToDraft";
const READY = "markPullRequestReadyForReview";
const OFF = "disablePullRequestAutoMerge";

describe("a check run after verification", () => {
  test.each([false, true])(
    "running checks after ready block landing but do not redraft or dequeue (named: %s)",
    async (named) => {
      const { g, shows, fixer, gates, reviewedAs, pushes } = await planted([]);
      if (named) {
        doneOf(
          await fixer.call("pr.agree", {
            proof: [{ kind: "check", check: "unit" }],
            needsYou: [],
            safe: [],
          }),
        );
        await reviewedAs("asked");
        await reviewedAs("accepted");
      }
      shows({ draft: true, named });
      takes(g);
      await tick(g);
      expect(mutations(g)).toEqual([READY]);
      g.restart();
      for (const queue of ["open", "joined"] as const) {
        const running = {
          named,
          ci: "PENDING",
          drafts: ["ReadyForReview"],
          queue,
        } as const;
        shows(running);
        await tick(g);
        expect((await gates()).lands).toBe(false);
      }
      shows({ named, drafts: ["ReadyForReview"] });
      await tick(g);
      expect(mutations(g)).toEqual([READY]);
      pushes();
      shows({ named, ci: "PENDING" });
      takes(g);
      await tick(g);
      expect(mutations(g)).toEqual([READY, DRAFT]);
    },
  );
  test("a previously verified queued head keeps its place through a rerun, but not a change of terms", async () => {
    const { g, shows, agrees } = await planted([]);
    shows({ queue: "joined" });
    await tick(g);
    shows({ queue: "joined", ci: "PENDING" });
    await tick(g);
    expect(mutations(g)).toEqual([]);
    await agrees("a new proof");
    takes(g);
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual(["dequeuePullRequest", DRAFT]);
  });
});

test("the same unmet head goes back to draft once; an outside ready is neither a yes nor takeover", async () => {
  const { g, shows, gates, pushes } = await planted([LOOK]);
  shows();
  takes(g);
  await tick(g);
  shows({ draft: true, drafts: ["ConvertToDraft"] });
  await tick(g);
  g.restart();
  shows({ drafts: ["ConvertToDraft", "ReadyForReview"] });
  for (const _ of [1, 2, 3, 4]) {
    takes(g);
    await tick(g);
  }
  expect(mutations(g)).toEqual([DRAFT]);
  expect(await gates()).toMatchObject({
    manual: false,
    lands: false,
    holds: [{ who: "person" }],
  });
  pushes();
  await tick(g);
  expect(mutations(g)).toEqual([DRAFT, DRAFT]);
});

test("changed terms at a returned head get one fresh draft, not another for the same terms", async () => {
  const { g, fixer, shows, reviewedAs } = await planted([LOOK]);
  shows();
  takes(g);
  await tick(g);
  shows({ draft: true, drafts: ["ConvertToDraft"] });
  await tick(g);
  const newTerms = {
    proof: [{ kind: "shown", what: PROOF }],
    needsYou: [{ ...LOOK, what: "a new handle" }],
    safe: [],
  };
  doneOf(await fixer.call("pr.agree", newTerms));
  await reviewedAs("asked");
  await reviewedAs("accepted");
  shows({ drafts: ["ConvertToDraft", "ReadyForReview"] });
  takes(g);
  await tick(g);
  expect(mutations(g)).toEqual([DRAFT, DRAFT]);
  doneOf(await fixer.call("pr.agree", newTerms));
  shows({
    drafts: [
      "ConvertToDraft",
      "ReadyForReview",
      "ConvertToDraft",
      "ReadyForReview",
    ],
  });
  await tick(g);
  expect(mutations(g)).toEqual([DRAFT, DRAFT]);
});

describe("agreed before the first review", () => {
  test("an upgrade keeps existing terms without a review and returns the open change once", async () => {
    const { g, me, at, gates } = await planted(null);
    const earlier = acceptedAt(at.head, g.home, g.clock.now());
    doneOf(
      await g.press(g.home).call("pr.plant", {
        key: branchKey("o", "r", me),
        value: JSON.stringify({ ...earlier, review: null }),
      }),
    );
    g.restart();
    takes(g);
    await tick(g);
    g.restart();
    await tick(g);
    expect(mutations(g)).toEqual([DRAFT]);
    expect(await gates()).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ who: "ourReviewer" }],
    });
  });

  for (const [name, now, needsYou, writes] of [
    ["a bot", { autoMerge: true }, [], [OFF, DRAFT]],
    ["an open change awaiting a choice", {}, [LOOK], [DRAFT]],
    [
      "a queued change awaiting a choice",
      { queue: "joined" },
      [LOOK],
      ["dequeuePullRequest", DRAFT],
    ],
  ] as const) {
    test(`missing proof holds ${name}`, async () => {
      const { g, fixer, shows, gates, look, cards } = await planted(null);
      doneOf(
        await fixer.call("pr.agree", {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou,
          safe: [],
        }),
      );
      shows(now);
      for (const _ of writes) takes(g);
      await tick(g);
      expect(mutations(g)).toEqual([...writes]);
      await look({ draft: true, drafts: ["ConvertToDraft"] });
      expect(await gates()).toMatchObject({
        manual: false,
        lands: false,
        holds: expect.arrayContaining([
          expect.objectContaining({ line: expect.stringContaining(PROOF) }),
          ...needsYou.map(({ what }) =>
            expect.objectContaining({ line: expect.stringContaining(what) }),
          ),
        ]),
      });
      expect(cards()).toHaveLength(0);
      expect(mutations(g)).toEqual([...writes]);
    });
  }

  for (const [reason, now, needsYou, settings] of [
    [LOOK.what, {}, [LOOK], {}],
    [MIGRATION, { files: ["src/shelf.ts", MIGRATION] }, [], {}],
    ["nothing lands without you", {}, [], { "pr.nothingWithoutYou": "always" }],
    ["ADR", { labels: ["adr"] }, [], {}],
  ] as const) {
    test(`the person can decide on ${reason} without replacing the missing review`, async () => {
      const {
        g,
        fixer,
        showsProof,
        explains,
        lists,
        shows,
        gates,
        look,
        cards,
        says,
      } = await planted(null, settings);
      doneOf(
        await fixer.call("pr.agree", {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou,
          safe: [],
        }),
      );
      await showsProof(PROOF, "12 pass", SILENT);
      doneOf(await explains(LISTENED));
      if (reason === MIGRATION) lists("a1");
      shows({ ...now, autoMerge: true });
      takes(g);
      takes(g);
      await tick(g);
      expect(mutations(g)).toEqual([OFF, DRAFT]);
      await look({ ...now, draft: true, drafts: ["ConvertToDraft"] });
      expect(cards()).toHaveLength(1);
      expect(cards()[0]?.context).toContain(reason);
      await says(YES);
      await tick(g);
      expect(await gates()).toMatchObject({
        manual: false,
        lands: false,
        holds: [{ who: "ourReviewer", holds: "draft" }],
      });
      expect(mutations(g)).toEqual([OFF, DRAFT]);
    });
  }
});

test("a verification request waits visibly for review without asking for a takeover", async () => {
  const { g, me, agrees, showsProof, gates, shows } = await planted(null, {
    repository: REMOTE,
  });
  g.wear("fixer");
  listsOpen(g.world.http, [
    {
      ...pull(1, 1),
      headRefName: me,
      author: { login: TEND },
      updatedAt: "2026-01-04T00:00:00Z",
    },
  ]);
  await g.advance(OPEN_PULLS_LOOK_MS);
  await g.acted();
  expect(g.record().asks).toEqual([]);
  expect(
    g
      .record()
      .mails.filter((one) => one.to === me && one.body.includes("pr.agree")),
  ).toHaveLength(1);
  await agrees();
  await showsProof();
  takes(g);
  await tick(g);
  shows({ draft: true, drafts: ["ConvertToDraft"] });
  expect(await gates()).toMatchObject({
    manual: false,
    lands: false,
    holds: [{ line: expect.stringContaining("Reviewer") }],
  });
  expect(mutations(g)).toEqual([DRAFT]);
  const reader = g.wear("fixer");
  await g.leave(me, { kind: "person" });
  g.restart();
  for (let n = 0; n < 10; n++) await tick(g);
  expect(doneOf(await reader.call("pr.gates", ONE))).toMatchObject({
    manual: false,
    lands: false,
    holds: [{ line: expect.stringContaining("Reviewer") }],
  });
  expect(mutations(g)).toEqual([DRAFT]);
  const detail = await g.wordDetail(g.home, LINK);
  expect(detail?.card).toContain("Build and land");
  expect(detail?.actions.map((one) => one.label)).not.toContain(
    "Take over in draft",
  );
  expect(doneOf(await reader.call("pr.gates", ONE)).lands).toBe(false);
  expect(mutations(g)).toEqual([DRAFT]);
});

test("when a separate wait disarms a manual change, the person sees why and auto-merge stays off", async () => {
  const { g, fixer, shows } = await planted([]);
  shows({ draft: true });
  takes(g);
  doneOf(await g.press(g.home).call("pr.ready", ONE));
  for (const _ of [1, 2, 3])
    g.world.http.respond(
      "POST",
      `${REST}/issues/1/comments`,
      ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
    );
  shows({ autoMerge: true });
  takes(g);
  takes(g);
  doneOf(await fixer.call("pr.waitFor", { ...ONE, on: "approvals: 2" }));
  shows({ draft: true, drafts: ["ConvertToDraft"] });
  doneOf(await fixer.call("pr.unblock", { ...ONE, by: "approvals: 2" }));
  expect(mutations(g)).toEqual([READY, OFF, DRAFT]);
  expect(
    g
      .record()
      .asks.some(
        (one) =>
          one.context.includes("auto-merge") &&
          one.context.includes("approvals: 2"),
      ),
  ).toBe(true);
});

describe("a change that needs the person's yes", () => {
  test("the decision shows the change, hazard and current proof without opening the full report", async () => {
    const need = {
      ...LOOK,
      why: "hazard",
      what: "Old readers may miss archived shelves",
      change: { before: "Two shelf names", after: "One shelf name" },
    };
    const { look, cards, fixer, at, reviewedAs, lists } = await planted([]);
    const what = "Read a shelf using each name";
    doneOf(
      await fixer.call("pr.agree", {
        needsYou: [need],
        safe: [],
        proof: [
          { kind: "shown", what },
          { kind: "check", check: "unit" },
        ],
      }),
    );
    const record = {
      what,
      head: at.head,
      evidence: "bun test shelf\n" + "log ".repeat(300),
    };
    expect((await fixer.call("pr.proved", record)).kind).toBe("refused");
    doneOf(
      await fixer.call("pr.proved", {
        ...record,
        result: "Both returned the same shelf.",
      }),
    );
    await reviewedAs("asked");
    await reviewedAs("accepted");
    lists("a1");
    await look({ draft: true, named: true, files: [MIGRATION] });
    const card = cards()[0]!;
    const visual = card.wants.kind === "answer" ? card.wants.argument : null;
    if (visual?.kind !== "visual") throw new Error("No visual on the decision");
    expect(staticNote(visual.statements).kind).toBe("drawn");
    for (const words of [
      need.change.before,
      need.change.after,
      need.what,
      'Migration("7-shelves.sql", "removes", [], [Entity("t0", "shelf"',
      what,
      "Both returned the same shelf.",
      "unit",
      "Passed",
    ])
      expect(visual.statements).toContain(words);
    expect(visual.statements).not.toContain(at.head.slice(0, 7));
    expect(visual.statements).not.toContain("bun test");
    expect(visual.statements).not.toContain("log log");
    expect(visual.statements).not.toContain("Check the files");
    expect(card.context).toContain(
      `Schema change in ${MIGRATION}:\n- table shelf`,
    );
    expect(card.context).toContain(at.head.slice(0, 7));
    expect(card.context).toContain("log log");
    expect(card.context).not.toContain("12 pass");
  });

  test("a ready change goes back to draft before the people on GitHub approve it", async () => {
    const { g, shows } = await planted([LOOK]);
    shows({ approved: false, requested: ["kim"] });
    takes(g);
    await tick(g);
    expect(mutations(g)).toContain(DRAFT);
  });

  test("a draft asks nothing while its checks or our review are outstanding", async () => {
    const { look, cards, reviewedAs } = await planted([LOOK]);
    await look({ draft: true, ci: "PENDING" });
    expect(cards()).toHaveLength(0);
    await reviewedAs("asked");
    await look({ draft: true });
    expect(cards()).toHaveLength(0);
    await reviewedAs("accepted");
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
  });

  test("asks for the yes while a draft and only then marks it ready for GitHub review", async () => {
    const { g, look, cards, says, gates, merge } = await planted([LOOK]);
    const draft = { draft: true, approved: false };
    await look(draft);
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.context).toContain(LOOK.what);
    expect(cards()[0]?.context).toContain(LOOK.look);
    expect(cards()[0]?.context).toContain(`- ${PROOF}: 12 pass`);
    expect(await gates()).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ who: "person", holds: "draft" }],
    });
    expect(mutations(g)).not.toContain(READY);
    await says(YES);
    takes(g);
    await tick(g);
    expect(mutations(g)).toContain(READY);
    expect(cards()).toHaveLength(0);
    expect(await gates({ approved: false })).toMatchObject({
      lands: false,
      holds: [],
    });
    await merge();
  });

  test("not yet tells its tender, asks nothing more at that head, and asks again at the next", async () => {
    const { g, me, look, cards, says, pushes, proves } = await planted([LOOK]);
    await look({ draft: true });
    await says(NOT_YET);
    await look({ draft: true });
    expect(mutations(g)).not.toContain(READY);
    const same = cards().length;
    pushes();
    await proves();
    await look({ draft: true });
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
    const shelf = { draft: true, files: ["src/shelf.ts", "src/lid.ts"] };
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

  test("a bot's auto-merge is undone each time it returns, even when few calls are left", async () => {
    const { g, look, shows, leaves } = await planted([LOOK]);
    await look({ draft: true });
    for (const remaining of [3_999, 450]) {
      leaves(remaining, g.clock.now() + 45 * 60_000);
      doneOf(
        await g.press(g.home).call("pr.view", { ...ONE, reading: "whole" }),
      );
      shows({ autoMerge: true });
      const before = mutations(g).length;
      takes(g);
      takes(g);
      await tick(g);
      expect(mutations(g).slice(before)).toContain(OFF);
    }
  });

  test("once its Tendy ended, its garden still takes auto-merge off while the yes is open", async () => {
    const { g, me, look, shows } = await planted([LOOK], {}, true);
    await look({ draft: true });
    await g.leave(me, { kind: "person" });
    shows({ autoMerge: true });
    takes(g);
    takes(g);
    await tick(g);
    expect(mutations(g)).toContain(OFF);
  });

  test("not yet, once nobody is on the change, goes to the head of its garden", async () => {
    const { g, me, look, says } = await planted([LOOK]);
    await look({ draft: true });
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

  test("a change that comes to need the yes after its Tendy ended is asked about too", async () => {
    const { g, me, at, cards, reviewedAs, shows } = await planted([LOOK], {
      repository: REMOTE,
    });
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    shows({ draft: true });
    const sweeps = async (head: string) => {
      listsOpen(g.world.http, [
        {
          ...pull(1, 1),
          isDraft: true,
          headRefOid: head,
          headRefName: me,
          author: { login: TEND },
          updatedAt: "2026-01-04T00:00:00Z",
        },
      ]);
      await g.advance(OPEN_PULLS_LOOK_MS);
      await g.acted();
    };
    await sweeps("0".repeat(39) + "f");
    expect(cards()).toEqual([]);
    await reviewedAs("accepted");
    await sweeps(at.head);
    expect(cards()).toHaveLength(1);
  });

  test("a card for a yes closes once its change ended, though its Tendy ended before", async () => {
    const { g, me, look, cards, shows } = await planted([LOOK], {
      repository: REMOTE,
    });
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(cards()).toHaveLength(1);
    shows({ closed: true });
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(cards()).toEqual([]);
  });

  test("a change whose terms no longer need them closes the card by itself", async () => {
    const { fixer, look, cards } = await planted([LOOK]);
    await look({ draft: true });
    const before = cards().length;
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [],
        safe: [],
      }),
    );
    await look({ draft: true });
    expect([before, cards().length]).toEqual([1, 0]);
  });

  test("checks that run again leave the card as it is, and an answer then counts", async () => {
    const { g, look, cards, says, gates } = await planted([LOOK]);
    const draft = { draft: true, named: true };
    await look(draft);
    const [card] = cards();
    expect(card).toBeDefined();
    for (const ci of ["PENDING", "PENDING", "SUCCESS", "PENDING"] as const) {
      await look({ ...draft, ci });
      expect(cards()).toEqual([card!]);
    }
    await says(YES);
    expect(cards()).toEqual([]);
    await look(draft);
    expect(cards()).toEqual([]);
    expect((await gates()).holds).toEqual([]);
    expect(g.record().asks).toHaveLength(1);
  });

  test("a rerunning check does not let an old answer approve a new head", async () => {
    const { g, look, cards, pushes } = await planted([LOOK]);
    await look({ draft: true, named: true });
    const card = cards()[0]!;
    await look({ draft: true, named: true, ci: "PENDING" });
    pushes();
    expect((await g.answer(card.id, YES)).kind).toBe("refused");
  });

  test("a check the agreement names as its proof may run again under the card too", async () => {
    const { fixer, explains, look, cards, reviewedAs } = await planted(null);
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "check", check: "unit" }],
        needsYou: [LOOK],
        safe: [],
      }),
    );
    doneOf(await explains());
    await reviewedAs("asked");
    await reviewedAs("accepted");
    const draft = { draft: true, named: true };
    await look(draft);
    const [card] = cards();
    expect(card?.context).toEndWith(
      "\n\nShown on this version (0000000):\n- the check “unit” passed on GitHub",
    );
    await look({ ...draft, ci: "PENDING" });
    expect(cards()).toEqual([card!]);
  });

  test.each([
    ["GitHub requires", "FAILURE", "SUCCESS"],
    ["GitHub does not require, while another still runs", "PENDING", "FAILURE"],
  ] as const)(
    "a check that fails as they run again closes the card: one %s",
    async (_name, unit, browser) => {
      const { g, look, cards } = await planted([LOOK]);
      const shown = { draft: true, required: ["unit"] };
      await look({ draft: true });
      const [card] = cards();
      await look({ ...shown, ci: "PENDING" });
      expect(cards()).toEqual([card!]);
      await look({ ...shown, ran: { unit, browser } });
      expect(cards()).toEqual([]);
      expect(
        g.record().closes.find((one) => one.ask === card!.id)?.why,
      ).toContain("checks come first");
    },
  );

  test("while checks run again, the card goes once something else comes before the yes", async () => {
    const { look, cards, reviewedAs } = await planted([LOOK]);
    await look({ draft: true });
    await reviewedAs("asked");
    await look({ draft: true, ci: "PENDING" });
    expect(cards()).toEqual([]);
  });

  test.each(["SUCCESS", "PENDING"] as const)(
    "no card asks while the change waits its turn, and one that is open goes, its checks at %s",
    async (ci) => {
      const { g, fixer, look, cards, gates } = await planted([LOOK]);
      const asks = async () => doneOf(await fixer.call("pr.tender", ONE)).asks;
      for (const _ of [1, 2])
        g.world.http.respond(
          "POST",
          `${REST}/issues/1/comments`,
          ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
        );
      await look({ draft: true });
      expect([cards().length, await asks()]).toEqual([1, true]);
      const on = `until ${new Date(g.clock.now() + 3_600_000).toISOString().slice(0, 19)}Z`;
      doneOf(
        await fixer.call("pr.waitFor", { ...ONE, on, schedule: "person" }),
      );
      await look({ draft: true, ci });
      expect([cards(), await asks()]).toEqual([[], false]);
      await look({ draft: true });
      expect(cards()).toEqual([]);
      expect(await gates()).toMatchObject({
        stand: {
          who: "turn",
          line: expect.stringMatching(/^after .*, then you$/),
        },
      });
    },
  );

  test("a corrected result at the same commit replaces the open decision without repeating unchanged evidence", async () => {
    const { fixer, at, look, cards } = await planted([LOOK]);
    await look({ draft: true });
    const first = cards()[0]!;
    const updated = {
      what: PROOF,
      head: at.head,
      result: "Both readers found the shelf.",
      evidence: "14 pass",
    };
    doneOf(await fixer.call("pr.proved", updated));
    await look({ draft: true });
    const corrected = cards()[0]!;
    expect(corrected.id).not.toBe(first.id);
    expect(corrected.context).toContain(updated.result);
    expect(corrected.context).not.toContain("12 pass");
    doneOf(await fixer.call("pr.proved", updated));
    await look({ draft: true });
    expect(cards()).toEqual([corrected]);
  });

  test("terms agreed and reviewed anew at the same commit replace the card with one that says them", async () => {
    const { fixer, look, cards, reviewedAs } = await planted([LOOK]);
    await look({ draft: true });
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [{ ...LOOK, what: "a new name for the shelf" }],
        safe: [],
      }),
    );
    await reviewedAs("asked");
    await reviewedAs("accepted");
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.context).toContain("a new name for the shelf");
    expect(cards()[0]!.context).not.toContain(LOOK.what);
  });

  test("while checks run again, the card goes once nothing needs the person", async () => {
    const { look, cards } = await planted([], {
      "pr.nothingWithoutYou": "until 2026-01-05T09:20:00Z",
    });
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    await look({ draft: true, ci: "PENDING" });
    expect(cards()).toEqual([]);
  });

  test("looks at a change whose card stays while checks run read GitHub no more than at one with no card", async () => {
    const reads = async (needsYou: readonly Json[]) => {
      const { g, look, cards } = await planted(needsYou);
      await look({ draft: true });
      const before = readsSent(g.world).length;
      await look({ draft: true, ci: "PENDING" });
      await look({ draft: true, ci: "PENDING" });
      return [cards().length, readsSent(g.world).length - before];
    };
    const [[none, without], [one, withCard]] = [
      await reads([]),
      await reads([LOOK]),
    ];
    expect([none, one]).toEqual([0, 1]);
    expect(withCard).toBe(without!);
  });

  test.each(["SUCCESS", "PENDING"] as const)(
    "a push proved before the next look replaces the card with one that shows the new commit's proof, its checks at %s",
    async (ci) => {
      const { look, cards, pushes, proves } = await planted([LOOK]);
      await look({ draft: true });
      const [first] = cards();
      pushes();
      await proves(PROOF, "14 pass");
      await look({ draft: true, ci });
      expect(cards().map((one) => one.id)).not.toContain(first!.id);
      await look({ draft: true });
      expect(cards()).toHaveLength(1);
      expect(cards()[0]!.context).toContain("14 pass");
      expect(cards()[0]!.context).not.toContain("12 pass");
    },
  );

  test("a yes on a card from before a push is refused, and what the push changed is asked", async () => {
    const { g, look, cards, pushes, proves, lists } = await planted([]);
    const held = { draft: true, files: [MIGRATION] };
    lists("a1");
    await look(held);
    pushes();
    await proves();
    lists("b2");
    expect(why(await g.answer(cards()[0]!.id, YES))).toContain(MOVED_ON);
    await look(held);
    expect(cards()).toHaveLength(1);
    expect(g.record().asks).toHaveLength(2);
  });
});

describe("a change tended in a garden inside another", () => {
  const nested = async () => {
    const all = await planted([LOOK], {}, true);
    const { g, me } = all;
    const garden = getTendy(g.roster.roster(), me)!.parent!;
    const head = g.tendOf(garden);
    const openIn = (tendy: TendyId) => {
      const read = g.tendOf(tendy).openAsks();
      return read.kind === "asks"
        ? read.asks.filter(({ key }) => key.startsWith(yesKey(ONE)))
        : [];
    };
    const from = () =>
      g.roster.roster().entries.flatMap(({ id }) => openIn(id).map(() => id));
    all.shows({ draft: true });
    return { ...all, head, garden, from, openIn };
  };

  test("its garden's head looking first asks in that garden, and no later look asks again", async () => {
    const { head, garden, from, look, openIn } = await nested();
    await head.call("pr.askAsHead", {});
    const first = openIn(garden);
    await look({ draft: true });
    await head.call("pr.askAsHead", {});
    expect(from()).toEqual([garden]);
    expect(openIn(garden)).toEqual(first);
  });

  test.each(["its tender", "its garden's head"])(
    "a card an earlier version left in the garden above moves down when %s looks",
    async (looker) => {
      const { g, head, garden, from, look } = await nested();
      await head.call("pr.plantCard", { own: false });
      expect(from()).toEqual([g.home]);
      if (looker === "its tender") await look({ draft: true });
      else await head.call("pr.askAsHead", {});
      expect(from()).toEqual([garden]);
    },
  );

  test("two cards raised at once in its garden are one after the next look", async () => {
    const { head, garden, from } = await nested();
    await head.call("pr.plantCard", { own: true });
    await head.call("pr.plantCard", { own: true });
    expect(from()).toEqual([garden, garden]);
    await head.call("pr.askAsHead", {});
    expect(from()).toEqual([garden]);
  });

  test("two looks of its garden's head at once leave one card", async () => {
    const { head, garden, from } = await nested();
    await Promise.all([
      head.call("pr.askAsHead", {}),
      head.call("pr.askAsHead", {}),
    ]);
    expect(from()).toEqual([garden]);
  });

  const RACES = [0, 1, 2];

  const ORDERS = RACES.flatMap((apart) => [
    [apart, "its own"] as const,
    [apart, "the other"] as const,
  ]);

  const race = async (first: Tend, second: Tend, apart: number) => {
    const looks = [first.call("pr.askAsHead", {})];
    for (let turn = 0; turn < apart; turn += 1) await Promise.resolve();
    looks.push(second.call("pr.askAsHead", {}));
    await Promise.all(looks);
  };

  const outsider = (g: Garden) => {
    const tend = g.wear("fixer");
    if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    return { tend, tendy: tend.caller.who.tendy };
  };

  test.each(ORDERS)(
    "the garden its tender moved to and the one it left, looking %s apart with %s first, leave one card in the new one",
    async (apart, first) => {
      const { g, me, head, from } = await nested();
      const { tend, tendy } = outsider(g);
      g.roster.put({ ...getTendy(g.roster.roster(), me)!, parent: tendy });
      await (first === "its own"
        ? race(tend, head, apart)
        : race(head, tend, apart));
      expect(from()).toEqual([tendy]);
    },
  );

  test.each(ORDERS)(
    "with nobody on it, its garden and another, looking %s apart with %s first, leave one card in its own",
    async (apart, first) => {
      const { g, me, head, garden, from } = await nested();
      await g.leave(me, { kind: "person" });
      const { tend } = outsider(g);
      await (first === "its own"
        ? race(head, tend, apart)
        : race(tend, head, apart));
      expect(from()).toEqual([garden]);
    },
  );

  test.each(RACES)(
    "two gardens that are not its own, looking %s apart, leave one card",
    async (apart) => {
      const { g, me, from } = await nested();
      await g.leave(me, { kind: "person" });
      await race(outsider(g).tend, outsider(g).tend, apart);
      expect(from()).toHaveLength(1);
    },
  );

  test("a look while the person answers a card in another garden raises no second", async () => {
    const { g, me, head, garden, openIn } = await nested();
    await head.call("pr.askAsHead", {});
    const { who } = g.wear("fixer").caller;
    if (who.kind !== "tendy") throw new Error("not a Tendy");
    g.roster.put({ ...getTendy(g.roster.roster(), me)!, parent: who.tendy });
    const [card] = openIn(garden);
    const answers: Promise<unknown>[] = [];
    g.world.http.respondAlways(() => {
      if (answers.length === 0) answers.push(g.answer(card!.ask, YES));
      return null;
    });
    await g.tendOf(who.tendy).call("pr.askAsHead", {});
    expect(answers).toHaveLength(1);
    await Promise.all(answers);
    expect(
      g.record().asks.filter((one) => one.key?.startsWith(yesKey(ONE))),
    ).toHaveLength(1);
  });

  test("two gardens that are not its own do not take the card from each other", async () => {
    const { g, me, openIn, from } = await nested();
    await g.leave(me, { kind: "person" });
    const [one, other] = [g.wear("fixer"), g.wear("fixer")];
    if (one.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    const { tendy } = one.caller.who;
    await one.call("pr.askAsHead", {});
    const first = openIn(tendy);
    await other.call("pr.askAsHead", {});
    await one.call("pr.askAsHead", {});
    expect(from()).toEqual([tendy]);
    expect(openIn(tendy)).toEqual(first);
  });

  test("a tender that moved to another garden takes the card with it", async () => {
    const { g, me, head, from, look } = await nested();
    await head.call("pr.askAsHead", {});
    const { who } = g.wear("fixer").caller;
    if (who.kind !== "tendy") throw new Error("not a Tendy");
    g.roster.put({ ...getTendy(g.roster.roster(), me)!, parent: who.tendy });
    await look({ draft: true });
    expect(from()).toEqual([who.tendy]);
    await head.call("pr.askAsHead", {});
    expect(from()).toEqual([who.tendy]);
  });

  test("with nobody on it and its garden not looking, the garden that looks asks, once", async () => {
    const { g, me, head, garden, from, openIn } = await nested();
    await g.leave(me, { kind: "person" });
    const other = g.wear("fixer");
    if (other.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    const { tendy } = other.caller.who;
    await other.call("pr.askAsHead", {});
    const first = openIn(tendy);
    await other.call("pr.askAsHead", {});
    expect(from()).toEqual([tendy]);
    expect(openIn(tendy)).toEqual(first);
    await head.call("pr.askAsHead", {});
    await other.call("pr.askAsHead", {});
    expect(from()).toEqual([garden]);
  });

  test("after its tender ended, the head keeps the one card there, and the person's yes there closes it", async () => {
    const { g, me, head, garden, from, openIn } = await nested();
    await head.call("pr.askAsHead", {});
    await g.leave(me, { kind: "person" });
    await head.call("pr.askAsHead", {});
    expect(from()).toEqual([garden]);
    await g.answer(openIn(garden)[0]!.ask, YES);
    await head.call("pr.askAsHead", {});
    expect(from()).toEqual([]);
    expect(doneOf(await head.call("pr.gates", ONE)).holds).toEqual([]);
  });

  test("once nothing is asked, cards in both gardens close", async () => {
    const { head, from, look, shows } = await nested();
    await head.call("pr.plantCard", { own: false });
    shows({ draft: true, ci: "PENDING" });
    await look({ draft: true, ci: "PENDING" });
    expect(from()).toEqual([]);
  });
});

describe("who can ready or merge a change", () => {
  test("even its Fixer cannot mark it ready or merge it after the person said yes", async () => {
    const { fixer, at, fails, shows, look, says, merge } = await planted([
      LOOK,
    ]);
    await look({ draft: true });
    await says(YES);
    fails(true);
    expect(kindOf(await fixer.call("pr.ready", ONE))).toBe("denied");
    shows();
    const merged = await fixer.call("pr.merge", {
      ...ONE,
      how: "squash",
      head: at.head,
    });
    expect(kindOf(merged)).toBe("denied");
    fails(false);
    await merge();
  });

  test("proof needs our Reviewer's acceptance at this head and on these terms", async () => {
    const { agrees, showsProof, reviewedAs, gates, pushes, proves, merge } =
      await planted(null);
    const waiting = {
      manual: false,
      lands: false,
      holds: [{ who: "ourReviewer", holds: "draft" }],
    };
    await agrees();
    await showsProof();
    await reviewedAs("asked");
    expect(await gates()).toMatchObject(waiting);
    await reviewedAs("accepted");
    expect((await gates()).lands).toBe(true);
    pushes();
    await showsProof();
    expect(await gates()).toMatchObject(waiting);
    await reviewedAs("asked");
    await agrees("a preview round");
    await showsProof("a preview round");
    await reviewedAs("accepted");
    expect(await gates()).toMatchObject(waiting);
    await proves("a preview round");
    await merge();
  });

  test("a push after ready goes back to draft until the new head is proved and reviewed", async () => {
    const { g, pushes, shows, showsProof, reviewedAs, gates } = await planted(
      [],
    );
    expect((await gates()).lands).toBe(true);
    pushes();
    shows({ autoMerge: true });
    takes(g);
    takes(g);
    await tick(g);
    expect(mutations(g)).toContain(OFF);
    expect(mutations(g)).toContain(DRAFT);
    shows({ draft: true, drafts: ["ConvertToDraft"] });
    expect(await gates()).toMatchObject({
      manual: false,
      holds: [{ who: "tender", holds: "draft" }],
    });
    await showsProof();
    await tick(g);
    expect(mutations(g)).not.toContain(READY);
    await reviewedAs("accepted");
    takes(g);
    takes(g);
    await tick(g);
    expect(mutations(g)).toContain(READY);
  });

  test("ending a Tendy when Build and land is unavailable does not substitute for acceptance", async () => {
    const { g, gates, at, me, reviewedAs, merge, shows } = await planted([]);
    const other = g.wear("fixer");
    doneOf(
      await other.call("pr.plantReview", {
        number: ONE.number,
        branch: me,
        head: at.head,
        kind: "asked",
      }),
    );
    if (other.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    await g.leave(other.caller.who.tendy, { kind: "person" });
    shows({ autoMerge: true });
    takes(g);
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual([OFF, DRAFT]);
    shows({ autoMerge: true, drafts: ["ConvertToDraft", "ReadyForReview"] });
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual([OFF, DRAFT, OFF]);
    expect(await gates()).toMatchObject({
      lands: false,
      manual: false,
      holds: [{ who: "ourReviewer" }],
    });
    await reviewedAs("accepted");
    await merge();
  });
});

describe("work and waitFor", () => {
  test("a hand-made draft asks for this version, and only the current answer lets Tend ready it", async () => {
    const p = await planted([]);
    const now = { draft: true, drafts: ["ConvertToDraft"] } as const;
    await p.look(now);
    expect(mutations(p.g)).toEqual([]);
    expect(await p.gates()).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "person" },
    });
    const first = p.cards()[0]!;
    expect(first.context).toContain("draft");
    expect(JSON.stringify(first)).not.toMatch(
      /hand back|take over|manual pull/i,
    );
    const labels = (await p.g.wordDetail(p.g.home, LINK))!.actions.map(
      (action) => action.label,
    );
    expect(labels).not.toContain("Hand back to Tend");
    expect(labels).not.toContain("Ready for review");
    doneOf(await p.explains({ risks: fears("The shelf might fall.") }));
    expect((await p.g.answer(first.id, YES)).kind).toBe("refused");
    await p.look(now);
    expect(mutations(p.g)).toEqual([]);
    expect(p.cards()).toHaveLength(1);
    expect(p.cards()[0]!.context).toContain("The shelf might fall.");
    doneOf(await p.g.answer(p.cards()[0]!.id, YES));
    takes(p.g);
    await tick(p.g);
    expect(mutations(p.g)).toEqual([READY]);
  });

  test("Not yet survives a restart and returns once tomorrow without granting consent", async () => {
    const p = await planted([LOOK]);
    const draft = { draft: true };
    await p.look(draft);
    await p.says(NOT_YET);
    p.g.restart();
    await p.look(draft);
    expect(p.cards()).toHaveLength(0);
    expect(await p.gates()).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "turn" },
    });
    await p.g.advance(24 * 60 * 60_000);
    expect((await p.g.acted()).some((one) => one.listener === "watch")).toBe(
      true,
    );
    const asked = p.cards();
    expect(asked).toHaveLength(1);
    await p.look(draft);
    expect(p.cards()).toEqual(asked);
    expect(mutations(p.g)).toEqual([]);
    expect((await p.gates()).lands).toBe(false);
  });

  test("when the original reason disappears, waiting a day still cannot give consent", async () => {
    const p = await planted([], { "pr.nothingWithoutYou": "always" });
    await p.look({ draft: true });
    doneOf(await p.g.answer(p.cards()[0]!.id, NOT_YET));
    p.g.choose("pr.nothingWithoutYou", "never");
    p.g.clock.advance(24 * 60 * 60_000);
    await p.look({ draft: true });
    expect(p.cards()).toHaveLength(1);
    expect((await p.gates()).next).toMatchObject({
      kind: "waitFor",
      who: "person",
    });
    expect(mutations(p.g)).toEqual([]);
  });

  test("a decline saved by an earlier release is never a merge authorization", async () => {
    const p = await planted([]);
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key: `not-merged:${keyOf(ONE)}`,
        value: JSON.stringify(p.at.head),
      }),
    );
    p.g.restart();
    await p.look();
    expect(await p.gates()).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "person" },
    });
    expect(mutations(p.g)).toEqual([]);
  });

  test.each([
    ["personal", { autoMerge: true }, OFF],
    ["legacy", { queue: "joined" }, "dequeuePullRequest"],
    [
      "legacy draft",
      { autoMerge: true, draft: true, drafts: ["ConvertToDraft"] },
      OFF,
    ],
  ] as const)(
    "%s: disarm landing without moving the draft, including after a restart",
    async (why, now, expected) => {
      const p = await planted([]);
      doneOf(
        await p.g.press(p.g.home).call("pr.plant", {
          key: `manual:${keyOf(ONE)}`,
          value: JSON.stringify(why === "personal" ? "person" : true),
        }),
      );
      p.g.restart();
      p.shows(now);
      p.g.setListeners(p.g.home, "off");
      await tick(p.g);
      expect(mutations(p.g)).toEqual([]);
      p.g.setListeners(p.g.home, "on");
      takes(p.g);
      await tick(p.g);
      expect(mutations(p.g)).toEqual([expected]);
      p.shows({ draft: "draft" in now && now.draft });
      await tick(p.g);
      expect(mutations(p.g)).toEqual([expected]);
      p.shows({ ...now, closed: true });
      await tick(p.g);
      expect(mutations(p.g)).toEqual([expected]);
    },
  );

  test("a known change keeps its protection without a live holder, an outside marker cannot enroll another change", async () => {
    const p = await planted([], { repository: REMOTE });
    for (const number of [1, 2])
      doneOf(
        await p.g.press(p.g.home).call("pr.plant", {
          key: `manual:${keyOf({ ...ONE, number })}`,
          value: JSON.stringify("unknown"),
        }),
      );
    await p.g.leave(p.me, { kind: "person" });
    p.g.wear("fixer");
    listsOpen(
      p.g.world.http,
      [1, 2].map((number) => ({
        ...pull(number, 1),
        headRefName: p.me,
        headRefOid: p.at.head,
        author: { login: TEND },
        updatedAt: "2026-01-04T00:00:00Z",
      })),
    );
    p.shows({ autoMerge: true });
    takes(p.g);
    await p.g.advance(OPEN_PULLS_LOOK_MS);
    await p.g.acted();
    p.shows({});
    await tick(p.g);
    expect(mutations(p.g)).toEqual([OFF]);
    expect(
      p.g
        .record()
        .asks.some((one) => one.key?.startsWith(yesKey({ ...ONE, number: 2 }))),
    ).toBe(false);
  });

  test.each([
    ["review: kim", "reviewer", "people on GitHub"],
    ["approvals: 2", "reviewer", "people on GitHub"],
    ["check: tests", "ci", "checks"],
  ] as const)(
    "%s is owned by the same actor on the detail, stand and gates",
    async (on, who, actor) => {
      const p = await planted([]);
      p.shows({ draft: true, requested: ["kim"] });
      for (const _ of [1, 2])
        p.g.world.http.respond(
          "POST",
          `${REST}/issues/1/comments`,
          ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
        );
      doneOf(await p.fixer.call("pr.waitFor", { ...ONE, on }));
      const result = await p.gates();
      expect(result).toMatchObject({
        lands: false,
        next: { kind: "waitFor", who },
      });
      const detail = await p.g.wordDetail(p.g.home, LINK);
      expect(detail?.status.words).toBe((result.next as { line: string }).line);
      const stand = (await keptOf(
        p,
        `stand:${keyOf(ONE)}`,
      )) as unknown as Stand;
      expect(hasNow(stand)).toBe(actor);
      expect(stand.waits[0]!.who).toBe(who);
    },
  );

  test.each([
    [{ draft: true, ci: "PENDING" }, "ci", "checks"],
    [{ approved: false }, "reviewer", "people on GitHub"],
  ] as const)(
    "a GitHub gate owns the status too: %p",
    async (now, who, actor) => {
      const p = await planted([]);
      const result = await p.gates(now);
      expect(result.next).toMatchObject({ kind: "waitFor", who });
      const detail = await p.g.wordDetail(p.g.home, LINK);
      expect(detail?.status.words).toBe((result.next as { line: string }).line);
      expect(
        hasNow((await keptOf(p, `stand:${keyOf(ONE)}`)) as unknown as Stand),
      ).toBe(actor);
    },
  );

  test("on a verified draft Tend owns the ready action on both surfaces", async () => {
    const p = await planted([]);
    const result = await p.gates({ draft: true });
    expect(result.next).toMatchObject({ kind: "work", who: "tend" });
    expect(result.stand).toMatchObject({
      who: "tend",
      line: "mark ready for review",
    });
    const detail = await p.g.wordDetail(p.g.home, LINK);
    expect(detail?.status.words).toBe((result.next as { line: string }).line);
    expect(
      hasNow((await keptOf(p, `stand:${keyOf(ONE)}`)) as unknown as Stand),
    ).toBe("Tend");
    takes(p.g);
    await tick(p.g);
    expect(mutations(p.g)).toEqual([READY]);
  });

  test("an ended holder's garden gets the verification work shown on the card", async () => {
    const p = await planted(null, { repository: REMOTE });
    await p.g.leave(p.me, { kind: "person" });
    const reader = p.g.wear("fixer");
    listsOpen(p.g.world.http, [
      {
        ...pull(1, 1),
        headRefName: p.me,
        headRefOid: p.at.head,
        author: { login: TEND },
        updatedAt: "2026-01-04T00:00:00Z",
      },
    ]);
    await p.g.advance(OPEN_PULLS_LOOK_MS);
    await p.g.acted();
    const sent = p.g
      .record()
      .mails.filter((one) => one.body.includes("needs verification"));
    expect(sent).toHaveLength(1);
    const gates = doneOf(await reader.call("pr.gates", ONE));
    expect(gates.next).toMatchObject({
      kind: "work",
      who: "tend",
      tendy: sent[0]!.to,
    });
    expect((await p.g.wordDetail(p.g.home, LINK))?.status.words).toBe(
      (gates.next as { line: string }).line,
    );
    expect(mutations(p.g)).toEqual([]);
  });

  test("an entrusted change with no agreement cannot merge itself before verification", async () => {
    const p = await planted(null);
    p.shows({ autoMerge: true });
    takes(p.g);
    await tick(p.g);
    expect(mutations(p.g)).toEqual([OFF]);
  });

  test("an earlier holding record still brings back a decision, not the outside request next to it", async () => {
    const p = await planted([LOOK], { repository: REMOTE });
    await p.g.leave(p.me, { kind: "person" });
    const raw = await keptOf(p, keyOf(ONE));
    if (!isRecord(raw) || !isRecord(raw.tending))
      throw new Error("missing holder");
    const { tending, ...record } = raw;
    const person = p.g.press(p.g.home);
    doneOf(
      await person.call("pr.plant", {
        key: keyOf(ONE),
        value: JSON.stringify({ ...record, holding: tending }),
      }),
    );
    doneOf(
      await person.call("pr.plant", {
        key: `manual:${keyOf({ ...ONE, number: 2 })}`,
        value: JSON.stringify("person"),
      }),
    );
    p.g.restart();
    p.g.wear("fixer");
    p.shows({ draft: true });
    listsOpen(
      p.g.world.http,
      [1, 2].map((number) => ({
        ...pull(number, 1),
        headRefName: p.me,
        headRefOid: p.at.head,
        author: { login: TEND },
        updatedAt: "2026-01-04T00:00:00Z",
      })),
    );
    await p.g.advance(OPEN_PULLS_LOOK_MS);
    await p.g.acted();
    expect(p.cards()).toHaveLength(1);
    expect(
      p.g.record().asks.filter((one) => one.key?.startsWith("yes:")),
    ).toHaveLength(1);
    expect(mutations(p.g)).toEqual([]);
  });

  test("an unagreed change is verification work, not a request for a person to merge it", async () => {
    const p = await planted(null);
    await p.look();
    await p.look();
    expect(await p.gates()).toMatchObject({
      lands: false,
      next: { kind: "work", who: "tender", tendy: p.me },
    });
    expect(
      p.g
        .record()
        .mails.filter(
          (one) => one.to === p.me && one.body.includes("pr.agree"),
        ),
    ).toHaveLength(1);
    expect(p.g.record().asks).toHaveLength(0);
    expect(mutations(p.g)).toEqual([]);
  });
});

describe("changes that require a current decision", () => {
  test("without terms an ADR with a migration stops automatic landing before asking", async () => {
    const { g, shows, cards, gates, lists } = await planted(null, {
      "pr.nothingWithoutYou": "always",
    });
    lists("a1");
    shows({ labels: ["adr"], files: [MIGRATION], autoMerge: true });
    takes(g);
    await tick(g);
    expect(await gates()).toMatchObject({ manual: true, lands: false });
    expect(cards()).toHaveLength(0);
    expect(mutations(g)).toEqual([OFF]);
  });

  test.each([
    ["pr.draft", {}, DRAFT],
    ["pr.ready", { draft: true }, READY],
    ["pr.merge", { queue: "open" }, "enqueuePullRequest"],
  ] as const)(
    "the person's %s (%s) cannot authorize a later push or a bot's automatic merge",
    async (tool, now, mutation) => {
      const { g, at, look, cards, shows, gates, pushes, proves } =
        await planted([LOOK]);
      await look({ draft: true });
      expect(cards()).toHaveLength(1);
      shows(now);
      if (tool === "pr.merge") {
        answer(
          g.world.http,
          graphqlOk({
            enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
          }),
        );
      } else takes(g);
      const input =
        tool === "pr.merge" ? { ...ONE, how: "queue", head: at.head } : ONE;
      doneOf(await g.press(g.home).call(tool, input));
      expect(mutations(g)).toContain(mutation);
      expect((await gates()).manual).toBe(true);
      const before = mutations(g).length;
      if (tool === "pr.merge") {
        shows({ queue: "joined" });
        takes(g);
        await tick(g);
        await look({});
      } else await look({ draft: true });
      expect(cards()).toHaveLength(tool === "pr.merge" ? 0 : 1);
      pushes();
      await proves();
      shows({ autoMerge: true });
      takes(g);
      await tick(g);
      expect((await gates()).manual).toBe(true);
      expect(mutations(g).slice(before)).toEqual(
        tool === "pr.merge" ? ["dequeuePullRequest", OFF] : [OFF],
      );
      await look({});
      expect(cards()).toHaveLength(0);
    },
  );

  test("a draft made on GitHub stays manual even after ready and a push; only the person can hand it back", async () => {
    const { g, fixer, look, gates, cards, pushes, proves } = await planted([
      LOOK,
    ]);
    await look({ draft: true, drafts: ["ConvertToDraft"] });
    expect((await gates()).manual).toBe(true);
    g.restart();
    expect((await gates({ draft: true })).manual).toBe(true);
    pushes();
    await proves();
    const now = { drafts: ["ConvertToDraft", "ReadyForReview"] } as const;
    await look(now);
    expect(cards()).toHaveLength(0);
    expect(mutations(g)).toEqual([]);
    expect(kindOf(await fixer.call("pr.whoLands", GIVEN_BACK))).toBe("denied");
    expect((await gates()).manual).toBe(true);
    expect((await g.press(g.home).call("pr.whoLands", GIVEN_BACK)).kind).toBe(
      "refused",
    );
    expect(await gates()).toMatchObject({
      manual: true,
      lands: false,
      holds: [{ who: "person" }, { who: "person" }],
    });
    await tick(g);
    expect(mutations(g)).toEqual([]);
  });

  test("a Tendy drafting a change the person took over on GitHub cannot hand it back", async () => {
    const { g, fixer, gates, shows } = await planted([]);
    const ready = { drafts: ["ConvertToDraft", "ReadyForReview"] } as const;
    shows(ready);
    takes(g);
    doneOf(await fixer.call("pr.draft", ONE));
    g.restart();
    expect(
      (
        await gates({
          draft: true,
          drafts: [...ready.drafts, "ConvertToDraft"],
        })
      ).manual,
    ).toBe(true);
  });

  test("a current answer does not release a later personal draft", async () => {
    const p = await planted([]);
    const drafts = ["ReadyForReview", "ConvertToDraft"] as const;
    await p.look({ draft: true, drafts });
    doneOf(await p.g.answer(p.cards()[0]!.id, YES));
    expect((await p.gates()).manual).toBe(false);
    await p.look({
      draft: true,
      drafts: [...drafts, "ReadyForReview", "ConvertToDraft"],
    });
    expect((await p.gates()).manual).toBe(true);
    expect(p.cards()).toHaveLength(1);
    expect(mutations(p.g)).toEqual([]);
  });

  test("a ready press cannot answer an outstanding decision or release a later head", async () => {
    const p = await planted([LOOK]);
    p.shows({ draft: true });
    takes(p.g);
    doneOf(await p.g.press(p.g.home).call("pr.ready", ONE));
    p.shows({ autoMerge: true });
    takes(p.g);
    await tick(p.g);
    expect(p.cards()).toHaveLength(0);
    const draft = { draft: true, drafts: ["ConvertToDraft"] } as const;
    await p.look(draft);
    expect(p.cards()[0]?.context).toContain(LOOK.what);
    doneOf(await p.g.answer(p.cards()[0]!.id, YES));
    p.pushes();
    await p.proves();
    await p.look(draft);
    expect(p.cards()).toHaveLength(1);
    expect(mutations(p.g)).toEqual([READY, OFF]);
  });

  test("a press GitHub refuses leaves the change agreed", async () => {
    const { g, gates } = await planted([LOOK]);
    answer(
      g.world.http,
      ok({ errors: [{ type: "UNPROCESSABLE", message: "not now" }] }),
    );
    const pressed = await g.press(g.home).call("pr.draft", ONE);
    expect(pressed.kind).toBe("refused");
    expect(await gates()).toMatchObject({
      manual: false,
      holds: [{ who: "person" }],
    });
  });

  test.each([
    [{ autoMerge: true }, DRAFT],
    [{ queue: "joined" }, "dequeuePullRequest"],
  ] as const)(
    "the person's Draft can still stop %p when the agreement cannot be read",
    async (now, sent) => {
      const { g, me, shows } = await planted([]);
      doneOf(await g.press(g.home).call("pr.plantNewer", { branch: me }));
      shows(now);
      takes(g);
      takes(g);
      doneOf(await g.press(g.home).call("pr.draft", ONE));
      expect(mutations(g)).toContain(sent);
    },
  );
});

describe("a change waiting for a merge decision", () => {
  const MERGE = "Merge it";
  const HAND_BACK = "Hand back to Tend";

  const taken = async (
    needsYou: readonly Json[] | null = [],
    headed = false,
    toolkit: typeof pr = EARLIER,
  ) => {
    const all = await planted(needsYou, {}, headed, toolkit);
    const { g, me } = all;
    const openIn = (tendy: TendyId) => {
      const read = g.tendOf(tendy).openAsks();
      const ids = read.kind === "asks" ? read.asks.map((one) => one.ask) : [];
      return g
        .record()
        .asks.filter((one) => ids.includes(one.id) && asksMerge(one));
    };
    const yours = () =>
      g.roster.roster().entries.flatMap(({ id }) => openIn(id));
    const options = () =>
      yours().flatMap(({ wants }) =>
        wants.kind === "answer"
          ? wants.questions[0]!.options.map((one) => one.label)
          : [],
      );
    const takesOver = async (): Promise<void> => {
      all.shows({ draft: true });
      takes(g);
      doneOf(await g.press(g.home).call("pr.ready", ONE));
    };
    const letters = () => g.record().mails.filter((one) => one.to === me);
    return { ...all, yours, options, takesOver, openIn, letters };
  };

  test("the card for a yes closes with a true reason and one card offers a merge or a later decision", async () => {
    const { g, look, cards, yours, options, takesOver } = await taken([LOOK]);
    await look({ draft: true });
    const asked = cards()[0]!.id;
    await takesOver();
    await look();
    await look();
    expect(cards()).toEqual([]);
    expect(yours()).toHaveLength(1);
    expect(options()).toEqual([MERGE, NOT_YET]);
    const closed = g.record().closes.find((one) => one.ask === asked);
    expect(closed?.why ?? "").not.toContain("nothing is asked");
  });

  const reviewedDrawing = async (p: Awaited<ReturnType<typeof taken>>) => {
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
  };

  test("a manual merge and its card both show the current drawing before a decision", async () => {
    const p = await taken();
    await p.takesOver();
    const merge = async () =>
      (await p.g.wordDetail(p.g.home, LINK))?.actions.find(
        (one) => one.call.tool === "pr.merge",
      );
    doneOf(await p.explains({ picture: songPicture }));
    await reviewedDrawing(p);
    await p.look();
    const before = await merge();
    const first = p.yours()[0]!;
    expect(before?.confirm).toContain("Risk at Song: Might wake the house.");
    expect(first.context).toContain("Risk at Song: Might wake the house.");
    doneOf(await p.explains({ picture: { ...songPicture, risks: [] } }));
    await reviewedDrawing(p);
    await p.look();
    const after = await merge();
    expect(after?.confirm).toContain("Shelf plays Song.");
    expect(after?.confirm).not.toContain("Might wake the house");
    expect(p.yours()[0]?.id).not.toBe(first.id);
    expect(p.yours()[0]?.context).not.toContain("Might wake the house");
    expect((await p.g.answer(first.id, MERGE)).kind).toBe("refused");
    expect(
      allSent(p.g).filter((one) => one.url.endsWith("/pulls/1/merge")),
    ).toEqual([]);
  });

  test.each([
    ["without a picture", { kind: "none", why: "Words suffice." }],
    ["without pins", { ...songPicture, risks: [] }],
    ["with pins", songPicture],
  ] as const)(
    "a manual merge %s shows the risk in words and withdraws both prior confirmations when only the prose changes",
    async (_, picture) => {
      const p = await taken([LOOK]);
      await p.takesOver();
      const detail = async () => {
        const found = await p.g.wordDetail(p.g.home, LINK);
        return {
          revision: found?.revision,
          confirm: found?.actions.find((one) => one.call.tool === "pr.merge")
            ?.confirm,
        };
      };
      const risk = "It could sing at night.";
      const correction = "It could drown out the alarm.";
      doneOf(await p.explains({ picture, risks: fears(risk) }));
      await reviewedDrawing(p);
      await p.look();
      const first = p.yours()[0]!;
      const before = await detail();
      for (const words of [first.context, before.confirm]) {
        expect(words).toContain(risk);
        expect(words).toContain(LOOK.what);
        expect(words).toContain(LOOK.look);
      }
      doneOf(await p.explains({ picture, risks: fears(correction) }));
      await reviewedDrawing(p);
      await p.look();
      const next = p.yours()[0]!;
      const after = await detail();
      expect(next.id).not.toBe(first.id);
      expect(after.revision).not.toBe(before.revision);
      for (const words of [next.context, after.confirm]) {
        expect(words).toContain(correction);
        expect(words).not.toContain(risk);
        if (picture.kind === "drawn" && picture.risks.length > 0)
          expect(words).toContain("Risk at Song: Might wake the house.");
      }
      expect((await p.g.answer(first.id, MERGE)).kind).toBe("refused");
      expect(
        allSent(p.g).filter((one) => one.url.endsWith("/pulls/1/merge")),
      ).toEqual([]);
    },
  );

  for (const queue of [false, true]) {
    test.each(["direct call", "merge button", "current card"] as const)(
      `an unchanged manual ${queue ? "queue" : "merge"} still succeeds through a %s`,
      async (from) => {
        const p = await taken();
        await p.takesOver();
        await p.look(queue ? { queue: "open" } : {});
        if (queue)
          answer(
            p.g.world.http,
            graphqlOk({
              enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
            }),
          );
        else
          p.g.world.http.respond(
            "PUT",
            `${REST}/pulls/1/merge`,
            ok({ merged: true, sha: p.at.head }),
          );
        if (from === "direct call")
          doneOf(
            await p.g.press(p.g.home).call("pr.merge", {
              ...ONE,
              head: p.at.head,
              how: null,
            }),
          );
        else if (from === "merge button") {
          const button = (await p.g.wordDetail(p.g.home, LINK))?.actions.find(
            (one) => one.call.tool === "pr.merge",
          );
          if (button === undefined) throw new Error("no merge button");
          expect(button.call.input).toHaveProperty(
            "revision",
            p.yours()[0]!.key,
          );
          doneOf(await p.g.pressWord(p.g.home, LINK, button.label, null));
        } else doneOf(await p.g.answer(p.yours()[0]!.id, MERGE));
        const sent = allSent(p.g).filter(
          (one) =>
            one.url.endsWith("/pulls/1/merge") ||
            (one.url === GRAPHQL &&
              JSON.stringify(one.body).includes("enqueuePullRequest")),
        );
        expect(sent).toHaveLength(1);
        expect(sent[0]?.body).toMatchObject(
          queue
            ? { variables: { id: "PR1", head: p.at.head } }
            : { sha: p.at.head, merge_method: "squash" },
        );
      },
    );

    test.each([false, true])(
      `a restored version-3 manual ${queue ? "queue" : "merge"} answer needs a revision before the next look (explanation changed: %s)`,
      async (changed) => {
        const p = await taken();
        await p.takesOver();
        doneOf(await p.explains({ picture: songPicture }));
        await reviewedDrawing(p);
        const now: Shows = queue ? { queue: "open" } : {};
        p.shows(now);
        expect(
          (await p.fixer.call("pr.plantUnrevisedMergeCard", {})).kind,
        ).toBe("queued");
        const first = p.yours()[0]!;
        expect(first.key).toContain('"answers":3');
        expect(first.context).toContain("Risk at Song: Might wake the house.");
        if (changed)
          doneOf(
            await p.explains({
              picture: { ...songPicture, risks: [] },
              risks: fears("It could drown out the alarm."),
            }),
          );
        if (queue)
          answer(
            p.g.world.http,
            graphqlOk({
              enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
            }),
          );
        else
          p.g.world.http.respond(
            "PUT",
            `${REST}/pulls/1/merge`,
            ok({ merged: true, sha: p.at.head }),
          );
        const sent = () =>
          allSent(p.g).filter(
            (one) =>
              one.url.endsWith("/pulls/1/merge") ||
              (one.url === GRAPHQL &&
                JSON.stringify(one.body).includes("enqueuePullRequest")),
          );
        const old = await p.g.answer(first.id, MERGE);
        expect([old.kind, sent()]).toEqual(["refused", []]);
        expect(why(old)).toContain("Read the new question");

        await reviewedDrawing(p);
        await p.look(now);
        const next = p.yours()[0]!;
        expect(next.id).not.toBe(first.id);
        expect(next.key).toContain('"answers":4');
        if (changed) {
          expect(next.context).toContain("It could drown out the alarm.");
          expect(next.context).not.toContain("Might wake the house");
        }
        expect((await p.g.answer(first.id, MERGE)).kind).toBe("refused");
        expect(sent()).toEqual([]);
        doneOf(await p.g.answer(next.id, MERGE));
        expect(sent()).toHaveLength(1);
        expect(sent()[0]?.body).toMatchObject(
          queue
            ? { variables: { id: "PR1", head: p.at.head } }
            : { sha: p.at.head, merge_method: "squash" },
        );
      },
    );

    test.each(["before answering", "during the last read"] as const)(
      `an edit %s refuses the old manual ${queue ? "queue" : "merge"} card without a look, and a fresh question succeeds`,
      async (when) => {
        const arrived = Promise.withResolvers<void>();
        const resume = Promise.withResolvers<void>();
        let pause = false;
        const guarded = {
          ...EARLIER,
          tools: {
            ...EARLIER.tools,
            merge: {
              ...pr.tools.merge,
              call: async (
                tend: Tend,
                input: Parameters<typeof pr.tools.merge.call>[1],
              ) => {
                const http: typeof tend.world.http = {
                  ...tend.world.http,
                  send: async (request, signal) => {
                    const response = await tend.world.http.send(
                      request,
                      signal,
                    );
                    if (pause && request.url === GRAPHQL) {
                      pause = false;
                      arrived.resolve();
                      await resume.promise;
                    }
                    return response;
                  },
                };
                return pr.tools.merge.call(
                  { ...tend, world: { ...tend.world, http } },
                  input,
                );
              },
            },
          },
        } as typeof pr;
        const p = await taken([], false, guarded);
        await p.takesOver();
        doneOf(await p.explains({ picture: songPicture }));
        await reviewedDrawing(p);
        const now: Shows = queue ? { queue: "open" } : {};
        await p.look(now);
        const first = p.yours()[0]!;
        expect(first.context).toContain("Risk at Song: Might wake the house.");
        const risk = "It could drown out the alarm.";
        const edit = async () => {
          doneOf(
            await p.explains({
              picture: { ...songPicture, risks: [] },
              risks: fears(risk),
            }),
          );
        };
        if (queue)
          answer(
            p.g.world.http,
            graphqlOk({
              enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
            }),
          );
        else
          p.g.world.http.respond(
            "PUT",
            `${REST}/pulls/1/merge`,
            ok({ merged: true, sha: p.at.head }),
          );
        const sent = () =>
          allSent(p.g).filter(
            (one) =>
              one.url.endsWith("/pulls/1/merge") ||
              (one.url === GRAPHQL &&
                JSON.stringify(one.body).includes("enqueuePullRequest")),
          );
        if (when === "before answering") await edit();
        pause = when === "during the last read";
        const answering = p.g.answer(first.id, MERGE);
        if (pause) {
          await Promise.race([
            arrived.promise,
            answering.then(() => {
              throw new Error("the merge never reached its last read");
            }),
          ]);
          try {
            await edit();
          } finally {
            resume.resolve();
          }
        }
        const stale = await answering;
        expect([stale.kind, sent()]).toEqual(["refused", []]);
        expect(why(stale)).toContain("changed");

        await reviewedDrawing(p);
        await p.look(now);
        const next = p.yours()[0]!;
        expect(next.id).not.toBe(first.id);
        expect(next.context).toContain(risk);
        expect(next.context).not.toContain("Might wake the house");
        doneOf(await p.g.answer(next.id, MERGE));
        expect(sent()).toHaveLength(1);
        expect(sent()[0]?.body).toMatchObject(
          queue
            ? { variables: { id: "PR1", head: p.at.head } }
            : { sha: p.at.head, merge_method: "squash" },
        );
      },
    );
  }

  const queuedByCard = async (history: "personal" | "unknown") => {
    const p = await taken([LOOK]);
    const drafts =
      history === "unknown"
        ? (["ConvertToDraft", "ReadyForReview"] as const)
        : [];
    if (history === "personal") await p.takesOver();
    await p.look({ queue: "open", drafts });
    if (history === "unknown")
      expect(p.yours()[0]?.context).toContain("cannot tell");
    answer(
      p.g.world.http,
      graphqlOk({
        enqueuePullRequest: { mergeQueueEntry: { id: "Q1", position: 1 } },
      }),
    );
    doneOf(await p.g.answer(p.yours()[0]!.id, MERGE));
    expect(mutations(p.g)).toContain("enqueuePullRequest");
    const keep = async (now: Shows = {}) => {
      p.shows({ queue: "joined", drafts, ...now });
      takes(p.g);
      return doneOf(await p.fixer.call("pr.keepBlocks", ONE));
    };
    return { ...p, keep, drafts };
  };

  test.each(["personal", "unknown"] as const)(
    "Merge it keeps the approved commit in the queue without asking again (%s draft)",
    async (history) => {
      const p = await queuedByCard(history);
      expect(await p.keep({ position: 2 })).toMatchObject({
        wrote: [],
        waits: [],
      });
      p.g.restart();
      await p.look({ queue: "joined", drafts: p.drafts });
      expect(await p.keep()).toMatchObject({ wrote: [], waits: [] });
      expect(p.yours()).toEqual([]);
      expect(mutations(p.g)).not.toContain("dequeuePullRequest");
    },
  );

  test.each(["Q2", null])(
    "a different or unknown queue entry (%s) needs its own approval",
    async (entry) => {
      const p = await queuedByCard("personal");
      expect((await p.keep({ entry })).wrote).toEqual([
        "out of the merge queue",
      ]);
    },
  );

  test("a delayed queue position does not erase Merge it, but leaving the queue does", async () => {
    const p = await queuedByCard("personal");
    await p.gates({ queue: "open" });
    expect(await p.keep()).toMatchObject({ wrote: [], waits: [] });
    await p.look({ queue: "open" });
    expect(p.yours()).toHaveLength(1);
    expect((await p.keep()).wrote).toEqual(["out of the merge queue"]);
  });

  test("the same repository with different casing keeps the approved queue entry", async () => {
    const p = await queuedByCard("personal");
    p.shows({ queue: "joined" });
    takes(p.g);
    const kept = await p.fixer.call("pr.keepBlocks", {
      ...ONE,
      owner: "O",
      repo: "R",
    });
    expect(doneOf(kept)).toMatchObject({ wrote: [], waits: [] });
  });

  test.each([
    { changesRequested: true },
    { held: true },
    { approved: false },
  ] as const)(
    "Merge it respects a later review blocker: %p",
    async (review) => {
      const p = await queuedByCard("personal");
      p.g.choose("pr.holdMarker", "review:held");
      expect((await p.keep(review)).wrote).toEqual(["out of the merge queue"]);
    },
  );

  test.each(["a push", "new proof", "another draft"] as const)(
    "Merge it does not keep the change queued after %s",
    async (change) => {
      const p = await queuedByCard("personal");
      if (change === "a push") {
        p.pushes();
        await p.proves();
      }
      if (change === "new proof") await p.showsProof(PROOF, "13 pass");
      const kept = await p.keep(
        change === "another draft"
          ? { drafts: ["ConvertToDraft", "ReadyForReview"] }
          : {},
      );
      expect(kept.wrote).toEqual(["out of the merge queue"]);
      expect(kept.waits).toContain(`your yes: ${LOOK.what}`);
    },
  );

  test("Merge it merges the commit the card shows", async () => {
    const { g, at, look, yours, takesOver } = await taken();
    await takesOver();
    await look();
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    doneOf(await g.answer(yours()[0]!.id, MERGE));
    expect(
      allSent(g).filter((one) => one.url.endsWith("/pulls/1/merge")),
    ).toMatchObject([{ body: { sha: at.head, merge_method: "squash" } }]);
    expect(yours()).toEqual([]);
  });

  test.each([
    [["REBASE"], "rebase", "Rebases it onto main", "Rebase and merge"],
    [["MERGE"], "merge", "Merges it into main", "Merge"],
    [["MERGE", "REBASE"], "merge", "Merges it into main", "Merge"],
    [
      ["MERGE", "SQUASH", "REBASE"],
      "squash",
      "Squashes it into main",
      "Squash and merge",
    ],
  ] as const)(
    "where the repository allows %j, the card and the pull request's own button both go by %s, and say so",
    async (allows, how, says, label) => {
      const pressed = async (press: "card" | "button") => {
        const { g, at, look, yours, takesOver } = await taken();
        await takesOver();
        await look({ allows });
        g.world.http.respond(
          "PUT",
          `${REST}/pulls/1/merge`,
          ok({ merged: true, sha: at.head }),
        );
        expect(JSON.stringify(yours()[0]!.wants)).toContain(says);
        doneOf(
          press === "card"
            ? await g.answer(yours()[0]!.id, MERGE)
            : await g.pressWord(g.home, LINK, label, null),
        );
        expect(
          allSent(g).filter((one) => one.url.endsWith("/pulls/1/merge")),
        ).toMatchObject([{ body: { sha: at.head, merge_method: how } }]);
      };
      await pressed("card");
      await pressed("button");
    },
  );

  test("where GitHub lists no method the repository allows, the card and the button name none", async () => {
    const { g, look, yours, takesOver } = await taken();
    await takesOver();
    await look({ allows: [] });
    const asked = JSON.stringify(yours()[0]!.wants);
    expect(asked).not.toContain("Squash");
    expect(asked).toContain("lists no merge method");
    const labels = (await g.wordDetail(g.home, LINK))?.actions.map(
      (one) => one.label,
    );
    expect(labels).toContain("Merge");
    expect(labels).not.toContain("Squash and merge");
  });

  test("a removed answer is not permission to merge", async () => {
    const p = await taken();
    await p.takesOver();
    await p.look();
    expect((await p.g.answer(p.yours()[0]!.id, HAND_BACK)).kind).toBe(
      "refused",
    );
    expect(await p.gates()).toMatchObject({
      lands: false,
      next: { kind: "waitFor", who: "person" },
    });
    await p.look();
    expect(p.yours()).toHaveLength(1);
  });

  test("a card from before that names a tool that is gone is asked anew at the next look, and its answers work", async () => {
    const { g, at, look, yours, gates, takesOver } = await taken();
    await takesOver();
    await g.wear("fixer").call("pr.plantMergeCard", { head: at.head });
    const [old] = yours();
    expect(old).toBeDefined();
    await look();
    expect(yours()).toHaveLength(1);
    expect(yours()[0]!.id).not.toBe(old!.id);
    doneOf(await g.answer(yours()[0]!.id, NOT_YET));
    expect(await gates()).toMatchObject({
      manual: true,
      lands: false,
      next: { who: "turn" },
    });
  });

  test("when nothing is agreed, its Tendy is asked for the proof and nothing lands before it", async () => {
    const { g, look, yours, gates, letters, takesOver } = await taken(null);
    await takesOver();
    await look();
    const before = mutations(g).length;
    expect(yours()).toEqual([]);
    expect(
      letters()
        .filter((one) => one.body.includes("pr.agree"))
        .map((one) => one.body),
    ).toEqual([expect.stringContaining("pr.agree")]);
    await look();
    expect(await gates()).toMatchObject({ manual: true, lands: false });
    expect(mutations(g)).toHaveLength(before);
  });

  test("missing draft history cannot release a personal draft", async () => {
    const p = await taken();
    await p.takesOver();
    await p.look({ draft: true, unlogged: true });
    const prior = p.cards()[0];
    if (prior) expect((await p.g.answer(prior.id, YES)).kind).toBe("refused");
    expect((await p.gates()).manual).toBe(true);
    expect(mutations(p.g)).toEqual([READY]);
  });

  test("a decision from the detail closes its own question", async () => {
    const p = await taken();
    await p.takesOver();
    await p.look({ draft: true, drafts: ["ConvertToDraft"] });
    expect(p.cards()).toHaveLength(1);
    doneOf(await p.g.pressWord(p.g.home, LINK, "Let it land", null));
    expect((await p.gates()).manual).toBe(false);
    await p.look({ draft: true, drafts: ["ConvertToDraft"] });
    expect(p.cards()).toEqual([]);
  });

  test("Not yet tells nobody and asks again at the next commit", async () => {
    const { g, look, yours, takesOver, pushes, letters, proves } =
      await taken();
    await takesOver();
    await look();
    const told = letters().length;
    doneOf(await g.answer(yours()[0]!.id, NOT_YET));
    await look();
    expect(yours()).toEqual([]);
    expect(letters()).toHaveLength(told);
    pushes();
    await look();
    expect(yours()).toHaveLength(0);
    await proves();
    await look();
    expect(yours()).toHaveLength(1);
  });

  test("a push replaces the card, so it always offers the commit it shows", async () => {
    const { at, look, yours, takesOver, pushes, proves } = await taken();
    await takesOver();
    await look();
    const [first] = yours();
    pushes();
    await look();
    expect(yours()).toHaveLength(0);
    await proves();
    await look();
    expect(yours()).toHaveLength(1);
    expect(yours()[0]?.id).not.toBe(first!.id);
    expect(JSON.stringify(yours()[0]?.wants)).toContain(at.head.slice(0, 7));
  });

  test("checks that run again leave the card as it is", async () => {
    const { look, yours, takesOver } = await taken();
    await takesOver();
    await look();
    const [first] = yours();
    await look({ ci: "PENDING" });
    await look();
    expect(yours()).toEqual([first!]);
  });

  test.each([
    ["a draft", { draft: true }],
    ["its checks run", { ci: "PENDING" }],
    ["no approval", { approved: false }],
    ["in the merge queue", { queue: "joined" }],
    ["merging by itself", { autoMerge: true }],
  ] as const)("asks nothing while not ready: %s", async (_name, now) => {
    const { look, yours, gates, takesOver } = await taken();
    await takesOver();
    await look(now);
    expect((await gates()).manual).toBe(true);
    expect(yours()).toEqual([]);
  });

  test("once it is a draft again the card closes, saying who lands it", async () => {
    const { g, look, yours, takesOver } = await taken();
    await takesOver();
    await look();
    const card = yours()[0]!.id;
    await look({ draft: true });
    expect(yours()).toEqual([]);
    const why = g.record().closes.find((one) => one.ask === card)?.why ?? "";
    expect(why).toContain("new card");
    expect(why).not.toContain("nothing is asked");
  });

  test("a missing agreement routes verification once and never offers a merge", async () => {
    const p = await taken(null);
    await p.look();
    await p.look();
    expect(p.options()).toEqual([]);
    expect(
      p.letters().filter((one) => one.body.includes("pr.agree")),
    ).toHaveLength(1);
  });

  test.each([[[]], [null]] as const)(
    "a previous merge train still requires a current yes after verification (%p)",
    async (needs) => {
      const p = await taken(needs);
      const { key, value } = oldTrain("carried", [1], []);
      doneOf(await p.g.press(p.g.home).call("pr.plant", { key, value }));
      if (needs !== null) await p.takesOver();
      await p.look();
      if (needs === null) await p.agrees();
      expect(JSON.stringify((await p.gates()).holds)).toContain("without you");
      expect((await p.gates()).lands).toBe(false);
    },
  );

  test("Not yet survives a direct press and a restart before the next question", async () => {
    const p = await taken([LOOK]);
    await p.look({ draft: true });
    doneOf(await p.g.answer(p.cards()[0]!.id, NOT_YET));
    await p.takesOver();
    await p.look();
    expect(p.yours()).toEqual([]);
    p.g.clock.advance(24 * 60 * 60_000);
    await p.look();
    doneOf(await p.g.answer(p.yours()[0]!.id, NOT_YET));
    p.g.restart();
    await p.look();
    expect(p.yours()).toEqual([]);
    p.g.clock.advance(24 * 60 * 60_000);
    await p.look();
    expect(p.yours()).toHaveLength(1);
    expect((await p.gates()).lands).toBe(false);
  });

  test("after its Tendy ended, whoever reads the open pull requests asks, and closes the card once the change ended", async () => {
    const { g, me, at, shows, yours, takesOver } = await taken();
    g.choose("repository", REMOTE);
    await takesOver();
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    listsOpen(g.world.http, [
      {
        ...pull(1, 1),
        headRefName: me,
        headRefOid: at.head,
        author: { login: TEND },
        updatedAt: "2026-01-04T00:00:00Z",
      },
    ]);
    shows();
    for (const _ of [1, 2]) {
      await g.advance(OPEN_PULLS_LOOK_MS);
      await g.acted();
    }
    expect(yours()).toHaveLength(1);
    shows({ closed: true });
    listsOpen(g.world.http, []);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(yours()).toEqual([]);
  });

  test("it stands in the garden the change is in, once", async () => {
    const { g, me, look, yours, openIn, takesOver } = await taken([], true);
    const garden = getTendy(g.roster.roster(), me)!.parent!;
    await takesOver();
    await look();
    await g.tendOf(garden).call("pr.askAsHead", {});
    expect(openIn(garden)).toHaveLength(1);
    expect(yours()).toHaveLength(1);
  });

  test("a Tendy ending before agreeing a proof passes verification to the garden", async () => {
    const { g, me, look, yours, options } = await taken(null);
    await look();
    expect(yours()).toEqual([]);
    await look();
    expect(yours()).toEqual([]);
    await g.leave(me, { kind: "person" });
    await g.wear("fixer").call("pr.askAsHead", {});
    expect(options()).toEqual([]);
    expect(
      g
        .record()
        .mails.some(
          (one) => one.to !== me && one.body.includes("needs verification"),
        ),
    ).toBe(true);
  });

  test("a change that ended closes its card though what tended it is forgotten", async () => {
    const { g, me, look, shows, yours, takesOver } = await taken();
    g.choose("repository", REMOTE);
    await takesOver();
    await look();
    expect(yours()).toHaveLength(1);
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    const kept = doneOf(
      await g.press(g.home).call("pr.peek", { key: keyOf(ONE) }),
    ).value as { readonly [field: string]: Json };
    doneOf(
      await g.press(g.home).call("pr.plant", {
        key: keyOf(ONE),
        value: JSON.stringify({ ...kept, tending: null }),
      }),
    );
    shows({ closed: true });
    listsOpen(g.world.http, []);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(yours()).toEqual([]);
  });

  test("with nothing agreed and no Tendy to agree it, the person is not offered to let Tend land it", async () => {
    const { g, me, options } = await taken(null);
    await g.leave(me, { kind: "person" });
    await g.wear("fixer").call("pr.askAsHead", {});
    expect(options()).toEqual([]);
    expect(
      g
        .record()
        .mails.some(
          (one) => one.to !== me && one.body.includes("needs verification"),
        ),
    ).toBe(true);
  });

  test("while a reviewer holds the commit no card offers the merge, and one open closes with why", async () => {
    const { g, look, yours, takesOver } = await taken();
    g.choose("pr.holdMarker", "review:held");
    await takesOver();
    await look({ held: true });
    expect(yours()).toEqual([]);
    await look();
    const card = yours()[0]!.id;
    await look({ held: true });
    expect(yours()).toEqual([]);
    expect(g.record().closes.find((one) => one.ask === card)?.why).toContain(
      "a reviewer holds",
    );
  });

  test("one that waits for another pull request raises no card until that is over", async () => {
    const { g, fixer, look, yours, shows, takesOver } = await taken();
    await takesOver();
    shows();
    for (const _ of [1, 2, 3])
      g.world.http.respond(
        "POST",
        `${REST}/issues/1/comments`,
        ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
      );
    takes(g);
    doneOf(await fixer.call("pr.waitFor", { ...ONE, on: "approvals: 2" }));
    await look();
    expect(yours()).toEqual([]);
    doneOf(await fixer.call("pr.unblock", { ...ONE, by: "approvals: 2" }));
    await look();
    expect(yours()).toHaveLength(1);
  });

  test("the same repository in another case replaces a decision when ownership changes", async () => {
    const { g, me, shows, yours, takesOver, look } = await taken();
    g.choose("repository", REMOTE.replace("o/r", "O/R"));
    await takesOver();
    await look();
    const first = yours();
    expect(first).toHaveLength(1);
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    shows();
    listsOpen(g.world.http, [
      {
        ...pull(1, 1),
        headRefName: me,
        author: { login: TEND },
        updatedAt: "2026-01-04T00:00:00Z",
      },
    ]);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(yours()).toHaveLength(1);
    expect(yours()[0]?.id).not.toBe(first[0]!.id);
    expect((await g.answer(first[0]!.id, MERGE)).kind).toBe("refused");
  });

  test("two looks at once, and one after, leave the same one card", async () => {
    const { g, me, yours, openIn, shows, takesOver } = await taken([], true);
    const garden = getTendy(g.roster.roster(), me)!.parent!;
    await takesOver();
    shows();
    const head = g.tendOf(garden);
    await Promise.all([
      head.call("pr.askAsHead", {}),
      head.call("pr.askAsHead", {}),
    ]);
    const first = openIn(garden);
    await head.call("pr.askAsHead", {});
    expect(yours()).toHaveLength(1);
    expect(yours()).toEqual(first);
  });

  test("unknown draft history is explained on the merge decision, never a hand-back", async () => {
    const p = await taken();
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key: `manual:${keyOf(ONE)}`,
        value: JSON.stringify("unknown"),
      }),
    );
    await p.look();
    expect(p.options()).toEqual([MERGE, NOT_YET]);
    expect(p.yours()[0]?.context).toContain("cannot tell");
    expect((await p.gates()).lands).toBe(false);
    expect(mutations(p.g)).toEqual([]);
  });
});

describe("a required check that stays red until enough people approved", () => {
  const GATE = "enough-approvals";
  const NAMED = { "pr.approvalChecks": `kettle-approvals, ${GATE}` };
  const STILL_RED = `${GATE} needs more approvals or a look`;
  const REQUIRED = ["unit", GATE] as const;
  const UNAPPROVED = {
    ran: { unit: "SUCCESS", [GATE]: "FAILURE" },
    required: REQUIRED,
    approved: false,
    quiet: true,
  } as const;
  const DRAFTED = { ...UNAPPROVED, draft: true } as const;
  const LEFT = { ...UNAPPROVED, drafts: ["ReadyForReview"] } as const;

  const looks = async (
    { g, shows }: Awaited<ReturnType<typeof planted>>,
    now: Shows,
  ): Promise<void> => {
    shows(now);
    takes(g);
    await tick(g);
  };

  test("keeps a change a draft where the person did not name it, and the line says which check fails", async () => {
    const all = await planted([]);
    await looks(all, UNAPPROVED);
    await looks(all, { ...DRAFTED, drafts: ["ConvertToDraft"] });
    expect(mutations(all.g)).toEqual([DRAFT]);
    await all.look(DRAFTED);
    expect(await all.gates()).toMatchObject({
      lands: false,
      gates: expect.arrayContaining([
        {
          gate: "ciGreen",
          passes: false,
          why: `CI fails at the head: ${GATE}`,
        },
      ]),
    });
    expect(all.g.owed(all.me)).toHaveLength(1);
  });

  test("named by the person, it lets a draft leave draft and stay ready through reruns, and the change lands only once it passed", async () => {
    const all = await planted([], NAMED);
    await looks(all, DRAFTED);
    expect(mutations(all.g)).toEqual([READY]);
    all.g.restart();
    for (const ran of [
      UNAPPROVED.ran,
      { unit: "SUCCESS", [GATE]: "PENDING" },
      { unit: "PENDING", [GATE]: "FAILURE" },
      UNAPPROVED.ran,
    ] as const) {
      await looks(all, { ...LEFT, ran });
      expect((await all.gates()).lands).toBe(false);
    }
    expect(mutations(all.g)).toEqual([READY]);
    await all.look(LEFT);
    expect(all.g.owed(all.me)).toEqual([]);
    expect(await all.gates()).toMatchObject({
      stand: { who: "reviewer", line: `${GATE} waits for approvals` },
      gates: expect.arrayContaining([
        {
          gate: "ciGreen",
          passes: false,
          why: `${GATE} waits for approvals`,
        },
      ]),
    });
    await all.merge({ drafts: ["ReadyForReview"] });
  });

  test("a change Tend had turned back into a draft leaves it once the person names the check, and goes back once they do not", async () => {
    const all = await planted([]);
    await looks(all, UNAPPROVED);
    const turnedBack = { ...DRAFTED, drafts: ["ConvertToDraft"] } as const;
    await looks(all, turnedBack);
    all.g.choose("pr.approvalChecks", GATE);
    await looks(all, turnedBack);
    expect(mutations(all.g)).toEqual([DRAFT, READY]);
    all.pushes();
    await all.proves();
    all.g.choose("pr.approvalChecks", "");
    await looks(all, {
      ...UNAPPROVED,
      drafts: ["ConvertToDraft", "ReadyForReview"],
    });
    expect(mutations(all.g)).toEqual([DRAFT, READY, DRAFT]);
  });

  test("an approval at the head does not land it while the check is red", async () => {
    const all = await planted([], NAMED);
    const now = { ...LEFT, approved: true };
    await looks(all, now);
    expect(await all.gates(now)).toMatchObject({
      lands: false,
      stand: { who: "reviewer", line: STILL_RED },
    });
    const merged = await all.g
      .press(all.g.home)
      .call("pr.merge", { ...ONE, how: "squash", head: all.at.head });
    expect(why(merged)).toContain(STILL_RED);
  });

  test.each([
    ["another check is red", { unit: "FAILURE", [GATE]: "FAILURE" }],
    ["another check still runs", { unit: "PENDING", [GATE]: "FAILURE" }],
    ["it still runs itself", { unit: "SUCCESS", [GATE]: "PENDING" }],
  ] as const)("a draft stays one where %s", async (_name, ran) => {
    const all = await planted([], NAMED);
    await looks(all, { ...DRAFTED, ran });
    expect(mutations(all.g)).toEqual([]);
    expect((await all.gates()).lands).toBe(false);
  });

  test("a ready change goes back to draft where another check is red", async () => {
    const all = await planted([], NAMED);
    await looks(all, {
      ...UNAPPROVED,
      ran: { unit: "FAILURE", [GATE]: "FAILURE" },
    });
    expect(mutations(all.g)).toEqual([DRAFT]);
  });

  test.each([
    [
      "its proof is not shown",
      async ({ agrees, reviewedAs }) => {
        await agrees("a new proof");
        await reviewedAs("asked");
        await reviewedAs("accepted");
      },
    ],
    ["its review is not in", ({ reviewedAs }) => reviewedAs("asked")],
    [
      "its proof is that check",
      async ({ fixer, reviewedAs }) => {
        doneOf(
          await fixer.call("pr.agree", {
            proof: [{ kind: "check", check: GATE }],
            needsYou: [],
            safe: [],
          }),
        );
        await reviewedAs("asked");
        await reviewedAs("accepted");
      },
    ],
    [
      "it waits for a time",
      async ({ g, fixer, shows }) => {
        g.world.http.respond(
          "POST",
          `${REST}/issues/1/comments`,
          ok({ id: 1, html_url: `${LINK}#issuecomment-1` }),
        );
        shows(DRAFTED);
        const on = `until ${new Date(g.clock.now() + 3_600_000).toISOString().slice(0, 19)}Z`;
        doneOf(
          await fixer.call("pr.waitFor", { ...ONE, on, schedule: "person" }),
        );
      },
    ],
    [
      "the person took it over",
      async ({ g, shows }) => {
        shows(DRAFTED);
        doneOf(await g.press(g.home).call("pr.draft", ONE));
      },
    ],
  ] as readonly (readonly [
    string,
    (all: Awaited<ReturnType<typeof planted>>) => Promise<void>,
  ])[])("a draft stays one where %s", async (_name, holds) => {
    const all = await planted([], NAMED);
    await holds(all);
    await looks(all, DRAFTED);
    await looks(all, DRAFTED);
    expect(mutations(all.g)).toEqual([]);
  });

  test("where nothing goes without the person, their card comes while the check is red, and only their yes lets the change leave draft", async () => {
    const all = await planted([], {
      ...NAMED,
      "pr.nothingWithoutYou": "always",
    });
    await looks(all, DRAFTED);
    await all.look(DRAFTED);
    expect(mutations(all.g)).toEqual([]);
    expect(all.cards()).toHaveLength(1);
    await all.says(YES);
    await looks(all, DRAFTED);
    expect(mutations(all.g)).toEqual([READY]);
    expect((await all.gates(LEFT)).lands).toBe(false);
  });

  test("where nothing goes without the person and the check is not named, no card asks while it is red", async () => {
    const all = await planted([], { "pr.nothingWithoutYou": "always" });
    await looks(all, DRAFTED);
    await all.look(DRAFTED);
    expect(all.cards()).toEqual([]);
    expect(mutations(all.g)).toEqual([]);
  });

  test("auto-merge goes off and stays off while it is red, on a ready change and on a draft, and comes back once it passed", async () => {
    for (const draft of [false, true]) {
      const all = await planted([], NAMED);
      const now = draft ? DRAFTED : LEFT;
      await looks(all, { ...now, autoMerge: true });
      expect(mutations(all.g)).toEqual([OFF]);
      await looks(all, now);
      const waiting = draft ? [OFF, READY] : [OFF];
      expect(mutations(all.g)).toEqual(waiting);
      await looks(all, LEFT);
      await looks(all, { ...LEFT, approved: true });
      expect(mutations(all.g)).toEqual(waiting);
      await looks(all, { drafts: ["ReadyForReview"] });
      expect(mutations(all.g)).toEqual([
        ...waiting,
        "enablePullRequestAutoMerge",
      ]);
    }
  });

  test("a change that would merge by itself over it does not wait for the other checks to end first", async () => {
    const all = await planted([], NAMED);
    await looks(all, DRAFTED);
    const running = { unit: "PENDING", [GATE]: "FAILURE" } as const;
    await looks(all, { ...LEFT, ran: running });
    expect(mutations(all.g)).toEqual([READY]);
    takes(all.g);
    await looks(all, { ...LEFT, ran: running, autoMerge: true });
    expect(mutations(all.g)).toEqual([READY, OFF, DRAFT]);
  });

  test("a personal draft cannot leave auto-merge armed over a required approvals check", async () => {
    const all = await planted([], NAMED);
    all.shows(DRAFTED);
    doneOf(await all.g.press(all.g.home).call("pr.draft", ONE));
    await looks(all, {
      ...UNAPPROVED,
      drafts: ["ConvertToDraft", "ReadyForReview"],
      autoMerge: true,
    });
    expect((await all.gates()).manual).toBe(true);
    expect(mutations(all.g)).toEqual([OFF]);
  });

  test("every reading of the pull request says the check only waits for approvals", async () => {
    const { fixer, shows } = await planted([], NAMED);
    shows(UNAPPROVED);
    for (const reading of ["whole", "review", "head", "headNow"])
      expect(
        doneOf(await fixer.call("pr.view", { ...ONE, reading })).facts,
      ).toMatchObject({ ci: "red", approvalChecks: [GATE] });
  });

  test("where GitHub does not require it, the person is not asked to go without it, and the change does not land", async () => {
    const all = await planted([], NAMED);
    const optional = { ...DRAFTED, required: ["unit"] } as const;
    await all.look(optional);
    expect(all.cards()).toEqual([]);
    expect(mutations(all.g)).toEqual([READY]);
    await all.look({ ...LEFT, required: ["unit"], approved: true });
    expect((await all.gates()).lands).toBe(false);
  });

  test("the person may mark such a draft ready themselves", async () => {
    const press = async (settings: { readonly [id: string]: string }) => {
      const { g, shows } = await planted(null, settings);
      shows(DRAFTED);
      takes(g);
      return kindOf(await g.press(g.home).call("pr.ready", ONE));
    };
    expect([await press({}), await press(NAMED)]).toEqual(["denied", "done"]);
  });
});

describe("a red check GitHub does not require", () => {
  const WITHOUT = "Go on without it";
  const WAIT_FOR_IT = "Keep waiting";
  const SPARE = { unit: "SUCCESS", browser: "FAILURE" } as const;
  const UNIT_REQUIRED = ["unit"] as const;
  const RED = {
    draft: true,
    ran: SPARE,
    required: UNIT_REQUIRED,
  } as const;

  const asked = (all: Awaited<ReturnType<typeof planted>>) =>
    all.cards().map(({ wants }) =>
      wants.kind === "answer"
        ? {
            question: wants.questions[0]!.question,
            options: wants.questions[0]!.options.map((one) => one.label),
          }
        : null,
    );

  test("once all else is in, one card names it and the change waits for the person", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.look(RED);
    expect(asked(all)).toEqual([
      {
        question: "Land “Teach the shelf to sing” (o/r#1) without browser?",
        options: [WITHOUT, WAIT_FOR_IT],
      },
    ]);
    expect(await all.gates()).toMatchObject({
      lands: false,
      stand: { who: "person", line: expect.stringContaining("browser") },
    });
    expect(mutations(all.g)).toEqual([]);
    expect(all.g.owed(all.me)).toEqual([]);
  });

  test("its card keeps the key the released version reads, so going back to that one leaves it open", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.look(RED);
    const covers = [`check:${all.at.head}:browser`];
    expect(all.cards()[0]?.key).toBe(
      `${yesKey(ONE)}:${JSON.stringify({ answers: 3, asks: "yes", head: all.at.head, covers })}`,
    );
  });

  test("the press on its own detail names the check, as its card does, and explains no change", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.look(RED);
    const detail = await all.g.wordDetail(all.g.home, LINK);
    expect(
      detail?.actions.find((one) => one.label === "Let it land")?.confirm,
    ).toBe(
      `Say yes to o/r#1 at ${all.at.head.slice(0, 7)}: browser failed, and GitHub does not require it?`,
    );
  });

  test("going on without it marks the change ready, for that commit alone", async () => {
    const all = await planted([]);
    const { g, look, says, pushes, proves, shows } = all;
    await look(RED);
    await says(WITHOUT);
    shows(RED);
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual([READY]);
    pushes();
    await proves();
    await look(RED);
    expect(asked(all)).toHaveLength(1);
  });

  test("another check that turns red asks again", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.says(WITHOUT);
    await all.look({ ...RED, ran: { ...SPARE, docs: "FAILURE" } });
    expect(asked(all)).toMatchObject([
      { question: expect.stringContaining("without docs?") },
    ]);
    expect((await all.gates()).lands).toBe(false);
  });

  test("Keep waiting leaves it a draft and is not asked again at that commit", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.says(WAIT_FOR_IT);
    await all.look(RED);
    expect(asked(all)).toEqual([]);
    expect(mutations(all.g)).toEqual([]);
    expect(all.g.owed(all.me)).toHaveLength(1);
    expect(all.g.record().mails.at(-1)?.body).toContain("browser");
    await all.look({ draft: true });
    expect((await all.gates()).holds).toEqual([]);
  });

  test("Keep waiting for a check leaves another question open at that commit, and its card comes once the check passed", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.says(WAIT_FOR_IT);
    all.g.choose("pr.nothingWithoutYou", "always");
    await all.look(RED);
    expect((await all.gates(RED)).holds).toEqual([
      expect.objectContaining({
        who: "person",
        line: expect.stringMatching(/^your yes: .*nothing lands without you/),
      }),
    ]);
    await all.look({ draft: true });
    expect(asked(all)).toMatchObject([{ options: [YES, NOT_YET] }]);
  });

  test("a not yet that says two things at once is refused, and keeps neither", async () => {
    const all = await planted([]);
    await all.look(RED);
    const said = await all.g.press(all.g.home).call("pr.sayNotYet", {
      ...ONE,
      head: all.at.head,
      about: { kind: "checks", checks: ["browser"], asked: ["a new look"] },
    });
    expect(kindOf(said)).toBe("invalid");
    expect(asked(all)).toHaveLength(1);
  });

  test("a not yet about no check is refused, and leaves the card open", async () => {
    const all = await planted([]);
    await all.look(RED);
    const said = await all.g.press(all.g.home).call("pr.sayNotYet", {
      ...ONE,
      head: all.at.head,
      about: { kind: "checks", checks: [] },
    });
    expect(kindOf(said)).toBe("invalid");
    expect(asked(all)).toHaveLength(1);
  });

  test("a wait for a check kept under a key of its own still counts, and only at its commit", async () => {
    const all = await planted([]);
    const person = all.g.press(all.g.home);
    const key = `awaited-checks:${keyOf(ONE)}`;
    const keeps = async (head: string) => {
      const value = JSON.stringify({ head, checks: ["browser"] });
      doneOf(await person.call("pr.plant", { key, value }));
    };
    await keeps(all.at.head);
    await all.look(RED);
    await all.look(RED);
    expect(asked(all)).toEqual([]);
    expect(all.g.owed(all.me)).toHaveLength(1);
    expect(doneOf(await person.call("pr.peek", { key })).value).toBeNull();
    all.pushes();
    await all.proves();
    await keeps("0".repeat(40));
    await all.look(RED);
    expect(asked(all)).toHaveLength(1);
  });

  test("Keep waiting is about that check alone: once it passes, another red one is asked about", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.says(WAIT_FOR_IT);
    const ran = {
      unit: "SUCCESS",
      browser: "FAILURE",
      docs: "FAILURE",
    } as const;
    await all.look({ ...RED, ran });
    expect(asked(all)).toEqual([]);
    await all.look({ ...RED, ran: { ...ran, browser: "SUCCESS" } });
    expect(asked(all)).toMatchObject([
      { question: expect.stringContaining("without docs?") },
    ]);
  });

  test.each([
    [
      "a required check is red too",
      { ran: { unit: "FAILURE", browser: "FAILURE" }, required: ["unit"] },
    ],
    [
      "another check still runs",
      { ran: { ...SPARE, docs: "PENDING" }, required: ["unit"] },
    ],
    ["GitHub requires none of them", { ran: SPARE, required: [] }],
    ["GitHub does not say", { ran: SPARE, required: null }],
  ] as const)("asks nothing where %s", async (_name, now) => {
    const all = await planted([]);
    await all.look({ draft: true, ...now });
    expect(asked(all)).toEqual([]);
    expect((await all.gates()).lands).toBe(false);
    expect(mutations(all.g)).toEqual([]);
  });

  test("a check the agreement names as its proof is never offered to skip", async () => {
    const all = await planted(null);
    doneOf(
      await all.fixer.call("pr.agree", {
        proof: [{ kind: "check", check: "browser" }],
        needsYou: [],
        safe: [],
      }),
    );
    await all.reviewedAs("asked");
    await all.reviewedAs("accepted");
    await all.look(RED);
    expect(asked(all)).toEqual([]);
    expect(all.g.owed(all.me)).toHaveLength(1);
  });

  test("before our Reviewer accepts, it is still its Tendy's to look at", async () => {
    const all = await planted(null);
    await all.agrees();
    await all.showsProof();
    await all.reviewedAs("asked");
    await all.look(RED);
    expect(asked(all)).toEqual([]);
    expect(all.g.owed(all.me)).toHaveLength(1);
  });

  const listedRed = async (needsYou: readonly Json[] = []) => {
    const all = await planted(needsYou);
    const lists = (now: Shows): void => {
      const reds = Object.values(now.ran ?? {}).filter(
        (one) => one === "FAILURE",
      );
      listsOpen(all.g.world.http, [
        {
          ...pull(1, 1),
          headRefOid: all.at.head,
          headRefName: all.me,
          isDraft: now.draft ?? false,
          author: { login: TEND },
          updatedAt: "2026-01-04T00:00:00Z",
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: {
                    state: reds.length > 0 ? "FAILURE" : "SUCCESS",
                    contexts: {
                      checkRunCountsByState: [
                        { state: "FAILURE", count: reds.length },
                        { state: "PENDING", count: 0 },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ]);
    };
    const look = (now: Shows = {}): Promise<void> => {
      lists(now);
      return all.look(now);
    };
    return { ...all, look };
  };
  const BOTH = {
    ...RED,
    ran: { unit: "FAILURE", browser: "FAILURE" },
  } as const;

  test("a required check that passes on a rerun is seen at the next look, and the card then stays the same one", async () => {
    const all = await listedRed();
    await all.look(BOTH);
    expect(asked(all)).toEqual([]);
    await all.look(RED);
    const [card] = all.cards();
    expect(card).toBeDefined();
    for (const _ of [1, 2, 3, 4]) {
      await all.g.press(all.g.home).call("pr.askAsHead", {});
      await all.look(RED);
      expect(all.cards()).toEqual([card!]);
    }
  });

  test("a required check that turns red after the yes is told to its Tendy at the next look", async () => {
    const all = await listedRed();
    await all.look(RED);
    await all.says(WITHOUT);
    const ready = { draft: false, approved: false, quiet: true } as const;
    await all.look({ ...RED, ...ready });
    await all.look({ ...RED, ...ready });
    expect(all.g.owed(all.me)).toEqual([]);
    await all.look({ ...BOTH, ...ready });
    expect(all.g.owed(all.me)).toHaveLength(1);
  });

  test("while nothing changes on GitHub, looks at a change that waits on such a card read it no more", async () => {
    const all = await listedRed();
    await all.look(RED);
    expect(all.cards()).toHaveLength(1);
    const reads = () => readsSent(all.g.world).length;
    const before = reads();
    await all.look(RED);
    await all.look(RED);
    expect(reads()).toBe(before);
  });

  test("when one check passes and another fails between two looks, the card asks about the one that is red", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.look({
      ...RED,
      ran: { unit: "SUCCESS", browser: "SUCCESS", docs: "FAILURE" },
    });
    expect(asked(all)).toMatchObject([
      { question: expect.stringContaining("without docs?") },
    ]);
  });

  const ANOTHER = {
    unit: "SUCCESS",
    browser: "FAILURE",
    docs: "PENDING",
  } as const;

  test.each(["open", "joined"] as const)(
    "after going on without it, another check that starts neither drafts the change again nor takes it out of the queue (%s)",
    async (queue) => {
      const all = await planted([]);
      const { g, look, says, shows } = all;
      await look(RED);
      await says(WITHOUT);
      shows(RED);
      takes(g);
      await tick(g);
      expect(mutations(g)).toEqual([READY]);
      const ready = {
        ...RED,
        draft: false,
        drafts: ["ReadyForReview"],
        quiet: true,
        queue,
      } as const;
      for (const ran of [RED.ran, ANOTHER, RED.ran]) {
        await look({ ...ready, ran });
        await tick(g);
      }
      expect(mutations(g)).toEqual([READY]);
      expect(g.owed(all.me)).toEqual([]);
    },
  );

  test("another check that starts and passes leaves the card as it is", async () => {
    const all = await planted([]);
    await all.look(RED);
    const [card] = all.cards();
    await all.look({ ...RED, ran: ANOTHER });
    expect(all.cards()).toEqual([card!]);
    await all.look({ ...RED, ran: { ...ANOTHER, docs: "SUCCESS" } });
    expect(all.cards()).toEqual([card!]);
  });

  test("the red check itself, or one of two, may run again under the card that names it", async () => {
    const all = await planted([]);
    const both = { ...SPARE, docs: "FAILURE" } as const;
    await all.look({ ...RED, ran: both });
    const [card] = all.cards();
    expect(card).toBeDefined();
    for (const again of [
      { docs: "PENDING" },
      { docs: "PENDING", browser: "PENDING" },
      { unit: "PENDING" },
      {},
    ] as const) {
      await all.look({ ...RED, ran: { ...both, ...again } });
      expect(all.cards()).toEqual([card!]);
    }
  });

  test("a required check that turns red closes the card, saying the checks come first", async () => {
    const all = await planted([]);
    await all.look(RED);
    const card = all.cards()[0]!.id;
    await all.look(BOTH);
    expect(all.cards()).toEqual([]);
    expect(
      all.g.record().closes.find((one) => one.ask === card)?.why,
    ).toContain("checks come first");
  });

  const mergesIn = ({ g }: Awaited<ReturnType<typeof planted>>) => {
    const read = g.tendOf(g.home).openAsks();
    const ids = read.kind === "asks" ? read.asks.map((one) => one.ask) : [];
    return g
      .record()
      .asks.filter((one) => ids.includes(one.id) && asksMerge(one));
  };

  test("on a manual change the merge card stays while another check runs beside the red one", async () => {
    const all = await planted([]);
    all.shows({ draft: true });
    takes(all.g);
    doneOf(await all.g.press(all.g.home).call("pr.ready", ONE));
    await all.look({ ...RED, draft: false });
    const first = mergesIn(all);
    expect(first).toHaveLength(1);
    await all.look({ ...RED, draft: false, ran: ANOTHER });
    expect(mergesIn(all)).toEqual(first);
  });

  test("a merge card that said the checks pass is replaced once one failed, and not while others still run", async () => {
    const all = await planted([]);
    all.shows({ draft: true });
    takes(all.g);
    doneOf(await all.g.press(all.g.home).call("pr.ready", ONE));
    const ready = { ...RED, draft: false } as const;
    await all.look({ ...ready, ran: { ...SPARE, browser: "SUCCESS" } });
    expect(mergesIn(all)[0]?.context).toContain("its checks pass");
    await all.look({ ...ready, ran: ANOTHER });
    expect(mergesIn(all)).toEqual([]);
    await all.look(ready);
    expect(mergesIn(all)).toHaveLength(1);
    expect(mergesIn(all)[0]?.context).toContain("browser failed");
  });

  test("Keep waiting is over once the check passed, so a later failure asks again", async () => {
    const all = await planted([]);
    await all.look(RED);
    await all.says(WAIT_FOR_IT);
    await all.look({
      ...RED,
      ran: { unit: "SUCCESS", browser: "SUCCESS" },
    });
    await all.look(RED);
    expect(asked(all)).toHaveLength(1);
  });

  test("Keep waiting stands while one of two checks of that name is red", async () => {
    const all = await planted([]);
    const twins = { ...RED, twin: "browser" } as const;
    await all.look(twins);
    await all.says(WAIT_FOR_IT);
    await all.look(twins);
    await all.look(twins);
    expect(asked(all)).toEqual([]);
  });

  test("a change closed while another check runs closes its card", async () => {
    const all = await planted([]);
    await all.look(RED);
    expect(asked(all)).toHaveLength(1);
    await all.look({ ...RED, ran: ANOTHER, closed: true });
    expect(asked(all)).toEqual([]);
  });

  test("with its Tendy ended the card still follows the checks and the commit", async () => {
    const all = await planted([], { repository: REMOTE });
    const { g, me, at } = all;
    const sweeps = async (now: Shows): Promise<void> => {
      listsOpen(g.world.http, [
        {
          ...pull(1, 1),
          isDraft: true,
          headRefOid: at.head,
          headRefName: me,
          author: { login: TEND },
          updatedAt: new Date(g.clock.now()).toISOString(),
        },
      ]);
      await all.look(now);
    };
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    await sweeps(RED);
    expect(asked(all)).toHaveLength(1);
    await sweeps({ draft: true });
    expect(asked(all)).toEqual([]);
  });

  test("a yes after Keep waiting counts, as the later word", async () => {
    const all = await planted([]);
    await all.look(RED);
    const covers = [`check:${all.at.head}:browser`];
    await all.says(WAIT_FOR_IT);
    all.shows(RED);
    doneOf(
      await all.g
        .press(all.g.home)
        .call("pr.sayYes", { ...ONE, head: all.at.head, covers }),
    );
    expect((await all.gates(RED)).gates).toContainEqual(
      expect.objectContaining({ gate: "ciGreen", passes: true }),
    );
  });

  test("on a change already marked ready the card does not call it a draft", async () => {
    const all = await planted([]);
    await all.look({ ...RED, draft: false });
    const waits = all
      .cards()
      .flatMap(({ wants }) =>
        wants.kind === "answer" ? wants.questions[0]!.options : [],
      )
      .find((one) => one.label === WAIT_FOR_IT);
    expect(waits?.consequence).toBeDefined();
    expect(waits?.consequence).not.toContain("draft");
  });

  test("a personal draft asks once about both the draft and the optional red check", async () => {
    const all = await planted([]);
    all.shows(RED);
    doneOf(await all.g.press(all.g.home).call("pr.draft", ONE));
    await all.look(RED);
    expect(asked(all)).toMatchObject([{ options: [YES, NOT_YET] }]);
    expect(all.cards()[0]?.context).toContain("browser");
    expect(all.cards()[0]?.context).toContain("draft");
    expect(mutations(all.g)).toEqual([]);
  });

  test.each(["browser", "docs"])(
    "a combined decision stays open when %s runs again",
    async (name) => {
      const all = await planted([LOOK]);
      await all.look(RED);
      const card = all.cards()[0]!;
      expect(card.context).toContain(LOOK.what);
      expect(card.context).toContain("browser");
      expect(drawnOn(all)).toContain(
        '["Failed check: browser failed, and GitHub does not require it","","yours"]',
      );
      await all.look({ ...RED, ran: { ...SPARE, [name]: "PENDING" } });
      expect(all.cards()).toEqual([card]);
      await all.look(RED);
      expect(all.cards()).toEqual([card]);
    },
  );

  test("a change that needs the person for something else too has one card for both", async () => {
    const all = await planted([LOOK]);
    await all.look(RED);
    expect(asked(all)).toMatchObject([{ options: [YES, NOT_YET] }]);
    expect(all.cards()[0]?.context).toContain("browser");
    expect(all.cards()[0]?.context).toContain(LOOK.what);
    await all.says(YES);
    expect((await all.gates()).holds).toEqual([]);
  });
});

describe("a decision on the pull request", () => {
  const labels = async (g: Garden): Promise<readonly string[]> =>
    (await g.wordDetail(g.home, LINK))?.actions.map((one) => one.label) ?? [];

  test("shows the check GitHub does not require without offering a takeover", async () => {
    const all = await planted([]);
    const red = {
      ran: { unit: "SUCCESS", browser: "FAILURE" },
      required: ["unit"],
    } as const;
    all.shows({ draft: true, ...red });
    expect(await labels(all.g)).not.toContain("Take over in draft");
    expect(await labels(all.g)).not.toContain("Squash and merge");
    expect(
      (await all.g.pressWord(all.g.home, LINK, "Take over in draft", null))
        .kind,
    ).toBe("refused");
    expect((await all.gates()).lands).toBe(false);
    expect(await labels(all.g)).toContain("Ready for review");
    takes(all.g);
    doneOf(await all.g.pressWord(all.g.home, LINK, "Ready for review", null));
    expect(mutations(all.g)).toEqual([READY]);
    all.shows(red);
    expect(await labels(all.g)).toContain("Squash and merge");
  });
});

describe("a draft from a version that did not note who made it", () => {
  const TITLE = "Teach the shelf to sing";
  const LIST_KEY = "manual-list:o/r";
  const DRAFTED = { draft: true, drafts: ["ConvertToDraft"] } as const;
  const AGAIN = { drafts: ["ConvertToDraft", "ReadyForReview"] } as const;

  const updated = async (guessed: boolean, needsYou: readonly Json[] = []) => {
    const all = await planted(needsYou, { repository: REMOTE });
    const { g, me } = all;
    const keeps = async (key: string, value: Json) =>
      doneOf(
        await g
          .press(g.home)
          .call("pr.plant", { key, value: JSON.stringify(value) }),
      );
    await keeps(`tends-draft:${keyOf(ONE)}`, null);
    await keeps(`draft-seen:${keyOf(ONE)}`, null);
    await keeps(`manual:${keyOf(ONE)}`, guessed ? true : null);
    await keeps(LIST_KEY, true);
    g.wear("fixer");
    const sweeps = async (
      more: readonly number[] = [],
      author = TEND,
    ): Promise<void> => {
      listsOpen(
        g.world.http,
        [1, ...more].map((n) => ({
          ...pull(n, 1),
          title: n === 1 ? TITLE : `Oil lid ${n}`,
          headRefName: n === 1 ? me : `robin/pr-${n}`,
          headRefOid: n === 1 ? all.at.head : "a",
          isCrossRepository: n === 4,
          author: { login: author },
          updatedAt: "2026-01-04T00:00:00Z",
        })),
      );
      await g.advance(OPEN_PULLS_LOOK_MS);
      await g.acted();
    };
    const raised = () =>
      g
        .record()
        .asks.filter((one) => one.key?.startsWith("manual-list:") === true);
    const stillOpen = (asks: readonly Ask[]) => {
      const open = g.tendOf(g.home).openAsks();
      const ids = open.kind === "asks" ? open.asks.map((one) => one.ask) : [];
      return asks.filter((one) => ids.includes(one.id));
    };
    const listed = () => stillOpen(raised());
    const own = () => stillOpen(g.record().asks.filter(asksMerge));
    const manual = async () => (await all.gates()).manual;
    return { ...all, keeps, sweeps, raised, listed, own, manual };
  };

  test.each([
    ["still a draft, and nothing was kept", false, DRAFTED],
    ["still a draft, and kept as the person's", true, DRAFTED],
  ] as const)(
    "%s: only the current change decision lets Tend go on",
    async (_name, guessed, now) => {
      const p = await updated(guessed);
      const asks = async () =>
        doneOf(await p.fixer.call("pr.tender", ONE)).asks;
      await p.look(now);
      expect(await p.manual()).toBe(true);
      expect(mutations(p.g)).toEqual([]);
      await p.sweeps();
      await p.sweeps();
      expect(p.raised()).toEqual([]);
      expect(p.cards()).toHaveLength(1);
      expect(p.cards()[0]?.context).toContain(TITLE);
      expect(await asks()).toBe(true);
      doneOf(await p.g.answer(p.cards()[0]!.id, YES));
      expect([await p.manual(), await asks()]).toEqual([false, false]);
      await p.sweeps();
      expect(p.cards()).toEqual([]);
    },
  );

  test("while a personal draft waits for its checks, its stand promises no yes to ask for", async () => {
    const { look, gates } = await updated(true);
    await look(DRAFTED);
    expect(await gates({ ...DRAFTED, ci: "PENDING" })).toMatchObject({
      manual: true,
      stand: { who: "ci", line: "CI running" },
    });
  });

  const draftedBefore = async (needsYou: readonly Json[] = []) => {
    const all = await updated(false, needsYou);
    const person = all.g.press(all.g.home);
    const { value } = doneOf(await person.call("pr.peek", { key: keyOf(ONE) }));
    await all.keeps(keyOf(ONE), {
      ...(value as { readonly [field: string]: Json }),
      blocked: {
        blocks: [],
        proofs: [],
        unmet: [],
        judgedAt: all.at.head,
        drafted: true,
        requeue: false,
        requeueMethod: null,
        merged: [],
        noted: null,
        answeredNo: [],
      },
    });
    return all;
  };

  test("one its record says Tend made stays Tend's after the person's yes marked it ready", async () => {
    const all = await draftedBefore([LOOK]);
    const { g, look, says, gates, shows } = all;
    await look(DRAFTED);
    expect(await gates()).toMatchObject({ manual: false, draftBy: "tend" });
    await says(YES);
    shows(DRAFTED);
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual([READY]);
    await look(AGAIN);
    g.restart();
    await look(AGAIN);
    expect(await gates()).toMatchObject({ manual: false, lands: true });
  });

  test("so does one that needed no yes and that Tend marked ready by itself", async () => {
    const { g, look, manual, shows } = await draftedBefore();
    shows(DRAFTED);
    takes(g);
    await tick(g);
    expect(mutations(g)).toEqual([READY]);
    await look(AGAIN);
    await look(AGAIN);
    expect(await manual()).toBe(false);
  });

  test("where nothing goes without the person, it still waits for their yes, in draft", async () => {
    const all = await draftedBefore();
    const { g, look, cards, gates } = all;
    g.choose("pr.nothingWithoutYou", "always");
    await look(DRAFTED);
    await tick(g);
    expect(await gates()).toMatchObject({
      manual: false,
      lands: false,
      holds: [{ who: "person", holds: "draft" }],
    });
    expect(cards()).toHaveLength(1);
    expect(mutations(g)).toEqual([]);
  });

  test("once Tend's, a draft made on GitHub after it is the person's", async () => {
    const { look, manual } = await draftedBefore();
    await look(DRAFTED);
    await look({ draft: true, drafts: [...AGAIN.drafts, "ConvertToDraft"] });
    expect(await manual()).toBe(true);
  });

  test("a personal press still needs a current merge decision, though Tend made the draft", async () => {
    const { g, keeps, look, own, manual } = await draftedBefore();
    await keeps(`manual:${keyOf(ONE)}`, "person");
    await look(DRAFTED);
    await look(AGAIN);
    expect(await manual()).toBe(true);
    expect(own()).toHaveLength(1);
    expect(mutations(g)).toEqual([]);
  });

  test.each([
    [
      "GitHub logged another draft too",
      { draft: true, drafts: [...AGAIN.drafts, "ConvertToDraft"] },
    ],
    ["GitHub's log is cut short", { ...DRAFTED, unlogged: true }],
    ["it was out of draft when Tend first looked", AGAIN],
  ] as const)(
    "its record proves nothing where %s: it stays blocked and asks whether to merge this version",
    async (_name, now) => {
      const { g, look, own, manual } = await draftedBefore();
      await look(now);
      await look({
        drafts: [...AGAIN.drafts, ...now.drafts.slice(2), "ReadyForReview"],
      });
      expect(await manual()).toBe(true);
      expect(own()).toHaveLength(1);
      expect(mutations(g)).toEqual([]);
    },
  );

  test("its record proves nothing of a draft GitHub's log does not tell of yet", async () => {
    const { g, look, manual } = await draftedBefore();
    await look({ draft: true, drafts: AGAIN.drafts });
    await look({ draft: true, drafts: [...AGAIN.drafts, "ConvertToDraft"] });
    expect(await manual()).toBe(true);
    expect(mutations(g)).toEqual([]);
  });

  test("a legacy marker still requires a current decision even when Tend made the draft", async () => {
    const { keeps, look, own, manual } = await draftedBefore();
    await keeps(`manual:${keyOf(ONE)}`, true);
    await look(DRAFTED);
    await look(AGAIN);
    expect(await manual()).toBe(true);
    expect(own()).toHaveLength(1);
  });

  const forgotten = async () => {
    const all = await updated(false);
    await all.keeps(`draft-seen:${keyOf(ONE)}`, { last: "E1" });
    await all.keeps(`manual:${keyOf(ONE)}`, "unknown");
    return all;
  };

  test.each(["Tend", "I do"] as const)(
    "an obsolete %s answer never releases an uncertain change",
    async (label) => {
      const p = await forgotten();
      await p.look({ ...AGAIN, approved: false, ci: "PENDING" });
      expect(p.own()).toEqual([]);
      await p.sweeps();
      await p.look(AGAIN);
      const [card] = p.own();
      expect(card?.context).toContain(TITLE);
      expect(card?.context).toContain("cannot tell");
      expect(p.raised()).toEqual([]);
      expect((await p.g.answer(card!.id, label)).kind).toBe("refused");
      expect([await p.manual(), mutations(p.g)]).toEqual([true, []]);
    },
  );

  test.each([
    ["is a draft again", DRAFTED],
    ["merges by itself", { ...AGAIN, autoMerge: true }],
    ["ended", { ...AGAIN, closed: true }],
  ] as const)("its merge question closes once it %s", async (_name, now) => {
    const { look, own } = await forgotten();
    await look(AGAIN);
    expect(own()).toHaveLength(1);
    await look(now);
    expect(own()).toEqual([]);
  });

  test("dismissing an uncertain decision is never consent", async () => {
    const p = await forgotten();
    await p.look(AGAIN);
    await p.g.dismiss(p.own()[0]!.id);
    for (const _ of [1, 2, 3]) await p.look({ ...AGAIN, approved: false });
    await p.sweeps();
    expect(p.own()).toEqual([]);
    expect(p.raised()).toEqual([]);
    expect(await p.manual()).toBe(true);
    expect(mutations(p.g)).toEqual([]);
    await p.look(AGAIN);
    expect(p.own()).toHaveLength(1);
  });

  test.each([
    ["never", false, false],
    ["always", false, true],
    ["never", true, true],
  ] as const)(
    "the uncertain merge decision includes every required reason (%s, train: %s)",
    async (setting, train, required) => {
      const p = await forgotten();
      p.g.choose("pr.nothingWithoutYou", setting);
      const { key, value } = oldTrain("carried", [1], []);
      if (train)
        doneOf(await p.g.press(p.g.home).call("pr.plant", { key, value }));
      await p.look(AGAIN);
      expect(p.own()).toHaveLength(1);
      expect(p.own()[0]!.context.includes("without you")).toBe(required);
      expect((await p.gates()).lands).toBe(false);
    },
  );

  test("a decision from before the update never approves an earlier train", async () => {
    const p = await forgotten();
    const { key, value } = oldTrain("carried", [1], []);
    doneOf(await p.g.press(p.g.home).call("pr.plant", { key, value }));
    await p.look(AGAIN);
    expect((await p.g.answer(p.own()[0]!.id, "Tend")).kind).toBe("refused");
    expect(await p.gates()).toMatchObject({
      lands: false,
      holds: [{ who: "person" }, { who: "person" }],
    });
  });

  test("only one current decision replaces a draft question when it becomes ready", async () => {
    const p = await forgotten();
    await p.look(DRAFTED);
    await p.sweeps();
    const [old] = p.cards();
    expect(p.listed()).toEqual([]);
    await p.look(AGAIN);
    expect(p.own()).toHaveLength(1);
    expect(p.cards()).toEqual([]);
    expect((await p.g.answer(old!.id, YES)).kind).toBe("refused");
  });

  test("the draft decision names a prior train and declining it releases nothing", async () => {
    const p = await updated(true);
    const { key, value } = oldTrain("carried", [1], []);
    doneOf(await p.g.press(p.g.home).call("pr.plant", { key, value }));
    await p.look(DRAFTED);
    await p.sweeps();
    expect(p.cards()[0]?.context).toContain("without you");
    doneOf(await p.g.answer(p.cards()[0]!.id, NOT_YET));
    expect(await p.gates()).toMatchObject({ manual: true, lands: false });
  });

  test("listing outside agreements alongside a held change never asks about them", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    for (const n of [2, 3]) {
      await p.keeps(
        branchKey("o", "r", `robin/pr-${n}`),
        acceptedAt("a", p.g.home, 0) as unknown as Json,
      );
      await p.keeps(`manual:${keyOf({ ...ONE, number: n })}`, "unknown");
      await p.sweeps(n === 2 ? [2] : [2, 3]);
      expect(p.cards()).toHaveLength(1);
      expect(p.cards()[0]?.context).toContain(TITLE);
      expect(JSON.stringify(p.g.record().asks)).not.toContain("Oil lid");
    }
  });

  test("a repository brings back just one uncertain decision at a time and no answer covers its neighbor", async () => {
    const p = await forgotten();
    const two = { ...ONE, number: 2 };
    const other = p.g.wear("fixer");
    doneOf(await other.call("pr.take", two));
    await p.keeps(`manual:${keyOf(two)}`, "unknown");
    const ask = async (number: number) => {
      p.shows({ ...DRAFTED, number });
      expect((await p.fixer.call("pr.askAsHead", { number })).kind).not.toBe(
        "refused",
      );
    };
    const questions = () =>
      p.g.record().asks.filter((one) => one.key?.startsWith("yes:"));
    await ask(1);
    await ask(2);
    expect(questions()).toHaveLength(1);
    p.g.restart();
    await ask(2);
    expect(questions()).toHaveLength(1);
    p.shows(DRAFTED);
    doneOf(await p.g.answer(questions()[0]!.id, YES));
    await ask(2);
    expect(questions()).toHaveLength(2);
    expect(questions()[1]!.key).toStartWith(yesKey(two));
    expect(doneOf(await other.call("pr.gates", two))).toMatchObject({
      lands: false,
      next: { who: "person", kind: "waitFor" },
    });
    expect(mutations(p.g)).toEqual([]);
  });

  test("an uncertain change stays blocked through a restart", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    await p.sweeps();
    doneOf(await p.g.answer(p.cards()[0]!.id, NOT_YET));
    p.g.restart();
    await p.look(AGAIN);
    await p.sweeps();
    expect(await p.manual()).toBe(true);
    expect(p.own()).toEqual([]);
    expect(p.raised()).toEqual([]);
    expect(mutations(p.g)).toEqual([]);
  });

  test("a draft made on GitHub after Tend looked is the person's, and nobody is asked whose it is", async () => {
    const { look, sweeps, raised, manual } = await updated(false);
    await look();
    await look(DRAFTED);
    await sweeps();
    expect(await manual()).toBe(true);
    expect(raised()).toEqual([]);
  });

  test("a change the person took over by a press stays theirs, though an earlier version kept only that", async () => {
    const { keeps, look, sweeps, raised, manual } = await updated(true);
    await keeps(`tends-draft:${keyOf(ONE)}`, { after: null, by: "person" });
    await look(DRAFTED);
    await sweeps();
    expect(await manual()).toBe(true);
    expect(raised()).toEqual([]);
  });

  test("the person's own draft press on one not known makes it theirs", async () => {
    const { g, sweeps, raised, manual, shows } = await updated(true);
    shows(DRAFTED);
    expect(await manual()).toBe(true);
    doneOf(await g.press(g.home).call("pr.draft", ONE));
    await sweeps();
    expect(await manual()).toBe(true);
    expect(raised()).toEqual([]);
  });

  test("only the person says who lands one", async () => {
    const { fixer, look } = await updated(true);
    await look(DRAFTED);
    for (const who of ["tend", "person"])
      expect(
        kindOf(
          await fixer.call("pr.whoLands", {
            owner: "o",
            repo: "r",
            numbers: [1],
            who,
          }),
        ),
      ).toBe("denied");
  });

  test("a decision closed without an answer comes back only once", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    await p.sweeps();
    doneOf(
      await p.g.wear("fixer").close(p.cards()[0]!.id, "its garden ended", null),
    );
    expect(p.cards()).toEqual([]);
    await p.sweeps();
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(1);
  });

  test.each(["a press", "a new draft", "closure"] as const)(
    "an older answer cannot change the draft after %s",
    async (event) => {
      const p = await updated(true);
      await p.look(DRAFTED);
      await p.sweeps();
      const [card] = p.cards();
      if (event === "a press")
        doneOf(await p.g.press(p.g.home).call("pr.draft", ONE));
      else if (event === "a new draft")
        p.shows({
          draft: true,
          drafts: ["ConvertToDraft", "ReadyForReview", "ConvertToDraft"],
        });
      else p.shows({ ...DRAFTED, closed: true });
      expect((await p.g.answer(card!.id, YES)).kind).toBe("refused");
      expect(mutations(p.g)).toEqual([]);
      if (event !== "closure") expect(await p.manual()).toBe(true);
    },
  );

  test("a change entrusted to Tend stays in scope whoever opened it", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    await p.sweeps([], "robin");
    expect(p.cards()).toHaveLength(1);
    expect(p.cards()[0]?.context).toContain(TITLE);
  });

  test("a decision elsewhere leaves no ownership question", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    await p.sweeps();
    doneOf(await p.g.pressWord(p.g.home, LINK, "Let it land", null));
    await p.sweeps();
    expect(p.listed()).toEqual([]);
    expect(await p.manual()).toBe(false);
  });

  test("one that no Tendy ever had stays outside, even with a legacy marker", async () => {
    const { g, shows, keeps, sweeps, listed } = await updated(true);
    await keeps(
      branchKey("o", "r", "robin/pr-2"),
      acceptedAt("a", g.home, 0) as unknown as Json,
    );
    await keeps(`manual:${keyOf({ ...ONE, number: 2 })}`, true);
    shows(DRAFTED);
    await sweeps([2]);
    expect(listed()).toEqual([]);
    expect(JSON.stringify(g.record().asks)).not.toContain("Oil lid 2");
  });

  test("while GitHub's log lags behind the draft it shows, nothing is concluded from it", async () => {
    const { look, sweeps, listed, manual, cards } = await updated(false);
    await look({ draft: true });
    await look(DRAFTED);
    await sweeps();
    expect(await manual()).toBe(true);
    expect(listed()).toEqual([]);
    expect(cards()).toHaveLength(1);
  });

  test.each([true, false])(
    "one GitHub shows as a draft before its log tells so stays a draft, as Tend had it out of draft (looked at since the update: %s)",
    async (looked) => {
      const { g, keeps, look, manual } = await updated(false);
      if (looked) await look();
      else await keeps(`verified:${keyOf(ONE)}`, "an earlier head");
      await look({ draft: true });
      await tick(g);
      expect(mutations(g)).toEqual([]);
      await look(DRAFTED);
      expect(await manual()).toBe(true);
      expect(mutations(g)).toEqual([]);
    },
  );

  test("a removed action cannot resolve a draft before its log arrives", async () => {
    const p = await updated(true);
    await p.look();
    p.shows({ draft: true });
    expect(
      (await p.g.press(p.g.home).call("pr.whoLands", GIVEN_BACK)).kind,
    ).toBe("refused");
    await p.look(DRAFTED);
    expect(await p.manual()).toBe(true);
    expect(mutations(p.g)).toEqual([]);
  });

  test("a log older than the approved draft cannot cause a ready write", async () => {
    const p = await updated(false);
    await p.look({
      draft: true,
      drafts: ["ConvertToDraft", "ReadyForReview", "ConvertToDraft"],
    });
    doneOf(await p.g.answer(p.cards()[0]!.id, YES));
    await p.look({ ...AGAIN, draft: true });
    expect(await p.gates()).toMatchObject({
      draftBy: "unread",
      next: { kind: "waitFor", who: "tend", line: "checking draft history" },
    });
    expect(mutations(p.g)).toEqual([]);
  });

  test("GitHub listing them in another order raises no other card", async () => {
    const { g, keeps, look, sweeps, raised } = await updated(true);
    await look();
    for (const n of [2, 3]) {
      await keeps(
        branchKey("o", "r", `robin/pr-${n}`),
        acceptedAt("a", g.home, 0) as unknown as Json,
      );
      await keeps(`manual:${keyOf({ ...ONE, number: n })}`, "unknown");
    }
    await sweeps([2, 3]);
    await sweeps([3, 2]);
    await sweeps([2, 3]);
    expect(raised()).toHaveLength(0);
    expect(JSON.stringify(g.record().asks)).not.toContain("Oil lid");
  });

  test("neither closing nor dismissing a decision can answer it", async () => {
    const p = await updated(true);
    await p.look(DRAFTED);
    await p.keeps(LIST_KEY, null);
    await p.sweeps([2]);
    const [card] = p.cards();
    expect(card?.context).toContain(TITLE);
    expect(card?.context).not.toContain("Oil lid 2");
    expect(
      card?.wants.kind === "answer" &&
        card.wants.questions[0]!.options.filter((one) => one.whenLeft),
    ).toEqual([]);
    await p.g.dismiss(card!.id);
    await p.sweeps([2]);
    expect((await p.gates()).lands).toBe(false);
    expect(mutations(p.g)).toEqual([]);
  });

  test("a fork with a legacy agreement for its number is not adopted", async () => {
    const { g, look, keeps, sweeps, listed } = await updated(true);
    await keeps(
      agreementKey({ ...ONE, number: 4, fork: true, headRef: "" }),
      acceptedAt("a", g.home, 0) as unknown as Json,
    );
    await keeps(`manual:${keyOf({ ...ONE, number: 4 })}`, "unknown");
    await look();
    await sweeps([4]);
    expect(listed()).toEqual([]);
    expect(JSON.stringify(g.record().asks)).not.toContain("Oil lid 4");
  });
});

describe("a hazard code spots in the files", () => {
  const HELD = { files: ["src/shelf.ts", MIGRATION] };

  test("a later push that adds a migration to a change that needed nobody holds its merge and asks", async () => {
    const { look, cards, gates, pushes, proves, lists } = await planted([]);
    await look();
    const before = cards().length;
    pushes();
    await proves();
    lists("a1");
    await look({ ...HELD, draft: true });
    expect([before, cards().length]).toEqual([0, 1]);
    expect(await gates()).toMatchObject({
      lands: false,
      holds: [
        {
          who: "person",
          holds: "draft",
          line: expect.stringContaining(MIGRATION),
        },
      ],
    });
  });

  test("a yes covers the file as it was seen: a rebase asks nothing, an edit asks again", async () => {
    const { look, cards, says, pushes, proves, lists } = await planted([]);
    lists("a1");
    await look({ ...HELD, draft: true });
    await says(YES);
    pushes();
    await proves();
    lists("a1");
    await look({ ...HELD, draft: true });
    const rebased = cards().length;
    pushes();
    await proves();
    lists("b2");
    await look({ ...HELD, draft: true });
    expect([rebased, cards().length]).toEqual([0, 1]);
  });

  test("while its files cannot be read nothing merges, and nobody is asked about what is not known", async () => {
    const { g, look, cards, gates } = await planted([]);
    await look({ ...HELD, draft: true });
    expect(cards()).toHaveLength(0);
    expect(mutations(g)).not.toContain(READY);
    expect(await gates(HELD)).toMatchObject({
      lands: false,
      holds: [
        {
          who: "tend",
          holds: "draft",
          line: expect.stringContaining("could not be read"),
        },
      ],
    });
  });

  const ADDS = "alter table shelf add column lid text;";

  const WHY = "the column may be empty, and nothing reads it yet";

  const migration = async (
    sql: string,
    how: {
      readonly reason: boolean;
      readonly reviewed: boolean;
      readonly setting: boolean;
    },
  ) => {
    const made = await planted(null, {
      "pr.reviewerClearsAddOnly": how.setting,
    });
    await made.agrees(PROOF, how.reason ? [{ path: MIGRATION, why: WHY }] : []);
    if (how.reviewed) await made.proves();
    else {
      await made.showsProof();
      await made.reviewedAs("asked");
    }
    made.lists("a1", sql);
    await made.look({ ...HELD, draft: true });
    return made;
  };

  const CLEARED = { reason: true, reviewed: true, setting: true } as const;

  test("a migration that only adds lands on our Reviewer's word, and its reason stands on the change", async () => {
    const { g, cards, merge } = await migration(ADDS, CLEARED);
    expect(cards()).toHaveLength(0);
    const card = await g.wordDetail(g.home, LINK);
    expect(JSON.stringify(card)).toContain(WHY);
    await merge(HELD);
  });

  test("an add-only migration without our Reviewer's acceptance stays a draft without asking yet", async () => {
    const { gates, cards } = await migration(ADDS, {
      ...CLEARED,
      reviewed: false,
    });
    expect(cards()).toHaveLength(0);
    expect(await gates()).toMatchObject({
      lands: false,
      holds: expect.arrayContaining([
        expect.objectContaining({ who: "ourReviewer", holds: "draft" }),
      ]),
    });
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
      "any at all, where the person wants to see each",
      ADDS,
      { ...CLEARED, setting: false },
    ],
  ])(
    "%s asks for the yes and does not merge without it",
    async (_name, sql, how) => {
      const { cards, gates } = await migration(sql, how);
      expect(cards()).toHaveLength(1);
      expect(await gates()).toMatchObject({
        lands: false,
        holds: [{ who: "person", holds: "draft" }],
      });
    },
  );

  test("the card names the first statement that does more than add", async () => {
    const { cards } = await migration(`${ADDS}\ndrop table lids;`, CLEARED);
    expect(cards()[0]?.context).toContain("drop table lids");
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
      const { g, look, cards, gates } = await planted([]);
      const moved = { draft: true, files: [now], renamed: true };
      listing(g, [movedTo(now, was)]);
      await look(moved);
      expect(cards()[0]?.context).toContain(`it moves ${was} to ${now}`);
      expect(await gates()).toMatchObject({
        lands: false,
        holds: [{ who: "person", holds: "draft" }],
      });
    },
  );

  test("a migration that edits an older one is named on the card as not drawn", async () => {
    const { g, look, cards } = await planted([]);
    listing(g, [
      {
        filename: MIGRATION,
        sha: "a1",
        status: "modified",
        additions: 1,
        deletions: 1,
        patch: "@@ -1,1 +1,1 @@\n-create table a (id int);\n+drop table a;",
      },
    ]);
    await look({ ...HELD, draft: true });
    expect(drawnOn({ cards })).toContain(
      `Migration("7-shelves.sql", "changes", ["${MIGRATION}, not a new file Tend can read whole"], [])`,
    );
  });

  test("a watched file that is not SQL still asks by its count, and draws no database", async () => {
    const { g, look, cards } = await planted([]);
    listing(g, [
      {
        filename: "infra/main.tf",
        sha: "a1",
        status: "modified",
        additions: 1,
        deletions: 1,
      },
    ]);
    await look({ draft: true, files: ["infra/main.tf"] });
    expect(drawnOn({ cards })).toContain("1 file needs your approval");
    expect(drawnOn({ cards })).not.toContain("Migration(");
  });

  test("a yes to a file does not cover the same content once it is moved", async () => {
    const { g, look, cards, says, pushes, proves, lists } = await planted([]);
    lists("a1");
    await look({ ...HELD, draft: true });
    await says(YES);
    pushes();
    await proves();
    const now = "db/old/7-shelves.sql";
    listing(g, [movedTo(now, MIGRATION)]);
    await look({ draft: true, files: [now], renamed: true });
    expect(cards()).toHaveLength(1);
  });

  test("a yes to a change GitHub lists only in part is to that head alone", async () => {
    const { g, look, cards, says, pushes, proves } = await planted([]);
    const cut = { draft: true, files: ["src/shelf.ts"], more: true };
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
    expect(drawnOn({ cards })).toContain(
      '["Deploy risk: it changes more files than GitHub lists,',
    );
    await says(YES);
    pushes();
    await proves();
    lists300Pages();
    await look(cut);
    expect(cards()).toHaveLength(1);
  });

  test("a file GitHub names as changed and then does not list is not taken for no hazard", async () => {
    const { g, gates } = await planted([]);
    g.world.http.respond(
      "GET",
      `${REST}/pulls/1/files?per_page=100&page=1`,
      ok([]),
    );
    expect(await gates(HELD)).toMatchObject({
      lands: false,
      holds: [{ who: "tend", holds: "draft", line: unreadWords(LISTED_SHORT) }],
    });
  });
});

describe("a hold an earlier version kept stands beside what the change agrees", () => {
  const PASSES_ON = "passes on the person's yes to the merge";

  const doneBy = (doer: string, what: string, by: string): Json => ({
    block: { kind: "action", doer, what, startedBy: null },
    reasons: [{ kind: "hand", by, at: 1 }],
  });

  const holding = async (
    setOf: (fern: TendyId, fixer: TendyId) => readonly Json[],
    terms: readonly Json[] | null = [],
  ) => {
    const all = await planted(terms);
    const { g, fixer, me } = all;
    const fern = await startedBy(g, fixer);
    if (fern.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    doneOf(
      await g.press(g.home).call("pr.plantHold", {
        set: JSON.stringify(setOf(fern.caller.who.tendy, me)),
      }),
    );
    const lifts = (tend: Tend, by: string) =>
      tend.call("pr.unblock", { ...ONE, by });
    return { ...all, fern, lifts };
  };

  test("no wait takes the place of an older hold: it is refused, and says how to do both without a gap", async () => {
    const { g, fixer, gates } = await holding((one) => [
      doneBy(`tendy:${one}`, PASSES_ON, "person"),
    ]);
    const by = `Fern: ${PASSES_ON}`;
    const set = await fixer.call("pr.waitFor", {
      ...ONE,
      on: "approvals: 2",
      insteadOf: by,
    });
    expect([
      set.kind === "refused" ? set.refusal.why : null,
      mutations(g),
      (await gates()).blocked,
    ]).toMatchObject([carriedStaysWords(by), [], [{ by }]]);
  });

  test("Not yet on an older hold never releases an upgraded takeover, even after restart", async () => {
    const { g, me, at, look, says, gates } = await holding(() => [
      doneBy("person", "legal agrees", "person"),
    ]);
    const key = branchKey("o", "r", me);
    const person = g.press(g.home);
    const { value } = doneOf(await person.call("pr.peek", { key }));
    if (!isRecord(value)) throw new Error("missing agreement");
    doneOf(
      await person.call("pr.plant", {
        key,
        value: JSON.stringify({
          ...value,
          pressed: { head: at.head, after: null, covers: [] },
        }),
      }),
    );
    await look({ draft: true });
    expect((await gates()).manual).toBe(true);
    await says(NOT_YET);
    g.restart();
    expect((await gates()).manual).toBe(true);
    expect((await person.call("pr.whoLands", GIVEN_BACK)).kind).toBe("refused");
    expect(await gates()).toMatchObject({
      manual: true,
      lands: false,
      next: { who: "turn" },
    });
  });

  for (const mode of ["agreed", "manual"] as const) {
    const manual = mode === "manual";
    const terms = manual ? null : [];

    test.each(["person", "tendy:t-gone"])(
      `${mode}: a hold for %s asks the person and ends on their yes`,
      async (doer) => {
        const { look, gates, cards, says, merge } = await holding(
          () => [doneBy(doer, "legal agrees", "tendy:t-gone")],
          terms,
        );
        await look({ draft: true });
        expect(await gates()).toMatchObject({
          manual,
          lands: false,
          holds: expect.arrayContaining([
            expect.objectContaining({
              who: "person",
              holds: "draft",
              line: expect.stringContaining("legal agrees"),
            }),
          ]),
        });
        expect(cards()).toHaveLength(1);
        expect(cards()[0]?.context).toContain("legal agrees");
        if (doer !== "person") expect(cards()[0]?.context).toContain("ended");
        await says(YES);
        await merge({}, manual);
      },
    );

    test(`${mode}: an older hold must be cleared before any landing press`, async () => {
      const { g, at, shows } = await holding(
        (one) => [doneBy(`tendy:${one}`, PASSES_ON, "person")],
        terms,
      );
      const person = g.press(g.home);
      shows({ draft: true });
      const ready = await person.call("pr.ready", ONE);
      shows();
      const merge = await person.call("pr.merge", {
        ...ONE,
        head: at.head,
        how: "squash",
      });
      expect([kindOf(ready), kindOf(merge)]).toEqual(["denied", "denied"]);
      expect(mutations(g)).toEqual([]);
    });

    test(`${mode}: the named Tendy and the person lift holds independently`, async () => {
      const { g, fixer, fern, gates, merge, lifts, cards, look } =
        await holding(
          (one) => [
            doneBy(`tendy:${one}`, PASSES_ON, "tendy:t-gone"),
            doneBy(`tendy:${one}`, "checks the notice", "person"),
          ],
          terms,
        );
      const first = `Fern: ${PASSES_ON}`;
      const second = "Fern: checks the notice";
      await look({ draft: true });
      expect(cards()).toHaveLength(0);
      expect(kindOf(await lifts(fixer, first))).toBe("denied");
      expect(await gates()).toMatchObject({
        manual,
        lands: false,
        blocked: [{ by: first }, { by: second }],
      });
      doneOf(await lifts(fern, first));
      expect(await gates()).toMatchObject({
        manual,
        lands: false,
        blocked: [{ by: second }],
        holds: expect.arrayContaining([
          expect.objectContaining({
            who: "turn",
            holds: "draft",
            line: expect.stringContaining(second),
          }),
        ]),
      });
      expect(mutations(g)).not.toContain(READY);
      doneOf(await lifts(g.press(g.home), second));
      expect(mutations(g)).not.toContain(READY);
      if (!manual) takes(g);
      await look({ draft: true });
      expect(mutations(g).includes(READY)).toBe(!manual);
      await merge({}, manual);
    });
  }

  test("manual: the card about an older hold opens and stays whatever its checks and commits do", async () => {
    const { g, look, cards, pushes } = await holding(
      () => [doneBy("person", "legal agrees", "person")],
      null,
    );
    await look({ draft: true, ci: "PENDING" });
    const [card] = cards();
    expect(card).toBeDefined();
    const failed = {
      draft: true,
      ran: { unit: "SUCCESS", browser: "FAILURE" },
      required: ["unit"],
    } as const;
    await look(failed);
    await look({ ...failed, required: ["browser"] });
    pushes();
    await look({ draft: true, ci: "PENDING" });
    await look({ draft: true });
    expect(cards()).toEqual([card!]);
    expect(g.record().asks).toHaveLength(1);
  });

  test("manual: a yes on a card from before a push clears the older hold", async () => {
    const { g, look, cards, pushes } = await holding(
      () => [doneBy("person", "legal agrees", "person")],
      null,
    );
    await look({ draft: true });
    pushes();
    doneOf(await g.answer(cards()[0]!.id, YES));
    await look({ draft: true });
    expect(cards()).toEqual([]);
  });

  test("manual: Not yet on a card from before a push holds until the next one", async () => {
    const { look, cards, says, pushes } = await holding(
      () => [doneBy("person", "legal agrees", "person")],
      null,
    );
    await look({ draft: true });
    pushes();
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    await says(NOT_YET);
    await look({ draft: true });
    expect(cards()).toEqual([]);
    pushes();
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
  });

  test("manual: a second hold that comes to need the person is asked about with the first", async () => {
    const { g, fern, look, cards } = await holding(
      (one) => [
        doneBy("person", "legal agrees", "person"),
        doneBy(`tendy:${one}`, "checks the notice", "person"),
      ],
      null,
    );
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.context).not.toContain("checks the notice");
    if (fern.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    await g.leave(fern.caller.who.tendy, { kind: "person" });
    await look({ draft: true });
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.context).toContain("legal agrees");
    expect(cards()[0]!.context).toContain("checks the notice");
  });

  test("one the change's own Tendy was to clear outlives its agreement too, until that Tendy lifts it", async () => {
    const { g, fixer, me, gates, merge, lifts } = await holding((_, own) => [
      doneBy(`tendy:${own}`, PASSES_ON, `tendy:${own}`),
    ]);
    const named = `${
      g
        .tendOf(g.home)
        .roster()
        .entries.find((one) => one.id === me)?.name
    }: ${PASSES_ON}`;
    expect(await gates()).toMatchObject({
      lands: false,
      blocked: [{ by: named }],
    });
    doneOf(await lifts(fixer, named));
    await merge();
  });

  const PREVIEW = "a preview round";
  const preview = (...by: string[]): Json => ({
    block: { kind: "preview" },
    reasons: by.map((hand, index) => ({
      kind: "hand",
      by: hand,
      at: index + 1,
    })),
  });

  test("an older proof is owed until shown at the head by that name and reviewed", async () => {
    const { fixer, gates, lifts, agrees, proves, merge } = await holding(() => [
      preview("person"),
    ]);
    expect(kindOf(await lifts(fixer, PREVIEW))).toBe("denied");
    expect(await gates()).toMatchObject({
      lands: false,
      holds: [
        {
          who: "tender",
          holds: "draft",
          line: expect.stringContaining(PREVIEW),
        },
      ],
    });
    await agrees(PREVIEW);
    await proves(PREVIEW);
    await merge();
  });

  test("a Tendy that asked for a proof alone can lift it", async () => {
    const { fixer, lifts, merge } = await holding((_, own) => [
      preview(`tendy:${own}`),
    ]);
    doneOf(await lifts(fixer, PREVIEW));
    await merge();
  });

  test("a hold outlives a close by the change's own Tendy and a new agreement", async () => {
    const { g, fixer, gates, agrees } = await holding((one) => [
      doneBy(`tendy:${one}`, PASSES_ON, "person"),
    ]);
    g.world.http.respond("PATCH", `${REST}/pulls/1`, ok({ html_url: LINK }));
    doneOf(await fixer.call("pr.close", { ...ONE, comment: null }));
    doneOf(await fixer.call("pr.take", ONE));
    await agrees();
    expect(await gates()).toMatchObject({
      lands: false,
      holds: [{ who: "turn", line: expect.stringContaining(PASSES_ON) }],
    });
  });

  test("a proof several asked for is not one of theirs to lift alone, only the person's", async () => {
    const { g, fixer, gates, lifts, merge } = await holding((_, own) => [
      preview(`tendy:${own}`, "person"),
    ]);
    expect(kindOf(await lifts(fixer, PREVIEW))).toBe("denied");
    expect(await gates()).toMatchObject({
      lands: false,
      blocked: [{ by: PREVIEW }],
    });
    doneOf(await lifts(g.press(g.home), PREVIEW));
    await merge();
  });

  test("a proof shown and then left out of the terms is owed again, as no Reviewer would read it", async () => {
    const { proves, gates, agrees } = await holding(() => [preview("person")]);
    await agrees(PREVIEW);
    await proves(PREVIEW);
    expect((await gates()).lands).toBe(true);
    await agrees();
    await proves();
    expect(await gates()).toMatchObject({
      lands: false,
      holds: [{ who: "tender", line: expect.stringContaining(PREVIEW) }],
    });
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
        set: JSON.stringify([setOf(keeper.caller.who.tendy)]),
      });
      await g.leave(me, { kind: "person" });
      const before = mutations(g).length;
      shows({ autoMerge: true });
      takes(g);
      takes(g);
      await tick(g);
      expect(mutations(g).slice(before)).toContain(OFF);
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
    const { g, shows } = await holding((one) => [
      doneBy(`tendy:${one}`, PASSES_ON, "person"),
    ]);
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
      set: JSON.stringify([doneBy(`tendy:${who.tendy}`, PASSES_ON, "person")]),
    });
    await g.leave(me, { kind: "person" });
    expect(await armedByABot(all, 1)).toContain(OFF);
  });

  test("with everyone it names ended, whoever reads the repository's open pull requests looks after it", async () => {
    const all = await planted([], { repository: REMOTE });
    const { g, me } = all;
    g.wear("fixer");
    await g.press(g.home).call("pr.plantHold", {
      set: JSON.stringify([doneBy("tendy:t-gone", PASSES_ON, "tendy:t-gone")]),
    });
    await g.leave(me, { kind: "person" });
    listsOpen(g.world.http, [pull(1, 1)]);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(await armedByABot(all, 1)).toContain(OFF);
  });

  test.each(["agent", "fixer"] as const)(
    "the Fixer keeps an agreed hold across listing refreshes when the %s reads first",
    async (first) => {
      const all = await planted([], { repository: REMOTE });
      const { g, me } = all;
      doneOf(
        await g.press(g.home).call("pr.plantHold", {
          set: JSON.stringify([
            doneBy("tendy:t-gone", PASSES_ON, "tendy:t-gone"),
          ]),
        }),
      );
      await g.leave(me, { kind: "person" });
      g.wear(first);
      listsOpen(g.world.http, [pull(1, 1)]);
      await tick(g);
      g.wear(first === "agent" ? "fixer" : "agent");
      await g.advance(OPEN_PULLS_LOOK_MS);
      await g.acted();
      expect(await armedByABot(all, 1)).toContain(OFF);
      await g.advance(OPEN_PULLS_LOOK_MS);
      await g.acted();
      expect(await armedByABot(all, 1)).toContain(OFF);
    },
  );

  test("a shared listing disarms automatic landing on an entrusted change after its Fixer ends", async () => {
    const all = await planted(null, {
      repository: REMOTE,
      "pr.nothingWithoutYou": "always",
    });
    const { g, me } = all;
    await g.leave(me, { kind: "person" });
    g.wear("agent");
    listsOpen(g.world.http, [pull(1, 1)]);
    await tick(g);
    g.wear("fixer");
    const writes = await armedByABot(all, 7);
    expect(writes.length).toBeGreaterThan(0);
    expect([...new Set(writes)]).toEqual([OFF]);
  });

  test("pr.agree names each that still stands on its pull request and what ends it, and pr.view lists it as pr.unblock takes it", async () => {
    const { fixer, agrees } = await holding(
      (one) => [doneBy(`tendy:${one}`, PASSES_ON, "person")],
      null,
    );
    const by = `Fern: ${PASSES_ON}`;
    const viewed = doneOf(
      await fixer.call("pr.view", { ...ONE, reading: "whole" }),
    );
    const ends = expect.stringContaining("pr.unblock");
    expect((await agrees()).olderHolds).toMatchObject([
      { on: "o/r#1", by, ends },
    ]);
    expect(viewed.blocked).toMatchObject([
      { by, ends, setBy: "the person", keepsDraft: true },
    ]);
  });
});

test("the landing gates read the files even before the first look, so a migration is never cleared unseen", async () => {
  const { gates, lists } = await planted([]);
  lists("a1");
  expect(await gates({ files: [MIGRATION] })).toMatchObject({
    lands: false,
    holds: [
      {
        who: "person",
        holds: "draft",
        line: expect.stringContaining(MIGRATION),
      },
    ],
  });
});

test("a proved, accepted change needing no yes merges and leaves no agreement for the next one on the branch", async () => {
  const { g, me, fixer, merge, look, cards, at } = await planted([]);
  await look();
  expect(cards()).toHaveLength(0);
  await merge();
  const proved = await fixer.call("pr.proved", {
    what: PROOF,
    head: at.head,
    evidence: "12 pass",
  });
  expect(kindOf(proved)).toBe("invalid");
  const key = explainedKey(branchKey("o", "r", me));
  const explained = await g.press(g.home).call("pr.peek", { key });
  expect(doneOf(explained).value).toBeNull();
});

describe("the next pull request of the same branch", () => {
  const NEXT = { ...ONE, number: 2 };

  const nextOf = async (
    { g, shows }: Awaited<ReturnType<typeof planted>>,
    now: Shows = {},
  ) => {
    shows({ draft: true, ...now, number: NEXT.number });
    return doneOf(await g.press(g.home).call("pr.gates", NEXT));
  };

  const yours = expect.objectContaining({
    who: "person",
    line: expect.stringContaining("nothing lands without you"),
  });

  const ALWAYS = { "pr.nothingWithoutYou": "always" };

  test("a yes to one that then closed is no yes to the next, and counts again once it is reopened", async () => {
    const all = await planted([], ALWAYS);
    await all.look({ draft: true });
    await all.says(YES);
    expect((await all.gates()).holds).toEqual([]);
    await all.look({ closed: true });
    expect((await nextOf(all)).holds).toEqual([yours]);
    expect((await all.gates({ draft: true })).holds).toEqual([]);
  });

  test("a yes an earlier version kept for the branch alone is asked for again", async () => {
    const all = await planted([], ALWAYS);
    await all.look({ draft: true });
    const person = all.g.press(all.g.home);
    const key = branchKey("o", "r", all.me);
    const { value } = doneOf(await person.call("pr.peek", { key }));
    if (!isRecord(value)) throw new Error("missing agreement");
    doneOf(
      await person.call("pr.plant", {
        key,
        value: JSON.stringify({
          ...value,
          yes: [{ covers: "every-change", at: 1 }],
        }),
      }),
    );
    await all.look({ draft: true });
    expect((await all.gates()).holds).toEqual([yours]);
    expect(all.cards()).toHaveLength(1);
  });

  test.each([
    "its Tendy's look",
    "a look with nobody on it",
    "a look at its waits",
  ])(
    "one that merged on GitHub leaves nothing agreed for it, once %s has seen that",
    async (seen) => {
      const all = await planted([], {}, true);
      const { g, me, fixer, look, shows } = all;
      await look({ draft: true });
      if (seen === "a look with nobody on it")
        await g.leave(me, { kind: "person" });
      await g.advance(60_000);
      const merged = { merged: g.clock.now() };
      shows(merged);
      if (seen === "a look at its waits")
        doneOf(
          await fixer.call("pr.keepBlocks", {
            ...ONE,
          }),
        );
      else if (seen === "a look with nobody on it") {
        await g.advance(ORPHAN_LOOK_MS);
        await g.acted();
      } else await look(merged);
      expect(await nextOf(all)).toMatchObject({ manual: true, lands: false });
    },
  );

  test("a view, its gates and what it owes only read one that merged", async () => {
    const all = await planted([]);
    const { g, fixer, look, shows } = all;
    await look({ draft: true });
    const keys = [branchKey("o", "r", all.me), keyOf(ONE)];
    const kept = () => Promise.all(keys.map((key) => keptOf(all, key)));
    const before = await kept();
    expect(before[0]).not.toBeNull();
    await g.advance(1);
    shows({ merged: g.clock.now() });
    doneOf(await fixer.call("pr.view", { ...ONE, reading: "whole" }));
    await fixer.call("pr.gates", ONE);
    doneOf(await fixer.call("pr.owes", ONE));
    expect(await kept()).toEqual(before);
  });

  const goneOn = async (
    how: (all: Awaited<ReturnType<typeof planted>>) => Promise<void>,
    proof: Json = { kind: "shown", what: PROOF },
  ) => {
    const all = await planted(null);
    const { g, fixer, look } = all;
    const agrees = async () =>
      doneOf(
        await fixer.call("pr.agree", {
          proof: [proof],
          needsYou: [],
          safe: [],
        }),
      );
    await agrees();
    if (isRecord(proof) && proof.kind === "shown") await all.showsProof();
    await all.reviewedAs("asked");
    await all.reviewedAs("accepted");
    await look({ draft: true });
    const merged = { merged: g.clock.now(), at: all.at.head };
    await g.advance(1_000);
    all.pushes();
    await how({ ...all, agrees });
    const key = branchKey("o", "r", all.me);
    return { all, key, merged, before: await keptOf(all, key) };
  };

  test.each([
    [
      "it agreed and proved the next, and asked for its gates",
      async (all: Awaited<ReturnType<typeof planted>>) => {
        await all.agrees();
        await all.showsProof();
        await nextOf(all);
      },
    ],
    [
      "it agreed the next and proved nothing yet",
      async (all: Awaited<ReturnType<typeof planted>>) => {
        await all.agrees();
      },
    ],
    [
      "it proved the next on the terms it had",
      (all: Awaited<ReturnType<typeof planted>>) => all.showsProof(),
    ],
  ])(
    "a look at one that merged leaves the next its agreement, where %s, and writes the Tendy nothing",
    async (_name, how) => {
      const { all, key, merged, before } = await goneOn(how);
      const mails = all.g.record().mails.length;
      await all.look(merged);
      expect(await keptOf(all, key)).toEqual(before);
      expect(all.g.record().mails).toHaveLength(mails);
    },
  );

  test.each([-3_600_000, 0, 3_600_000])(
    "one our Reviewer was asked about is the next's, whatever GitHub's clock says, here %i ms off",
    async (off) => {
      const { all, key, merged, before } = await goneOn(
        (next) => next.reviewedAs("asked", NEXT.number),
        { kind: "check", check: "unit" },
      );
      await all.look({ ...merged, merged: merged.merged + off });
      expect(await keptOf(all, key)).toEqual(before);
    },
  );

  test("one merged by hand at a commit nobody proved takes its older proof with it", async () => {
    const all = await planted([]);
    const { g, look } = all;
    await look({ draft: true });
    all.pushes();
    await look({ merged: g.clock.now() });
    expect(await keptOf(all, branchKey("o", "r", all.me))).toBeNull();
  });

  test("a proof of the commit that merged is that one's, though this clock runs ahead of GitHub's", async () => {
    const all = await planted([]);
    const { g, look } = all;
    await look({ draft: true });
    await g.advance(7_200_000);
    all.pushes();
    await all.proves();
    await look({ merged: g.clock.now() - 3_600_000 });
    expect(await keptOf(all, branchKey("o", "r", all.me))).toBeNull();
  });

  test("a read from before the merge that comes late takes the next nothing, however late", async () => {
    const { all, key, merged } = await goneOn(async () => {}, {
      kind: "check",
      check: "unit",
    });
    const { g, fixer, look, shows } = all;
    await look(merged);
    expect(await keptOf(all, key)).toBeNull();
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "check", check: "unit" }],
        needsYou: [],
        safe: [],
      }),
    );
    await all.reviewedAs("asked", NEXT.number);
    const before = await keptOf(all, key);
    shows({ draft: true, at: merged.at });
    doneOf(await g.press(g.home).call("pr.askAsHead", {}));
    shows({ ...merged, merged: g.clock.now() + 3_600_000 });
    doneOf(await fixer.call("pr.keepBlocks", ONE));
    expect(await keptOf(all, key)).toEqual(before);
  });

  test("each later look at one that merged leaves alone what was agreed since the first", async () => {
    const all = await planted([]);
    const { g, fixer, look } = all;
    await look({ draft: true });
    const merged = { merged: g.clock.now() + 3_600_000 };
    await look(merged);
    const key = branchKey("o", "r", all.me);
    expect(await keptOf(all, key)).toBeNull();
    all.pushes();
    await all.agrees();
    await all.showsProof();
    const before = await keptOf(all, key);
    all.shows(merged);
    doneOf(await fixer.call("pr.keepBlocks", { ...ONE }));
    expect(await keptOf(all, key)).toEqual(before);
    expect(await nextOf(all)).toMatchObject({ manual: false });
  });

  test("one that merged leaves nothing of a press an earlier version kept", async () => {
    const all = await planted([]);
    const key = `auto-merge-pressed:${keyOf(ONE)}`;
    const value = JSON.stringify({ on: true, presses: 1 });
    doneOf(await all.g.press(all.g.home).call("pr.plant", { key, value }));
    await all.look({ merged: all.g.clock.now() });
    expect(await keptOf(all, key)).toBeNull();
  });

  test("one that merged with its card open and nobody noted on it leaves nothing agreed for it", async () => {
    const all = await planted([LOOK], { repository: REMOTE });
    const { g, me, look, shows } = all;
    await look({ draft: true });
    expect(all.cards()).toHaveLength(1);
    await g.leave(me, { kind: "person" });
    g.wear("fixer");
    const kept = await keptOf(all, keyOf(ONE));
    if (!isRecord(kept)) throw new Error("missing record");
    doneOf(
      await g.press(g.home).call("pr.plant", {
        key: keyOf(ONE),
        value: JSON.stringify({ ...kept, tending: null }),
      }),
    );
    await g.advance(1);
    shows({ merged: g.clock.now() });
    listsOpen(g.world.http, []);
    await g.advance(OPEN_PULLS_LOOK_MS);
    await g.acted();
    expect(all.cards()).toEqual([]);
    expect(await nextOf(all)).toMatchObject({ manual: true });
  });
});

test("an ADR asks for the yes at each head, whatever case its label is in, and an empty label asks for none", async () => {
  const adr: Shows = { labels: ["ADR"] };
  const { look, cards, says, pushes, proves } = await planted([]);
  await look({ ...adr, draft: true });
  await says(YES);
  await look(adr);
  const answered = cards().length;
  pushes();
  await proves();
  await look({ ...adr, draft: true });
  const moved = cards().length;
  const off = await planted([], { "pr.adrLabel": "" });
  await off.look(adr);
  expect([answered, moved, off.cards().length]).toEqual([0, 1, 0]);
});

describe("a wait until a time", () => {
  const MINUTE_MS = 60_000;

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
          schedule: "window",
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
  test("every version waits for a yes", async () => {
    const { look, cards, says, pushes, proves } = await planted([], {
      "pr.nothingWithoutYou": "always",
    });
    await look({ draft: true });
    const first = cards().length;
    await says(YES);
    pushes();
    await proves();
    await look();
    expect([first, cards().length]).toEqual([1, 1]);
  });

  test("until a time, it ends by itself, and the card with it", async () => {
    const { look, cards } = await planted([], {
      "pr.nothingWithoutYou": "until 2026-01-05T09:20:00Z",
    });
    await look({ draft: true });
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

describe("what the person reads before their yes", () => {
  const ALWAYS = { "pr.nothingWithoutYou": "always" };
  const DRAFTED = { draft: true } as const;
  const OWES =
    "owes its explanation for your yes: what changes and how its risks are prevented";

  const unexplained = async (headed = false, toolkit: typeof pr = EARLIER) => {
    const p = await planted(null, ALWAYS, headed, toolkit);
    const accepted = async (what = PROOF): Promise<void> => {
      await p.showsProof(what, "12 pass", SILENT);
      await p.reviewedAs("asked");
      await p.reviewedAs("accepted");
    };
    await p.agrees();
    await accepted();
    const letters = (): readonly string[] =>
      p.g
        .record()
        .mails.filter((one) => one.to === p.me)
        .map((one) => one.body);
    const said = (): string => p.cards()[0]?.context ?? "";
    const closedWhy = (ask: string): string =>
      p.g.record().closes.find((one) => one.ask === ask)?.why ?? "";
    return { ...p, accepted, letters, said, closedWhy };
  };

  const answersOf = (p: { readonly cards: () => readonly Ask[] }) => {
    const wants = p.cards()[0]?.wants;
    if (wants?.kind !== "answer") throw new Error("no card asks");
    const [asked] = wants.questions;
    return {
      question: asked!.question,
      holdsUp: wants.holdsUp,
      yes: asked!.options[0]!.consequence,
      notYet: asked!.options[1]!.consequence,
    };
  };

  test("the card opens with what changes, each risk with its prevention and what was checked, and the evidence comes last", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    const name = getTendy(p.g.tendOf(p.g.home).roster(), p.me)?.name;
    expect(p.said().split("\n")).toEqual([
      "“Teach the shelf to sing” (https://github.com/o/r/pull/1)",
      "",
      "What changes for people: The shelf sings when you open it.",
      "",
      "Risks and Preventions:",
      `- ${WAKES} Prevention: ${QUIET}`,
      "",
      `What was checked: It was left open for a night and stayed silent. ${name} ran this on this version.`,
      "",
      `${name}, who works on it, wrote this.`,
      "You asked that nothing lands without you.",
      "",
      `${PROOF}, in full: 12 pass`,
    ]);
    expect(answersOf(p)).toEqual({
      question: "May “Teach the shelf to sing” (o/r#1) land?",
      holdsUp: "opening it for review on GitHub",
      yes: "Tend opens it for review on GitHub, and merges once review, checks and approvals are in. You are asked again if a later push needs a new decision.",
      notYet:
        "It stays open and does not merge. Tend asks again tomorrow or when it changes.",
    });
  });

  const DRAWN = {
    title: 'Text("“Teach the shelf to sing” (https://github.com/o/r/pull/1)")',
    changes:
      'Section("What changes for people", "stack", [Text("The shelf sings when you open it.")])',
    risk: `Section("Risks and Preventions", "stack", [Risks([["${WAKES}","${QUIET}","prevented"]])])`,
    by: 'Text("sprout 1, who works on it, wrote this.")',
    accepted: 'Stack("row", [Badge("Accepted", "good"), Text("Tend review")])',
  } as const;

  test("the picture opens the card, its facts and comparison are in Full details and a correction replaces it", async () => {
    const p = await planted(null, ALWAYS);
    doneOf(
      await p.fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [{ ...LOOK, change: { before: "Silent", after: "Music" } }],
        safe: [],
      }),
    );
    await p.showsProof(PROOF, "12 pass", SILENT);
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    doneOf(await p.explains({ picture: songPicture }));
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    await p.look(DRAFTED);
    const visual = drawnOn(p);
    expect(visual).toContain('Diagram("What changes for people", "flow"');
    expect(visual.indexOf("Diagram(")).toBeLessThan(
      visual.indexOf(SONG.changes),
    );
    expect(visual).toContain('"Might wake the house", "warn"');
    expect(visual).not.toContain("Before:");
    expect(visual).toContain(LOOK.what);
    const details = p.cards()[0]!.context;
    for (const fact of [
      "Reader opens Shelf.",
      "Shelf plays Song.",
      "New: Song.",
      "Risk at Song: Might wake the house.",
      "Before: Silent",
      "After: Music",
    ])
      expect(details).toContain(fact);
    expect(mutations(p.g)).not.toContain(READY);
    expect((await p.gates()).lands).toBe(false);
    doneOf(await p.explains({ picture: { ...songPicture, risks: [] } }));
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(0);
    expect((await p.gates()).holds).toEqual(
      expect.arrayContaining([expect.objectContaining({ who: "ourReviewer" })]),
    );
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    await p.look(DRAFTED);
    expect(drawnOn(p)).not.toContain("Might wake the house");
    await p.look();
    expect((await p.gates()).lands).toBe(false);
  });

  test("an accepted drawing still stands after a prose edit, but removing the drawing needs a new review", async () => {
    const p = await unexplained();
    expect(
      doneOf(await p.explains({ picture: songPicture })).reviewedAgain,
    ).toBe(true);
    await p.accepted();
    expect(
      doneOf(
        await p.explains({
          picture: songPicture,
          changes: "Opening the shelf plays a song.",
        }),
      ).reviewedAgain,
    ).toBe(false);
    await p.look(DRAFTED);
    expect(p.said()).toContain("Opening the shelf plays a song.");
    expect(p.said()).toContain("accepted this version");
    expect(doneOf(await p.explains()).reviewedAgain).toBe(true);
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(0);
    expect((await p.gates()).holds).toContainEqual(
      expect.objectContaining({ who: "ourReviewer" }),
    );
  });

  test("a saved explanation from before pictures opens without a new request", async () => {
    const p = await unexplained();
    const said = { ...SONG, head: p.at.head, by: `tendy:${p.me}` };
    const key = explainedKey(branchKey("o", "r", p.me));
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key,
        value: JSON.stringify({ said, asked: null }),
      }),
    );
    await p.look(DRAFTED);
    expect(p.letters()).toEqual([]);
    expect(drawnOn(p)).toContain(DRAWN.changes);
    expect(drawnOn(p)).not.toContain("Diagram(");
  });

  test("an older version reads the same explanation and a rewrite there shows without a stale picture or a second request", async () => {
    const p = await unexplained();
    doneOf(await p.explains({ picture: songPicture }));
    const key = explainedKey(branchKey("o", "r", p.me));
    const said = { ...SONG, head: p.at.head, by: `tendy:${p.me}` };
    expect(await keptOf(p, key)).toEqual({ said, asked: null });
    const value = JSON.stringify({
      said: { ...said, changes: "The shelf hums." },
      asked: null,
    });
    doneOf(await p.g.press(p.g.home).call("pr.plant", { key, value }));
    await p.look(DRAFTED);
    expect(p.letters()).toEqual([]);
    expect(drawnOn(p)).toContain("The shelf hums.");
    expect(drawnOn(p)).not.toContain("Diagram(");
  });

  test("a risk that nothing prevents says so on the card and in its report", async () => {
    const p = await unexplained();
    doneOf(await p.explains({ risks: fears("It could fall.") }));
    await p.look(DRAFTED);
    expect(drawnOn(p)).toContain('Risks([["It could fall.","","open"]])');
    expect(p.said()).toContain("- It could fall. Not prevented.");
  });

  test("an explanation an older version kept, with a risk and no prevention, asks its Tendy again and is never shown", async () => {
    const p = await unexplained();
    const { risks: _, ...before } = SONG;
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key: explainedKey(branchKey("o", "r", p.me)),
        value: JSON.stringify({
          said: {
            ...before,
            risk: WAKES,
            head: p.at.head,
            by: `tendy:${p.me}`,
          },
          asked: null,
        }),
      }),
    );
    await p.look(DRAFTED);
    expect(p.letters()).toHaveLength(1);
    expect(p.cards()).toHaveLength(0);
    doneOf(await p.explains());
    await p.look(DRAFTED);
    expect(drawnOn(p)).toContain(QUIET);
  });

  test("drawn, an explained change is its three parts, each proof once, and who wrote it", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    expect(drawnOn(p)).toBe(
      `root = Stack("stack", [${DRAWN.title}, ${DRAWN.changes}, ${DRAWN.risk}, Section("What was checked", "stack", [Text("${SILENT} sprout 1 ran this on this version."), ${DRAWN.accepted}]), ${DRAWN.by}])`,
    );
  });

  test("drawn, a before and after stands beneath what changes, each risk with its prevention, and a choice on its own", async () => {
    const p = await planted(null, ALWAYS);
    doneOf(
      await p.fixer.call("pr.agree", {
        proof: [
          { kind: "shown", what: PROOF },
          { kind: "check", check: "unit" },
        ],
        needsYou: [
          { ...LOOK, change: { before: "A silent shelf", after: "A song" } },
          { ...LOOK, why: "undo", what: WAKES.slice(0, -1) },
        ],
        safe: [],
      }),
    );
    await p.showsProof(PROOF, "12 pass", SILENT);
    doneOf(await p.explains());
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    await p.look({ ...DRAFTED, named: true });
    expect(drawnOn(p)).toBe(
      `root = Stack("stack", [${DRAWN.title}, Section("What changes for people", "stack", [Text("${SONG.changes}"), Stack("row", [Text("Before: A silent shelf"), Text("After: A song")])]), Section("Risks and Preventions", "stack", [Risks([["${WAKES}","${QUIET}","prevented"],["Cannot undo: ${WAKES.slice(0, -1)}","","yours"]])]), Section("Your choice", "stack", [Text("${LOOK.what}")]), Section("What was checked", "stack", [Text("${SONG.checked.showed} The garden's own Reviewer accepted this version."), Text("${PROOF}: ${SILENT}"), Stack("row", [Badge("Passed", "good"), Text("unit")])]), ${DRAWN.by}])`,
    );
  });

  test.each([
    [
      "cannot be undone, though what changes says it in the same words",
      { why: "undo", what: "Old songs are deleted" },
      { changes: "Old songs are deleted after a year." },
      '["Cannot undo: Old songs are deleted","","yours"]',
    ],
    [
      "is a risk the explanation denies",
      { why: "hazard", what: "Shelves lose old songs" },
      { risks: fears("Nobody should fear that shelves lose old songs.") },
      '["Deploy risk: Shelves lose old songs","","yours"]',
    ],
    [
      "is a choice whose before and after is drawn",
      {
        why: "choice",
        what: "A shelf no longer stays silent",
        change: { before: "A silent shelf", after: "A song" },
      },
      {},
      'Section("Your choice", "stack", [Text("A shelf no longer stays silent")])',
    ],
  ] as const)(
    "drawn, what %s stands there with its label",
    async (_name, need, explained, words) => {
      const p = await planted(null);
      doneOf(
        await p.fixer.call("pr.agree", {
          proof: [{ kind: "shown", what: PROOF }],
          needsYou: [{ ...LOOK, ...need }],
          safe: [],
        }),
      );
      await p.showsProof(PROOF, "12 pass", SILENT);
      doneOf(await p.explains(explained));
      await p.reviewedAs("asked");
      await p.reviewedAs("accepted");
      await p.look(DRAFTED);
      expect(drawnOn(p)).toContain(words);
    },
  );

  test("drawn, a proof's bad result stands there, though the risk says it in the same words", async () => {
    const p = await unexplained();
    await p.showsProof(PROOF, "1 fail", "It sang at night");
    doneOf(
      await p.explains({ risks: fears("It sang at night in one trial.") }),
    );
    await p.look(DRAFTED);
    expect(drawnOn(p)).toContain(`Text("${PROOF}: It sang at night")`);
  });

  test("drawn, a risk that nothing answers says so first", async () => {
    const p = await unexplained();
    doneOf(
      await p.explains({
        checked: {
          kind: "none",
          untried: "Nobody has tried a night.",
          would: "One night beside it would show it.",
        },
      }),
    );
    await p.look(DRAFTED);
    expect(drawnOn(p)).toContain(
      `Section("What was checked", "stack", [Stack("row", [Badge("Not answered", "warn"), Text("Nobody has tried a night. One night beside it would show it.")]), Text("${PROOF}: ${SILENT}"), ${DRAWN.accepted}])`,
    );
  });

  test("drawn, a before and after that nobody explained says first what is missing", async () => {
    const p = await planted(null, ALWAYS);
    doneOf(
      await p.fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [
          { ...LOOK, change: { before: "A silent shelf", after: "A song" } },
        ],
        safe: [],
      }),
    );
    await p.showsProof(PROOF, "12 pass", SILENT);
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    for (const _ of [1, 2, 3]) await p.look(DRAFTED);
    const drawn = drawnOn(p);
    expect(drawn).toStartWith(
      `root = Stack("stack", [${DRAWN.title}, Stack("row", [Badge("Not explained", "warn"), Text("Nobody explained the whole change: the Tendy working on it was asked and has not answered yet.")]), Section("What changes for people", "stack", [Stack("row", [Text("Before: A silent shelf"), Text("After: A song")])]), Section("Your choice", "stack", [Text("${LOOK.what}")])`,
    );
    expect(drawn).not.toContain("who works on it, wrote this");
    expect(p.cards()[0]?.context).toContain(
      "\n\nNobody explained the whole change: ",
    );
  });

  test("a check that ends otherwise after a rerun replaces the card once, and the card stays while it runs", async () => {
    const p = await planted(null, ALWAYS);
    doneOf(
      await p.fixer.call("pr.agree", {
        proof: [{ kind: "check", check: "night" }],
        needsYou: [],
        safe: [],
      }),
    );
    doneOf(await p.explains());
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    const ran = (night: "SUCCESS" | "SKIPPED" | "PENDING") => ({
      ...DRAFTED,
      ran: { unit: "SUCCESS", night } as const,
    });
    await p.look(ran("SKIPPED"));
    const [skipped] = p.cards();
    expect(drawnOn(p)).toContain('Badge("Skipped", "warn"), Text("night")');
    await p.look(ran("PENDING"));
    expect(p.cards()).toEqual([skipped!]);
    await p.look(ran("SKIPPED"));
    expect(p.cards()).toEqual([skipped!]);
    await p.look(ran("PENDING"));
    await p.look(ran("SUCCESS"));
    const [passed] = p.cards();
    expect(passed?.id).not.toBe(skipped!.id);
    expect(drawnOn(p)).toContain('Badge("Passed", "good"), Text("night")');
    await p.look(ran("PENDING"));
    await p.look(ran("SUCCESS"));
    expect(p.cards()).toEqual([passed!]);
    expect(p.g.record().asks).toHaveLength(2);
  });

  test("a corrected result replaces an explained card at once: no new letter, no new wait, and a push is asked about anew", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    const [first] = p.cards();
    await p.showsProof(PROOF, "13 pass");
    await p.look(DRAFTED);
    expect(drawnOn(p)).toContain(
      'Badge("Not answered", "warn"), Text("sprout 1 named a proof with no result on this version.")',
    );
    await p.showsProof(PROOF, "13 pass", "It sang once, at two at night.");
    await p.look(DRAFTED);
    const [corrected] = p.cards();
    expect(corrected?.id).not.toBe(first!.id);
    expect(drawnOn(p)).toContain("It sang once, at two at night. sprout 1 ran");
    expect(drawnOn(p)).not.toContain(SILENT);
    expect(p.letters()).toEqual([]);
    await p.look({ ...DRAFTED, ci: "PENDING" });
    await p.look(DRAFTED);
    expect(p.cards()).toEqual([corrected!]);
    await p.says(YES);
    expect((await p.gates()).holds).toEqual([]);
  });

  test("a current press approves the proof shown on its card", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.showsProof(PROOF, "13 pass", "It sang once.");
    await p.look(DRAFTED);
    await p.says(YES);
    const kept = await keptOf(p, branchKey("o", "r", p.me));
    expect(kept).toMatchObject({
      yes: [{ covers: `every-change:1:${p.at.head}` }],
    });
  });

  test("an unversioned stored yes does not answer the current head", async () => {
    const p = await unexplained();
    doneOf(await p.explains());
    const key = branchKey("o", "r", p.me);
    const kept = await keptOf(p, key);
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key,
        value: JSON.stringify({
          ...(kept as object),
          yes: [{ covers: "every-change:1", at: 1 }],
        }),
      }),
    );
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(1);
  });

  test("a direct person cannot submit a yes for another head", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    const result = await p.g.press(p.g.home).call("pr.sayYes", {
      ...ONE,
      head: p.at.head,
      covers: ["every-change:1:another-head"],
    });
    expect(why(result)).toContain(MOVED_ON);
  });

  test("an old detail press without a revision is stale and re-asks once", async () => {
    const p = await unexplained();
    doneOf(await p.explains());
    await p.look(DRAFTED);
    const tend = p.g.press(p.g.home);
    const detail = await p.g.wordDetail(p.g.home, LINK);
    const action = detail?.actions.find((one) => one.label === "Let it land");
    if (action === undefined) throw new Error("no such press");
    const result = await sayYes(
      {
        ...tend,
        madeBy: {
          kind: "pressed",
          pressed: {
            label: action.label,
            tool: action.call.tool,
            input: action.call.input,
            region: RegionId.spelled("detail"),
            drawnBy: { kind: "toolkit", toolkit: ToolkitId.spelled("pr") },
            at: new Date(p.g.world.clock.now()).toISOString(),
          },
        },
      },
      {
        ...ONE,
        head: p.at.head,
        covers: [`every-change:1:${p.at.head}`],
      },
    );
    expect(result).toMatchObject({ kind: "refused", why: MOVED_ON });
    expect(p.cards()).toHaveLength(1);
    expect(await keptOf(p, branchKey("o", "r", p.me))).toMatchObject({
      yes: [],
    });
  });

  test("a push between reading and recording leaves the yes on the shown head", async () => {
    let push = () => {};
    let intercepted = false;
    let actionInput: Parameters<typeof sayYes>[1] | undefined;
    const toolkit = {
      ...EARLIER,
      tools: {
        ...EARLIER.tools,
        sayYes: {
          ...EARLIER.tools.sayYes,
          call: (tend: Tend, input: Parameters<typeof sayYes>[1]) => {
            actionInput = input;
            return EARLIER.tools.sayYes.call(
              {
                ...tend,
                store: {
                  ...tend.store,
                  transact: (change) => {
                    intercepted = true;
                    push();
                    return tend.store.transact(change);
                  },
                },
              },
              input,
            );
          },
        },
      },
    };
    const p = await unexplained(false, toolkit);
    doneOf(await p.explains());
    await p.look(DRAFTED);
    const head = p.at.head;
    expect(p.cards()).toHaveLength(1);
    push = p.pushes;
    await p.says(YES);
    expect(actionInput).toMatchObject({ head, revision: expect.any(String) });
    expect(intercepted).toBe(true);
    expect(p.at.head).not.toBe(head);
    expect(await keptOf(p, branchKey("o", "r", p.me))).toMatchObject({
      yes: [{ covers: `every-change:1:${head}` }],
    });
    await p.accepted();
    await p.look(DRAFTED);
    expect((await p.gates()).holds).not.toEqual([]);
  });

  test("an old press cannot approve changed evidence before the next look", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    const card = p.cards()[0]!;
    await p.showsProof(PROOF, "13 pass", "It sang once.");
    await p.g.answer(card.id, YES);
    const kept = await keptOf(p, branchKey("o", "r", p.me));
    expect(kept).toMatchObject({ yes: [] });
  });

  test("a rerunning check does not let an old press approve changed evidence", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    const card = p.cards()[0]!;
    await p.showsProof(PROOF, "13 pass", "It sang once.");
    await p.look({ ...DRAFTED, ci: "PENDING" });
    expect((await p.g.answer(card.id, YES)).kind).toBe("refused");
    expect(await keptOf(p, branchKey("o", "r", p.me))).toMatchObject({
      yes: [],
    });
  });

  test("a yes is kept without what the card showed, so new evidence asks nothing again", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    await p.says(YES);
    await p.showsProof(PROOF, "13 pass", "It sang once.");
    await p.look(DRAFTED);
    expect(p.cards()).toEqual([]);
    const kept = await keptOf(p, branchKey("o", "r", p.me));
    expect(kept).toMatchObject({
      yes: [{ covers: `every-change:1:${p.at.head}` }],
    });
  });

  test("a change asked about for more than the person's own rule lists each reason, and each proof the opening did not tell", async () => {
    const p = await planted([LOOK], ALWAYS);
    await p.showsProof(PROOF, "12 pass\n0 fail");
    takes(p.g);
    await p.look();
    expect(p.cards()[0]?.context.split("\n").slice(10)).toEqual([
      "",
      "It needs you for:",
      `- ${LOOK.what}. Look at ${LOOK.look}.`,
      "- you asked that nothing lands without you.",
      "",
      "Shown on this version (0000000):",
      `- ${PROOF}: 12 pass`,
      "    0 fail",
    ]);
    expect(answersOf(p)).toMatchObject({
      holdsUp: "merging it",
      yes: "Tend merges once review, checks and approvals are in. You are asked again if a later push needs a new decision.",
    });
  });

  test("its Tendy is asked once before any card comes, the change says so, and the card comes once it explained it", async () => {
    const { g, look, explains, cards, letters, gates, said } =
      await unexplained();
    await look(DRAFTED);
    expect([cards().length, letters().length]).toEqual([0, 1]);
    expect(letters()[0]).toContain("explain");
    expect(await gates()).toMatchObject({
      lands: false,
      holds: [{ who: "tender", holds: "draft", line: OWES }],
    });
    await look(DRAFTED);
    expect([cards().length, letters().length]).toEqual([0, 1]);
    doneOf(await explains());
    await look(DRAFTED);
    expect([cards().length, letters().length]).toEqual([1, 1]);
    expect(said()).toContain(SONG.changes);
    expect(mutations(g)).not.toContain(READY);
  });

  test("a card nobody explained in half an hour comes all the same and says so, and one that is explained later takes its place", async () => {
    const { look, explains, cards, letters, said } = await unexplained();
    await look(DRAFTED);
    await look(DRAFTED);
    expect(cards()).toHaveLength(0);
    await look(DRAFTED);
    expect(cards()).toHaveLength(1);
    expect(said()).toContain(
      "Nobody explained the whole change: the Tendy working on it was",
    );
    await look(DRAFTED);
    expect([cards().length, letters().length]).toEqual([1, 1]);
    doneOf(await explains());
    await look(DRAFTED);
    expect(cards()).toHaveLength(1);
    expect(said()).toContain(WAKES);
  });

  test("with no Tendy on it the card comes at once and says that nobody explained it", async () => {
    const { g, me, shows, letters } = await unexplained(true);
    shows(DRAFTED);
    await g.leave(me, { kind: "person" });
    await g.wear("fixer").call("pr.askAsHead", {});
    expect(letters()).toEqual([]);
    expect(g.record().asks.map((one) => one.context)).toEqual([
      expect.stringContaining(
        "Nobody explained the whole change: no Tendy works",
      ),
    ]);
  });

  test("a risk that nothing answers is said as that, with what would answer it", async () => {
    const { look, explains, said } = await unexplained();
    doneOf(
      await explains({
        checked: {
          kind: "none",
          untried: "Nobody has tried this with a customer's old shelf",
          would: "A night beside a copy of one would show it",
        },
      }),
    );
    await look(DRAFTED);
    expect(said()).toContain(
      "What was checked: Nothing yet that answers this. Nobody has tried this with a customer's old shelf. A night beside a copy of one would show it.",
    );
  });

  test("a check that did not pass is never told as an answer, and one that passed is, with what it showed", async () => {
    const { look, explains, said } = await unexplained();
    const checked = { kind: "check", check: "unit", showed: "It was silent." };
    doneOf(await explains({ checked: { ...checked, check: "night" } }));
    await look({ ...DRAFTED, named: true });
    expect(said()).toContain("Nothing yet that answers this. sprout 1 named");
    expect(said()).not.toContain(checked.showed);
    doneOf(await explains({ checked }));
    await look({ ...DRAFTED, named: true });
    expect(said()).toContain(
      "It was silent. The check “unit” passed on this version.",
    );
  });

  test("a Reviewer who was not asked is never told as an answer", async () => {
    const { agrees, showsProof, explains, look, cards } = await planted(
      null,
      ALWAYS,
    );
    await agrees();
    await showsProof();
    doneOf(await explains());
    await look(DRAFTED);
    const said = cards()[0]?.context;
    expect(said).toContain("who has not accepted this version");
    expect(said).not.toContain(SONG.checked.showed);
  });

  test("a push leaves the words behind: the card closes with why, and its Tendy is asked about the new commit", async () => {
    const p = await unexplained();
    doneOf(await p.explains());
    await p.look(DRAFTED);
    const [card] = p.cards();
    p.pushes();
    await p.accepted();
    await p.look(DRAFTED);
    expect([p.cards().length, p.letters().length]).toEqual([0, 1]);
    expect(p.closedWhy(card!.id)).toContain(
      "the Tendy working on it first says",
    );
    doneOf(await p.explains({ risks: fears("It could sing off key.") }));
    await p.look(DRAFTED);
    expect(p.said()).toContain("off key");
  });

  test("once the proof it names is replaced at the same commit, it is asked for again", async () => {
    const p = await unexplained();
    doneOf(await p.explains(LISTENED));
    await p.look(DRAFTED);
    expect([p.cards().length, p.letters().length]).toEqual([1, 0]);
    await p.agrees("a day beside a cat");
    await p.accepted("a day beside a cat");
    await p.look(DRAFTED);
    expect([p.cards().length, p.letters().length]).toEqual([0, 1]);
  });

  test("a card of the released version closes while its Tendy is asked, and an explained card takes its place", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    await p.fixer.call("pr.plantReleasedCard", { head: p.at.head });
    const [card] = p.cards();
    expect(card).toBeDefined();
    await p.look(DRAFTED);
    expect([p.cards(), p.letters().length]).toEqual([[], 1]);
    doneOf(await p.explains());
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(1);
    expect(p.said()).toContain(SONG.changes);
    expect(p.closedWhy(card!.id)).toContain("you are asked again");
  });

  test("a yes given before does not answer the next version", async () => {
    const p = await unexplained();
    doneOf(await p.explains());
    await p.look(DRAFTED);
    await p.says(YES);
    p.pushes();
    const proved = await p.fixer.call("pr.proved", {
      what: PROOF,
      head: p.at.head,
      evidence: "12 pass",
    });
    expect(doneOf(proved).explain).toBeNull();
    await p.accepted();
    await p.look(DRAFTED);
    expect([p.cards().length, p.letters().length]).toEqual([0, 1]);
    expect((await p.gates()).holds).not.toEqual([]);
  });

  test("a push before it was explained asks its Tendy again, about the new commit", async () => {
    const p = await unexplained();
    await p.look(DRAFTED);
    p.pushes();
    await p.accepted();
    await p.look(DRAFTED);
    expect([p.cards().length, p.letters().length]).toEqual([0, 2]);
    expect(p.letters()[1]).toContain(p.at.head);
  });

  test("not yet on a card that stands while its Tendy is asked is what the change then says", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    await p.fixer.call("pr.plantReleasedCard", { head: p.at.head });
    await p.says(NOT_YET);
    expect((await p.gates()).holds).toMatchObject([
      { who: "turn", line: expect.stringContaining("tomorrow") },
    ]);
  });

  test("a restored version-3 yes card can still be answered before the next look", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    await p.fixer.call("pr.plantReleasedCard", { head: p.at.head });
    const card = p.cards()[0]!;
    expect(card.key).toContain('"answers":3,"asks":"yes"');
    doneOf(await p.g.answer(card.id, NOT_YET));
    expect((await p.gates()).holds).toMatchObject([
      { who: "turn", line: expect.stringContaining("tomorrow") },
    ]);
  });

  test("a card nobody explained stays while checks run again, though it is explained by now", async () => {
    const p = await unexplained();
    for (const _ of [1, 2, 3]) await p.look(DRAFTED);
    const [card] = p.cards();
    expect(card).toBeDefined();
    doneOf(await p.explains());
    await p.look({ ...DRAFTED, ci: "PENDING" });
    expect(p.cards()).toEqual([card!]);
  });

  test("checks that run again while its Tendy is asked are what the change waits for first", async () => {
    const { look, gates } = await unexplained();
    await look(DRAFTED);
    expect((await gates()).stand).toEqual({ who: "tender", line: OWES });
    expect((await gates({ ...DRAFTED, ci: "PENDING" })).stand).toEqual({
      who: "ci",
      line: "CI running, then you",
    });
  });

  test("no letter goes out for a change that waits for its checks or our Reviewer", async () => {
    const { look, letters, reviewedAs } = await unexplained();
    await look({ ...DRAFTED, ci: "PENDING" });
    await reviewedAs("asked");
    await look(DRAFTED);
    expect(letters()).toEqual([]);
  });

  test("while its Tendy is asked, a change that was ready goes back to draft and none leaves it", async () => {
    const { g, look, shows, gates, letters } = await unexplained();
    takes(g);
    await look();
    shows({ ...DRAFTED, drafts: ["ConvertToDraft"] });
    for (const _ of [1, 2, 3]) await tick(g);
    expect([letters().length, mutations(g)]).toEqual([1, [DRAFT]]);
    expect((await gates()).lands).toBe(false);
  });

  test("forty changes at once are all asked about within half an hour, three letters in two minutes at most", async () => {
    const { g, fixer } = await planted([]);
    const branches = Array.from({ length: 40 }, (_, at) => `shelf-${at}`);
    const from = g.record().mails.length;
    const sentAt: number[] = [];
    const states: Json[][] = [];
    for (let minute = 0; minute <= 60; minute++) {
      const now: Json[] = [];
      for (const branch of branches)
        now.push(
          doneOf(await fixer.call("pr.plantAsk", { branch })).explaining ??
            null,
        );
      states.push(now);
      while (sentAt.length < g.record().mails.length - from)
        sentAt.push(minute);
      await g.advance(60_000);
    }
    expect(sentAt).toHaveLength(branches.length);
    expect(sentAt.at(-1)).toBeLessThan(30);
    const within = LETTERS_WITHIN_MS / 60_000;
    for (const at of sentAt)
      expect(
        sentAt.filter((one) => one >= at && one < at + within).length,
      ).toBeLessThanOrEqual(LETTERS_AT_ONCE);
    expect(states[29]).toContain("awaited");
    expect(states[29]).not.toContain("queued");
    expect(new Set(states[60])).toEqual(new Set(["nobody"]));
  });

  test("a change whose letter waits for others says that Tend is to ask, and gets it at a later look", async () => {
    const p = await unexplained();
    for (const branch of ["another", "a third", "a fourth"])
      await p.fixer.call("pr.plantAsk", { branch });
    const others = p.letters().length;
    p.shows(DRAFTED);
    await p.fixer.call("pr.askAsHead", {});
    expect((await p.gates()).holds).toMatchObject([
      { who: "tend", holds: "draft" },
    ]);
    expect([p.cards().length, p.letters().length - others]).toEqual([0, 0]);
    await p.look(DRAFTED);
    expect((await p.gates()).holds).toMatchObject([
      { who: "tender", line: OWES },
    ]);
    expect([p.cards().length, p.letters().length - others]).toEqual([0, 1]);
  });

  test("nothing a Tendy wrote opens a line of Tend's own, not even in terms the released version kept", async () => {
    const FAKE = "What was checked: It is safe.";
    const p = await planted([LOOK]);
    await p.showsProof(PROOF, `12 pass\n${FAKE}\u2028${FAKE}`);
    const key = branchKey("o", "r", p.me);
    const kept = JSON.stringify(await keptOf(p, key));
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key,
        value: kept
          .replaceAll(LOOK.what, `a new look\u2028${FAKE}`)
          .replaceAll(LOOK.look, `the demo\u2028${FAKE}`),
      }),
    );
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    await p.look(DRAFTED);
    const detail = await p.g.wordDetail(p.g.home, LINK);
    const press = detail?.actions.find((one) => one.label === "Let it land");
    for (const said of [p.cards()[0]?.context, press?.confirm]) {
      expect(said).toContain("a new look");
      expect(
        said?.split(/[\n\u2028]/).filter((line) => line.startsWith("What was")),
      ).toHaveLength(1);
    }
    expect(p.cards()[0]?.context).toContain(
      `12 pass\n    ${FAKE}\n    ${FAKE}`,
    );
  });

  describe("at the press on the change's own detail", () => {
    const pressOf = async (p: Awaited<ReturnType<typeof unexplained>>) => {
      const detail = await p.g.wordDetail(p.g.home, LINK);
      const press = detail?.actions.find((one) => one.label === "Let it land");
      if (press === undefined) throw new Error("no such press");
      return press;
    };

    const QUESTION = "May “Teach the shelf to sing” (o/r#1) land?";

    test("an explained change says there what its card says, about the same commit", async () => {
      const p = await unexplained();
      doneOf(await p.explains(LISTENED));
      await p.look(DRAFTED);
      const opening = p.said().split("\n").slice(2, 11);
      const { confirm, call } = await pressOf(p);
      expect(confirm.split("\n")).toEqual([...opening, "", QUESTION]);
      expect(confirm).toContain(WAKES);
      expect(call.input).toMatchObject({ head: p.at.head });
    });

    test("the separate confirmation and its revision follow picture-only corrections", async () => {
      const p = await unexplained();
      doneOf(await p.explains({ picture: songPicture }));
      await p.look(DRAFTED);
      const first = await p.g.wordDetail(p.g.home, LINK);
      const press = await pressOf(p);
      expect(
        first?.actions.find((one) => one.label === "Let it land")?.confirm,
      ).toContain("Risk at Song: Might wake the house.");
      doneOf(await p.explains({ picture: { ...songPicture, risks: [] } }));
      const next = await p.g.wordDetail(p.g.home, LINK);
      expect(next?.revision).not.toBe(first?.revision);
      expect(await pressOf(p)).not.toEqual(press);
      expect(
        next?.actions.find((one) => one.label === "Let it land")?.confirm,
      ).not.toContain("Risk at Song: Might wake the house.");
    });

    test("before its Tendy answered it says that nobody explained it yet and why, and after half an hour what the card says", async () => {
      const p = await unexplained();
      p.shows(DRAFTED);
      const first = async () => (await pressOf(p)).confirm.split("\n");
      expect(await first()).toEqual([
        "Nobody explained the whole change yet: the Tendy working on it is asked once only your yes is left.",
        "You asked that nothing lands without you.",
        "",
        QUESTION,
      ]);
      for (const branch of ["another", "a third", "a fourth"])
        await p.fixer.call("pr.plantAsk", { branch });
      await p.fixer.call("pr.askAsHead", {});
      expect((await first())[0]).toBe(
        "Nobody explained the whole change yet: the Tendy working on it is asked soon, as many changes came up at once.",
      );
      await p.look(DRAFTED);
      expect((await first())[0]).toBe(
        "Nobody explained the whole change yet: the Tendy working on it was asked and is still to answer.",
      );
      expect(p.cards()).toEqual([]);
      for (const _ of [1, 2]) await p.look(DRAFTED);
      expect((await first())[0]).toBe(p.said().split("\n")[2]!);
    });

    test("merging it there while the yes is open shows the same words, and once the yes is given only the merge", async () => {
      const p = await unexplained();
      doneOf(await p.explains());
      p.shows({});
      const merge = async () =>
        (await p.g.wordDetail(p.g.home, LINK))?.actions.find(
          (one) => one.call.tool === "pr.merge",
        )?.confirm;
      const question = `Squash and merge o/r#1 at ${p.at.head.slice(0, 7)} into main?`;
      const yes = (await pressOf(p)).confirm.split("\n");
      expect((await merge())?.split("\n")).toEqual([
        ...yes.slice(0, -1),
        question,
      ]);
      doneOf(await p.g.pressWord(p.g.home, LINK, "Let it land", null));
      expect(await merge()).toBe(question);
    });

    test("a proof whose result was taken back is never told as an answer", async () => {
      const p = await unexplained();
      doneOf(await p.explains(LISTENED));
      await p.showsProof();
      p.shows(DRAFTED);
      const { confirm } = await pressOf(p);
      expect(confirm).toContain(
        "Nothing yet that answers this. sprout 1 named a proof with no result on this version.",
      );
      expect(confirm).not.toContain(SILENT);
    });

    test.each([
      [
        "a push",
        async (p: Awaited<ReturnType<typeof unexplained>>) => p.pushes(),
      ],
      [
        "other words",
        async (p: Awaited<ReturnType<typeof unexplained>>) => {
          doneOf(await p.explains({ risks: fears("It could sing off key.") }));
        },
      ],
      [
        "a picture",
        async (p: Awaited<ReturnType<typeof unexplained>>) => {
          doneOf(await p.explains({ picture: songPicture }));
        },
      ],
    ])(
      "%s takes back the press that was drawn before it",
      async (_name, then) => {
        const p = await unexplained();
        doneOf(await p.explains());
        p.shows(DRAFTED);
        const before = await pressOf(p);
        expect(await pressOf(p)).toEqual(before);
        await then(p);
        p.shows(DRAFTED);
        expect(await pressOf(p)).not.toEqual(before);
      },
    );

    test("pressed early, it counts as the yes, and no letter or card follows", async () => {
      const p = await unexplained();
      p.shows(DRAFTED);
      doneOf(await p.g.pressWord(p.g.home, LINK, "Let it land", null));
      await p.look(DRAFTED);
      expect((await p.gates()).holds).toEqual([]);
      expect([p.cards().length, p.letters().length]).toEqual([0, 0]);
    });
  });

  test.each([
    ["others take every letter for longer than half an hour", 60, 30],
    ["its letter got the last turn before that", 26, 58],
  ])(
    "the last of very many changes has its card in time: %s",
    async (_name, othersUntil, cardAt) => {
      const p = await unexplained();
      p.shows(DRAFTED);
      const cameAt: number[] = [];
      for (let minute = 0; minute <= 60; minute += 2) {
        if (minute <= othersUntil)
          for (let n = 0; n < LETTERS_AT_ONCE; n++)
            await p.fixer.call("pr.plantAsk", {
              branch: `shelf-${minute}-${n}`,
            });
        await p.fixer.call("pr.askAsHead", {});
        if (p.cards().length > 0) cameAt.push(minute);
        await p.g.advance(LETTERS_WITHIN_MS);
      }
      expect(cameAt[0]).toBe(cardAt);
    },
  );

  test("commits that keep moving put its card off no further: each gets a letter, and the card for the newest comes", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    const cameAt: number[] = [];
    for (let minute = 0; minute <= 120; minute += 10) {
      if (minute > 0) {
        p.pushes();
        await p.accepted();
      }
      await p.fixer.call("pr.askAsHead", {});
      if (p.cards().length > 0) cameAt.push(minute);
      await p.g.advance(10 * 60_000);
    }
    expect(cameAt).toEqual([30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
    expect(p.said()).toContain("Nobody explained the whole change");
    expect(p.letters()).toHaveLength(13);
    expect(p.cards()).toHaveLength(1);
    doneOf(await p.explains());
    await p.fixer.call("pr.askAsHead", {});
    expect(p.said()).toContain(SONG.changes);
    p.pushes();
    await p.accepted();
    await p.fixer.call("pr.askAsHead", {});
    expect(p.cards()).toEqual([]);
  });

  test("a yes to a version the change moved on from is refused, and the new one asks for its own", async () => {
    const p = await unexplained();
    doneOf(await p.explains());
    await p.look(DRAFTED);
    const [card] = p.cards();
    p.pushes();
    await p.accepted();
    doneOf(await p.explains({ risks: fears("It could sing off key.") }));
    const pressed = await p.g.answer(card!.id, YES);
    expect(why(pressed)).toContain(MOVED_ON);
    expect((await p.gates()).holds).toMatchObject([{ who: "person" }]);
    await p.look(DRAFTED);
    expect(p.cards()).toHaveLength(1);
    expect(p.said()).toContain("off key");
    await p.says(YES);
    expect((await p.gates()).holds).toEqual([]);
  });

  test.each([YES, NOT_YET])(
    "%s to a card nobody explained ends that wait: what asks again later leaves its Tendy the time anew",
    async (label) => {
      const p = await planted([LOOK]);
      const moves = async (): Promise<void> => {
        p.pushes();
        await p.showsProof();
        await p.reviewedAs("asked");
        await p.reviewedAs("accepted");
      };
      await moves();
      for (const _ of [1, 2, 3]) await p.look(DRAFTED);
      expect(p.cards()[0]?.context).toContain(
        "Nobody explained the whole change",
      );
      await p.says(label);
      await moves();
      await p.look(DRAFTED);
      expect(p.cards()).toEqual([]);
      for (const _ of [1, 2]) await p.look(DRAFTED);
      expect(p.cards()).toHaveLength(1);
    },
  );

  test("a check that was skipped is never told as an answer, and the card says it was skipped", async () => {
    const p = await unexplained();
    doneOf(
      await p.explains({
        checked: { kind: "check", check: "night", showed: "It was silent." },
      }),
    );
    await p.look({ ...DRAFTED, ran: { unit: "SUCCESS", night: "SKIPPED" } });
    expect(p.said()).toContain(
      "Nothing yet that answers this. sprout 1 named the check “night”, which was skipped or ended without a result on this version.",
    );
    expect(p.said()).not.toContain("It was silent.");
    expect(drawnOn(p)).toContain(
      'Badge("Not answered", "warn"), Text("sprout 1 named the check “night”, which was skipped or ended without a result on this version.")',
    );
    doneOf(
      await p.fixer.call("pr.agree", {
        proof: [{ kind: "check", check: "night" }],
        needsYou: [],
        safe: [],
      }),
    );
    doneOf(await p.explains());
    await p.reviewedAs("asked");
    await p.reviewedAs("accepted");
    await p.look({ ...DRAFTED, ran: { unit: "SUCCESS", night: "SKIPPED" } });
    expect(drawnOn(p)).toContain(
      'Stack("row", [Badge("Skipped", "warn"), Text("night")])',
    );
  });

  test("a letter that did not arrive is not told as asked, is sent again, and keeps no card back", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    p.g.breakOnce("mail", 0);
    const refusedOnce = await p.fixer.call("pr.askAsHead", {});
    expect(kindOf(refusedOnce)).toBe("unreachable");
    expect(p.letters()).toEqual([]);
    expect((await p.gates()).holds).toMatchObject([{ who: "tend" }]);
    await p.fixer.call("pr.askAsHead", {});
    expect(p.letters()).toHaveLength(1);
  });

  test("while no letter arrives, the card comes in half an hour and does not say its Tendy was asked", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    for (let minute = 0; minute <= 30; minute += 10) {
      p.g.breakOnce("mail", 0);
      await p.fixer.call("pr.askAsHead", {});
      p.g.breakOnce("mail", 0);
      if (minute < 30) await p.g.advance(10 * 60_000);
    }
    expect(p.letters()).toEqual([]);
    expect(p.said()).toContain(
      "Nobody explained the whole change: Tend has not reached the Tendy working on it about this version yet.",
    );
  });

  test("another Tendy that takes it at the same commit is asked too, and the card comes no later for it", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    await p.fixer.call("pr.askAsHead", {});
    const other = p.g.wear("fixer");
    if (other.caller.who.kind !== "tendy") throw new Error("not a Tendy");
    const { tendy } = other.caller.who;
    const kept = (await keptOf(p, keyOf(ONE))) as {
      readonly tending: { readonly [field: string]: Json };
    };
    await p.g.advance(10 * 60_000);
    doneOf(
      await p.g.press(p.g.home).call("pr.plant", {
        key: keyOf(ONE),
        value: JSON.stringify({ ...kept, tending: { ...kept.tending, tendy } }),
      }),
    );
    await other.call("pr.askAsHead", {});
    const toOther = p.g.record().mails.filter((one) => one.to === tendy);
    expect([p.letters().length, toOther.length]).toEqual([1, 1]);
    await p.g.advance(20 * 60_000);
    await other.call("pr.askAsHead", {});
    expect(
      p.g.record().asks.some((one) => one.context.includes("Nobody explained")),
    ).toBe(true);
  });

  test("an explanation of a commit the pull request does not show is kept, and its Tendy is told which one it shows", async () => {
    const p = await unexplained();
    p.shows(DRAFTED);
    const shown = p.at.head;
    expect(doneOf(await p.explains()).explain).toBeNull();
    p.pushes();
    p.shows({ ...DRAFTED, at: shown });
    const told = String(doneOf(await p.explains()).explain);
    expect(told).toContain(`stands at ${shown}`);
    p.shows(DRAFTED);
    await p.accepted();
    await p.look(DRAFTED);
    expect(p.said()).toContain(SONG.changes);
  });

  test("the card does not promise a yes for later changes", async () => {
    const WAITS =
      "Tend opens it for review on GitHub, and merges once review, checks and approvals are in.";
    const COVERS = `${WAITS} You are asked again if a later push needs a new decision.`;
    const COVERS_NONE = `${WAITS} You are asked again if a later push needs a new decision.`;
    const every = await unexplained();
    doneOf(await every.explains());
    await every.look(DRAFTED);
    expect(answersOf(every).yes).toBe(COVERS);
    const both = await planted([LOOK], ALWAYS);
    await both.look(DRAFTED);
    expect(answersOf(both).yes).toBe(COVERS);
    const named = await planted([LOOK]);
    await named.look(DRAFTED);
    expect(answersOf(named).yes).toBe(COVERS_NONE);
    const adr = await planted([]);
    await adr.look({ ...DRAFTED, labels: ["adr"] });
    expect(answersOf(adr).yes).toBe(COVERS_NONE);
  });
});
