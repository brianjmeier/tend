import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  applyObservation,
  buildFleetBoard,
  ciVerdict,
  classifyPullRequest,
  DEFAULT_WAKE_THRESHOLD,
  DISPATCH_WORST_ACTION_ID,
  EMPTY_DEBOUNCE_STATE,
  fingerprint,
  nextSnapshotFailureCount,
  shouldWakeTriage,
  type FleetBoardEntry,
  type PullRequestSnapshot,
} from "./pr-medics"
import { MEDIC_PROGRAM_SOURCE } from "./medic-programs"
// The compiler a context board is validated by, and the structural copy the pi
// `board_update` tool compiles with. `board-parity.test.ts` is the ratchet that
// keeps the two honest; this file asks both of them about one real board.
import { boardComponentTypes, compileBoardDocument } from "../../../src/board"
import { decodeArtifactDocument } from "../../../src/artifact"
import { compileBoardDocument as compileWithBoardUpdate } from "../../profiles/pi-personal-subscription/pi-extension"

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
    // Recursive on purpose: the directory is flat today, and a relay coming
    // back would most naturally come back inside a `scripts/` or `programs/`
    // subdirectory — which is exactly where a top-level-only scan would keep
    // reporting that nothing is wrong.
    const entries = await readdir(import.meta.dir, { recursive: true })
    const offenders: string[] = []
    for (const entry of entries) {
      const path = join(import.meta.dir, entry)
      if (!(await stat(path)).isFile()) continue
      const source = await readFile(path, "utf8")
      if (source.includes(RETIRED_STATUS_MARKER)) offenders.push(entry)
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

describe("the fleet board", () => {
  const entry = (
    overrides: Partial<PullRequestSnapshot>,
    medicSessionId?: string,
  ): FleetBoardEntry => ({
    pullRequest: classifyPullRequest(snapshot(overrides)),
    ...(medicSessionId === undefined ? {} : { medicSessionId }),
  })

  const failing = (number: number, checks: readonly string[]) => ({
    number,
    title: `pull request ${number}`,
    statusCheckRollup: checks.map((name) => ({ name, conclusion: "FAILURE" })),
  })

  const fleet: readonly FleetBoardEntry[] = [
    entry(failing(2862, ["ADR Approval Gate", "unit"]), "session-2862"),
    entry(failing(2871, ["typecheck"])),
    entry({
      number: 2880,
      latestReviews: [
        { author: { login: "alanpog" }, state: "APPROVED" },
        { author: { login: "coderabbitai" }, state: "APPROVED" },
      ],
    }),
    entry({ number: 2884, isDraft: true, baseRefName: "feature/base" }),
  ]

  test("it compiles through the daemon compiler and the board_update compiler alike", () => {
    const components = buildFleetBoard(fleet, true)
    const compiled = compileBoardDocument(components)
    expect(compileWithBoardUpdate(components)).toEqual(compiled)
    expect(compiled.rootComponentId).toBe("root")
  })

  test("every medic out on a PR becomes a live reference the renderer resolves", () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    const references = compiled.components.filter(
      (component) => component.type === "session-ref",
    )
    expect(references.map((component) => component.properties?.sessionId)).toEqual([
      "session-2862",
    ])
    const groups = compiled.components.filter(
      (component) => component.type === "group",
    )
    expect(groups.map((component) => component.properties?.title)).toEqual([
      "#2862 — pull request 2862",
    ])
  })

  test("the failing checks arrive as a machine-print receipt", () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    const pins = compiled.components.filter(
      (component) => component.type === "pin",
    )
    expect(pins).toHaveLength(1)
    expect(pins[0]?.properties?.text).toBe("ADR Approval Gate, unit")
  })

  test("the PRs no medic is on are one plan, whatever the fleet's shape", () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    const plans = compiled.components.filter(
      (component) => component.type === "plan",
    )
    expect(plans).toHaveLength(1)
    const items = plans[0]?.properties?.items as readonly {
      text: string
      state: string
    }[]
    expect(items.map((item) => item.text)).toEqual([
      "#2871 needs-fix",
      "#2880 merge-ready",
      "#2884 stacked-draft",
    ])
    // A draft stacked on another branch is deliberately left alone.
    expect(items[2]?.state).toBe("crossed")
  })

  test("it asks for a medic only when one could actually be dispatched", () => {
    const asking = compileBoardDocument(buildFleetBoard(fleet, true))
    const ask = asking.components.find(
      (component) => component.type === "ask",
    )
    expect(ask?.properties?.question).toContain("#2871")
    expect(ask?.properties?.actions).toEqual([
      { id: DISPATCH_WORST_ACTION_ID, label: "dispatch a medic" },
    ])

    const full = compileBoardDocument(buildFleetBoard(fleet, false))
    expect(
      full.components.some((component) => component.type === "ask"),
    ).toBe(false)
  })

  test("an empty fleet still says so in the author's own hand", () => {
    const compiled = compileBoardDocument(buildFleetBoard([], true))
    const notes = compiled.components.filter(
      (component) => component.type === "note",
    )
    expect(notes.length).toBeGreaterThanOrEqual(1)
    expect(
      compiled.components.some((component) => component.type === "ask"),
    ).toBe(false)
  })

  /*
   * A `plan` takes at most 64 items and a board at most 512 components, and
   * both throw rather than truncate. A fleet is whatever GitHub returns, so a
   * board that compiles for four PRs and refuses for eighty would fail inside
   * the watcher's catch-all — the canvas would just stop updating.
   */
  test("a fleet far past the vocabulary's bounds compiles, and says what it left out", async () => {
    const crowd = Array.from({ length: 200 }, (_, index) =>
      index % 2 === 0
        ? entry(failing(3000 + index, ["unit"]), `session-${index}`)
        : entry(failing(3000 + index, ["unit"])),
    )
    const components = buildFleetBoard(crowd, true)
    const compiled = compileBoardDocument(components)
    // Compiling is only half of setBoard: the document is then decoded through
    // the artifact schema, which counts the root the compiler does not.
    await Effect.runPromise(decodeArtifactDocument(compiled))
    const groups = compiled.components.filter((c) => c.type === "group")
    expect(groups).toHaveLength(24)
    const plan = compiled.components.find((c) => c.type === "plan")
    const items = plan?.properties?.items as readonly { text: string }[]
    expect(items).toHaveLength(64)
    expect(items[63]?.text).toBe("…and 37 more, not shown")
    expect(
      compiled.components.some(
        (c) =>
          c.type === "note" &&
          String(c.properties?.text).includes("76 more medics out"),
      ),
    ).toBe(true)
  })

  test("nothing on it names a workflow concept", () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    for (const component of compiled.components) {
      expect(
        component.id === "root" || boardComponentTypes.has(component.type),
      ).toBe(true)
    }
  })
})

/*
 * pr-fleet and pr-medics are siblings, not copies. They descend from one
 * workflow and have deliberately diverged: pr-fleet routes fixes by complexity,
 * pr-medics dropped that and grew a wake path and a medic cap. The handoff calls
 * them "ungoverned, with no ratchet", and bug 4 was exactly what that costs —
 * each copy holding a fix the other lacked, in a file with a shared ancestor and
 * nothing watching.
 *
 * A parity ratchet would be wrong: it would forbid the divergence that is the
 * point of having two examples. But their PURE CORE is byte-identical today,
 * measured rather than assumed, and that is the part where a one-sided fix is a
 * silent bug rather than a feature. So the identical stay identical, and the one
 * that legitimately differs is named here rather than left to be discovered.
 */
describe("the pr-fleet/pr-medics shared core", () => {
  const sharedPureFunctions = [
    "ciVerdict",
    "failingCheckNames",
    "applyObservation",
    "fingerprint",
  ] as const

  // Deliberately NOT in the list above. pr-fleet's returns a `complexity` for
  // its model routing; pr-medics dropped that when it dropped the routing.
  const sanctionedDivergence = ["classifyPullRequest"] as const

  const bodyOf = (source: string, name: string): string => {
    const from = source.indexOf(`export const ${name} = `)
    if (from < 0) throw new Error(`neither fork still exports ${name}`)
    const end = source.indexOf("\n}", from)
    const body = source.slice(from, end < 0 ? undefined : end + 2)
    // Comments are not the contract — a fork may explain itself differently.
    return body
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("//"))
      .join("\n")
      .trim()
  }

  test("every function the two forks share is still byte-identical", async () => {
    const medics = await readFile(join(import.meta.dir, "pr-medics.ts"), "utf8")
    const fleet = await readFile(
      join(import.meta.dir, "..", "pr-fleet", "pr-fleet.ts"),
      "utf8",
    )
    for (const name of sharedPureFunctions) {
      const drifted = bodyOf(medics, name) !== bodyOf(fleet, name)
      expect({
        name,
        drifted,
        fix: "these two drifted; either port the fix or move the function to the exception list",
      }).toEqual({
        name,
        drifted: false,
        fix: "these two drifted; either port the fix or move the function to the exception list",
      })
    }
  })

  test("the sanctioned divergence is still a divergence", async () => {
    // If these converge, the exception has become a lie and the function should
    // move into the guarded list — where a later one-sided fix would be caught.
    const medics = await readFile(join(import.meta.dir, "pr-medics.ts"), "utf8")
    const fleet = await readFile(
      join(import.meta.dir, "..", "pr-fleet", "pr-fleet.ts"),
      "utf8",
    )
    for (const name of sanctionedDivergence) {
      expect({ name, differs: bodyOf(medics, name) !== bodyOf(fleet, name) }).toEqual({
        name,
        differs: true,
      })
    }
  })
})
