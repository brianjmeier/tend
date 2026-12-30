import { expect } from "bun:test";

import {
  defineRole,
  defineToolkit,
  doneAll,
  json,
  type Answer,
  type Ask,
  type CommitId,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { gardenDescribedBy, type Garden } from "tend/testing";
import { KIT_DESCRIBER } from "../../packages/kit/src/index";

import { RegionId } from "../../packages/protocol/src/index";
import github from "../github/index";
import {
  submittedReview,
  answer,
  detailOf,
  head,
  listed,
  ok,
  pull,
  signedIn,
  startOf,
  TEND,
} from "../github/fixtures";
import memory from "../memory/index";
import wholePr from "../pr/index";
import { OPEN_PULLS } from "../pr/open-pulls";
import review from "../review/index";
import reader from "../../roles/reader/index";
import reviewer from "../../roles/reviewer/index";
import reading from "../reading/index";
import reviewApproval from "../review-approval/index";
import type { Verdict } from "./findings";
import { STEPS } from "./progress";
import reviewers, {
  AUTO_REVIEW,
  CHECKED_MS,
  CHECKER_ROLE,
  LOOK_MS,
  REVIEWER_ROLE,
  WATCH,
} from "./index";

export const EXAMPLE_CHANGE = {
  before: "The kettle stays on",
  after: "The kettle switches off at boiling",
  checked: "The switch opened at boiling in the bench test.",
  request: "Please show what happens if the sensor disconnects.",
};

export const EXAMPLE_RISKS = [
  { risk: "The kettle could boil dry.", prevention: null },
];

export const drawnOn = ({ wants }: Ask): string => {
  const visual = wants.kind === "answer" ? wants.argument : null;
  if (visual?.kind !== "visual") throw Error("No drawing on the card");
  return visual.statements;
};

export const LOOKED = 60_000;

export const REST = "https://api.github.com/repos/o/r";

export const REVIEWS = `${REST}/pulls/7/reviews`;

export const COMMENTS = `${REST}/issues/7/comments`;

export const FILES = `${REST}/pulls/7/files?per_page=100&page=1`;

export const LINK = "https://github.com/o/r/pull/7";

export const REPOSITORY = "https://github.com/o/r";

export const ROLES = [reviewer, reader];

export const REVIEWING = [reviewers, reviewApproval, reading];

export const reviewsIn = (g: Garden, garden: TendyId, role: string): void => {
  expect([
    g.carry(garden, role, "reviewers").kind,
    ...reviewersIn(g, garden),
  ]).toEqual(["done", "done", "done"]);
};

export const reviewersIn = (g: Garden, garden: TendyId): readonly string[] => [
  g.carry(garden, REVIEWER_ROLE, "review-approval").kind,
  g.startFrom(garden, REVIEWER_ROLE, "reviewers.review").kind,
];

export const settingsFor = (
  override: (
    garden: string,
    id: string,
    inherited: Json,
  ) => { here: Json; now: Json },
) =>
  defineToolkit({
    id: "settings",
    name: "Settings",
    needs: "The test's settings.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      read: {
        says: "Read the requested garden setting.",
        input: { garden: "string", find: "string" },
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend, { garden, find }) => {
          const current = tend.setting(find, json);
          if (current.kind !== "value") return current;
          return doneAll({
            settings: [{ id: find, ...override(garden, find, current.value) }],
          });
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

export const localSettings = settingsFor((_garden, _id, now) => ({
  here: now,
  now,
}));

const offered = new WeakMap<Garden, Map<string, CommitId>>();

export const headOf = (
  g: Garden,
  number: number,
  version: number,
): CommitId => {
  const heads = offered.get(g) ?? new Map<string, CommitId>();
  if (!offered.has(g)) g.has(REPOSITORY, head(0, 1) as CommitId);
  offered.set(g, heads);
  const key = `${number}@${version}`;
  const known = heads.get(key) ?? g.offer(REPOSITORY).commit;
  heads.set(key, known);
  return known;
};

export const pullAt = (
  g: Garden,
  number: number,
  version: number,
): { readonly [field: string]: Json } => ({
  ...(pull(number, version) as { readonly [field: string]: Json }),
  headRefOid: headOf(g, number, version),
});

export const roundLetter = (
  g: Garden,
  round: number,
  version: number,
): string =>
  `Round ${round}: review ${LINK} at its head ${headOf(g, 7, version)}`;

export const lettersTo = (g: Garden, tendy: string): readonly string[] =>
  g
    .record()
    .mails.filter((one) => one.to === tendy)
    .map((one) =>
      one.body.startsWith("Round ")
        ? one.body.slice(0, one.body.indexOf(", against"))
        : one.body,
    );

export const KIM = { __typename: "User", login: "kim-okafor" };

export const leadOn = (board: string) =>
  defineRole({
    id: "lead",
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board,
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

export const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

export type Shown = {
  readonly number: number;
  readonly version: number;
  readonly author: Json;
  readonly state: string;
  readonly facts: { readonly [field: string]: Json };
};

export const ASKED = {
  reviewRequests: { nodes: [{ requestedReviewer: { login: TEND } }] },
};

export const opened = (
  number: number,
  version: number,
  author: Json,
): Shown => ({ number, version, author, state: "OPEN", facts: ASKED });

export const shownWith = (
  shown: Shown,
  facts: { readonly [field: string]: Json },
): Shown => ({ ...shown, facts: { ...shown.facts, ...facts } });

export const failing = (
  names: readonly string[],
): { readonly [field: string]: Json } => ({
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            state: "FAILURE",
            contexts: {
              pageInfo: { hasNextPage: false },
              nodes: names.map((name) => ({
                __typename: "CheckRun",
                name,
                status: "COMPLETED",
                conclusion: "FAILURE",
                startedAt: "2026-01-01T10:00:00Z",
              })),
            },
          },
        },
      },
    ],
  },
});

const BEAT_MS = 30_000;

export const passing = async (g: Garden, ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= BEAT_MS) {
    await g.advance(Math.min(BEAT_MS, left));
    await g.acted();
  }
};

export const pr = {
  ...wholePr,
  listens: wholePr.listens.filter((one) => String(one.id) !== OPEN_PULLS),
};

export const lookerOn = (g: Garden) => {
  const looks = { count: 0 };
  const queue = (shown: readonly Shown[]) => {
    looks.count += 1;
    answer(
      g.world.http,
      ok({
        data: {
          rateLimit: {
            cost: 1,
            remaining: 4000,
            resetAt: "2026-01-05T10:00:00Z",
          },
          repository: {
            pullRequests: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: shown.map((one) => ({
                ...(listed(one.number, one.version) as {
                  readonly [field: string]: Json;
                }),
                headRefOid: headOf(g, one.number, one.version),
                updatedAt: `2026-01-01T00:00:${String(looks.count).padStart(2, "0")}Z`,
              })),
            },
          },
        },
      }),
    );
    for (const one of shown) detailed(one);
  };
  const detailed = (one: Shown): void =>
    answer(
      g.world.http,
      detailOf(
        {
          ...pullAt(g, one.number, one.version),
          author: one.author,
          state: one.state,
          ...one.facts,
        },
        { login: TEND },
      ),
    );
  const look = async (shown: readonly Shown[]) => {
    queue(shown);
    await passing(g, LOOK_MS);
    return g.acted();
  };
  const lookStarting = async (
    shown: readonly Shown[],
    starting: readonly Shown[],
  ) => {
    queue(shown);
    for (const one of starting) detailed(one);
    await passing(g, LOOK_MS);
    return g.acted();
  };
  const lookAnswering = async (shown: Shown) => {
    queue([shown]);
    detailed(shown);
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
    );
    await passing(g, LOOK_MS);
    return g.acted();
  };
  const starts = () =>
    g.record().starts.filter((one) => one.role === REVIEWER_ROLE);
  const living = () =>
    starts()
      .filter((one) =>
        g.roster.roster().entries.some((entry) => entry.id === one.tendy),
      )
      .map((one) => one.tendy);
  const said = () =>
    g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === COMMENTS)
      .map(
        (one) =>
          (
            JSON.parse(
              new TextDecoder().decode(one.body ?? new Uint8Array()),
            ) as { readonly body: string }
          ).body,
      );
  return {
    queue,
    look,
    lookStarting,
    lookAnswering,
    detailed,
    starts,
    living,
    said,
  };
};

export const plantedOn = (auto: boolean, board: string) =>
  plantedWith(auto, board, localSettings);

export const plantedWith = (
  auto: boolean,
  board: string,
  settings: typeof localSettings,
) => {
  const g: Garden = gardenDescribedBy(
    {
      toolkits: [...REVIEWING, github, pr, review, memory, settings],
      roles: [leadOn(board), ...ROLES],
    },
    KIT_DESCRIBER,
  );
  signedIn(g.world.processes, "t0ken");
  g.choose("repository", REPOSITORY);
  g.choose(AUTO_REVIEW, auto ? "o/r" : "off");
  g.choose(WATCH, true);
  const head = g.wear("lead");
  reviewsIn(g, idOf(head), "lead");
  return { g, head, ...lookerOn(g) };
};

export const planted = (auto: boolean) => plantedOn(auto, "board.garden");

export const refusal = (answered: Answer): string =>
  answered.kind === "refused"
    ? `${answered.refusal.kind.kind}: ${answered.refusal.why}`
    : answered.kind;

export const BOT = { __typename: "Bot", login: "renovate" };

export const SIGNED_IN = { __typename: "User", login: TEND };

export const reviewerOn = async () => {
  const planting = planted(true);
  await planting.lookStarting([opened(7, 1, KIM)], [opened(7, 1, KIM)]);
  const [first] = planting.starts();
  if (first === undefined) throw new Error("no Reviewer started");
  return {
    ...planting,
    reviewer: first.tendy,
    as: planting.g.tendOf(first.tendy),
  };
};

export const oursAt = (g: Garden, version: number): void =>
  answer(
    g.world.http,
    detailOf(
      {
        ...pullAt(g, 7, version),
        author: KIM,
        state: "OPEN",
        ...ASKED,
        reviews: startOf([
          {
            id: "R-ours",
            author: { __typename: "User", login: TEND },
            authorAssociation: "MEMBER",
            state: "APPROVED",
            body: "Fine.",
            commit: { oid: headOf(g, 7, version) },
          },
        ]),
      },
      { login: TEND },
    ),
  );

export const askedAgain = (
  g: Garden,
  version: number,
): { readonly [field: string]: Json } => ({
  reviewRequests: { nodes: [] },
  reviews: startOf([
    {
      id: "R-ours",
      author: { __typename: "User", login: TEND },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "Fine.",
      commit: { oid: headOf(g, 7, version) },
    },
  ]),
  comments: {
    nodes: [
      {
        id: "C-again",
        author: KIM,
        body: `@${TEND} please re-review`,
        createdAt: "2026-01-04T09:00:00Z",
      },
    ],
  },
});

export const shownAtWith = (
  g: Garden,
  version: number,
  facts: { readonly [field: string]: Json },
): void =>
  answer(
    g.world.http,
    detailOf(
      {
        ...pullAt(g, 7, version),
        author: KIM,
        state: "OPEN",
        ...ASKED,
        ...facts,
      },
      { login: TEND },
    ),
  );

export const shownAt = (g: Garden, version: number, state: string): void =>
  answer(
    g.world.http,
    detailOf(
      { ...pullAt(g, 7, version), author: KIM, state, ...ASKED },
      { login: TEND },
    ),
  );

export const reviewBodies = (g: Garden) =>
  g.world.http
    .sent()
    .filter((one) => one.method === "POST" && one.url === REVIEWS)
    .map(
      (one) =>
        JSON.parse(new TextDecoder().decode(one.body ?? new Uint8Array())) as {
          readonly event: string;
          readonly commit_id: string;
          readonly body: string;
          readonly comments?: readonly {
            readonly path: string;
            readonly line: number;
            readonly body: string;
          }[];
        },
    );

export const reviewsSent = (g: Garden) =>
  reviewBodies(g).map((body) => [
    body.event,
    body.commit_id,
    [
      body.body
        .split("\n\n")
        .slice(1)
        .find((one) => !one.trim().startsWith("What we checked:")) ?? "",
      ...(body.comments ?? []).map(
        (one) => `${one.path}:${one.line} ${one.body}`,
      ),
    ].join("\n"),
  ]);

export const reviewOpenings = (g: Garden): readonly string[] =>
  reviewBodies(g).map((body) => body.body.split("\n\n")[0] ?? "");

export type DeskRow = {
  readonly group: string | null;
  readonly word: string | null;
  readonly press: { readonly label: string } | null;
  readonly opens: string | null;
};

export const deskRows = async (
  g: Garden,
  lead: Tend,
): Promise<readonly DeskRow[]> => {
  await g.advance(LOOKED);
  const read = g.reading(idOf(lead), "reviewers.pulls", {});
  return read !== null && read.kind === "read"
    ? (read.value as unknown as { readonly items: readonly DeskRow[] }).items
    : [];
};

export const startIt = async (g: Garden, lead: Tend): Promise<Answer> => {
  await g.advance(LOOKED);
  return g.pressOn(idOf(lead), {
    region: RegionId.spelled("pulls"),
    at: 0,
    label: "Start its review",
    tool: "reviewers.start",
    input: { pullRequest: LINK },
  });
};

export const KETTLE_FILES = [
  {
    filename: "src/kettle.ts",
    status: "modified",
    additions: 1,
    deletions: 1,
    changes: 2,
    patch: "@@ -1 +1 @@\n-cold\n+hot\n",
  },
];

export const filesAt = (g: Garden): void =>
  g.world.http.respond("GET", FILES, ok(KETTLE_FILES));

export const readerStarts = (g: Garden) =>
  g.record().starts.filter((one) => one.role === CHECKER_ROLE);

export const lastReader = (g: Garden): TendyId => {
  const reader = readerStarts(g).at(-1);
  if (reader === undefined) throw new Error("no reader started");
  return reader.tendy;
};

const findingOf = (
  line: string,
): { readonly path: string; readonly line: number; readonly body: string } => {
  const cited = /^(\S+):(\d+) (.*)$/.exec(line);
  if (cited === null) throw new Error(`no path:line in ${line}`);
  return { path: cited[1]!, line: Number(cited[2]), body: cited[3]! };
};

const ranOn = new WeakMap<Garden, Set<string>>();

export const checksRun = async (
  g: Garden,
  as: Tend,
  version: number,
): Promise<void> => {
  for (const step of STEPS.slice(0, -1))
    await as.call("review-approval.progress", {
      head: headOf(g, 7, version),
      step,
      state: "done",
      line: `Ran the kettle for ${step.toLowerCase()}.`,
    });
};

export const post = (
  g: Garden,
  as: Tend,
  version: number,
  verdict: Verdict,
  words: string,
): Promise<Answer> => {
  const [summary, ...findings] = words
    .split("\n")
    .filter((line) => line.trim() !== "");
  return as.call("review.post", {
    head: headOf(g, 7, version),
    verdict,
    summary: summary ?? "",
    findings: findings.map(findingOf),
  });
};

export const readied = async (
  g: Garden,
  as: Tend,
  version: number,
): Promise<void> => {
  filesAt(g);
  const rounds = lettersTo(g, idOf(as)).filter((one) =>
    one.startsWith("Round "),
  ).length;
  const round = `${headOf(g, 7, version)} ${rounds}`;
  const ran = ranOn.get(g) ?? new Set<string>();
  ranOn.set(g, ran);
  if (!ran.has(round)) await checksRun(g, as, version);
  ran.add(round);
};

export const leave = async (
  g: Garden,
  as: Tend,
  version: number,
  verdict: Verdict,
  words: string,
): Promise<Answer> => {
  if (verdict === "approve") await readied(g, as, version);
  return post(g, as, version, verdict, words);
};

export const drafting = async (
  g: Garden,
  as: Tend,
  verdict: Verdict,
  words: string,
): Promise<Answer> => {
  shownAt(g, 1, "OPEN");
  filesAt(g);
  const answer = await leave(g, as, 1, verdict, words);
  if (answer.kind === "done") {
    await g.advance(CHECKED_MS);
    await g.acted();
  }
  return answer;
};

export const judgeAll = async (
  g: Garden,
  verdicts: readonly string[],
): Promise<readonly string[]> => {
  const reader = g.tendOf(lastReader(g));
  const outcomes: string[] = [];
  while (outcomes.length < verdicts.length) {
    const shown = await reader.call("reading.waiting", {});
    if (shown.kind !== "done") throw new Error(JSON.stringify(shown));
    const items = shown.done["items"] as readonly { readonly item: string }[];
    if (items.length === 0)
      throw new Error("No finding waits for the next verdict");
    const answers = verdicts
      .slice(outcomes.length, outcomes.length + items.length)
      .map((verdict, at) => ({
        item: items[at]!.item,
        answer: { verdict, why: `It is ${verdict}.` },
      }));
    const result = await reader.call("reading.answer", { answers });
    if (result.kind !== "done") throw new Error(JSON.stringify(result));
    const answered = result.done["answered"] as readonly {
      readonly kind: string;
    }[];
    expect(answered).toHaveLength(answers.length);
    outcomes.push(...answered.map((one) => one.kind));
  }
  return outcomes;
};

export const checkedPosts = async (g: Garden): Promise<void> => {
  shownAt(g, 1, "OPEN");
  shownAt(g, 1, "OPEN");
  g.world.http.respond(
    "POST",
    REVIEWS,
    submittedReview("CHANGES_REQUESTED", 42, `${LINK}#pullrequestreview-42`),
  );
  await g.advance(CHECKED_MS);
  await g.acted();
};

export const asksForChanges = async (
  g: Garden,
  as: Tend,
  words: string,
): Promise<Answer> => {
  const asked = await drafting(g, as, "changes", words);
  await judgeAll(
    g,
    words
      .split("\n")
      .slice(1)
      .map(() => "needs-change"),
  );
  await checkedPosts(g);
  return asked;
};

export const heldInput = (g: Garden, reviewer: string): Json => {
  const read = g.reading(reviewer as TendyId, "reviewers.held", {});
  if (read?.kind !== "read") throw Error("No Reviewer board");
  const board = read.value as unknown as {
    items: { press: { input: Json } | null }[];
  };
  const input = board.items[0]?.press?.input;
  if (!input) throw Error("No held review button");
  return input;
};
