import { describe, expect, test } from "bun:test"
import {
  applyObservation,
  ciVerdict,
  classifyPullRequest,
  EMPTY_DEBOUNCE_STATE,
  failingCheckNames,
  fingerprint,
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
