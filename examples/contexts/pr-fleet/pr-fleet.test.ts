import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Fiber, TestClock, TestContext } from "effect"
import type { ContextPresentation, ContextToolkit } from "../../../src/index"
import {
  applyObservation,
  ciVerdict,
  classifyPullRequest,
  createPrFleetContextDefinition,
  EMPTY_DEBOUNCE_STATE,
  failingCheckNames,
  fingerprint,
  fleetWatchStatus,
  type PullRequestSnapshot,
} from "./pr-fleet"

const openPullRequest = (
  overrides: Partial<PullRequestSnapshot>,
): PullRequestSnapshot => ({
  number: 100,
  title: "example",
  isDraft: false,
  baseRefName: "main",
  mergeable: "MERGEABLE",
  reviewDecision: null,
  latestReviews: [],
  statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }],
  ...overrides,
})

describe("ciVerdict", () => {
  test("an empty rollup is unknown, never green", () => {
    expect(ciVerdict([])).toBe("unknown")
  })

  test("pending wins over failing so in-flight reruns are not misreported", () => {
    expect(
      ciVerdict([
        { name: "a", conclusion: "FAILURE" },
        { name: "b", status: "IN_PROGRESS", conclusion: null },
      ]),
    ).toBe("pending")
  })

  test("completed failures are failing and named", () => {
    const rollup = [
      { name: "e2e", conclusion: "FAILURE" },
      { name: "lint", conclusion: "SUCCESS" },
    ]
    expect(ciVerdict(rollup)).toBe("failing")
    expect(failingCheckNames(rollup)).toEqual(["e2e"])
  })
})

describe("classifyPullRequest", () => {
  test("green, conflict free, dual approved on main is merge-ready", () => {
    const classified = classifyPullRequest(
      openPullRequest({
        latestReviews: [
          { author: { login: "alanpog" }, state: "APPROVED" },
          { author: { login: "coderabbitai[bot]" }, state: "APPROVED" },
        ],
      }),
    )
    expect(classified.bucket).toBe("merge-ready")
  })

  test("human approval without CodeRabbit needs a CodeRabbit review", () => {
    const classified = classifyPullRequest(
      openPullRequest({
        latestReviews: [{ author: { login: "REDDITARUN" }, state: "APPROVED" }],
      }),
    )
    expect(classified.bucket).toBe("needs-coderabbit")
  })

  test("only the ADR gate failing is adr-approvals, not needs-fix", () => {
    const classified = classifyPullRequest(
      openPullRequest({
        statusCheckRollup: [
          { name: "ADR Approval Gate", conclusion: "FAILURE" },
          { name: "lint", conclusion: "SUCCESS" },
        ],
      }),
    )
    expect(classified.bucket).toBe("adr-approvals")
  })

  test("the ADR gate plus a real failure is needs-fix", () => {
    const classified = classifyPullRequest(
      openPullRequest({
        statusCheckRollup: [
          { name: "ADR Approval Gate", conclusion: "FAILURE" },
          { name: "e2e", conclusion: "FAILURE" },
        ],
      }),
    )
    expect(classified.bucket).toBe("needs-fix")
    expect(classified.complexity).toBe("hard")
  })

  test("conflicts on a green PR are needs-fix at hardish complexity", () => {
    const classified = classifyPullRequest(
      openPullRequest({ mergeable: "CONFLICTING" }),
    )
    expect(classified.bucket).toBe("needs-fix")
    expect(classified.complexity).toBe("hardish")
  })

  test("a draft based off another branch is stacked-draft", () => {
    const classified = classifyPullRequest(
      openPullRequest({ isDraft: true, baseRefName: "feature/parent" }),
    )
    expect(classified.bucket).toBe("stacked-draft")
  })

  test("pending CI is waiting even with approvals", () => {
    const classified = classifyPullRequest(
      openPullRequest({
        latestReviews: [
          { author: { login: "alanpog" }, state: "APPROVED" },
          { author: { login: "coderabbitai[bot]" }, state: "APPROVED" },
        ],
        statusCheckRollup: [{ name: "e2e", status: "IN_PROGRESS", conclusion: null }],
      }),
    )
    expect(classified.bucket).toBe("waiting")
  })
})

describe("applyObservation debounce", () => {
  const fp = (bucket: string) =>
    fingerprint({
      number: 1,
      title: "x",
      bucket: bucket as never,
      verdict: "green",
      failingChecks: [],
      complexity: "easy",
    })

  test("the first observation initializes without reporting a change", () => {
    const result = applyObservation(EMPTY_DEBOUNCE_STATE, "1", fp("waiting"))
    expect(result.changed).toBe(false)
  })

  test("a change must be observed twice before it is reported", () => {
    const initial = applyObservation(EMPTY_DEBOUNCE_STATE, "1", fp("waiting"))
    const first = applyObservation(initial.state, "1", fp("merge-ready"))
    expect(first.changed).toBe(false)
    const second = applyObservation(first.state, "1", fp("merge-ready"))
    expect(second.changed).toBe(true)
  })

  test("a one-poll flap back to the confirmed value reports nothing", () => {
    const initial = applyObservation(EMPTY_DEBOUNCE_STATE, "1", fp("waiting"))
    const flap = applyObservation(initial.state, "1", fp("needs-fix"))
    const settled = applyObservation(flap.state, "1", fp("waiting"))
    expect(flap.changed).toBe(false)
    expect(settled.changed).toBe(false)
    const later = applyObservation(settled.state, "1", fp("needs-fix"))
    expect(later.changed).toBe(false)
  })
})

test("a fleet that cannot be read says so on the region, louder the longer it lasts", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-pr-fleet-"))
  const presentations: ContextPresentation[] = []
  let watcher: Effect.Effect<unknown, unknown, never> | undefined
  let watcherLabel: string | undefined

  try {
    const definition = createPrFleetContextDefinition({
      repository: "brianjmeier/michiadas",
      reviewerPool: ["brianjmeier"],
      stateDirectory,
      pollInterval: "150 seconds",
      command: {
        run: () => Effect.fail(new Error("gh: could not resolve host")),
      },
    })
    const toolkit: ContextToolkit = {
      sessions: {
        archive: () => Effect.dieMessage("archive is unused here"),
        create: () => Effect.dieMessage("create is unused here"),
        inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
        restore: () => Effect.dieMessage("restore is unused here"),
        revive: () => Effect.dieMessage("revive is unused here"),
        sendInput: () => Effect.dieMessage("sendInput is unused here"),
        setDisplayName: () => Effect.dieMessage("setDisplayName is unused here"),
        transfer: () => Effect.dieMessage("transfer is unused here"),
      },
      companion: () => ({
        consult: () => Effect.dieMessage("companion is unused here"),
        dispatch: () => Effect.dieMessage("companion is unused here"),
      }),
      run: (effect, options) =>
        Effect.sync(() => {
          watcher = effect as Effect.Effect<unknown, unknown, never>
          watcherLabel = options?.label
        }),
      setPresentation: (presentation) =>
        Effect.sync(() => {
          presentations.push(presentation)
        }),
      setBoard: () => Effect.dieMessage("setBoard is unused here"),
      setIntake: () => Effect.dieMessage("setIntake is unused here"),
    }

    await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))
    expect(watcherLabel).toBe("poll the fleet")

    await Effect.runPromise(
      Effect.provide(
        Effect.gen(function* () {
          const fiber = yield* Effect.fork(watcher!)
          yield* TestClock.adjust("0 millis")
          yield* TestClock.adjust("150 seconds")
          yield* TestClock.adjust("300 seconds")
          yield* Fiber.interrupt(fiber)
        }),
        TestContext.TestContext,
      ) as Effect.Effect<void>,
    )

    // A stale rollup looks exactly like a fresh one, which is why the old
    // `catchAll(() => Effect.void)` was worse than a blank chip: the fleet
    // could have been unreachable for an hour and the region would still be
    // counting yesterday's pull requests.
    expect(presentations.map(({ status }) => status)).toEqual([
      { text: "Watching fleet", tone: "neutral" },
      { text: "poll failed ×1", tone: "warning" },
      { text: "poll failed ×2", tone: "warning" },
      { text: "poll failed ×3", tone: "critical" },
    ])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a healthy fleet poll is left to write its own status", () => {
  // The rollup is the poll's to say — the loop only ever overwrites it with
  // bad news, and hands it straight back on the first good poll.
  expect(fleetWatchStatus(0)).toEqual({
    text: "Watching fleet",
    tone: "neutral",
  })
})
