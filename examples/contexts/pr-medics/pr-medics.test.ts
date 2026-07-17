import { describe, expect, test } from "bun:test"
import {
  applyObservation,
  ciVerdict,
  classifyPullRequest,
  DEFAULT_WAKE_THRESHOLD,
  EMPTY_DEBOUNCE_STATE,
  fingerprint,
  nextSnapshotFailureCount,
  shouldWakeTriage,
  type PullRequestSnapshot,
} from "./pr-medics"
import {
  MEDIC_RELAY_SOURCE,
  MEDIC_REMOTE_SOURCE,
  STATUS_MARKER,
} from "./medic-programs"

const snapshot = (
  overrides: Partial<PullRequestSnapshot>,
): PullRequestSnapshot => ({
  number: 100,
  title: "example",
  isDraft: false,
  baseRefName: "main",
  mergeable: "MERGEABLE",
  reviewDecision: null,
  latestReviews: [],
  statusCheckRollup: [{ name: "ci", conclusion: "SUCCESS" }],
  ...overrides,
})

describe("classifyPullRequest", () => {
  test("failing CI is needs-fix", () => {
    const classified = classifyPullRequest(
      snapshot({ statusCheckRollup: [{ name: "ci", conclusion: "FAILURE" }] }),
    )
    expect(classified.bucket).toBe("needs-fix")
    expect(classified.failingChecks).toEqual(["ci"])
  })

  test("conflicts are needs-fix even with green CI", () => {
    expect(
      classifyPullRequest(snapshot({ mergeable: "CONFLICTING" })).bucket,
    ).toBe("needs-fix")
  })

  test("changes requested are needs-fix", () => {
    expect(
      classifyPullRequest(
        snapshot({
          latestReviews: [
            { author: { login: "alanpog" }, state: "CHANGES_REQUESTED" },
          ],
        }),
      ).bucket,
    ).toBe("needs-fix")
  })

  test("dual approval on green main-based PR is merge-ready", () => {
    expect(
      classifyPullRequest(
        snapshot({
          latestReviews: [
            { author: { login: "alanpog" }, state: "APPROVED" },
            { author: { login: "coderabbitai" }, state: "APPROVED" },
          ],
        }),
      ).bucket,
    ).toBe("merge-ready")
  })

  test("only the ADR gate failing is adr-approvals, left alone", () => {
    expect(
      classifyPullRequest(
        snapshot({
          statusCheckRollup: [
            { name: "ADR Approval Gate", conclusion: "FAILURE" },
          ],
        }),
      ).bucket,
    ).toBe("adr-approvals")
  })

  test("draft on a non-main base is stacked-draft", () => {
    expect(
      classifyPullRequest(
        snapshot({ isDraft: true, baseRefName: "feature/base" }),
      ).bucket,
    ).toBe("stacked-draft")
  })

  test("empty rollup is never read as green", () => {
    expect(ciVerdict([])).toBe("unknown")
    expect(
      classifyPullRequest(snapshot({ statusCheckRollup: [] })).bucket,
    ).toBe("waiting")
  })
})

describe("debounce", () => {
  test("a change must survive two consecutive polls", () => {
    const first = applyObservation(EMPTY_DEBOUNCE_STATE, "1", "a")
    expect(first.changed).toBe(false)
    const flap = applyObservation(first.state, "1", "b")
    expect(flap.changed).toBe(false)
    const back = applyObservation(flap.state, "1", "a")
    expect(back.changed).toBe(false)
    const drift = applyObservation(back.state, "1", "b")
    const confirmed = applyObservation(drift.state, "1", "b")
    expect(confirmed.changed).toBe(true)
  })

  test("fingerprint captures bucket, verdict, and failing checks", () => {
    const classified = classifyPullRequest(
      snapshot({ statusCheckRollup: [{ name: "ci", conclusion: "FAILURE" }] }),
    )
    expect(fingerprint(classified)).toBe("needs-fix ci=failing failing=[ci]")
  })
})

describe("wake path", () => {
  test("success resets the failure count", () => {
    expect(nextSnapshotFailureCount(2, true)).toBe(0)
    expect(nextSnapshotFailureCount(2, false)).toBe(3)
  })

  test("triage wakes exactly once, at the threshold", () => {
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD - 1)).toBe(false)
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD)).toBe(true)
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD + 1)).toBe(false)
  })
})

describe("medic programs", () => {
  test("remote script and relay agree on the status marker", () => {
    expect(MEDIC_REMOTE_SOURCE).toContain(`printf '${STATUS_MARKER.trim()} %s`)
    expect(MEDIC_RELAY_SOURCE).toContain(`const MARKER = "${STATUS_MARKER}"`)
  })

  test("remote script is read-only gh usage", () => {
    expect(MEDIC_REMOTE_SOURCE).toContain("gh pr view")
    expect(MEDIC_REMOTE_SOURCE).not.toContain("gh pr merge")
    expect(MEDIC_REMOTE_SOURCE).not.toContain("gh pr edit")
    expect(MEDIC_REMOTE_SOURCE).not.toContain("gh pr comment")
  })

  test("relay reads the capability from the session environment", () => {
    expect(MEDIC_RELAY_SOURCE).toContain("TEND_AGENT_CAPABILITY_FILE")
    expect(MEDIC_RELAY_SOURCE).toContain('"set-status"')
  })

  test("relay source parses as a bun program", () => {
    const transpiler = new Bun.Transpiler({ loader: "js" })
    expect(() => transpiler.transformSync(MEDIC_RELAY_SOURCE)).not.toThrow()
  })
})
