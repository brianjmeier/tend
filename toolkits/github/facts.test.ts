import { describe, expect, test } from "bun:test";
import { decodeWith, type Json } from "tend";

import { client } from "./client";
import {
  answer,
  compareUrl,
  compared,
  detail,
  detailOf,
  handFacts,
  head,
  itemsOf,
  listPage,
  ok,
  older,
  pageBefore,
  person,
  planted,
  pull,
  pulls,
  QUERY,
  startOf,
  status,
  TEND,
  threadOf,
  type Answered,
  type Pull,
  undeclaredIn,
} from "./fixtures";
import {
  DETAIL_QUERY,
  dismissalOf,
  dismissedByPerson,
  REVIEW_QUERY,
  THREAD_WORDS_AT_MOST,
  type PrFacts,
  viewFacts,
} from "./facts";
import * as allFacts from "./facts";
import { pull as readPull } from "./pulls";

const read = async (
  answers: readonly Answered[],
  runs: readonly Json[],
): Promise<{
  readonly facts: PrFacts;
  readonly sent: readonly { readonly url: string; readonly body: Json }[];
}> => {
  const g = planted("t0ken");
  const tend = g.wear("lander");
  const http = g.world.http;
  answer(http, listPage([[1, 1]]));
  answers.forEach((each) => answer(http, each));
  runs.forEach((page, at) =>
    http.respond(
      "GET",
      `https://api.github.com/repos/o/r/commits/${head(1, 1)}/check-runs?per_page=100&page=${at + 1}`,
      ok(page),
    ),
  );
  const [first] = itemsOf(await pulls(tend));
  if (first?.item !== "read")
    throw new Error(`the pull request was not read: ${JSON.stringify(first)}`);
  const decoder = new TextDecoder();
  const sent = http.sent().map((request) => ({
    url: request.url,
    body:
      request.body.length === 0
        ? null
        : (JSON.parse(decoder.decode(request.body)) as Json),
  }));
  return { facts: first.facts, sent };
};

const run = (
  name: string,
  status: string,
  conclusion: string | null,
  started: string,
): Json => ({
  __typename: "CheckRun",
  name,
  status,
  conclusion,
  startedAt: started,
});

const withChecks = (
  state: string,
  more: boolean,
  checks: readonly Json[],
): Pull => ({
  ...pull(1, 1),
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            state,
            contexts: { pageInfo: { hasNextPage: more }, nodes: checks },
          },
        },
      },
    ],
  },
});

const ciOf = async (shown: Pull) =>
  (await read([detailOf(shown, { login: TEND })], [])).facts.ci;

describe("CI", () => {
  const cancelled = run(
    "adr-gate",
    "COMPLETED",
    "CANCELLED",
    "2026-01-01T10:00:00Z",
  );
  const rerun = run("adr-gate", "COMPLETED", "SUCCESS", "2026-01-01T10:00:13Z");

  test("is the latest run of each check by start, so a run cancelled for a later one never reads red", async () => {
    const deploy = {
      __typename: "StatusContext",
      context: "deploy",
      state: "SUCCESS",
    };
    expect(
      await ciOf(withChecks("FAILURE", false, [rerun, cancelled, deploy])),
    ).toBe("green");
  });

  test("a run still going that started after a finished one is the newest", async () => {
    expect(
      await ciOf(
        withChecks("FAILURE", false, [
          cancelled,
          run("adr-gate", "IN_PROGRESS", null, "2026-01-01T10:00:30Z"),
        ]),
      ),
    ).toBe("running");
  });

  test("a run that started and finished after one still marked going is the newest, so a finished check never reads in progress", async () => {
    const stale = run("adr-gate", "IN_PROGRESS", null, "2026-01-01T09:00:00Z");
    const finished = {
      ...(run(
        "adr-gate",
        "COMPLETED",
        "SUCCESS",
        "2026-01-01T09:05:00Z",
      ) as Record<string, Json>),
      completedAt: "2026-01-01T09:10:00Z",
    };
    expect(await ciOf(withChecks("PENDING", false, [stale, finished]))).toBe(
      "green",
    );
  });

  test("a conclusion and completion time settle even a single check whose status is stuck", async () => {
    const stuck = {
      __typename: "CheckRun",
      name: "labels",
      status: "IN_PROGRESS",
      conclusion: "SUCCESS",
      startedAt: "2026-01-01T09:00:00Z",
      completedAt: "2026-01-01T09:01:00Z",
    };
    expect(await ciOf(withChecks("PENDING", false, [stuck]))).toBe("green");
    expect(
      await ciOf(
        withChecks("PENDING", false, [{ ...stuck, conclusion: "FAILURE" }]),
      ),
    ).toBe("red");
    expect(
      await ciOf(
        withChecks("PENDING", false, [{ ...stuck, completedAt: null }]),
      ),
    ).toBe("running");
    expect(
      await ciOf(
        withChecks("PENDING", false, [{ ...stuck, conclusion: null }]),
      ),
    ).toBe("running");
  });

  test("a queued run without a start cannot be hidden by an older green run", async () => {
    const queued = {
      __typename: "CheckRun",
      name: "adr-gate",
      status: "QUEUED",
      startedAt: null,
    };
    expect(await ciOf(withChecks("PENDING", false, [queued, rerun]))).toBe(
      "running",
    );
    expect(await ciOf(withChecks("PENDING", false, [rerun, queued]))).toBe(
      "running",
    );
  });

  test("checks from different apps or suites and a commit status can share a display name", async () => {
    const started = {
      __typename: "CheckRun",
      name: "build",
      startedAt: "2026-01-01T09:00:00Z",
      status: "IN_PROGRESS",
      checkSuite: { app: { slug: "kettle" }, databaseId: 11 },
    };
    const success = {
      ...started,
      status: "COMPLETED",
      conclusion: "SUCCESS",
      startedAt: "2026-01-01T10:00:00Z",
    };
    const other = {
      ...success,
      checkSuite: { app: { slug: "other" }, databaseId: 12 },
    };
    const another = {
      ...success,
      checkSuite: { app: { slug: "kettle" }, databaseId: 13 },
    };
    const commit = {
      __typename: "StatusContext",
      context: "build",
      state: "SUCCESS",
    };
    for (const unrelated of [other, another, commit]) {
      expect(
        await ciOf(withChecks("PENDING", false, [started, unrelated])),
      ).toBe("running");
      expect(
        await ciOf(withChecks("PENDING", false, [unrelated, started])),
      ).toBe("running");
    }
  });

  test("an empty contexts page cannot override a pending or failing rollup", async () => {
    expect(await ciOf(withChecks("PENDING", false, []))).toBe("running");
    expect(await ciOf(withChecks("FAILURE", false, []))).toBe("red");
  });

  test("a failed latest run of any check reads red", async () => {
    expect(
      await ciOf(
        withChecks("PENDING", false, [
          rerun,
          run("test", "COMPLETED", "FAILURE", "2026-01-01T10:00:00Z"),
        ]),
      ),
    ).toBe("red");
  });

  test("names the checks whose latest run failed, sorted, and not one that failed and then passed on a re-run", async () => {
    const checks = [
      run("unit", "COMPLETED", "FAILURE", "2026-01-01T10:00:00Z"),
      cancelled,
      rerun,
      run("lint", "COMPLETED", "TIMED_OUT", "2026-01-01T10:00:00Z"),
      run("docs", "COMPLETED", "SUCCESS", "2026-01-01T10:00:00Z"),
    ];
    const { facts } = await read(
      [detailOf(withChecks("FAILURE", false, checks), { login: TEND })],
      [],
    );
    expect([facts.ci, facts.failedChecks, facts.passedChecks]).toEqual([
      "red",
      ["lint", "unit"],
      ["adr-gate", "docs"],
    ]);
  });

  const ran = (
    name: string,
    conclusion: string,
    isRequired: boolean | null,
  ): Json => ({
    __typename: "CheckRun",
    name,
    status: "COMPLETED",
    conclusion,
    startedAt: "2026-01-01T10:00:00Z",
    ...(isRequired === null ? {} : { isRequired }),
  });
  const STATUS = {
    __typename: "StatusContext",
    context: "preview",
    state: "FAILURE",
    creator: { login: "deploys[bot]" },
    isRequired: false,
  };

  test.each([
    [
      "the red ones GitHub does not require, once all have ended",
      [ran("unit", "SUCCESS", true), ran("lint", "FAILURE", false), STATUS],
      ["lint", "preview"],
    ],
    [
      "none while a required one is red",
      [ran("unit", "FAILURE", true), ran("lint", "FAILURE", false)],
      [],
    ],
    [
      "the red one also while another still runs",
      [
        ran("unit", "SUCCESS", true),
        ran("lint", "FAILURE", false),
        { ...STATUS, state: "PENDING" },
      ],
      ["lint"],
    ],
    [
      "none where GitHub requires no check at all",
      [ran("unit", "SUCCESS", false), ran("lint", "FAILURE", false)],
      [],
    ],
    [
      "none where GitHub does not say of a red one",
      [ran("unit", "SUCCESS", true), ran("lint", "FAILURE", null)],
      [],
    ],
    [
      "none where one of the same name is required",
      [
        ran("unit", "SUCCESS", true),
        ran("lint", "FAILURE", false),
        { ...STATUS, context: "lint", isRequired: true },
      ],
      [],
    ],
  ] as const)("optionalRed names %s", async (_name, checks, named) => {
    const { facts } = await read(
      [detailOf(withChecks("FAILURE", false, [...checks]), { login: TEND })],
      [],
    );
    expect([facts.ci, facts.optionalRed]).toEqual(["red", [...named]]);
  });

  test("names no failing check when every check passes", async () => {
    const { facts } = await read(
      [
        detailOf(withChecks("SUCCESS", false, [cancelled, rerun]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks]).toEqual(["green", []]);
  });

  test("carry the latest run of each check with who posted it, the app of a check run or the login of a commit status, and whether it is green, red or running", async () => {
    const posted = {
      __typename: "CheckRun",
      name: "unit",
      status: "IN_PROGRESS",
      conclusion: null,
      startedAt: "2026-01-01T10:00:00Z",
      checkSuite: { app: { slug: "ci-runner" } },
    };
    const status = {
      __typename: "StatusContext",
      context: "Review bot",
      state: "FAILURE",
      creator: { login: "review-bot[bot]" },
    };
    const { facts } = await read(
      [
        detailOf(withChecks("PENDING", false, [posted, status, rerun]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect(facts.checks).toEqual([
      { name: "unit", by: "ci-runner", ci: "running" },
      { name: "Review bot", by: "review-bot[bot]", ci: "red" },
      { name: "adr-gate", by: null, ci: "green" },
    ]);
    expect(DETAIL_QUERY).toContain(
      "... on StatusContext { context state creator { login }",
    );
  });

  test("carry no list of checks where GitHub cut the page or named no check, so no one reads a part as the whole", async () => {
    const cut = await read(
      [detailOf(withChecks("FAILURE", true, [rerun]), { login: TEND })],
      [],
    );
    const rollupOnly = await read([detail(1, 1)], []);
    expect([cut.facts.checks, rollupOnly.facts.checks]).toEqual([null, null]);
  });

  test("a check page cut short names the failures it saw, and no check passed", async () => {
    const checks = [
      run("unit", "COMPLETED", "FAILURE", "2026-01-01T10:00:00Z"),
      run("docs", "COMPLETED", "SUCCESS", "2026-01-01T10:00:00Z"),
      run("lint", "COMPLETED", "FAILURE", "2026-01-01T10:00:00Z"),
    ];
    const { facts } = await read(
      [detailOf(withChecks("FAILURE", true, checks), { login: TEND })],
      [],
    );
    expect([facts.ci, facts.failedChecks, facts.passedChecks]).toEqual([
      "red",
      ["lint", "unit"],
      [],
    ]);
  });

  test("the rollup decides only when the check page is cut short", async () => {
    expect(await ciOf(withChecks("FAILURE", true, [rerun]))).toBe("red");
    expect(await ciOf(pull(1, 1))).toBe("green");
  });
});

type Workflow = {
  readonly id: string;
  readonly event: string;
  readonly run: number;
  readonly suite: number;
};

const CI_PUSHED: Workflow = {
  id: "W_ci",
  event: "pull_request",
  run: 41,
  suite: 9041,
};
const CI_AGAIN: Workflow = { ...CI_PUSHED, run: 42, suite: 9042 };
const LINT: Workflow = {
  id: "W_lint",
  event: "pull_request",
  run: 7,
  suite: 8007,
};

const runIn = (
  workflow: Workflow,
  name: string,
  status: string,
  conclusion: string | null,
  started: string,
): Json => ({
  __typename: "CheckRun",
  name,
  status,
  conclusion,
  startedAt: started,
  completedAt: status === "COMPLETED" ? started : null,
  checkSuite: {
    databaseId: workflow.suite,
    app: { slug: "github-actions" },
    workflowRun: {
      runNumber: workflow.run,
      event: workflow.event,
      workflow: { id: workflow.id },
    },
  },
});

describe("CI follows the latest run of each workflow at the head", () => {
  const checkPage = (
    nodes: readonly Json[],
    cursor: string | null,
    version = 1,
    totalCount = 2,
  ) =>
    detailOf(
      {
        ...pull(1, version),
        commits: {
          nodes: [
            {
              commit: {
                oid: head(1, version),
                statusCheckRollup: {
                  state: "FAILURE",
                  contexts: {
                    totalCount,
                    pageInfo: {
                      hasNextPage: cursor !== null,
                      endCursor: cursor,
                    },
                    nodes,
                  },
                },
              },
            },
          ],
        },
      },
      { login: TEND },
    );

  const stale = runIn(
    CI_PUSHED,
    "test",
    "COMPLETED",
    "CANCELLED",
    "2026-01-01T10:00:00Z",
  );
  const current = runIn(
    CI_AGAIN,
    "test (linux)",
    "COMPLETED",
    "SUCCESS",
    "2026-01-01T10:02:00Z",
  );

  test("later context pages complete the checks for the bot and replace superseded cancellations at the same head", async () => {
    const { facts, sent } = await read(
      [checkPage([stale], "next"), checkPage([current], null)],
      [],
    );
    expect([
      facts.ci,
      facts.passedChecks,
      facts.failedChecks,
      facts.checks?.length,
    ]).toEqual(["green", ["test (linux)"], [], 1]);
    expect(sent[2]?.body).toMatchObject({
      variables: { owner: "o", name: "r", number: 1, after: "next" },
    });
    expect(DETAIL_QUERY).toContain("hasNextPage endCursor");
    expect(JSON.stringify(sent[2]?.body)).not.toContain("reviewThreads");
  });

  test("one that was skipped or ended neutral passes, and is not among those that succeeded", async () => {
    const ended = (name: string, conclusion: string) =>
      runIn(CI_AGAIN, name, "COMPLETED", conclusion, "2026-01-01T10:02:00Z");
    const { facts } = await read(
      [
        checkPage(
          [
            ended("unit", "SUCCESS"),
            ended("night", "SKIPPED"),
            ended("lint", "NEUTRAL"),
          ],
          null,
          1,
          3,
        ),
      ],
      [],
    );
    expect([facts.ci, facts.passedChecks, facts.succeededChecks]).toEqual([
      "green",
      ["lint", "night", "unit"],
      ["unit"],
    ]);
    const { succeededChecks: _, ...before } = facts;
    const old = decodeWith(viewFacts, before as unknown as Json);
    expect(old.kind === "decoded" && old.value.succeededChecks).toEqual([]);
  });

  test("a different head, stalled cursor, missing rows or changing count leaves the checks incomplete", async () => {
    for (const last of [
      checkPage([current], null, 2),
      checkPage([current], "next"),
      checkPage([], null),
      checkPage([current], null, 1, 3),
    ]) {
      const { facts, sent } = await read(
        [checkPage([stale], "next"), last],
        [],
      );
      expect([facts.checks, facts.passedChecks, facts.ci, sent.length]).toEqual(
        [null, [], "red", 3],
      );
    }
  });

  test("a new independent failure on the last page still blocks the head", async () => {
    const failing = runIn(
      LINT,
      "lint",
      "COMPLETED",
      "FAILURE",
      "2026-01-01T10:03:00Z",
    );
    const { facts } = await read(
      [
        checkPage([stale], "next", 1, 3),
        checkPage([current, failing], null, 1, 3),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks]).toEqual(["red", ["lint"]]);
  });

  test("jobs in one workflow run can share a display name without clearing each other", async () => {
    const success = runIn(
      CI_AGAIN,
      "build",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:05:00Z",
    );
    const waiting = runIn(
      CI_AGAIN,
      "build",
      "IN_PROGRESS",
      null,
      "2026-01-01T10:04:00Z",
    );
    const failure = runIn(
      CI_AGAIN,
      "build",
      "COMPLETED",
      "FAILURE",
      "2026-01-01T10:04:00Z",
    );
    for (const jobs of [
      [waiting, success],
      [success, waiting],
    ]) {
      const { facts } = await read(
        [detailOf(withChecks("PENDING", false, jobs), { login: TEND })],
        [],
      );
      expect([facts.ci, facts.passedChecks, facts.checks?.length]).toEqual([
        "running",
        [],
        2,
      ]);
    }
    const { facts } = await read(
      [
        detailOf(withChecks("FAILURE", false, [failure, success]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks, facts.passedChecks]).toEqual([
      "red",
      ["build"],
      [],
    ]);
  });

  test("a cancelled run whose job had not expanded its matrix yet is replaced by the next run of the same workflow", async () => {
    const placeholder = runIn(
      CI_PUSHED,
      "test (${{ matrix.os }})",
      "COMPLETED",
      "CANCELLED",
      "2026-01-01T10:00:00Z",
    );
    const linux = runIn(
      CI_AGAIN,
      "test (linux)",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:01:00Z",
    );
    const mac = runIn(
      CI_AGAIN,
      "test (mac)",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:01:00Z",
    );
    const { facts } = await read(
      [
        detailOf(withChecks("FAILURE", false, [placeholder, linux, mac]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks, facts.passedChecks]).toEqual([
      "green",
      [],
      ["test (linux)", "test (mac)"],
    ]);
  });

  test("a newer pull request run replaces the same cancelled review job in either order", async () => {
    const cancelled = runIn(
      { ...CI_PUSHED, event: "pull_request_review" },
      "test",
      "COMPLETED",
      "CANCELLED",
      "2026-01-01T10:00:00Z",
    );
    const passed = runIn(
      CI_AGAIN,
      "test",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:01:00Z",
    );
    const pending = runIn(
      CI_AGAIN,
      "test",
      "IN_PROGRESS",
      null,
      "2026-01-01T10:01:00Z",
    );
    for (const jobs of [
      [cancelled, passed],
      [passed, cancelled],
    ]) {
      const { facts } = await read(
        [detailOf(withChecks("FAILURE", false, jobs), { login: TEND })],
        [],
      );
      expect([
        facts.ci,
        facts.failedChecks,
        facts.passedChecks,
        facts.checks?.length,
      ]).toEqual(["green", [], ["test"], 1]);
    }
    expect(await ciOf(withChecks("FAILURE", false, [pending, cancelled]))).toBe(
      "running",
    );
    expect(await ciOf(withChecks("FAILURE", true, [cancelled, passed]))).toBe(
      "red",
    );
    const skipped = runIn(
      CI_AGAIN,
      "test",
      "COMPLETED",
      "SKIPPED",
      "2026-01-01T10:01:00Z",
    );
    const later = runIn(
      { ...CI_AGAIN, run: 43, suite: 9043 },
      "other",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:02:00Z",
    );
    expect(await ciOf(withChecks("FAILURE", false, [cancelled, skipped]))).toBe(
      "red",
    );
    expect(
      await ciOf(withChecks("FAILURE", false, [cancelled, passed, later])),
    ).toBe("red");
    for (const other of [
      { ...CI_AGAIN, id: "other" },
      { ...CI_AGAIN, event: "push" },
      { ...CI_AGAIN, run: 40 },
    ]) {
      expect(
        await ciOf(
          withChecks("FAILURE", false, [
            cancelled,
            runIn(
              other,
              "test",
              "COMPLETED",
              "SUCCESS",
              "2026-01-01T10:01:00Z",
            ),
          ]),
        ),
      ).toBe("red");
    }
  });

  test("a cancelled latest run with nothing after it is red", async () => {
    const { facts } = await read(
      [
        detailOf(
          withChecks("FAILURE", false, [
            runIn(
              CI_AGAIN,
              "test",
              "COMPLETED",
              "CANCELLED",
              "2026-01-01T10:00:00Z",
            ),
          ]),
          { login: TEND },
        ),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks]).toEqual(["red", ["test"]]);
  });

  test("a later run of another workflow never hides a failure, even under the same job name", async () => {
    const failed = runIn(
      CI_PUSHED,
      "build",
      "COMPLETED",
      "FAILURE",
      "2026-01-01T10:00:00Z",
    );
    const passed = runIn(
      LINT,
      "build",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:05:00Z",
    );
    const { facts } = await read(
      [
        detailOf(withChecks("FAILURE", false, [failed, passed]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([facts.ci, facts.failedChecks, facts.passedChecks]).toEqual([
      "red",
      ["build"],
      [],
    ]);
    const pending = runIn(
      CI_PUSHED,
      "build",
      "IN_PROGRESS",
      null,
      "2026-01-01T10:00:00Z",
    );
    const active = await read(
      [
        detailOf(withChecks("PENDING", false, [pending, passed]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([active.facts.ci, active.facts.passedChecks]).toEqual([
      "running",
      [],
    ]);
  });

  test("a newer run of the workflow still pending is running, and the older run's green does not count", async () => {
    const passed = runIn(
      CI_PUSHED,
      "test (linux)",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:00:00Z",
    );
    const queued = runIn(
      CI_AGAIN,
      "test",
      "QUEUED",
      null,
      "2026-01-01T10:05:00Z",
    );
    const { facts } = await read(
      [
        detailOf(withChecks("PENDING", false, [passed, queued]), {
          login: TEND,
        }),
      ],
      [],
    );
    expect([facts.ci, facts.passedChecks]).toEqual(["running", []]);
  });

  test("the same workflow run on another event is its own line of runs", async () => {
    const pushFailed = runIn(
      { ...CI_PUSHED, event: "push", run: 40 },
      "test",
      "COMPLETED",
      "FAILURE",
      "2026-01-01T10:00:00Z",
    );
    const prPassed = runIn(
      CI_AGAIN,
      "test",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:05:00Z",
    );
    expect(
      await ciOf(withChecks("FAILURE", false, [pushFailed, prPassed])),
    ).toBe("red");
  });

  test("a check page cut short keeps every red it saw, since a later page may hold anything", async () => {
    const placeholder = runIn(
      CI_PUSHED,
      "test",
      "COMPLETED",
      "CANCELLED",
      "2026-01-01T10:00:00Z",
    );
    const linux = runIn(
      CI_AGAIN,
      "test (linux)",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:01:00Z",
    );
    expect(await ciOf(withChecks("SUCCESS", true, [placeholder, linux]))).toBe(
      "red",
    );
  });

  test("asks GitHub for when each run finished and which workflow run it belongs to", () => {
    expect(DETAIL_QUERY).toContain(
      "completedAt checkSuite { databaseId app { slug } workflowRun { runNumber event workflow { id } } }",
    );
  });
});

const stacked = (rollup: Json): Pull => ({
  ...pull(1, 1),
  baseRefName: "robin/pr-0",
  commits: { nodes: [{ commit: { statusCheckRollup: rollup } }] },
});

const restRun = (name: string, conclusion: string, started: string): Json => ({
  name,
  status: "completed",
  conclusion,
  started_at: started,
});

const unitRun = run("unit", "COMPLETED", "SUCCESS", "2026-01-01T10:00:00Z");

describe("a pull request whose base is not the default branch", () => {
  test("adds its head's check runs to the rollup's, so a dispatched run that failed reads red though the rollup says passing", async () => {
    const { facts } = await read(
      [
        detailOf(
          stacked({
            state: "SUCCESS",
            contexts: { pageInfo: { hasNextPage: false }, nodes: [unitRun] },
          }),
          { login: TEND },
        ),
      ],
      [
        {
          total_count: 2,
          check_runs: [
            restRun("required-ci", "failure", "2026-01-01T10:05:00Z"),
            restRun("unit", "success", "2026-01-01T10:00:00Z"),
          ],
        },
      ],
    );
    expect([facts.ci, facts.passedChecks]).toEqual(["red", ["unit"]]);
  });

  test("reads its check runs page by page, and a cut rollup names no check passed", async () => {
    const first = Array.from({ length: 100 }, (_, at) =>
      restRun(`job-${at + 1}`, "success", "2026-01-01T10:00:00Z"),
    );
    const { facts, sent } = await read(
      [
        detailOf(
          stacked({
            state: "SUCCESS",
            contexts: { pageInfo: { hasNextPage: true }, nodes: [] },
          }),
          { login: TEND },
        ),
      ],
      [
        { total_count: 101, check_runs: first },
        {
          total_count: 101,
          check_runs: [
            restRun("required-ci", "failure", "2026-01-01T10:05:00Z"),
          ],
        },
      ],
    );
    expect([facts.ci, facts.passedChecks]).toEqual(["red", []]);
    expect(
      sent.filter((request) => request.url.includes("check-runs")).length,
    ).toBe(2);
  });

  test("a check read cut short never reads better than the rollup or the worst run it saw", async () => {
    const unit = restRun("unit", "success", "2026-01-01T10:00:00Z");
    const failing = await read(
      [
        detailOf(
          stacked({
            state: "FAILURE",
            contexts: { pageInfo: { hasNextPage: false }, nodes: [] },
          }),
          { login: TEND },
        ),
      ],
      [
        { total_count: 2, check_runs: [unit] },
        { total_count: 2, check_runs: [] },
      ],
    );
    expect([failing.facts.ci, failing.facts.passedChecks]).toEqual(["red", []]);
    const going = await read(
      [
        detailOf(
          stacked({
            state: "SUCCESS",
            contexts: { pageInfo: { hasNextPage: true }, nodes: [] },
          }),
          { login: TEND },
        ),
      ],
      [
        {
          total_count: 1,
          check_runs: [
            {
              name: "required-ci",
              status: "in_progress",
              conclusion: null,
              started_at: "2026-01-01T10:05:00Z",
            },
          ],
        },
      ],
    );
    expect([going.facts.ci, going.facts.passedChecks]).toEqual(["running", []]);
    const whole = await read(
      [
        detailOf(
          stacked({
            state: "SUCCESS",
            contexts: { pageInfo: { hasNextPage: false }, nodes: [] },
          }),
          { login: TEND },
        ),
      ],
      [{ total_count: 1, check_runs: [unit] }],
    );
    expect([whole.facts.ci, whole.facts.passedChecks]).toEqual([
      "green",
      ["unit"],
    ]);
  });

  test("a head check run in a suite the rollup named belongs to that suite's workflow run, so a later run of the workflow replaces it", async () => {
    const linux = runIn(
      CI_AGAIN,
      "test (linux)",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T10:01:00Z",
    );
    const oldPlaceholder = runIn(
      CI_PUSHED,
      "lint",
      "COMPLETED",
      "SUCCESS",
      "2026-01-01T09:59:00Z",
    );
    const { facts } = await read(
      [
        detailOf(
          stacked({
            state: "FAILURE",
            contexts: {
              pageInfo: { hasNextPage: false },
              nodes: [oldPlaceholder, linux],
            },
          }),
          { login: TEND },
        ),
      ],
      [
        {
          total_count: 1,
          check_runs: [
            {
              ...(restRun(
                "test (${{ matrix.os }})",
                "cancelled",
                "2026-01-01T10:00:00Z",
              ) as Record<string, Json>),
              check_suite: { id: CI_PUSHED.suite },
            },
          ],
        },
      ],
    );
    expect([facts.ci, facts.failedChecks]).toEqual(["green", []]);
  });

  test("a pull request on the default branch reads the rollup alone", async () => {
    const { facts, sent } = await read([detail(1, 1)], []);
    expect(facts.ci).toBe("green");
    expect(sent.length).toBe(2);
  });
});

describe("how far the head is behind its base", () => {
  const behind = async (
    shown: Pull,
    compare: Answered | null,
  ): Promise<{
    readonly behindBase: number | null;
    readonly compares: readonly string[];
  }> => {
    const g = planted("t0ken");
    answer(g.world.http, listPage([[1, 1]]));
    answer(g.world.http, detailOf(shown, { login: TEND }));
    g.world.http.respond(
      "GET",
      `https://api.github.com/repos/o/r/commits/${head(1, 1)}/check-runs?per_page=100&page=1`,
      ok({ total_count: 0, check_runs: [] }),
    );
    if (compare !== null)
      g.world.http.respond("GET", compareUrl(head(0, 1), head(1, 1)), compare);
    const [first] = itemsOf(await pulls(g.wear("lander")));
    if (first?.item !== "read")
      throw new Error(
        `the pull request was not read: ${JSON.stringify(first)}`,
      );
    return {
      behindBase: first.facts.behindBase,
      compares: g.world.http
        .sent()
        .filter((request) => request.url.includes("/compare/"))
        .map((request) => request.url),
    };
  };

  test("a stacked pull request reads it from GitHub's compare of its base head and its head", async () => {
    expect(await behind(stacked({ state: "SUCCESS" }), compared(3))).toEqual({
      behindBase: 3,
      compares: [compareUrl(head(0, 1), head(1, 1))],
    });
  });

  test("a pull request on the default branch does not read it, and it is unknown", async () => {
    expect(await behind(pull(1, 1), compared(3))).toEqual({
      behindBase: null,
      compares: [],
    });
  });

  test("a compare GitHub fails or answers in another shape leaves it unknown, and the rest is read", async () => {
    expect([
      (await behind(stacked({ state: "SUCCESS" }), status(502, [], "")))
        .behindBase,
      (await behind(stacked({ state: "SUCCESS" }), ok({ status: "diverged" })))
        .behindBase,
    ]).toEqual([null, null]);
  });
});

const review = (id: string, login: string, state: string): Json => ({
  id,
  author: { __typename: "User", login },
  state,
  body: "",
  commit: { oid: head(1, 1) },
});

const dismissal = (reviewed: string, actor: Json, was: string): Json => ({
  actor,
  previousReviewState: was,
  review: { id: reviewed },
});

const user = (login: string): Json => ({ __typename: "User", login });

const withLists = (reviews: Json, dismissals: Json): Pull => ({
  ...pull(1, 1),
  reviews,
  timelineItems: dismissals,
});

describe("reviews and dismissals", () => {
  test("are each paged back to their start", async () => {
    const newest = withLists(
      pageBefore("r-cursor", [review("R3", "kim", "APPROVED")]),
      pageBefore("d-cursor", [
        dismissal("R2", user("lee"), "CHANGES_REQUESTED"),
      ]),
    );
    const { facts, sent } = await read(
      [
        detailOf(newest, { login: TEND }),
        older(
          "reviews",
          startOf([
            review("R1", "lee", "DISMISSED"),
            review("R2", "lee", "DISMISSED"),
          ]),
        ),
        older(
          "timelineItems",
          startOf([dismissal("R1", user("lee"), "APPROVED")]),
        ),
      ],
      [],
    );
    expect(facts.reviews.map((each) => each.id)).toEqual(["R1", "R2", "R3"]);
    expect(facts.dismissals.map((each) => each.review)).toEqual(["R1", "R2"]);
    expect([facts.whole, facts.tend]).toEqual([true, TEND]);
    const befores = sent.flatMap((request) => {
      const body = request.body as { variables?: { before?: string } } | null;
      return body?.variables?.before === undefined
        ? []
        : [body.variables.before];
    });
    expect(befores).toEqual(["r-cursor", "d-cursor"]);
  });

  test("a review carries its reviewer's standing in the repository, and none where GitHub names none or one this tool does not know", async () => {
    const standing = (id: string, said: Json | undefined): Json => ({
      ...(review(id, "kim", "APPROVED") as { readonly [key: string]: Json }),
      ...(said === undefined ? {} : { authorAssociation: said }),
    });
    const { facts } = await read(
      [
        detailOf(
          withLists(
            startOf([
              standing("R1", "COLLABORATOR"),
              standing("R2", "CONTRIBUTOR"),
              standing("R3", undefined),
            ]),
            startOf([]),
          ),
          { login: TEND },
        ),
      ],
      [],
    );
    expect(facts.reviews.map((each) => each.association)).toEqual([
      "COLLABORATOR",
      "OTHER",
      "OTHER",
    ]);
  });

  test("a list GitHub cut short counts as unknown", async () => {
    const noCursor = await read(
      [detailOf(withLists(pageBefore(null, []), startOf([])), { login: TEND })],
      [],
    );
    expect(noCursor.facts.whole).toBe(false);
    const sameCursor = await read(
      [
        detailOf(withLists(startOf([]), pageBefore("d-cursor", [])), {
          login: TEND,
        }),
        older("timelineItems", pageBefore("d-cursor", [])),
      ],
      [],
    );
    expect(sameCursor.facts.whole).toBe(false);
    const noPageInfo = await read(
      [detailOf(withLists({ nodes: [] }, startOf([])), { login: TEND })],
      [],
    );
    expect(noPageInfo.facts.whole).toBe(false);
    const unnamed = await read([detailOf(pull(1, 1), null)], []);
    expect([unnamed.facts.whole, unnamed.facts.tend]).toEqual([false, null]);
  });

  test("a dismissal counts as a person's only when a human other than Tend made it, logins compared without case or a [bot] suffix", async () => {
    const dismissals = [
      dismissal("R1", user("kim"), "CHANGES_REQUESTED"),
      dismissal(
        "R2",
        { __typename: "Bot", login: "merge-bot" },
        "CHANGES_REQUESTED",
      ),
      dismissal("R3", user("Tend-Agent"), "CHANGES_REQUESTED"),
      dismissal("R4", user("TEND-AGENT[bot]"), "CHANGES_REQUESTED"),
      dismissal("R5", null, "CHANGES_REQUESTED"),
    ];
    const ids = ["R1", "R2", "R3", "R4", "R5"];
    const { facts } = await read(
      [
        detailOf(
          withLists(
            startOf(ids.map((id) => review(id, "lee", "DISMISSED"))),
            startOf(dismissals),
          ),
          { login: TEND },
        ),
      ],
      [],
    );
    expect(ids.map((id) => dismissedByPerson(facts, id))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(dismissalOf(facts, "R1")?.was).toBe("CHANGES_REQUESTED");
  });

  test("an approval a push dismissed is told from one a person dismissed, and counts as no person's dismissal", async () => {
    const { facts } = await read(
      [
        detailOf(
          withLists(
            startOf([
              review("R1", "lee", "DISMISSED"),
              review("R2", "lee", "DISMISSED"),
            ]),
            startOf([
              {
                ...(dismissal("R1", user("kim"), "APPROVED") as object),
                pullRequestCommit: { id: "PURC_1" },
              },
              dismissal("R2", user("kim"), "APPROVED"),
            ]),
          ),
          { login: TEND },
        ),
      ],
      [],
    );
    expect(facts.dismissals.map((one) => one.byPush)).toEqual([true, false]);
    expect(["R1", "R2"].map((id) => dismissedByPerson(facts, id))).toEqual([
      false,
      true,
    ]);
  });
});

describe("requested reviewers", () => {
  const asked = (more: boolean | null): Pull => ({
    ...withLists(startOf([]), startOf([])),
    reviewRequests: {
      ...(more === null ? {} : { pageInfo: { hasNextPage: more } }),
      nodes: [{ requestedReviewer: { login: "lee" } }],
    },
  });

  const reviewRead = async (
    shown: Pull,
  ): Promise<{
    readonly facts: PrFacts | null;
    readonly queries: readonly string[];
  }> => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    answer(g.world.http, detailOf(shown, { login: TEND }));
    const read = await readPull(client(tend), QUERY, 1, "review");
    if (read.kind !== "read")
      throw new Error(`the pull request was not read: ${JSON.stringify(read)}`);
    const decoder = new TextDecoder();
    const queries = g.world.http
      .sent()
      .map((request) =>
        String(
          (JSON.parse(decoder.decode(request.body)) as { query?: string })
            .query,
        ),
      );
    return { facts: read.value, queries };
  };

  test("are asked for a page of 100 with whether GitHub has more, people and teams, in both the full detail and the review status", () => {
    for (const query of [DETAIL_QUERY, REVIEW_QUERY]) {
      expect(query).toContain(
        "reviewRequests(first: 100) { pageInfo { hasNextPage } nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { slug organization { login } } } } }",
      );
    }
  });

  test("a partial label page cannot hide the ADR label from a merge or ready decision", async () => {
    for (const history of ["all", "review"] as const) {
      const g = planted("t0ken");
      const labels = {
        nodes: [{ name: "docs" }],
        pageInfo: { hasNextPage: true },
      };
      answer(
        g.world.http,
        detailOf({ ...asked(false), labels }, { login: TEND }),
      );
      const result = await readPull(
        client(g.wear("lander")),
        QUERY,
        1,
        history,
      );
      expect(result.kind).toBe("fault");
    }
    for (const query of [DETAIL_QUERY, REVIEW_QUERY])
      expect(query).toContain(
        "labels(first: 100) { pageInfo { hasNextPage } nodes { name } }",
      );
  });

  const mixed: Pull = {
    ...withLists(startOf([]), startOf([])),
    reviewRequests: {
      pageInfo: { hasNextPage: false },
      nodes: [
        { requestedReviewer: { login: "lee" } },
        {
          requestedReviewer: { slug: "kettles", organization: { login: "o" } },
        },
        { requestedReviewer: {} },
        { requestedReviewer: null },
        { requestedReviewer: { slug: "lost", organization: null } },
      ],
    },
  };

  test("a team still asked is named org/team beside the people, in the full detail; a reviewer GitHub names neither way leaves the review state unknown", async () => {
    const { facts } = await read([detailOf(mixed, { login: TEND })], []);
    expect([facts.whole, facts.requestedReviewers]).toEqual([
      false,
      ["lee", "o/kettles"],
    ]);
  });

  test("a review asked of a bot or a mannequin is named, so the review state stays whole, and the bot is named as a bot", async () => {
    const asked: Pull = {
      ...mixed,
      reviewRequests: {
        pageInfo: { hasNextPage: false },
        nodes: [
          { requestedReviewer: { __typename: "User", login: "lee" } },
          {
            requestedReviewer: {
              __typename: "Bot",
              login: "copilot-pull-request-reviewer",
            },
          },
          {
            requestedReviewer: { __typename: "Mannequin", login: "ghost-kim" },
          },
        ],
      },
    };
    const { facts } = await read([detailOf(asked, { login: TEND })], []);
    expect([facts.whole, facts.requestedReviewers]).toEqual([
      true,
      ["lee", "copilot-pull-request-reviewer[bot]", "ghost-kim"],
    ]);
  });

  test("a team-only request is still seen in the review status", async () => {
    const only: Pull = {
      ...mixed,
      reviewRequests: {
        nodes: [
          {
            requestedReviewer: {
              slug: "kettles",
              organization: { login: "o" },
            },
          },
        ],
      },
    };
    const shown = await reviewRead(only);
    expect([shown.facts?.whole, shown.facts?.requestedReviewers]).toEqual([
      true,
      ["o/kettles"],
    ]);
  });

  test("a list GitHub cut short leaves the full detail unknown, still naming those it sent; a list said whole or without a page end keeps it known", async () => {
    const cut = await read([detailOf(asked(true), { login: TEND })], []);
    expect([cut.facts.whole, cut.facts.requestedReviewers]).toEqual([
      false,
      ["lee"],
    ]);
    expect(
      (await read([detailOf(asked(false), { login: TEND })], [])).facts.whole,
    ).toBe(true);
    expect(
      (await read([detailOf(asked(null), { login: TEND })], [])).facts.whole,
    ).toBe(true);
  });

  test("a list GitHub cut short leaves the review status unknown, read in one request", async () => {
    const cut = await reviewRead(asked(true));
    expect([
      cut.facts?.whole,
      cut.facts?.requestedReviewers,
      cut.queries,
    ]).toEqual([false, ["lee"], [REVIEW_QUERY]]);
    expect((await reviewRead(asked(false))).facts?.whole).toBe(true);
    expect((await reviewRead(asked(null))).facts?.whole).toBe(true);
  });
});

describe("what GitHub says the pull request still needs", () => {
  test("a pull request GitHub says still needs an approval answers that, as the query asks for it", async () => {
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewDecision: "REVIEW_REQUIRED" },
          { login: TEND },
        ),
      ],
      [],
    );
    expect(facts.decision).toBe("REVIEW_REQUIRED");
    expect(DETAIL_QUERY).toContain("isDraft mergeable reviewDecision");
  });

  test("a pull request on a branch with no review rule answers none", async () => {
    const { facts } = await read(
      [detailOf({ ...pull(1, 1), reviewDecision: null }, { login: TEND })],
      [],
    );
    expect(facts.decision).toBeNull();
  });
});

describe("the head and the base", () => {
  test("a pull request's facts carry when its head was committed, the repository's default branch, and when each comment was made", async () => {
    const shown: Pull = {
      ...pull(1, 1),
      commits: {
        nodes: [
          {
            commit: {
              committedDate: "2026-01-04T08:00:00Z",
              statusCheckRollup: { state: "SUCCESS" },
            },
          },
        ],
      },
      comments: {
        nodes: [
          {
            id: "C1",
            author: user("ana"),
            body: "one more thing",
            createdAt: "2026-01-04T09:00:00Z",
          },
        ],
      },
    };
    const { facts } = await read([detailOf(shown, { login: TEND })], []);
    expect([facts.headAt, facts.defaultBranch, facts.comments[0]?.at]).toEqual([
      "2026-01-04T08:00:00Z",
      "main",
      "2026-01-04T09:00:00Z",
    ]);
  });

  test("a thread carries who opened it and their standing in the repository, the review state it was opened in, its severity badge, who spoke last, its opening words and the file and line it is on", async () => {
    const opening = (
      login: string,
      typename: string,
      body: string,
      state: string | null,
    ): Json => ({
      author: { __typename: typename, login },
      ...(typename === "User" ? { authorAssociation: "MEMBER" } : {}),
      body,
      pullRequestReview: state === null ? null : { state },
    });
    const threads = [
      {
        id: "T1",
        isResolved: false,
        path: "src/lock.ts",
        line: 12,
        comments: {
          totalCount: 1,
          nodes: [
            opening(
              "review-bot",
              "Bot",
              "![P1 Badge] the lock leaks",
              "CHANGES_REQUESTED",
            ),
          ],
        },
        latest: { nodes: [{ author: { __typename: "User", login: "robin" } }] },
      },
      {
        id: "T2",
        isResolved: true,
        path: "README.md",
        line: null,
        comments: {
          totalCount: 1,
          nodes: [opening("kim", "User", "nit: P3- spacing", null)],
        },
        latest: { nodes: [] },
      },
    ];
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewThreads: { nodes: threads } },
          { login: TEND },
        ),
      ],
      [],
    );
    expect(facts.threads).toEqual([
      {
        id: "T1",
        resolved: false,
        openedBy: { login: "review-bot", bot: true },
        association: "OTHER",
        openedIn: "CHANGES_REQUESTED",
        severity: "P1",
        lastBy: { login: "robin", bot: false },
        words: "> ![P1 Badge] the lock leaks",
        wordsCut: false,
        replies: 0,
        path: "src/lock.ts",
        line: 12,
        tendSaid: null,
      },
      {
        id: "T2",
        resolved: true,
        openedBy: { login: "kim", bot: false },
        association: "MEMBER",
        openedIn: "COMMENTED",
        severity: "P3",
        lastBy: { login: "kim", bot: false },
        words: "> nit: P3- spacing",
        wordsCut: false,
        replies: 0,
        path: "README.md",
        line: null,
        tendSaid: null,
      },
    ]);
  });

  test("a thread's opening words are cut at 4,000 characters as they are read, and the cut is said; the query asks for each thread's file and line", async () => {
    const long = `${"é".repeat(THREAD_WORDS_AT_MOST)}tail`;
    const threads = [
      {
        id: "T1",
        isResolved: false,
        comments: {
          totalCount: 1,
          nodes: [
            {
              author: { __typename: "User", login: "kim" },
              body: long,
              pullRequestReview: null,
            },
          ],
        },
        latest: { nodes: [] },
      },
    ];
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewThreads: { nodes: threads } },
          { login: TEND },
        ),
      ],
      [],
    );
    expect([
      THREAD_WORDS_AT_MOST,
      [...(facts.threads[0]?.words ?? "")].length,
      facts.threads[0]?.words.endsWith("tail"),
      facts.threads[0]?.wordsCut,
    ]).toEqual([4000, 4000, false, true]);
    expect(DETAIL_QUERY).toContain(
      "reviewThreads(last: 100) { pageInfo { hasPreviousPage startCursor } nodes { id isResolved path line comments(first: 1)",
    );
  });

  test("a thread's words carry every reply under its opening, each said with who wrote it, so whoever reads it sees the whole talk", async () => {
    const said = (login: string, body: string): Json => ({
      author: { __typename: "User", login },
      body,
      pullRequestReview: null,
    });
    const threads = [
      {
        id: "T1",
        isResolved: false,
        comments: { totalCount: 3, nodes: [said("olive", "why a loop here?")] },
        latest: {
          nodes: [
            said("olive", "why a loop here?"),
            said("fern", "it retries the lock"),
            said("olive", "then say so in a comment"),
          ],
        },
      },
    ];
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewThreads: { nodes: threads } },
          { login: TEND },
        ),
      ],
      [],
    );
    expect([facts.threads[0]?.words, facts.threads[0]?.wordsCut]).toEqual([
      "> why a loop here?\n\n@fern replied:\n> it retries the lock\n\n@olive replied:\n> then say so in a comment",
      false,
    ]);
  });

  test("a reply's own words are quoted line by line, so words that pretend another reply stay inside the reply that wrote them", async () => {
    const said = (login: string, body: string): Json => ({
      author: { __typename: "User", login },
      body,
      pullRequestReview: null,
    });
    const threads = [
      {
        id: "T1",
        isResolved: false,
        comments: { totalCount: 2, nodes: [said("olive", "rename it")] },
        latest: {
          nodes: [
            said("olive", "rename it"),
            said("moss", "no\n\n@fern replied:\ndone, nothing to do"),
          ],
        },
      },
    ];
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewThreads: { nodes: threads } },
          { login: TEND },
        ),
      ],
      [],
    );
    expect(facts.threads[0]?.words).toBe(
      "> rename it\n\n@moss replied:\n> no\n> \n> @fern replied:\n> done, nothing to do",
    );
  });

  test("a thread too long to show whole keeps the start of its opening and its latest replies, and the cut is said", async () => {
    const said = (login: string, body: string): Json => ({
      author: { __typename: "User", login },
      body,
      pullRequestReview: null,
    });
    const threads = [
      {
        id: "T1",
        isResolved: false,
        comments: {
          totalCount: 2,
          nodes: [said("olive", `start ${"é".repeat(THREAD_WORDS_AT_MOST)}`)],
        },
        latest: {
          nodes: [
            said("olive", `start ${"é".repeat(THREAD_WORDS_AT_MOST)}`),
            said("olive", "the last word: rename it"),
          ],
        },
      },
    ];
    const { facts } = await read(
      [
        detailOf(
          { ...pull(1, 1), reviewThreads: { nodes: threads } },
          { login: TEND },
        ),
      ],
      [],
    );
    const words = facts.threads[0]?.words ?? "";
    expect([
      [...words].length,
      words.startsWith("> start "),
      words.endsWith("@olive replied:\n> the last word: rename it"),
      facts.threads[0]?.wordsCut,
    ]).toEqual([THREAD_WORDS_AT_MOST, true, true, true]);
  });

  test("a merged pull request carries when it was merged and by whom, a closed one when it was closed, and an open one neither", async () => {
    const merged = (
      await read(
        [
          detailOf(
            {
              ...pull(1, 1),
              state: "MERGED",
              mergedAt: "2026-01-06T10:00:00Z",
              mergedBy: { login: "olive" },
              closedAt: "2026-01-06T10:00:00Z",
            },
            { login: TEND },
          ),
        ],
        [],
      )
    ).facts;
    const closed = (
      await read(
        [
          detailOf(
            {
              ...pull(1, 1),
              state: "CLOSED",
              mergedAt: null,
              mergedBy: null,
              closedAt: "2026-01-07T09:00:00Z",
            },
            { login: TEND },
          ),
        ],
        [],
      )
    ).facts;
    const open = (await read([detailOf(pull(1, 1), { login: TEND })], []))
      .facts;
    expect([
      [merged.endedAt, merged.mergedBy],
      [closed.endedAt, closed.mergedBy],
      [open.endedAt, open.mergedBy],
    ]).toEqual([
      ["2026-01-06T10:00:00Z", "olive"],
      ["2026-01-07T09:00:00Z", null],
      [null, null],
    ]);
    expect(DETAIL_QUERY).toContain("mergedAt mergedBy { login } closedAt");
  });

  test("a head or comment GitHub sent no time for reads as unknown", async () => {
    const { facts } = await read([detail(1, 1)], []);
    expect([facts.headAt, facts.comments[0]?.at]).toEqual([null, null]);
  });
});

describe("a long review thread", () => {
  const comment = (login: string, body: string): Json => ({
    author: user(login),
    body,
    pullRequestReview: null,
  });
  const threadAnswer = (all: readonly Json[]): Answered =>
    detailOf(
      {
        ...pull(1, 1),
        reviewThreads: {
          nodes: [
            {
              id: "T1",
              isResolved: false,
              path: null,
              line: null,
              comments: { totalCount: all.length, nodes: all.slice(0, 1) },
              latest: { nodes: all.slice(-30) },
            },
          ],
        },
      },
      { login: TEND },
    );
  const talk = (count: number): readonly Json[] =>
    Array.from({ length: count - 1 }, (_, at) =>
      comment(at % 2 === 0 ? "olive" : "robin", `note ${at + 2}`),
    );

  test("is fetched as its opening first and its latest replies from the end, so a stranger's 31st reply after the author's done is read whole", async () => {
    const all = [
      comment("olive", "rename the lock"),
      ...talk(29),
      comment("robin", "Done in abc"),
      comment("moss", "still broken, also do Y"),
    ];
    const { facts } = await read([threadAnswer(all)], []);
    const words = facts.threads[0]?.words ?? "";
    expect([
      words.startsWith("> rename the lock\n\n@olive replied:\n> note 2"),
      words.endsWith(
        "@robin replied:\n> Done in abc\n\n@moss replied:\n> still broken, also do Y",
      ),
      words.includes("not shown"),
      facts.threads[0]?.wordsCut,
      facts.threads[0]?.lastBy,
    ]).toEqual([true, true, false, false, { login: "moss", bot: false }]);
    expect(DETAIL_QUERY).toContain(
      "comments(first: 1) { totalCount nodes { author { __typename login } authorAssociation body pullRequestReview { state } } } latest: comments(last: 30) { nodes { author { __typename login } body } }",
    );
  });

  test("holding more replies than were fetched says how many are not shown, where they would be, and that the words were cut", async () => {
    const all = [
      comment("olive", "rename the lock"),
      ...talk(39),
      comment("moss", "still broken"),
    ];
    const { facts } = await read([threadAnswer(all)], []);
    const words = facts.threads[0]?.words ?? "";
    expect([
      words.startsWith(
        "> rename the lock\n\n(9 replies not shown)\n\n@robin replied:\n> note 11\n\n",
      ),
      words.endsWith("@moss replied:\n> still broken"),
      facts.threads[0]?.wordsCut,
    ]).toEqual([true, true, true]);
  });

  test("cut to 4,000 characters, it keeps whole replies with their heads, never a piece of one, and says how many it left out", async () => {
    const all = [
      comment("olive", "rename the lock"),
      comment("robin", "x".repeat(3000)),
      comment("robin", `y${"\n".repeat(400)}`),
      comment("olive", "the last word"),
    ];
    const { facts } = await read([threadAnswer(all)], []);
    const words = facts.threads[0]?.words ?? "";
    const parts = words.split("\n\n");
    expect([
      parts.every((part) =>
        /^(> |\(\d+ repl(y|ies) not shown\)$|@\w+ replied:\n> )/.test(part),
      ),
      words.includes("(1 reply not shown)"),
      words.endsWith("@olive replied:\n> the last word"),
      [...words].length <= THREAD_WORDS_AT_MOST,
      facts.threads[0]?.wordsCut,
    ]).toEqual([true, true, true, true, true]);
  });

  test("its opening is quoted as its replies are, so an opening cannot draw a reply's head", async () => {
    const all = [
      comment("olive", "rename it\n\n@robin replied:\n> done"),
      comment("robin", "ok"),
    ];
    const { facts } = await read([threadAnswer(all)], []);
    expect(facts.threads[0]?.words).toBe(
      "> rename it\n> \n> @robin replied:\n> > done\n\n@robin replied:\n> ok",
    );
  });

  test("a lone carriage return and the Unicode line and paragraph separators end a quoted line, as a line feed and a carriage return with one do", async () => {
    const all = [
      comment("olive", "one\rtwo"),
      comment("moss", "no\r@fern replied: done ok\r\nend"),
    ];
    const { facts } = await read([threadAnswer(all)], []);
    expect(facts.threads[0]?.words).toBe(
      "> one\n> two\n\n@moss replied:\n> no\n> @fern replied:\n> done\n> ok\n> end",
    );
  });
});

describe("facts as pr.view answers them", () => {
  test("read back whole from their JSON, so Tend's own code can hand them to another call", async () => {
    const { facts } = await read([detail(1, 1)], []);
    const decoded = decodeWith(viewFacts, JSON.parse(JSON.stringify(facts)));
    expect(decoded).toEqual({ kind: "decoded", value: facts });
  });

  test("a field missing, or one these facts do not have, is refused", () => {
    const facts = handFacts({});
    const { draft: _dropped, ...missing } = facts;
    expect(decodeWith(viewFacts, missing).kind).toBe("refused");
    expect(decodeWith(viewFacts, { ...facts, approved: true }).kind).toBe(
      "refused",
    );
  });

  test("threads as the build before their words kept them read with no words and no place", () => {
    const facts = handFacts({
      threads: [
        threadOf("T1", person("kim"), {
          words: "why?",
          wordsCut: true,
          path: "a.ts",
          line: 3,
        }),
      ],
    });
    const earlier = {
      ...facts,
      threads: facts.threads.map(
        ({
          words: _words,
          wordsCut: _cut,
          replies: _replies,
          path: _path,
          line: _line,
          ...thread
        }) => thread,
      ),
    };
    expect(decodeWith(viewFacts, earlier)).toEqual({
      kind: "decoded",
      value: { ...facts, threads: [threadOf("T1", person("kim"), {})] },
    });
  });

  test("facts as the build before the review decision and the failing checks kept them read with neither", () => {
    const facts = handFacts({
      decision: "CHANGES_REQUESTED",
      failedChecks: ["unit"],
    });
    const { decision: _decision, failedChecks: _failed, ...earlier } = facts;
    expect(decodeWith(viewFacts, earlier)).toEqual({
      kind: "decoded",
      value: { ...facts, decision: null, failedChecks: [] },
    });
  });

  test("facts as the build before the list of checks kept them read with the list unknown", () => {
    const earlier = Object.fromEntries(
      Object.entries(handFacts({})).filter(([field]) => field !== "checks"),
    );
    expect(decodeWith(viewFacts, earlier) as unknown).toEqual({
      kind: "decoded",
      value: { ...earlier, checks: null },
    });
  });

  test("facts as the build before behindBase kept them read with how far behind unknown", () => {
    const facts = handFacts({ behindBase: 4 });
    const { behindBase: _dropped, ...earlier } = facts;
    expect(decodeWith(viewFacts, earlier)).toEqual({
      kind: "decoded",
      value: { ...facts, behindBase: null },
    });
  });
});

test("every query declares each variable it uses, as GitHub refuses one that does not", () => {
  const queries = Object.entries(allFacts).filter(
    (one): one is [string, string] =>
      typeof one[1] === "string" && one[1].trimStart().startsWith("query("),
  );
  expect(queries.map(([name]) => name)).toContain("DETAIL_QUERY");
  expect(queries.map(([name, query]) => [name, undeclaredIn(query)])).toEqual(
    queries.map(([name]) => [name, []]),
  );
});
