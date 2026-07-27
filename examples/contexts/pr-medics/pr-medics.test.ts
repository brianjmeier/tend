import { describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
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
import { MEDIC_PROGRAM_SOURCE } from "./medic-programs"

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

// Assembled rather than written out, so this file can hunt for the retired
// marker without becoming a hit itself.
const RETIRED_STATUS_MARKER = ["@tend", "status"].join("-")

describe("the medic program", () => {
  test("no status relay survives anywhere in the context directory", async () => {
    const entries = await readdir(import.meta.dir, { withFileTypes: true })
    const offenders: string[] = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const source = await readFile(join(import.meta.dir, entry.name), "utf8")
      if (source.includes(RETIRED_STATUS_MARKER)) offenders.push(entry.name)
    }
    expect(offenders).toEqual([])
  })

  test("it reports status through the native capability, with no ssh hop", () => {
    expect(MEDIC_PROGRAM_SOURCE).toContain("TEND_AGENT_CAPABILITY_FILE")
    expect(MEDIC_PROGRAM_SOURCE).toContain("/v1/agent/sessions/manage")
    expect(MEDIC_PROGRAM_SOURCE).toContain("set-status")
    expect(MEDIC_PROGRAM_SOURCE).not.toContain(RETIRED_STATUS_MARKER)
    expect(MEDIC_PROGRAM_SOURCE).not.toMatch(/\bssh\b/)
  })

  test("it is read-only gh usage", () => {
    expect(MEDIC_PROGRAM_SOURCE).toContain("gh pr view")
    expect(MEDIC_PROGRAM_SOURCE).not.toContain("gh pr merge")
    expect(MEDIC_PROGRAM_SOURCE).not.toContain("gh pr edit")
    expect(MEDIC_PROGRAM_SOURCE).not.toContain("gh pr comment")
  })

  test("it parses as a bash program", async () => {
    const directory = await mkdtemp(join(tmpdir(), "medic-parse-"))
    try {
      const path = join(directory, "medic.sh")
      await writeFile(path, MEDIC_PROGRAM_SOURCE, "utf8")
      const check = Bun.spawn(["bash", "-n", path], {
        stdout: "pipe",
        stderr: "pipe",
      })
      const stderr = await new Response(check.stderr).text()
      expect(stderr).toBe("")
      expect(await check.exited).toBe(0)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  /*
   * The program runs for real against a fake `gh` and a fake agent socket. It
   * is the only place the pieces meet: the capability file is parsed, curl
   * reaches the unix socket with the bearer token, and the status text — built
   * from GitHub-supplied check names — lands inside a JSON body this script
   * assembles by hand. A quote or a backslash escaping that string would be an
   * invisible failure: the daemon would reject the body and the pane would look
   * exactly the same, which is the shape of every bug this codebase has found.
   */
  test("it reaches the agent socket with a status that survives hostile check names", async () => {
    const directory = await mkdtemp(join(tmpdir(), "medic-"))
    const socketPath = join(directory, "a.sock")
    const requests: {
      readonly authorization: string | null
      readonly body: string
    }[] = []
    const server = Bun.serve({
      unix: socketPath,
      fetch: async (request) => {
        requests.push({
          authorization: request.headers.get("authorization"),
          body: await request.text(),
        })
        return new Response(JSON.stringify({ ok: true }), {
          headers: { "content-type": "application/json" },
        })
      },
    })
    try {
      const programPath = join(directory, "medic.sh")
      await writeFile(programPath, MEDIC_PROGRAM_SOURCE, "utf8")
      await writeFile(
        join(directory, "capability.json"),
        JSON.stringify({ socketPath, token: "medic-token" }),
        "utf8",
      )
      // A check name GitHub is free to hand back: a quote and a backslash,
      // either of which would escape the JSON string the program assembles.
      const hostileChecks = `ADR Approval Gate, "quoted \\ check"`
      // And a value long enough that the status must be cut to its bound.
      const longReview = `REVIEW_REQUIRED${"x".repeat(200)}`
      const ghPath = join(directory, "gh")
      await writeFile(
        ghPath,
        [
          "#!/usr/bin/env bash",
          `printf 'TITLE\\t%s\\n' 'a "quoted" title'`,
          `printf 'MERGEABLE\\t%s\\n' 'CONFLICTING'`,
          `printf 'REVIEW\\t%s\\n' ${JSON.stringify(longReview)}`,
          `printf 'FAILING\\t%s\\n' ${JSON.stringify(hostileChecks)}`,
          `printf 'PENDING\\t%s\\n' '0'`,
          "",
        ].join("\n"),
        "utf8",
      )
      await chmod(ghPath, 0o755)

      const medic = Bun.spawn(["bash", programPath, "owner/repo", "42"], {
        cwd: directory,
        env: {
          ...process.env,
          PATH: `${directory}:${process.env.PATH ?? ""}`,
          TEND_AGENT_CAPABILITY_FILE: join(directory, "capability.json"),
          TEND_MEDIC_HOLD_SECONDS: "0",
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      const stdout = await new Response(medic.stdout).text()
      expect(await medic.exited).toBe(0)
      expect(stdout).toContain("owner/repo #42")

      expect(requests.length).toBeGreaterThanOrEqual(2)
      for (const request of requests) {
        expect(request.authorization).toBe("Bearer medic-token")
        const payload = JSON.parse(request.body) as {
          action: string
          status: string
        }
        expect(payload.action).toBe("set-status")
        expect(payload.status.length).toBeLessThanOrEqual(160)
        expect(payload.status).not.toMatch(/["\\\x00-\x1f\x7f]/)
      }
      const last = JSON.parse(requests[requests.length - 1]!.body) as {
        status: string
      }
      expect(last.status).toContain("#42")
      expect(last.status).toContain("ci failing: ADR Approval Gate")
      expect(last.status).toContain("CONFLICTING")
      expect(last.status).toHaveLength(160)
    } finally {
      server.stop(true)
      await rm(directory, { recursive: true, force: true })
    }
  })
})
