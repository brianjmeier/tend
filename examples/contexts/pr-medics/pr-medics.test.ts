import { describe, expect, test } from "bun:test"
import { Effect, Fiber, TestClock, TestContext } from "effect"
import type {
  ContextPresentation,
  ContextToolkit,
  SessionView,
} from "../../../src/index"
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
  EMPTY_DEBOUNCE_STATE,
  createPrMedicsContextDefinition,
  fingerprint,
  shouldWakeTriage,
  snapshotFailureStatus,
  type FleetBoardEntry,
  type PullRequestSnapshot,
} from "./pr-medics"
import { MEDIC_PROGRAM_SOURCE } from "./medic-programs"
// The compiler a context board is validated by. The pi profile no longer
// compiles components at all — its board_update speaks canvas elements, and
// `board-parity.test.ts` now ratchets the element grammar instead — so this
// file asks only the daemon compiler about the fleet board.
import {
  boardComponentTypes,
  compileBoardDocument,
  isCanvasElementList,
  maximumCanvasElements,
} from "../../../src/board"
import { decodeArtifactDocument } from "../../../src/artifact"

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
  test("triage wakes exactly once, at the threshold", () => {
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD - 1)).toBe(false)
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD)).toBe(true)
    expect(shouldWakeTriage(DEFAULT_WAKE_THRESHOLD + 1)).toBe(false)
  })

  test("the first bad snapshot warns, and says nothing about triage", () => {
    expect(snapshotFailureStatus(1, false)).toEqual({
      text: "snapshot failing ×1",
      tone: "warning",
    })
  })

  test("the threshold turns the chip red and says a session was woken", () => {
    expect(snapshotFailureStatus(DEFAULT_WAKE_THRESHOLD, true)).toEqual({
      text: `snapshot failing ×${DEFAULT_WAKE_THRESHOLD} — triage dispatched`,
      tone: "critical",
    })
  })

  test("past the threshold it stays red, and stops claiming a fresh dispatch", () => {
    expect(snapshotFailureStatus(DEFAULT_WAKE_THRESHOLD + 1, false)).toEqual({
      text: `snapshot failing ×${DEFAULT_WAKE_THRESHOLD + 1}`,
      tone: "critical",
    })
  })

  test("a wedged snapshot warns, goes red at the threshold, and wakes one session", async () => {
    const stateDirectory = await mkdtemp(join(tmpdir(), "tend-pr-medics-"))
    const presentations: ContextPresentation[] = []
    const displayNames: string[] = []
    let created = 0
    let watcher: Effect.Effect<unknown, unknown, never> | undefined
    let watcherLabel: string | undefined

    try {
      const definition = createPrMedicsContextDefinition({
        repository: "brianjmeier/michiadas",
        reviewerPool: ["brianjmeier"],
        stateDirectory,
        pollInterval: "150 seconds",
        command: {
          run: () => Effect.fail(new Error("gh: could not resolve host")),
        },
      })
      const session = (id: string): SessionView => ({
        id,
        attachmentId: `tend-${id}`,
        contextId: "pr-medics",
        archived: false,
      })
      const toolkit: ContextToolkit = {
        sessions: {
          archive: () => Effect.dieMessage("archive is unused here"),
          create: () =>
            Effect.sync(() => session(`triage-${(created += 1)}`)),
          inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
          restore: () => Effect.dieMessage("restore is unused here"),
          revive: () => Effect.dieMessage("revive is unused here"),
          sendInput: () => Effect.dieMessage("sendInput is unused here"),
          setDisplayName: ({ displayName }) =>
            Effect.sync(() => {
              displayNames.push(displayName ?? "")
              return session("triage-1")
            }),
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
        setBoard: () => Effect.void,
        setIntake: () => Effect.dieMessage("setIntake is unused here"),
      }

      await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))
      expect(watcherLabel).toBe("snapshot the fleet")

      await Effect.runPromise(
        Effect.provide(
          Effect.gen(function* () {
            const fiber = yield* Effect.fork(watcher!)
            yield* TestClock.adjust("0 millis")
            yield* TestClock.adjust("150 seconds")
            yield* TestClock.adjust("300 seconds")
            yield* TestClock.adjust("300 seconds")
            yield* Fiber.interrupt(fiber)
          }),
          TestContext.TestContext,
        ) as Effect.Effect<void>,
      )

      expect(presentations.map(({ status }) => status?.text)).toEqual([
        "watching fleet",
        "snapshot failing ×1",
        "snapshot failing ×2",
        `snapshot failing ×${DEFAULT_WAKE_THRESHOLD} — triage dispatched`,
        `snapshot failing ×${DEFAULT_WAKE_THRESHOLD + 1}`,
      ])
      // Once, at the threshold — not once per interval for as long as the
      // outage lasts. The count now lives in the loop, so the "exactly once"
      // rule is the same rule it always was, asked of a number this context
      // no longer keeps itself.
      expect(created).toBe(1)
      expect(displayNames).toEqual(["triage: fleet watcher"])
    } finally {
      await rm(stateDirectory, { recursive: true, force: true })
    }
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

  /** The drawing itself, read back off the one component the board is. */
  const drawing = (
    entries: readonly FleetBoardEntry[],
    canDispatch = false,
  ): readonly Readonly<Record<string, unknown>>[] => {
    const components = buildFleetBoard(entries, canDispatch)
    expect(components.map((component) => component.type)).toEqual(["canvas"])
    return components[0]?.properties?.elements as readonly Readonly<
      Record<string, unknown>
    >[]
  }

  const words = (
    elements: readonly Readonly<Record<string, unknown>>[],
  ): string[] =>
    elements
      .filter((element) => element.kind === "text")
      .map((element) => String(element.text))

  test("it compiles through the daemon compiler and decodes as a document", async () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    expect(compiled.rootComponentId).toBe("root")
    // Compiling is only half of setBoard: the document is then decoded through
    // the artifact schema, which counts the root the compiler does not.
    await Effect.runPromise(decodeArtifactDocument(compiled))
  })

  test("every PR gets a box, labelled with its number and title", () => {
    const elements = drawing(fleet)
    const boxes = elements.filter((element) => element.kind === "rect")
    expect(boxes).toHaveLength(4)
    // One row per PR, top to bottom, and no two rows in the same place.
    expect(new Set(boxes.map((box) => Number(box.y))).size).toBe(4)
    expect(
      words(elements).filter((line) => line.startsWith("#")),
    ).toEqual([
      "#2862 pull request 2862",
      "#2871 pull request 2871",
      "#2880 example",
      "#2884 example",
    ])
  })

  test("a PR's state is drawn as its ink, not spelled out as a type", () => {
    const elements = drawing(fleet, true)
    const inkOf = (number: number): string | undefined =>
      elements.find(
        (element) =>
          element.kind === "text" &&
          String(element.text).startsWith(`#${number} `),
      )?.color as string | undefined
    // needs-fix is red, merge-ready is green, a stacked draft is plain ink.
    expect(inkOf(2862)).toBe("#b3372f")
    expect(inkOf(2871)).toBe("#b3372f")
    expect(inkOf(2880)).toBe("#2f7d44")
    expect(inkOf(2884)).toBe("#1a1a1a")
  })

  test("the failing checks print, and the reason is handwritten", () => {
    const elements = drawing(fleet, true)
    const receipt = elements.find(
      (element) => element.text === "ADR Approval Gate, unit",
    )
    expect(receipt?.mono).toBe(true)
    expect(receipt?.color).toBe("#b3372f")
    // A PR whose CI is green has no receipt to print, so it says why in the
    // author's own hand — same element kind, the other voice.
    const reason = elements.find(
      (element) => element.text === "merge-ready — ci green",
    )
    expect(reason).toBeDefined()
    expect(reason?.mono).toBeUndefined()
  })

  test("the medic on a PR is named on its row, in the machine's voice", () => {
    const elements = drawing(fleet, true)
    const medic = elements.find((element) =>
      String(element.text ?? "").startsWith("medic "),
    )
    expect(medic?.text).toBe("medic session-2862")
    expect(medic?.mono).toBe(true)
    // The medics are drawn first, so the row a reader checks on is at the top.
    const boxes = elements.filter((element) => element.kind === "rect")
    expect(Number(medic?.y)).toBeLessThan(Number(boxes[1]?.y))
  })

  test("it draws the question only when a medic could actually be dispatched", () => {
    const asking = words(drawing(fleet, true))
    expect(
      asking.some(
        (line) => line.startsWith("#2871 needs a fix") && line.endsWith("send one?"),
      ),
    ).toBe(true)

    const full = words(drawing(fleet, false))
    expect(full.some((line) => line.includes("send one?"))).toBe(false)
  })

  test("an empty fleet still says so in the author's own hand", () => {
    const elements = drawing([], true)
    expect(words(elements)).toEqual(["nothing open — the fleet is quiet"])
    expect(elements.every((element) => element.mono === undefined)).toBe(true)
  })

  /*
   * A canvas holds at most 256 elements and refuses rather than truncates. A
   * fleet is whatever GitHub returns, so a board that compiles for four PRs and
   * refuses for eighty would fail inside the watcher's catch-all — the board
   * would just stop updating.
   */
  test("a fleet far past the grammar's bounds draws, and says what it left out", async () => {
    const crowd = Array.from({ length: 200 }, (_, index) =>
      index % 2 === 0
        ? entry(failing(3000 + index, ["unit"]), `session-${index}`)
        : entry(failing(3000 + index, ["unit"])),
    )
    const elements = drawing(crowd, true)
    expect(isCanvasElementList(elements as never)).toBe(true)
    expect(elements.length).toBeLessThanOrEqual(maximumCanvasElements)
    expect(
      elements.filter((element) => element.kind === "rect"),
    ).toHaveLength(48)
    expect(words(elements)).toContain("…and 152 more open, not drawn")
    await Effect.runPromise(
      decodeArtifactDocument(compileBoardDocument(buildFleetBoard(crowd, true))),
    )
  })

  test("the same fleet draws the same board, element for element", () => {
    expect(JSON.stringify(buildFleetBoard(fleet, true))).toBe(
      JSON.stringify(buildFleetBoard(fleet, true)),
    )
  })

  test("nothing on it names a workflow concept", () => {
    const compiled = compileBoardDocument(buildFleetBoard(fleet, true))
    for (const component of compiled.components) {
      expect(
        component.id === "root" || boardComponentTypes.has(component.type),
      ).toBe(true)
    }
    // Every mark is geometry the grammar admits — no element kind, and no
    // property on one, says "pull request".
    expect(isCanvasElementList(drawing(fleet, true) as never)).toBe(true)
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
