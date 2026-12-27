import { describe, expect, test } from "bun:test";
import {
  defineRole,
  flag,
  list,
  struct,
  text,
  words,
  type Answer,
  type Json,
} from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detail,
  detailOf,
  flush,
  head,
  kindOf,
  ok,
  pull,
  onGitHub,
  startOf,
  status,
  TEND,
  why,
  type Answered,
  listsOpen,
  listed,
  GRAPHQL,
  undeclaredIn,
} from "../github/fixtures";
import { decoded } from "../../packages/protocol/test-support/decoded";
import {
  keeping,
  plantAccepted,
  missingPull,
  missingRepository,
} from "./fixtures";
import pr from "./index";
import {
  ELSEWHERE_COMMITS,
  ELSEWHERE_PULLS,
  JOB_LINES,
  LOG_LINES,
  LOGS_WITHIN_MS,
  PAGE_BYTES,
  piecesOf,
  READ_STALL_MS,
} from "./reads";

const REST = "https://api.github.com/repos/o/r";

const CALLS = [
  "pr.find",
  "pr.view",
  "pr.diff",
  "pr.logs",
  "pr.owes",
  "pr.gates",
  "pr.read",
  "pr.take",
  "github.pulls",
];

const planted = (token: string | null): Garden => {
  const g = garden({
    toolkits: [github, keeping],
    roles: [
      defineRole({
        id: "lander",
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
  if (token !== null) onGitHub(g.world, token);
  return g;
};

const ONE = { owner: "o", repo: "r", number: 1 };

const FAILING = { owner: "o", repo: "r", of: { kind: "failing", number: 1 } };

const call = (g: Garden, name: string, input: Json): Promise<Answer> =>
  g.wear("lander").call(name, input);

const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done")
    throw new Error(`the call was not done: ${JSON.stringify(answered)}`);
  return answered.done as { readonly [field: string]: Json };
};

const broken: Answered = status(502, [], "");

const variablesSent = (g: Garden): readonly Json[] =>
  g.world.http.sent().map(
    (request) =>
      (
        JSON.parse(new TextDecoder().decode(request.body)) as {
          variables: Json;
        }
      ).variables,
  );

const noToken = async (name: string, input: Json): Promise<void> => {
  const g = planted(null);
  const answered = await call(g, name, input);
  expect(kindOf(answered)).toBe("invalid");
  expect(why(answered)).toBe(
    "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
  );
  expect(g.world.http.sent()).toEqual([]);
};

const faulted = async (
  name: string,
  input: Json,
  script: (g: Garden) => void,
): Promise<void> => {
  const g = planted("t0ken");
  script(g);
  const answered = await call(g, name, input);
  expect(kindOf(answered)).toBe("unreachable");
  expect(why(answered)).toBe("GitHub answered HTTP 502");
};

const gone = async (
  name: string,
  input: Json,
  script: (g: Garden) => void,
): Promise<void> => {
  const g = planted("t0ken");
  script(g);
  const answered = await call(g, name, input);
  expect(kindOf(answered)).toBe("gone");
  expect(why(answered)).toBe("o/r has no pull request #1");
};

const searchAnswer = (count: number, numbers: readonly number[]): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-01-05T10:00:00Z" },
      search: {
        issueCount: count,
        nodes: numbers.map((n) => ({
          number: n,
          title: `PR ${n}`,
          url: `https://github.com/o/r/pull/${n}`,
          author: { login: "robin" },
          isDraft: false,
          headRefName: `robin/pr-${n}`,
          baseRefName: "main",
          headRefOid: head(n, 1),
          updatedAt: "2026-01-04T00:00:00Z",
          labels: { nodes: [{ name: "kettle" }] },
        })),
      },
    },
  });

describe("the pr toolkit", () => {
  test("holds its tools under the names an agent calls, the reads first", () => {
    expect(Object.keys(pr.tools)).toEqual([
      "find",
      "view",
      "diff",
      "logs",
      "owes",
      "gates",
      "open",
      "handedIn",
      "edit",
      "reply",
      "resolve",
      "review",
      "close",
      "requestReview",
      "requestDismissal",
      "confirmDismissal",
      "dismiss",
      "attach",
      "progress",
      "claim",
      "release",
      "checkBranch",
      "checkWrite",
      "take",
      "leave",
      "tended",
      "tendings",
      "tender",
      "leaveFor",
      "offHere",
      "waitFor",
      "unblock",
      "keepBlocks",
      "merge",
      "ready",
      "draft",
      "autoMerge",
      "askBot",
      "resolveBot",
      "agree",
      "proved",
      "sayYes",
      "sayNotYet",
      "waitForChecks",
      "handBack",
      "requestAgreement",
      "whoLands",
      "letTendLand",
      "askYes",
      "agreed",
      "ourReview",
      "train",
      "trainAdd",
      "trainEdge",
      "trainUnedge",
      "trainOff",
      "waitsHere",
      "dismissalsHere",
      "assignReview",
      "reviewed",
      "read",
      "judged",
    ]);
  });

  test("pr.readFirst is a setting the person turns on, off until they do", () => {
    expect(
      pr.settings
        .filter((one) => one.id === "pr.readFirst")
        .map((one) => [one.default, one.control.kind, one.label]),
    ).toEqual([
      [
        false,
        "toggle",
        "Comments and threads wait for a reader's verdict before the Fixer is told of them",
      ],
    ]);
  });
});

describe("pr.find", () => {
  test("answers the open pull requests matching author, head, base and label, searched in that repository", async () => {
    const g = planted("t0ken");
    answer(g.world.http, searchAnswer(2, [3, 4]));

    const done = doneOf(
      await call(g, "pr.find", {
        owner: "o",
        repo: "r",
        author: "robin",
        head: "robin/pr-3",
        base: "main",
        label: "needs review",
      }),
    );

    expect([done.shown, done.total, done.cut]).toEqual([2, 2, null]);
    expect(
      (
        done.prs as readonly {
          readonly number: number;
          readonly labels: readonly string[];
        }[]
      ).map((row) => [row.number, row.labels]),
    ).toEqual([
      [3, ["kettle"]],
      [4, ["kettle"]],
    ]);
    expect(variablesSent(g)).toEqual([
      {
        q: 'repo:o/r is:pr is:open author:robin head:robin/pr-3 base:main label:"needs review"',
        first: 100,
      },
    ]);
  });

  test("says how many more match when it shows only the first hundred, and how to read them", async () => {
    const g = planted("t0ken");
    answer(g.world.http, searchAnswer(130, [1]));

    expect(
      doneOf(
        await call(g, "pr.find", {
          owner: "o",
          repo: "r",
          author: null,
          head: null,
          base: null,
          label: null,
        }),
      ).cut,
    ).toBe(
      "129 more open pull requests match: narrow the search by author, head, base or label to read them",
    );
  });

  test("refuses a filter that would change the search, sending nothing", async () => {
    const g = planted("t0ken");
    const answered = await call(g, "pr.find", {
      owner: "o",
      repo: "r",
      author: "robin is:closed",
      head: null,
      base: null,
      label: null,
    });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "author must be one GitHub name, without spaces or quotes",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("nothing matching answers no rows", async () => {
    const g = planted("t0ken");
    answer(g.world.http, searchAnswer(0, []));
    expect(
      doneOf(
        await call(g, "pr.find", {
          owner: "o",
          repo: "r",
          label: "nobody",
          author: null,
          head: null,
          base: null,
        }),
      ).prs,
    ).toEqual([]);
  });

  test("a GitHub fault is refused unreachable, in the client's words", () =>
    faulted(
      "pr.find",
      {
        owner: "o",
        repo: "r",
        author: null,
        head: null,
        base: null,
        label: null,
      },
      (g) => answer(g.world.http, broken),
    ));

  test("a missing token is refused invalid, naming the secret", () =>
    noToken("pr.find", {
      owner: "o",
      repo: "r",
      author: null,
      head: null,
      base: null,
      label: null,
    }));
});

describe("pr.view", () => {
  test("answers one pull request's facts, read now", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 2));

    const facts = doneOf(await call(g, "pr.view", { ...ONE, reading: "whole" }))
      .facts as {
      readonly number: number;
      readonly head: string;
      readonly defaultBranch: string;
    };

    expect([facts.number, facts.head, facts.defaultBranch]).toEqual([
      1,
      head(1, 2),
      "main",
    ]);
    expect(variablesSent(g)).toEqual([{ owner: "o", name: "r", number: 1 }]);
  });

  test("answers the whole description as it stands now, line breaks kept, and an empty one as empty, posting and changing nothing", async () => {
    const bodyOf = async (body: Json): Promise<Json> => {
      const g = planted("t0ken");
      answer(g.world.http, detailOf({ ...pull(1, 2), body }, { login: TEND }));
      const facts = doneOf(
        await call(g, "pr.view", { ...ONE, reading: "whole" }),
      ).facts as { readonly body: Json };
      expect(g.world.http.sent().map((request) => request.method)).toEqual([
        "POST",
      ]);
      expect(
        g.world.http
          .sent()
          .some((request) =>
            new TextDecoder().decode(request.body).includes("mutation"),
          ),
      ).toBe(false);
      return facts.body;
    };
    const written =
      "## Why\r\nThe kettle went quiet.\n\n- [ ] whistle at 100 °C\n";
    expect([
      await bodyOf(written),
      await bodyOf(""),
      await bodyOf(null),
    ]).toEqual([written, "", ""]);
    expect(pr.tools.view.says).toContain("body");
  });

  test("a posting check reads reviews and checks without loading the discussion or computing landing waits", async () => {
    const g = planted("t0ken");
    const { comments, reviewThreads, ...withoutDiscussion } = pull(1, 2);
    answer(g.world.http, detailOf(withoutDiscussion, { login: TEND }));
    const done = doneOf(
      await call(g, "pr.view", { ...ONE, reading: "review" }),
    );
    const query = new TextDecoder().decode(g.world.http.sent()[0]!.body!);
    expect(query).not.toContain("reviewThreads");
    expect(query).not.toContain("comments(last:");
    expect(query).not.toContain("createdAt");
    expect(query).toContain("reviews(last: 100)");
    expect(query).toContain("statusCheckRollup");
    expect(done.facts).toMatchObject({
      head: head(1, 2),
      reviews: expect.any(Array),
      tend: TEND,
    });
    expect(done.waits).toBeUndefined();
  });

  test("a stacked pull whose comparison timed out cannot look ready to land", async () => {
    const g = planted("t0ken");
    g.choose("pr.stackedStayDrafts", false);
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), baseRefName: "next" }, { login: TEND }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/commits/${head(1, 1)}/check-runs?per_page=100&page=1`,
      ok({ total_count: 0, check_runs: [] }),
    );
    g.world.http.respondNever(
      "GET",
      `${REST}/compare/${head(0, 1)}...${head(1, 1)}`,
    );
    const owed = call(g, "pr.owes", ONE);
    await flush();
    g.clock.advance(READ_STALL_MS);
    const answered = await owed;
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub did not answer in time",
    ]);
  });

  test("a read GitHub never answers is refused as unreachable once its bound passes, well inside the tool's deadline, and never answered as read", async () => {
    const g = planted("t0ken");
    g.world.http.respondNever("POST", "https://api.github.com/graphql");
    const viewing = call(g, "pr.view", { ...ONE, reading: "whole" });
    await flush();
    g.clock.advance(READ_STALL_MS);
    const answered = await viewing;
    expect([kindOf(answered), why(answered), READ_STALL_MS < 60_000]).toEqual([
      "unreachable",
      "GitHub did not answer in time",
      true,
    ]);
  });

  test("a GitHub fault is refused unreachable", () =>
    faulted("pr.view", { ...ONE, reading: "whole" }, (g) =>
      answer(g.world.http, broken),
    ));

  test("a rest is refused as one, with when it ends and which allowance ran out, and holds every toolkit's reads until then", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const until = "2026-01-05T09:51:43.000Z";
    const rested = `GitHub's GraphQL allowance ran out, resting until ${until}`;
    answer(
      g.world.http,
      status(
        200,
        [
          ["X-RateLimit-Remaining", "0"],
          ["X-RateLimit-Reset", String(Date.parse(until) / 1_000)],
          ["X-RateLimit-Resource", "graphql"],
        ],
        JSON.stringify({ errors: [{ type: "RATE_LIMITED" }] }),
      ),
    );

    const viewed = await tend.call("pr.view", { ...ONE, reading: "whole" });
    const listed = await tend.call("github.pulls", { owner: "o", repo: "r" });

    const resting: Answer = {
      kind: "refused",
      refusal: { kind: { kind: "resting", until }, why: rested },
    };
    expect([viewed, listed]).toEqual([resting, resting]);
    expect(g.world.http.sent().length).toBe(1);
  });

  test("a missing token is refused invalid", () =>
    noToken("pr.view", { ...ONE, reading: "whole" }));

  test("a pull request that does not exist is refused gone", () =>
    gone("pr.view", { ...ONE, reading: "whole" }, (g) =>
      answer(g.world.http, missingPull),
    ));

  test("a repository GitHub cannot find is refused gone as the repository, not as a missing pull request", async () => {
    const g = planted("t0ken");
    answer(g.world.http, missingRepository);
    const answered = await call(g, "pr.view", { ...ONE, reading: "whole" });
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "GitHub has no repository o/r that the sign-in of the machine this runs on can see",
    ]);
  });
});

const FILES = `${REST}/pulls/1/files?per_page=100&page=1`;

const changed = (path: string, patch: string | null): Json => ({
  filename: path,
  status: "modified",
  additions: 1,
  deletions: 0,
  patch,
});

describe("pr.diff", () => {
  test("no scope, null, or a selection without paths cannot request every file", async () => {
    const g = planted("t0ken");
    const page = { ...ONE, page: 1 };
    expect(kindOf(await call(g, "pr.diff", page))).toBe("invalid");
    expect(kindOf(await call(g, "pr.diff", { ...page, scope: null }))).toBe(
      "invalid",
    );
    expect(
      kindOf(await call(g, "pr.diff", { ...page, scope: { kind: "some" } })),
    ).toBe("invalid");
    expect(g.world.http.sent()).toHaveLength(0);
  });

  test("long generated lines and many short lines page without dropping Unicode or exceeding the byte budget", () => {
    const patch =
      "+" + "🌱".repeat(PAGE_BYTES) + "\n" + "+x\n".repeat(PAGE_BYTES);
    const pieces = piecesOf(patch, PAGE_BYTES);
    expect(pieces.join("")).toBe(patch);
    expect(
      pieces.every(
        (piece) => new TextEncoder().encode(piece).length <= PAGE_BYTES,
      ),
    ).toBe(true);
    expect(piecesOf("🌱x", 2)).toEqual(["🌱", "x"]);
    expect(piecesOf("a\nbbb\n", 5)).toEqual(["a\n", "bbb\n"]);
  });

  test("answers each file's patch on one page when it fits", async () => {
    const g = planted("t0ken");
    g.world.http.respond(
      "GET",
      FILES,
      ok([
        changed("src/kettle.ts", "@@ -1 +1 @@\n-cold\n+hot\n"),
        changed("logo.png", null),
      ]),
    );

    const done = doneOf(
      await call(g, "pr.diff", { ...ONE, page: 1, scope: { kind: "all" } }),
    );

    expect([
      done.page,
      done.pages,
      done.next,
      done.cut,
      done.remaining,
    ]).toEqual([1, 1, null, null, []]);
    expect(
      (
        done.files as readonly {
          readonly path: string;
          readonly patch: string;
        }[]
      ).map((one) => [one.path, one.patch.slice(0, 18)]),
    ).toEqual([
      ["src/kettle.ts", "@@ -1 +1 @@\n-cold\n"],
      ["logo.png", "GitHub sends no pa"],
    ]);
  });

  test("selecting paths returns their complete patches in one read and stops once all have been found", async () => {
    const g = planted("t0ken");
    const big = "+x".repeat(PAGE_BYTES);
    const files = Array.from({ length: 99 }, (_, i) =>
      changed(`${i}.ts`, "+a"),
    );
    g.world.http.respond("GET", FILES, ok([...files, changed("big.ts", big)]));
    const done = doneOf(
      await call(g, "pr.diff", {
        ...ONE,
        page: 1,
        scope: { kind: "some", paths: ["big.ts", "big.ts"] },
      }),
    );
    expect([done.pages, done.next, done.remaining, done.files]).toEqual([
      1,
      null,
      [],
      [
        {
          path: "big.ts",
          patch: big,
          status: "modified",
          additions: 1,
          deletions: 0,
          part: null,
        },
      ],
    ] as never);
  });

  test("a diff over the page size is cut into pages: the answer says what remains and the input that reads it", async () => {
    const g = planted("t0ken");
    const big = `${"+x".repeat(PAGE_BYTES / 8)}\n`.repeat(6);
    g.world.http.respond(
      "GET",
      FILES,
      ok([changed("big.ts", big), changed("small.ts", "+y\n")]),
    );
    g.world.http.respond(
      "GET",
      FILES,
      ok([changed("big.ts", big), changed("small.ts", "+y\n")]),
    );

    const first = doneOf(
      await call(g, "pr.diff", { ...ONE, page: 1, scope: { kind: "all" } }),
    );
    const second = doneOf(await call(g, "pr.diff", first.next ?? null));

    expect([first.page, first.pages, first.remaining, first.next]).toEqual([
      1,
      2,
      ["big.ts", "small.ts"],
      { owner: "o", repo: "r", number: 1, page: 2, scope: { kind: "all" } },
    ]);
    expect(first.cut).toBe(
      "2 files are on later pages: call pr.diff with next as the input",
    );
    expect(
      (first.files as readonly { readonly part: string | null }[]).map(
        (one) => one.part,
      ),
    ).toEqual(["1 of 2"]);
    expect(
      (
        second.files as readonly {
          readonly path: string;
          readonly part: string | null;
        }[]
      ).map((one) => [one.path, one.part]),
    ).toEqual([
      ["big.ts", "2 of 2"],
      ["small.ts", null],
    ]);
    expect([second.next, second.cut]).toEqual([null, null]);
  });

  test("a page past the last is refused naming the last", async () => {
    const g = planted("t0ken");
    g.world.http.respond("GET", FILES, ok([changed("a.ts", "+a\n")]));
    expect(
      why(
        await call(g, "pr.diff", { ...ONE, page: 3, scope: { kind: "all" } }),
      ),
    ).toBe("page 3 is past the last page, 1");
  });

  test("a stalled file read stops before the enclosing review expires", async () => {
    const g = planted("t0ken");
    g.world.http.respondNever("GET", FILES);
    const reading = call(g, "pr.diff", {
      ...ONE,
      page: 1,
      scope: { kind: "some", paths: ["a.ts"] },
    });
    await flush();
    g.clock.advance(READ_STALL_MS);
    expect(why(await reading)).toBe("GitHub did not answer in time");
  });

  test("a GitHub fault is refused unreachable", () =>
    faulted("pr.diff", { ...ONE, page: 1, scope: { kind: "all" } }, (g) =>
      g.world.http.respond("GET", FILES, broken),
    ));

  test("a missing token is refused invalid", () =>
    noToken("pr.diff", { ...ONE, page: 1, scope: { kind: "all" } }));

  test("a pull request that does not exist is refused gone", () =>
    gone("pr.diff", { ...ONE, page: 1, scope: { kind: "all" } }, (g) =>
      g.world.http.respond(
        "GET",
        FILES,
        status(404, [], '{"message": "Not Found"}'),
      ),
    ));
});

const RUNS = `${REST}/commits/${head(1, 1)}/check-runs?per_page=100`;

const checkRun = (id: number, name: string, conclusion: string): Json => ({
  id,
  name,
  status: "completed",
  conclusion,
  html_url: `https://github.com/o/r/runs/${id}`,
});

const logLines = (count: number, errorAt: number): string =>
  Array.from({ length: count }, (_, at) =>
    at + 1 === errorAt ? `##[error]step ${at + 1} failed` : `step ${at + 1}`,
  ).join("\n");

test("a superseded review job is absent from the head, its CI debt and its logs", async () => {
  const g = planted("t0ken");
  const job = (runNumber: number, event: string, conclusion: string) => ({
    __typename: "CheckRun",
    name: "verify",
    status: "COMPLETED",
    conclusion,
    checkSuite: {
      databaseId: runNumber,
      app: { slug: "github-actions" },
      workflowRun: { runNumber, event, workflow: { id: "W" } },
    },
  });
  const nodes = [
    job(8, "pull_request", "SUCCESS"),
    job(7, "pull_request_review", "CANCELLED"),
  ];
  const statusCheckRollup = {
    state: "FAILURE",
    contexts: { totalCount: 2, pageInfo: { hasNextPage: false }, nodes },
  };
  const pullAtHead = {
    ...pull(1, 1),
    commits: { nodes: [{ commit: { oid: head(1, 1), statusCheckRollup } }] },
  };
  for (const name of ["pr.view", "pr.owes", "pr.logs"]) {
    if (name === "pr.logs") {
      for (const [index, job] of nodes.entries()) {
        const contexts = {
          totalCount: 2,
          pageInfo: { hasNextPage: index === 0, endCursor: "next" },
          nodes: [job],
        };
        answer(
          g.world.http,
          detailOf(
            {
              ...pullAtHead,
              commits: {
                nodes: [
                  {
                    commit: {
                      oid: head(1, 1),
                      statusCheckRollup: { ...statusCheckRollup, contexts },
                    },
                  },
                ],
              },
            },
            { login: TEND },
          ),
        );
      }
      g.world.http.respond(
        "GET",
        RUNS,
        ok({
          total_count: 1,
          check_runs: [
            {
              ...(checkRun(11, "verify", "cancelled") as Record<string, Json>),
              check_suite: { id: 7 },
            },
          ],
        }),
      );
    } else {
      answer(g.world.http, detailOf(pullAtHead, { login: TEND }));
    }
    const done = doneOf(
      await call(
        g,
        name,
        name === "pr.view"
          ? { ...ONE, reading: "whole" }
          : name === "pr.logs"
            ? FAILING
            : ONE,
      ),
    );
    if (name === "pr.view")
      expect(done.facts).toMatchObject({ ci: "green", failedChecks: [] });
    if (name === "pr.owes")
      expect(JSON.stringify(done.owed)).not.toContain("ci:");
    if (name === "pr.logs") expect(done.checks).toEqual([]);
  }
});

describe("pr.logs", () => {
  test("answers each failing check's log up to its last error, saying what it left out and where the whole log is", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({
        total_count: 3,
        check_runs: [
          checkRun(11, "unit", "success"),
          checkRun(12, "e2e", "failure"),
          checkRun(13, "lint", "timed_out"),
        ],
      }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/12/logs`,
      status(200, [], `${logLines(300, 250)}\n`),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/13/logs`,
      status(200, [], "\u001b[31mlint slow\u001b[0m\n"),
    );

    const done = doneOf(await call(g, "pr.logs", FAILING));
    const [e2e, lint] = done.checks as readonly {
      readonly check: string;
      readonly log: string;
      readonly fromLine: number;
      readonly toLine: number;
      readonly cut: string | null;
    }[];

    expect([done.head, done.cut]).toEqual([head(1, 1), null]);
    expect([
      e2e?.check,
      e2e?.fromLine,
      e2e?.toLine,
      e2e?.log.split("\n").length,
      e2e?.log.split("\n").at(-1),
    ]).toEqual(["e2e", 51, 250, LOG_LINES, "##[error]step 250 failed"]);
    expect(e2e?.cut).toBe(
      "lines 1 to 50 of 250 are not shown: read it at https://github.com/o/r/runs/12",
    );
    expect([lint?.check, lint?.log, lint?.cut]).toEqual([
      "lint",
      "lint slow",
      null,
    ]);
  });

  test("reads only the head, in one small question, never the pull request's whole history again", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      ok({
        data: {
          rateLimit: {
            cost: 1,
            remaining: 4000,
            resetAt: "2026-01-05T10:00:00Z",
          },
          repository: { pullRequest: { headRefOid: head(1, 3) } },
        },
      }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/commits/${head(1, 3)}/check-runs?per_page=100`,
      ok({ total_count: 0, check_runs: [] }),
    );
    const done = doneOf(await call(g, "pr.logs", FAILING));
    const asked = g.world.http
      .sent()
      .filter((request) => request.method === "POST")
      .map((request) =>
        String(
          (
            JSON.parse(new TextDecoder().decode(request.body)) as {
              readonly query: string;
            }
          ).query,
        ),
      );
    expect([
      done.head,
      asked.length,
      asked.every(
        (query) => !query.includes("reviews") && query.includes("headRefOid"),
      ),
    ]).toEqual([head(1, 3), 1, true]);
  });

  test("the log budget applies to the current read as well as starting another one", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({
        total_count: 2,
        check_runs: [
          checkRun(21, "e2e", "failure"),
          checkRun(22, "unit", "failure"),
        ],
      }),
    );
    for (const job of [21, 22])
      g.world.http.respondNever("GET", `${REST}/actions/jobs/${job}/logs`);
    let finished = false;
    const reading = call(g, "pr.logs", FAILING).then((answer) => {
      finished = true;
      return answer;
    });
    await flush();
    g.clock.advance(READ_STALL_MS);
    await flush();
    g.clock.advance(LOGS_WITHIN_MS - READ_STALL_MS);
    await flush();
    expect(finished).toBe(true);
    expect(doneOf(await reading).checks).toHaveLength(2);
  });

  test("logs past the time pr.logs has are named as not read, with where to read them, and the read still answers", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({
        total_count: 3,
        check_runs: [
          checkRun(21, "e2e", "failure"),
          checkRun(22, "unit", "failure"),
          checkRun(23, "lint", "failure"),
        ],
      }),
    );
    g.world.http.respondNever("GET", `${REST}/actions/jobs/21/logs`);
    g.world.http.respondNever("GET", `${REST}/actions/jobs/22/logs`);
    const reading = call(g, "pr.logs", FAILING);
    await flush();
    g.clock.advance(READ_STALL_MS);
    await flush();
    g.clock.advance(READ_STALL_MS);
    const done = doneOf(await reading);
    const cuts = (
      done.checks as readonly { readonly check: string; readonly cut: string }[]
    ).map((one) => [one.check, one.cut]);
    expect([LOGS_WITHIN_MS < 2 * READ_STALL_MS, cuts]).toEqual([
      true,
      [
        [
          "e2e",
          "GitHub did not answer in time: read it at https://github.com/o/r/runs/21",
        ],
        [
          "unit",
          "GitHub did not answer in time: read it at https://github.com/o/r/runs/22",
        ],
        [
          "lint",
          "its log was not read: the logs before it took the time pr.logs has: read it at https://github.com/o/r/runs/23",
        ],
      ],
    ]);
  });

  test("a failing check GitHub keeps no log for says so and where to read it", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({ total_count: 1, check_runs: [checkRun(14, "deploy", "failure")] }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/14/logs`,
      status(404, [], '{"message": "Not Found"}'),
    );

    const [deploy] = doneOf(await call(g, "pr.logs", FAILING))
      .checks as readonly {
      readonly log: string | null;
      readonly cut: string;
    }[];

    expect([deploy?.log, deploy?.cut]).toEqual([
      null,
      "GitHub keeps no log for deploy: it is not a GitHub Actions job, or its log expired: read it at https://github.com/o/r/runs/14",
    ]);
  });

  test("a head with no failing check answers no logs", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({ total_count: 1, check_runs: [checkRun(11, "unit", "success")] }),
    );
    expect(doneOf(await call(g, "pr.logs", FAILING)).checks).toEqual([]);
  });

  test("a GitHub fault is refused unreachable", () =>
    faulted("pr.logs", FAILING, (g) => {
      answer(g.world.http, detail(1, 1));
      g.world.http.respond("GET", RUNS, broken);
    }));

  test("a missing token is refused invalid", () => noToken("pr.logs", FAILING));

  test("a pull request that does not exist is refused gone", () =>
    gone("pr.logs", FAILING, (g) => answer(g.world.http, missingPull)));

  test("a failing check whose log GitHub answers empty says so", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({ total_count: 1, check_runs: [checkRun(15, "e2e", "failure")] }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/15/logs`,
      status(200, [], "\u001b[0m\n"),
    );

    const [e2e] = doneOf(await call(g, "pr.logs", FAILING)).checks as readonly {
      readonly log: string | null;
      readonly cut: string;
    }[];

    expect([e2e?.log, e2e?.cut]).toEqual([
      null,
      "GitHub answered the log of e2e empty: read it at https://github.com/o/r/runs/15",
    ]);
  });

  const ranAt = (name: string, conclusion: string, at: string): Json => ({
    __typename: "CheckRun",
    name,
    status: "COMPLETED",
    conclusion,
    startedAt: at,
    completedAt: at,
    checkSuite: null,
  });

  const rollupOf = (checks: readonly Json[]): Json => ({
    state: "FAILURE",
    contexts: {
      totalCount: checks.length,
      pageInfo: { hasNextPage: false, endCursor: null },
      nodes: checks,
    },
  });

  const lately = (
    commits: readonly (readonly [string, readonly Json[]])[],
    pulls: readonly (readonly [number, readonly Json[]])[],
  ): Answered =>
    ok({
      data: {
        rateLimit: {
          cost: 1,
          remaining: 4000,
          resetAt: "2026-01-05T10:00:00Z",
        },
        repository: {
          defaultBranchRef: {
            name: "main",
            target: {
              history: {
                nodes: commits.map(([oid, checks]) => ({
                  oid,
                  committedDate: "2026-01-01T00:00:00Z",
                  statusCheckRollup: rollupOf(checks),
                })),
              },
            },
          },
          pullRequests: {
            nodes: pulls.map(([number, checks]) => ({
              number,
              headRefName: `robin/pr-${number}`,
              commits: {
                nodes: [
                  {
                    commit: {
                      oid: head(number, 1),
                      committedDate: "2026-01-01T00:00:00Z",
                      statusCheckRollup: rollupOf(checks),
                    },
                  },
                ],
              },
            })),
          },
        },
      },
    });

  const failingAtHead = (g: Garden): void => {
    answer(g.world.http, detail(1, 1));
    g.world.http.respond(
      "GET",
      RUNS,
      ok({
        total_count: 2,
        check_runs: [
          checkRun(31, "e2e", "failure"),
          checkRun(32, "lint", "failure"),
        ],
      }),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/31/logs`,
      status(200, [], "##[error]e2e broke\n"),
    );
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/32/logs`,
      status(200, [], "##[error]lint broke\n"),
    );
  };

  const elsewhereOf = (done: { readonly [field: string]: Json }): Json =>
    (
      done.checks as readonly {
        readonly check: string;
        readonly failedElsewhere: Json;
      }[]
    ).map((one) => [one.check, one.failedElsewhere]);

  test("each failing check says where the same check failed lately: on the default branch's recent commits and at other open pull requests' heads, with when", async () => {
    const g = planted("t0ken");
    failingAtHead(g);
    answer(
      g.world.http,
      lately(
        [
          [head(0, 3), [ranAt("e2e", "FAILURE", "2026-01-03T10:00:00Z")]],
          [head(0, 2), [ranAt("e2e", "SUCCESS", "2026-01-02T10:00:00Z")]],
        ],
        [
          [1, [ranAt("e2e", "FAILURE", "2026-01-04T08:00:00Z")]],
          [2, [ranAt("e2e", "FAILURE", "2026-01-04T09:00:00Z")]],
          [3, [ranAt("lint", "SUCCESS", "2026-01-04T07:00:00Z")]],
        ],
      ),
    );

    const done = doneOf(await call(g, "pr.logs", FAILING));

    const looked =
      "the last 2 commits of main and the heads of the 2 other open pull requests updated last";
    expect(elsewhereOf(done)).toEqual([
      [
        "e2e",
        {
          kind: "failed",
          looked,
          on: [
            {
              branch: "main",
              pull: null,
              commit: head(0, 3),
              at: "2026-01-03T10:00:00Z",
            },
            {
              branch: "robin/pr-2",
              pull: 2,
              commit: head(2, 1),
              at: "2026-01-04T09:00:00Z",
            },
          ],
        },
      ],
      ["lint", { kind: "none", looked }],
    ]);
    const [, asked] = g.world.http
      .sent()
      .filter((request) => request.method === "POST")
      .map(
        (request) =>
          (
            JSON.parse(new TextDecoder().decode(request.body)) as {
              readonly variables: Json;
            }
          ).variables,
      );
    expect(asked).toEqual({
      owner: "o",
      name: "r",
      commits: ELSEWHERE_COMMITS,
      pulls: ELSEWHERE_PULLS,
    });
    expect(
      g.world.http.sent().flatMap((one) => {
        if (one.url !== GRAPHQL) return [];
        const { query } = JSON.parse(new TextDecoder().decode(one.body)) as {
          readonly query: string;
        };
        return undeclaredIn(query);
      }),
    ).toEqual([]);
  });

  test("a GitHub fault while looking where else a check failed says it could not look, and the logs still answer", async () => {
    const g = planted("t0ken");
    failingAtHead(g);
    answer(g.world.http, broken);

    const done = doneOf(await call(g, "pr.logs", FAILING));

    const unread = { kind: "unread", why: "GitHub answered HTTP 502" };
    expect([
      (done.checks as readonly { readonly log: string }[]).map(
        (one) => one.log,
      ),
      elsewhereOf(done),
    ]).toEqual([
      ["##[error]e2e broke", "##[error]lint broke"],
      [
        ["e2e", unread],
        ["lint", unread],
      ],
    ]);
  });
});

describe("pr.logs of one job", () => {
  const jobOf = (job: Json, lines: Json): Json => ({
    owner: "o",
    repo: "r",
    of: { kind: "job", job, lines },
  });

  const logged = (body: string): Garden => {
    const g = planted("t0ken");
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/77/logs`,
      status(200, [], body),
    );
    return g;
  };

  const coloured = (count: number): string =>
    `${Array.from({ length: count }, (_, at) => `\u001b[32mstep ${at + 1}\u001b[0m`).join("\n")}\n`;

  test("answers a range of lines by the job's id, without colour codes, and how many lines the log has", async () => {
    const g = logged(coloured(30));
    const done = doneOf(
      await call(g, "pr.logs", jobOf(77, { kind: "range", from: 10, to: 12 })),
    );
    expect(done).toEqual({
      job: 77,
      ofLines: 30,
      fromLine: 10,
      toLine: 12,
      log: "step 10\nstep 11\nstep 12",
      cut: null,
    });
  });

  test("reads the job a link names, on any commit, and a range past the end stops at the last line", async () => {
    const g = logged(coloured(30));
    const done = doneOf(
      await call(
        g,
        "pr.logs",
        jobOf("https://github.com/o/r/actions/runs/5/job/77?pr=3", {
          kind: "range",
          from: 29,
          to: 90,
        }),
      ),
    );
    expect([done.fromLine, done.toLine, done.log, done.cut]).toEqual([
      29,
      30,
      "step 29\nstep 30",
      null,
    ]);
  });

  test("a range longer than one answer holds says where to read on", async () => {
    const g = logged(coloured(JOB_LINES + 100));
    const done = doneOf(
      await call(
        g,
        "pr.logs",
        jobOf(77, { kind: "range", from: 1, to: JOB_LINES + 100 }),
      ),
    );
    expect([done.fromLine, done.toLine, done.cut]).toEqual([
      1,
      JOB_LINES,
      `lines ${JOB_LINES + 1} to ${JOB_LINES + 100} are not shown: read them with a range from line ${JOB_LINES + 1}`,
    ]);
  });

  test("answers the lines holding any of the words, ignoring case, with lines around each, in parts", async () => {
    const lines = Array.from({ length: 25 }, (_, at) => `step ${at + 1}`);
    lines[4] = "\u001b[31mFAIL kettle\u001b[0m";
    lines[6] = "fail lid";
    lines[19] = "Timeout in spout";
    const g = logged(`${lines.join("\n")}\n`);
    const done = doneOf(
      await call(
        g,
        "pr.logs",
        jobOf(77, { kind: "matching", words: ["fail", "timeout"], around: 1 }),
      ),
    );
    expect(done).toEqual({
      job: 77,
      ofLines: 25,
      matched: 3,
      parts: [
        {
          fromLine: 4,
          toLine: 8,
          log: "step 4\nFAIL kettle\nstep 6\nfail lid\nstep 8",
        },
        {
          fromLine: 19,
          toLine: 21,
          log: "step 19\nTimeout in spout\nstep 21",
        },
      ],
      cut: null,
    });
  });

  test("words no line holds answer no parts, with how many lines were read", async () => {
    const g = logged(coloured(12));
    const done = doneOf(
      await call(
        g,
        "pr.logs",
        jobOf(77, { kind: "matching", words: ["panic"], around: 2 }),
      ),
    );
    expect([done.ofLines, done.matched, done.parts, done.cut]).toEqual([
      12,
      0,
      [],
      null,
    ]);
  });

  test("an empty log is refused as empty, never answered as no match", async () => {
    const g = logged("\u001b[0m\n");
    const answered = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "matching", words: ["error"], around: 2 }),
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "GitHub answered the log of job 77 empty",
    ]);
  });

  test("a log GitHub keeps no more is refused gone", async () => {
    const g = planted("t0ken");
    g.world.http.respond(
      "GET",
      `${REST}/actions/jobs/77/logs`,
      status(404, [], '{"message": "Not Found"}'),
    );
    const answered = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "range", from: 1, to: 10 }),
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "GitHub keeps no log for job 77: it is not a GitHub Actions job, or its log expired",
    ]);
  });

  test("a log GitHub fails to give is refused unreachable", async () => {
    const g = planted("t0ken");
    g.world.http.respond("GET", `${REST}/actions/jobs/77/logs`, broken);
    const answered = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "range", from: 1, to: 10 }),
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub answered HTTP 502",
    ]);
  });

  test("a range starting past the log's end is refused with its length", async () => {
    const g = logged(coloured(30));
    const answered = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "range", from: 31, to: 40 }),
    );
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "the log of job 77 has 30 lines, so line 31 is past its end",
    ]);
  });

  test("a link to another repository's job, or to no job, is refused before anything is read", async () => {
    const g = planted("t0ken");
    const other = await call(
      g,
      "pr.logs",
      jobOf("https://github.com/x/y/actions/runs/5/job/77", {
        kind: "range",
        from: 1,
        to: 10,
      }),
    );
    const nothing = await call(
      g,
      "pr.logs",
      jobOf("https://github.com/o/r/pull/3", {
        kind: "range",
        from: 1,
        to: 10,
      }),
    );
    expect([why(other), why(nothing), g.world.http.sent()]).toEqual([
      "https://github.com/x/y/actions/runs/5/job/77 is a job of x/y, not o/r",
      "job is a job's id or its link, as https://github.com/o/r/actions/runs/<run>/job/<job>; https://github.com/o/r/pull/3 is neither",
      [],
    ]);
  });

  test("a range or words that ask for nothing are refused invalid", async () => {
    const g = planted("t0ken");
    const backwards = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "range", from: 9, to: 3 }),
    );
    const blank = await call(
      g,
      "pr.logs",
      jobOf(77, { kind: "matching", words: [""], around: 1 }),
    );
    expect([why(backwards), why(blank)]).toEqual([
      "a range runs from line 1 or later to a line no earlier than from",
      "words holds at least one word, none of them empty",
    ]);
  });
});

const gates = list(
  struct<{
    readonly gate: string;
    readonly passes: boolean;
    readonly why: string;
  }>({ gate: text, passes: flag, why: text }),
);

const unapproved = (version: number): Answered =>
  detailOf(
    {
      ...pull(1, version),
      reviews: {
        pageInfo: { hasPreviousPage: false, startCursor: null },
        nodes: [],
      },
    },
    { login: TEND },
  );

describe("pr.gates", () => {
  test("judges the head GitHub shows at the call, read fresh, never the listing's cache", async () => {
    const g = planted("t0ken");
    listsOpen(g.world.http, [listed(1, 1)]);
    answer(g.world.http, detail(1, 1));
    await call(g, "github.pulls", { owner: "o", repo: "r" });
    answer(g.world.http, unapproved(2));

    const judged = doneOf(await call(g, "pr.gates", ONE));

    expect(judged.head).toBe(head(1, 2));
    expect(judged.lands).toBe(false);
    expect(
      decoded(gates, judged.gates)
        .filter((one) => !one.passes)
        .map((one) => [one.gate, one.why]),
    ).toEqual([["approved", "no one but its author and Tend has approved it"]]);
  });

  test("an approved, green pull request without terms is manual", async () => {
    const g = planted("t0ken");
    answer(g.world.http, detail(1, 1));
    expect(doneOf(await call(g, "pr.gates", ONE))).toMatchObject({
      lands: false,
      manual: true,
    });
  });

  test("reads its rulings from the toolkit's settings: a person who waives the approval lands an unapproved pull request", async () => {
    const g = planted("t0ken");
    g.choose("pr.landNeedsApproval", false);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    answer(g.world.http, unapproved(1));
    expect(doneOf(await call(g, "pr.gates", ONE)).lands).toBe(true);
  });

  test("a GitHub fault is refused unreachable", () =>
    faulted("pr.gates", ONE, (g) => answer(g.world.http, broken)));

  test("a missing token is refused invalid", () => noToken("pr.gates", ONE));

  test("a pull request that does not exist is refused gone", () =>
    gone("pr.gates", ONE, (g) => answer(g.world.http, missingPull)));

  test("a closed or a merged pull request is refused gone, saying which: nothing lands that is no longer open", async () => {
    const judgedAs = async (state: string): Promise<readonly string[]> => {
      const g = planted("t0ken");
      answer(g.world.http, detailOf({ ...pull(1, 1), state }, { login: TEND }));
      const answered = await call(g, "pr.gates", ONE);
      return [kindOf(answered), why(answered)];
    };
    expect([await judgedAs("CLOSED"), await judgedAs("MERGED")]).toEqual([
      ["gone", "#1 is closed, so no gate is judged on it"],
      ["gone", "#1 is merged, so no gate is judged on it"],
    ]);
  });
});

type Debt = {
  readonly owes: string;
  readonly to: string;
  readonly id: string;
  readonly why: string;
};

const debts = list(struct<Debt>({ owes: text, to: text, id: text, why: text }));

const owing = struct<{
  readonly kind: "owed";
  readonly debts: readonly Debt[];
  readonly followUps: readonly Debt[];
}>({ kind: words(["owed"]), debts, followUps: debts });

const owingNothing = struct<{
  readonly kind: "nothing";
  readonly why: string;
  readonly followUps: readonly Debt[];
}>({ kind: words(["nothing"]), why: text, followUps: debts });

describe("pr.owes", () => {
  test("answers what the pull request owes now, each debt naming what, to whom and why", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), mergeable: "CONFLICTING" }, { login: TEND }),
    );

    const owed = decoded(owing, doneOf(await call(g, "pr.owes", ONE)).owed);

    expect(owed.kind).toBe("owed");
    expect(owed.debts).toEqual([
      {
        owes: "rebase",
        to: "main",
        id: `conflict:${head(0, 1)}`,
        why: "it conflicts with main",
      },
    ]);
  });

  test("a clean, approved pull request owes nothing, and its open thread is a follow-up when Tend wrote it and its author's when someone else did", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      detailOf(
        { ...pull(1, 1), author: { __typename: "User", login: TEND } },
        { login: TEND },
      ),
    );
    answer(g.world.http, detail(1, 1));
    const own = decoded(
      owingNothing,
      doneOf(await call(g, "pr.owes", ONE)).owed,
    );
    const theirs = decoded(
      owingNothing,
      doneOf(await call(g, "pr.owes", ONE)).owed,
    );
    expect([
      own.kind,
      own.followUps.map((debt) => debt.id),
      theirs.kind,
      theirs.followUps,
      theirs.why,
    ]).toEqual([
      "nothing",
      ["thread:T1"],
      "nothing",
      [],
      "it is approved and someone else wrote it, so the 1 things people left on it are for its author",
    ]);
  });

  test("with pr.readFirst off, as it is until the person turns it on, it answers number, head, owed, no reading, nothing standing aside, no end while it is open and what it waits on, and a thread no one has read is owed", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      detailOf(
        {
          ...pull(1, 1),
          reviews: {
            pageInfo: { hasPreviousPage: false, startCursor: null },
            nodes: [],
          },
        },
        { login: TEND },
      ),
    );
    const asked = doneOf(await call(g, "pr.owes", ONE));
    expect([
      Object.keys(asked),
      asked.reading,
      asked.standing,
      asked.landing,
      decoded(owing, asked.owed).debts.map((debt) => debt.id),
    ]).toEqual([
      [
        "number",
        "head",
        "owed",
        "reading",
        "standing",
        "landing",
        "opinions",
        "ended",
        "waits",
      ],
      null,
      [],
      null,
      ["thread:T1"],
    ]);
  });

  test("its opinions are each approval from a person with a say that stands, or that Tend's own push dismissed at an older head, by whom and of which head, never Tend's own login or someone with no say, and each approval or change request a person dismissed", async () => {
    const g = planted("t0ken");
    const review = (
      id: string,
      login: string,
      association: string,
      state: string,
      at: string,
    ): Json => ({
      id,
      author: { __typename: "User", login },
      authorAssociation: association,
      state,
      body: "",
      commit: { oid: at },
    });
    const reviews = startOf([
      review("R1", "ana", "MEMBER", "APPROVED", head(1, 1)),
      review("R2", TEND, "MEMBER", "APPROVED", head(1, 1)),
      review("R3", "lee", "NONE", "APPROVED", head(1, 1)),
      review("R4", "kim", "MEMBER", "DISMISSED", head(1, 1)),
      review("R5", "joe", "MEMBER", "DISMISSED", head(1, 1)),
      review("R6", "max", "MEMBER", "DISMISSED", head(1, 0)),
    ]);
    const timelineItems = startOf([
      {
        actor: { __typename: "User", login: "bob" },
        previousReviewState: "CHANGES_REQUESTED",
        review: { id: "R4" },
      },
      {
        actor: { __typename: "User", login: TEND },
        previousReviewState: "APPROVED",
        review: { id: "R5" },
      },
      {
        actor: { __typename: "User", login: TEND },
        previousReviewState: "APPROVED",
        review: { id: "R6" },
      },
    ]);
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), reviews, timelineItems }, { login: TEND }),
    );
    expect(doneOf(await call(g, "pr.owes", ONE)).opinions).toEqual({
      approvals: [
        { by: "@ana", head: head(1, 1) },
        { by: "@max", head: head(1, 0) },
      ],
      dismissals: [
        { review: "R4", of: "@kim", by: "@bob", was: "change request" },
      ],
    });
  });

  test("owing nothing, it says whether every gate to land it passes, or the one change request that stands, from the facts it read", async () => {
    const landingOf = async (shown: Json): Promise<Json> => {
      const g = planted("t0ken");
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      answer(g.world.http, detailOf(shown, { login: TEND }));
      return doneOf(await call(g, "pr.owes", ONE)).landing ?? null;
    };
    expect(
      await landingOf({ ...pull(1, 1), mergeQueueEntry: { position: 2 } }),
    ).toBeNull();
    const kim = {
      id: "R2",
      author: { __typename: "User", login: "kim" },
      authorAssociation: "MEMBER",
      state: "CHANGES_REQUESTED",
      body: "",
      commit: { oid: head(1, 0) },
    };
    const ana = {
      id: "R1",
      author: { __typename: "User", login: "ana" },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: head(1, 1) },
    };
    expect([
      await landingOf(pull(1, 1)),
      await landingOf({
        ...pull(1, 1),
        reviews: {
          pageInfo: { hasPreviousPage: false, startCursor: null },
          nodes: [kim, ana],
        },
      }),
      await landingOf({ ...pull(1, 1), isDraft: true }),
    ]).toEqual([
      { kind: "lands" },
      {
        kind: "decision",
        why: "@kim requested changes: it stands until they approve or a person dismisses it",
      },
      null,
    ]);
  });

  test("with pr.readFirst on, the thread owes nothing and comes back unread, with who wrote it and why", async () => {
    const g = planted("t0ken");
    g.choose("pr.readFirst", true);
    answer(
      g.world.http,
      detailOf(
        {
          ...pull(1, 1),
          reviews: {
            pageInfo: { hasPreviousPage: false, startCursor: null },
            nodes: [],
          },
        },
        { login: TEND },
      ),
    );
    const asked = doneOf(await call(g, "pr.owes", ONE));
    expect([decoded(owingNothing, asked.owed).why, asked.reading]).toEqual([
      "its 1 comments and threads wait to be read before they are owed",
      {
        unread: [
          { id: "thread:T1", to: "@ana", why: "@ana's thread is unresolved" },
        ],
        readAsNothing: [],
      },
    ] as never);
  });

  test("a GitHub fault is refused unreachable", () =>
    faulted("pr.owes", ONE, (g) => answer(g.world.http, broken)));

  test("a missing token is refused invalid", () => noToken("pr.owes", ONE));

  test("a pull request that does not exist is refused gone", () =>
    gone("pr.owes", ONE, (g) => answer(g.world.http, missingPull)));
});

describe("the calls", () => {
  test("find, view, diff, logs, owes and gates only read", () => {
    const actions = pr.tools as {
      readonly [name: string]: { readonly onlyReads: boolean };
    };
    expect(
      ["find", "view", "diff", "logs", "owes", "gates"].map(
        (name) => actions[name]?.onlyReads,
      ),
    ).toEqual([true, true, true, true, true, true]);
  });
});

describe("pr.read", () => {
  const holding = async (number: number) => {
    const g = planted("t0ken");
    g.choose("pr.readFirst", true);
    const tend = g.wear("lander");
    await tend.call("pr.take", { ...ONE, number });
    return { g, tend };
  };

  const reading = {
    ...ONE,
    head: head(1, 1),
    unread: ["thread:T1"],
    readAsNothing: [],
  };

  test("an invalid pr.readFirst ruling is said in words, not read as off", async () => {
    const { g, tend } = await holding(1);
    const typed = {
      ...pr,
      settings: pr.settings.map((one) =>
        one.id === "pr.readFirst"
          ? {
              ...one,
              default: "",
              control: { kind: "text" as const, trims: true },
            }
          : one,
      ),
    };
    g.swap({ kind: "toolkit", toolkit: typed as typeof pr });
    g.choose("pr.readFirst", "yes");
    g.swap({ kind: "toolkit", toolkit: pr });
    const answered = await tend.call("pr.read", reading);
    expect([kindOf(answered), why(answered).includes("pr.readFirst")]).toEqual([
      "invalid",
      true,
    ]);
  });

  test("a Tendy hands to be read only the findings of a pull request it tends, and reads nothing from GitHub to do it", async () => {
    const { g, tend } = await holding(2);
    const answered = await tend.call("pr.read", reading);
    expect([
      kindOf(answered),
      why(answered),
      g.world.http.sent().length,
    ]).toEqual([
      "denied",
      "pr.read reads only the findings of a pull request you tend, and you do not tend o/r#1",
      0,
    ]);
  });

  test("a finding not named as pr.owes names it is refused, saying at most 60 characters of it", async () => {
    const { tend } = await holding(1);
    const answered = await tend.call("pr.read", {
      ...reading,
      unread: [`ci:${"x".repeat(5000)}`],
    });
    expect([kindOf(answered), why(answered).length < 200]).toEqual([
      "invalid",
      true,
    ]);
  });
});

describe("the words of the reads an agent compares against", () => {
  const saysOf = (tools: object, name: string): string =>
    (tools as Readonly<Record<string, { readonly says: string }>>)[name]
      ?.says ?? "";

  test("pr.view and github.pulls name CI's values, null with no checks, and pr.view names the states", () => {
    const ci =
      "facts.ci is green, red or running, or null when GitHub shows no checks";
    expect([
      saysOf(pr.tools, "view").includes(ci),
      saysOf(pr.tools, "view").includes(
        "facts.state is open, closed or merged",
      ),
      saysOf(github.tools, "pulls").includes(ci),
    ]).toEqual([true, true, true]);
  });

  test("github.pulls names its two kinds of item", () => {
    expect(saysOf(github.tools, "pulls")).toContain(
      "item is read, with facts, or failed, with why",
    );
  });

  test("pr.owes names the kinds of what is owed and of each debt", () => {
    expect([
      saysOf(pr.tools, "owes").includes("owed.kind is nothing or owed"),
      saysOf(pr.tools, "owes").includes(
        "each debt's owes is fix, answer or rebase",
      ),
    ]).toEqual([true, true]);
  });

  test("pr.gates says lands and passes are true or false", () => {
    expect(saysOf(pr.tools, "gates")).toContain(
      "lands and each gate's passes are true or false",
    );
  });
});
