import {
  actsFor,
  defineRole,
  defineToolkit,
  done,
  doneAll,
  isRecord,
  PublishedName,
  refused,
  type Answer,
  type GatedCall,
  type Json,
  type Ruling,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type contract, type Garden } from "tend/testing";

import { RegionId } from "../../packages/protocol/src/index";

import github from "../github/index";
import {
  answer,
  detailOf,
  GRAPHQL,
  listsOpen,
  ok,
  pull,
  onGitHub,
  signedIn,
  status,
  TEND,
  type Answered,
  type Http,
  readsSent,
  isListing,
} from "../github/fixtures";
import {
  agreed,
  branchKey,
  NO_AGREEMENT,
  ourReview,
  termsId,
  shownAt,
} from "./agreement";
import { PIPELINE } from "./pipeline";
import pr from "./index";
import { FIXERS_IN_A_ROW, LEFT_TITLE } from "./left";
import type { PrRef } from "./reads";
import { ORPHAN_LOOK_MS } from "./orphans";

export const REST = "https://api.github.com/repos/o/r";

export const ONE = { owner: "o", repo: "r", number: 1 };

/** What a press on the pull request itself gives back to Tend with. */
export const GIVEN_BACK = {
  owner: ONE.owner,
  repo: ONE.repo,
  numbers: [ONE.number],
  who: "tend",
  takenToo: true,
} as const;

export const keeping = {
  ...pr,
  tools: {
    ...pr.tools,
    plant: {
      says: "Keeps a value as pr kept it before.",
      input: { key: "string", value: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (
        tend: Tend,
        input: { readonly key: string; readonly value: string },
      ) => {
        const kept = await tend.store.put(
          input.key,
          JSON.parse(input.value) as Json,
        );
        return kept.kind === "written"
          ? doneAll({ kept: input.key })
          : refused("unreachable", "not kept");
      },
    },
    peek: {
      says: "Reads a value pr keeps.",
      input: { key: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend: Tend, input: { readonly key: string }) =>
        doneAll({ value: await tend.store.get(input.key) }),
    },
  },
} as typeof pr;

/** A merge train as 0.0.25 kept one, under the garden of whoever had it. */
export const oldTrain = (
  garden: string,
  members: readonly number[],
  edges: readonly Json[],
): { readonly key: string; readonly value: string } => ({
  key: `train:${garden}`,
  value: JSON.stringify({
    members: members.map((number) => ({
      pull: { owner: "o", repo: "r", number },
      by: "tendy:t-fern",
      at: 5,
      merges: { kind: "waitsForPerson" },
    })),
    edges,
  }),
});

const CALLS = [
  ...Object.keys(pr.tools).map((name) => `pr.${name}`),
  "github.pulls",
];

const role = (id: string) =>
  defineRole({
    id,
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
  });

export const pressAsReviewer = (
  g: Garden,
  by: TendyId,
  call: { readonly tool: string; readonly input: Json },
): Promise<Answer> => {
  const chip = { words: "Review", tone: "plain" } as const;
  const card = 'root = Title("Review")';
  const url = "https://example.test/changes/1";
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...github,
      words: [
        {
          name: PublishedName.spelled("change"),
          pattern: /change-1/g,
          follows: null,
          nextInput: null,
          read: async () => ({ chip, card, url }),
          detail: async () => ({
            provider: "Changes",
            reference: "change-1",
            title: "Review",
            subtitle: "",
            status: chip,
            card,
            url,
            revision: "1",
            actions: [
              {
                label: "Review",
                confirm: "Review?",
                prompt: null,
                call,
                then: [],
                by,
              },
            ],
          }),
        },
      ],
    },
  });
  return g.pressWord(g.home, "change-1", "Review", null);
};

type Pressed = {
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
};

/** A toolkit beside pr whose rows show one press, in the region "rows" of the board its Lead starts from. */
const publishing = (id: string, press: Pressed): Toolkit =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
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
          from: id,
          groups: [],
          items: [
            {
              id: "A",
              reference: null,
              title: "A",
              end: "",
              word: null,
              tone: "plain",
              press: { ...press, open: [], glyph: "play" },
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
    components: {
      rows: [
        {
          id: "rows",
          title: "Rows",
          component: "bound-list",
          source: { name: `${id}.rows`, params: {} },
        },
      ],
    },
    results: [],
    ended: async () => {},
  });

const leadOf = (id: string) =>
  defineRole({
    id: "rows-lead",
    tools: ["pr.tended"],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: `${id}.rows`,
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

/** Presses it where that toolkit shows it, answering GitHub's reads and writes as scripted. */
export const pressedFrom = async (
  id: string,
  press: Pressed,
  script: (g: Garden) => void,
): Promise<{ readonly g: Garden; readonly pressed: Answer }> => {
  const g = garden({
    toolkits: [github, pr, publishing(id, press)],
    roles: [leadOf(id)],
  });
  const lead = g.wear("rows-lead");
  await g.advance(60_000);
  await g.acted();
  onGitHub(g.world, "t0ken");
  script(g);
  const pressed = await g.pressOn(actsFor(lead.caller), {
    region: RegionId.spelled("rows"),
    at: 0,
    ...press,
  });
  return { g, pressed };
};

/** Safety that rules on one call, or on every call where on is null. */
export const allowing = (
  id: string,
  on: string | null,
  rule: (call: GatedCall) => Ruling | Promise<Ruling>,
): Toolkit =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What it rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", "reviewer requests"),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "reviewer-requests",
          when: async (_tend: Tend, call: GatedCall) =>
            on === null ||
            (call.gated.kind === "tool" && call.gated.call === on)
              ? call
              : null,
          then: async (_tend: Tend, call: GatedCall) => rule(call),
        },
      ],
      helpers: [],
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

export const QUOTE = "remember that every kettle change is reviewed by kim";

const saidBy = (call: GatedCall, quote: string): Ruling => ({
  kind: "allow",
  reason: "the person said so",
  words:
    call.caller.who.kind === "tendy"
      ? { kind: "typed", tendy: call.caller.who.tendy, quote }
      : null,
});

export const wordsSafety = allowing(
  "words-safety",
  "pr.requestReview",
  (call) => saidBy(call, QUOTE),
);

export const REVIEW_QUOTE = "review the kettle change on GitHub";

export const reviewWords = allowing("review-words", "pr.review", (call) =>
  saidBy(call, REVIEW_QUOTE),
);

const plant = (
  token: string | null,
  supervising: readonly Toolkit[],
): Garden => {
  const g = garden({
    toolkits: [github, keeping, ...supervising],
    roles: [role("fixer"), role("reviewer")],
  });
  if (token !== null) onGitHub(g.world, token);
  return g;
};

export const planted = (token: string | null): Garden => plant(token, []);

export const supervisedBy = (
  token: string | null,
  supervisor: Toolkit,
): Garden => plant(token, [supervisor]);

export const call = (tend: Tend, name: string, input: Json): Promise<Answer> =>
  tend.call(name, input);

export const doneOf = (
  answered: Answer,
): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`the call was not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

export const PROOF = "the tests pass at the head";

export const acceptedAt = (head: string, garden: string, at: number) => {
  const by = "tendy:t-builder";
  const terms = agreed(NO_AGREEMENT, {
    proof: [{ kind: "shown", what: PROOF }],
    needsYou: [],
    safe: [],
    by,
    at,
  });
  const proved = shownAt(terms, {
    what: PROOF,
    head,
    by,
    at,
    evidence: "12 pass",
  });
  return ourReview(
    proved,
    {
      kind: "accepted",
      head,
      round: 1,
      garden,
      by: "t-reviewer",
    },
    termsId(terms.terms),
  );
};

export const plantAccepted = async (
  g: Garden,
  head: string,
  branch: string,
): Promise<void> => {
  const accepted = acceptedAt(head, g.home, g.clock.now());
  doneOf(
    await g.press(g.home).call("pr.plant", {
      key: branchKey("o", "r", branch),
      value: JSON.stringify(accepted),
    }),
  );
};

/** Names one proof for the change on a Tendy's branch and records it at a head, as a Builder does before it hands in. */
export const proves = async (
  tend: Pick<Tend, "call">,
  head: string,
): Promise<void> => {
  doneOf(
    await tend.call("pr.agree", {
      proof: [{ kind: "shown", what: PROOF }],
      needsYou: [],
      safe: [],
    }),
  );
  doneOf(
    await tend.call("pr.proved", { what: PROOF, head, evidence: "12 pass" }),
  );
};

/** Has a pull request wait, by the hand of whoever tends it: a Tendy takes it first. */
export const waits = async (
  tend: Tend,
  input: PrRef & { readonly on: string },
): Promise<Answer> => {
  const { on: _on, ...ref } = input;
  const me = tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
  const tender = doneOf(await tend.call("pr.tender", ref)).tender;
  if (me !== null && tender !== me) await tend.call("pr.take", ref);
  return tend.call("pr.waitFor", input);
};

export const missingPull: Answered = ok({
  data: {
    rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
    viewer: { login: TEND },
    repository: { defaultBranchRef: { name: "main" }, pullRequest: null },
  },
  errors: [
    {
      type: "NOT_FOUND",
      path: ["repository", "pullRequest"],
      locations: [{ line: 4, column: 3 }],
      message: "Could not resolve to a PullRequest with the number of 1.",
    },
  ],
});

export const missingRepository: Answered = ok({
  data: {
    rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
    viewer: { login: TEND },
    repository: null,
  },
  errors: [
    {
      type: "NOT_FOUND",
      path: ["repository"],
      locations: [{ line: 4, column: 3 }],
      message: "Could not resolve to a Repository with the name 'o/r'.",
    },
  ],
});

export const graphqlOk = (data: Json): Answered => ok({ data });

export const lostAnswer: Answered = status(502, [], "");

export type Sent = {
  readonly method: string;
  readonly url: string;
  readonly body: Json;
};

const decoder = new TextDecoder();

const bodyOf = (bytes: Uint8Array): Json =>
  bytes.length === 0 ? null : (JSON.parse(decoder.decode(bytes)) as Json);

const isRead = (sent: Sent): boolean =>
  sent.url === GRAPHQL &&
  typeof sent.body === "object" &&
  sent.body !== null &&
  !Array.isArray(sent.body) &&
  String((sent.body as { readonly query: Json }).query)
    .trimStart()
    .startsWith("query");

export const allSent = (g: Garden): readonly Sent[] =>
  readsSent(g.world).map((request) => ({
    method: request.method,
    url: request.url,
    body: bodyOf(request.body),
  }));

export const writesSent = (g: Garden): readonly Sent[] =>
  allSent(g)
    .filter((sent) => !isRead(sent))
    .map((sent) =>
      sent.url === GRAPHQL
        ? {
            ...sent,
            body: (sent.body as { readonly variables: Json }).variables,
          }
        : sent,
    );

export const bodies = (g: Garden): readonly string[] =>
  writesSent(g).map((sent) =>
    String((sent.body as { readonly body: Json }).body),
  );

export const openedHead = (n: number): string => String(n).padStart(40, "d");

const scriptOpenOn = (http: Http, n: number): void => {
  answer(
    http,
    ok({
      data: {
        rateLimit: {
          cost: 1,
          remaining: 3999,
          resetAt: "2026-01-05T10:00:00Z",
        },
        repository: {
          head: { name: `robin/pr-${n}` },
          base: { name: "main" },
          pullRequests: { nodes: [] },
        },
      },
    }),
  );
  http.respond(
    "POST",
    `${REST}/pulls`,
    ok({
      number: n,
      html_url: `https://github.com/o/r/pull/${n}`,
      head: { sha: openedHead(n) },
    }),
  );
};

export const scriptOpen = (g: Garden, n: number): void =>
  scriptOpenOn(g.world.http, n);

export const opening = (n: number): Json => ({
  owner: "o",
  repo: "r",
  head: `robin/pr-${n}`,
  base: "main",
  title: `PR ${n}`,
  body: "",
});

const ONE_LINK = "https://github.com/o/r/pull/1";

const FAILING = {
  nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
};

const SAYS: Readonly<Record<contract.GitHubSays, Answered>> = {
  owes: detailOf({ ...pull(1, 1), commits: FAILING }, { login: TEND }),
  "owes nothing": detailOf(pull(1, 1), { login: TEND }),
  merged: detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND }),
  fault: status(502, [], ""),
};

const listsItLeft = (listed: Json | null): boolean => {
  const items = isRecord(listed) ? listed.items : null;
  return (
    Array.isArray(items) &&
    items.some(
      (one) =>
        typeof one === "object" &&
        one !== null &&
        !Array.isArray(one) &&
        one.title === LEFT_TITLE &&
        one.id === "o/r#1",
    )
  );
};

const listsTheOneThatOwes = (tended: Answer): boolean =>
  tended.kind === "done" &&
  Array.isArray(tended.done.tended) &&
  tended.done.tended.some(
    (one) =>
      typeof one === "object" &&
      one !== null &&
      !Array.isArray(one) &&
      one.link === ONE_LINK,
  );

export const HOLDING: contract.HoldingGiven = {
  toolkits: [github, pr],
  roles: [role("builder"), role("reviewer"), role("fixer")],
  carried: "pr",
  signIn: (processes) => signedIn(processes, "t0ken"),
  every: ORPHAN_LOOK_MS,
  opener: "builder",
  taker: "reviewer",
  fixer: "fixer",
  open: {
    call: "pr.open",
    input: opening(1),
    script: (http) => scriptOpenOn(http, 1),
  },
  take: {
    call: "pr.take",
    input: ONE,
    another: { owner: "o", repo: "r", number: 2 },
  },
  held: "pr.tended",
  holds: listsTheOneThatOwes,
  reads: (request) => !isListing(request),
  github: (http, says) => {
    listsOpen(http, []);
    answer(http, SAYS[says]);
  },
  unstarted: `No Fixer was started for ${ONE_LINK}`,
  listed: { source: `pr.${PIPELINE}`, every: 60_000, left: listsItLeft },
  inARow: FIXERS_IN_A_ROW,
};
