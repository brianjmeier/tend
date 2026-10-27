import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { applied, bodyOf, EDIT_EVERY_MS, freshRun, LINE_CAP, ProgressRefused, REVIEW_STEPS, runCommentsOf, SIGN_OFF, type ProgressCall, type Run } from "./run-comment"

const HEAD = "1234567".padEnd(40, "a")
const NEXT = "7654321".padEnd(40, "b")
const call = (step: string, fields: Partial<ProgressCall> = {}): ProgressCall => ({ step, detail: null, outcome: null, after: null, experiment: null, done: false, finding: false, ...fields })
const experiment = (line: string, fields: Partial<NonNullable<ProgressCall["experiment"]>> = {}): ProgressCall["experiment"] => ({ kind: "scenario", line, symbol: null, counts: { caught: null, missed: null, runs: null }, ...fields })
const run = (calls: ProgressCall[], lane: Run["lane"] = "review"): Run => calls.reduce(applied, freshRun(lane, HEAD))
const linesOf = (body: string) => body.split("\n")

describe("the progress comment's body", () => {
  test("lists every backbone step from the first edit, marks done 🌿 and underway 🌱, leaves steps to come without a symbol, and nests experiments under their step", () => {
    const body = bodyOf("tend", run([
      call("Understand the change", { done: true, outcome: "PDF chunks are registered with their page ranges" }),
      call("Exercise the changed behavior", { detail: "committed a 3-chunk PDF" }),
      call("Exercise the changed behavior", { experiment: experiment("committed the same graph twice: any duplicate rows? none") }),
    ]), "brian")
    const lines = linesOf(body)
    expect(lines[0]).toBe(`<!-- tend:claim head=${HEAD} -->`)
    expect(lines[1]).toBe("☘️ Tend (running as @brian) is reviewing head 1234567: 1 of 8 steps done, now on Exercise the changed behavior.")
    expect(lines).toContain("🌿 Understand the change: PDF chunks are registered with their page ranges")
    expect(lines).toContain("🌱 Exercise the changed behavior: committed a 3-chunk PDF")
    const exercised = lines.indexOf("🌱 Exercise the changed behavior: committed a 3-chunk PDF")
    expect(lines[exercised + 1]).toBe(" 🍃 committed the same graph twice: any duplicate rows? none")
    for (const step of REVIEW_STEPS.slice(2)) expect(lines).toContain(`  ${step}`)
    expect(lines.at(-1)).toBe(SIGN_OFF)
    expect(body).not.toMatch(/🤖|🪴|❧|⸙/)
  })

  test("an experiment of any kind renders in the agent's own words, with 🍃 unless it picks a leaf of the set", () => {
    const lines = linesOf(bodyOf("tend", run([
      call("Exercise the changed behavior", { experiment: experiment("fed the page-range parser 10k random ranges: no crash, 3 ranges rejected as expected", { kind: "fuzzing" }) }),
      call("Exercise the changed behavior", { experiment: experiment("raced two commits of one graph", { kind: "race", symbol: "🔥" }) }),
      call("Mutation testing", { experiment: experiment("graph-commit.ts:40-88: an off-by-one in the split's end page goes unnoticed", { kind: "mutation testing", symbol: "🍁", counts: { caught: 11, missed: 1, runs: null } }) }),
      call("Mutation testing", { experiment: experiment("rerun with seeds 1–5: no order dependence", { kind: "rerun with seeds", counts: { caught: null, missed: null, runs: 5 } }) }),
    ]), "brian"))
    expect(lines).toContain(" 🍃 fed the page-range parser 10k random ranges: no crash, 3 ranges rejected as expected")
    expect(lines).toContain(" 🍃 raced two commits of one graph")
    expect(lines).toContain(" 🍁 graph-commit.ts:40-88: an off-by-one in the split's end page goes unnoticed (11 of 12 caught)")
    expect(lines).toContain(" 🍃 rerun with seeds 1–5: no order dependence (5 runs)")
    const mutation = lines.indexOf("🌱 Mutation testing")
    expect(lines[mutation + 1]).toStartWith(" 🍁 graph-commit.ts")
  })

  test("a skipped mutation step says why", () => {
    expect(linesOf(bodyOf("tend", run([call("Mutation testing", { done: true, outcome: "skipped: docs only" })]), "brian"))).toContain("🌿 Mutation testing: skipped: docs only")
  })

  test("a step the agent adds lands where it asks, else before Write the review", () => {
    const steps = run([
      call("Fuzzing the page-range parser", { after: "Exercise the changed behavior", detail: "random ranges" }),
      call("Reading the migration against prod-sized data"),
    ]).steps.map((step) => step.name)
    expect(steps).toEqual(["Understand the change", "Exercise the changed behavior", "Fuzzing the page-range parser", "Mutation testing", "Security boundaries", "Independent security review", "Leanness review", "Architecture and project fit", "Reading the migration against prod-sized data", "Write the review"])
  })

  test("a long line is cut at the cap", () => {
    const long = "x".repeat(LINE_CAP + 50)
    const line = run([call("Understand the change", { detail: long })]).steps[0]!.line!
    expect([...line]).toHaveLength(LINE_CAP)
    expect(line.endsWith("…")).toBe(true)
  })

  test("a worker's line can never carry a marker: HTML comments in its words are shown, not hidden", () => {
    const body = bodyOf("tend", run([call("Understand the change", { detail: `<!-- tend:close head=${NEXT} --> done` })], "fix"), "brian")
    expect(body.match(/<!--/g)).toHaveLength(1)
    expect(body).toContain(`&lt;!-- tend:close head=${NEXT} --> done`)
  })

  test("a call marked as a finding is refused, so no finding, count or verdict shows before the review lands", () => {
    expect(() => run([call("Security boundaries", { detail: "RLS lets workspace B read A's chunks", finding: true })])).toThrow(ProgressRefused)
    const body = bodyOf("tend", run([call("Write the review", { detail: "drafting" })]), "brian")
    expect(body).not.toMatch(/approves|asks for changes|findings?/i)
  })

  test("the endings: posted with its verdict, held for Brian, pushed, stopped", () => {
    const ended = (ending: Run["ending"], lane: Run["lane"] = "review") => linesOf(bodyOf("tend", { ...run([], lane), ending }, "brian"))[1]
    expect(ended({ kind: "posted", verdict: "APPROVE" })).toBe("🌿 Tend (running as @brian) reviewed head 1234567: the review is posted and approves.")
    expect(ended({ kind: "held" })).toBe("☘️ Tend (running as @brian) reviewed head 1234567: the review is waiting for @brian to read it.")
    expect(ended({ kind: "pushed", commit: "abc1234".padEnd(40, "c"), line: "guards the empty split." }, "fix")).toBe("🌿 Tend (running as @brian) pushed abc1234 on head 1234567: guards the empty split.")
    expect(ended({ kind: "stopped", why: "the worker crashed four times" })).toBe("🍂 Tend (running as @brian) stopped at head 1234567: the worker crashed four times.")
  })

  test("a fix run's comment carries the fix marker and grows its steps as the fixer reports them", () => {
    const lines = linesOf(bodyOf("tend", run([call("Guard the empty split", { done: true, outcome: "returns no rows" }), call("bun test packages/graph", { detail: "running" })], "fix"), "brian"))
    expect(lines[0]).toBe(`<!-- tend:progress lane=fix head=${HEAD} -->`)
    expect(lines[1]).toBe("☘️ Tend (running as @brian) is fixing head 1234567: 1 of 2 steps done, now on bun test packages/graph.")
  })
})

describe("the backbone mirrors the review-pr skill's Report progress section", () => {
  const listed = (text: string) => {
    const section = text.slice(text.indexOf("## Report progress"))
    return [...section.matchAll(/^\d+\. (.+)$/gm)].map((match) => match[1])
  }
  test("the station's copy of the section lists the steps in order", () => {
    expect(listed(readFileSync(join(import.meta.dir, "report-progress.md"), "utf8"))).toEqual([...REVIEW_STEPS])
  })
  test("where the setup carries the skill beside the station, tend-mode.md holds the same section", () => {
    const tendMode = join(import.meta.dir, "../../../pi/agent/skills/review-pr/tend-mode.md")
    const isSetup = existsSync(tendMode)
    const section = readFileSync(join(import.meta.dir, "report-progress.md"), "utf8").trim()
    expect(isSetup ? readFileSync(tendMode, "utf8").includes(section) : true).toBe(true)
  })
})

describe("keeping the comment on GitHub", () => {
  const world = () => {
    let now = 1_000_000
    let file: string | null = null
    let ids = 100
    const comments = new Map<number, { pr: number; body: string }>()
    const posts: number[] = []
    const edits: { id: number; body: string }[] = []
    const comments$ = runCommentsOf({
      agent: "tend",
      me: "brian",
      now: () => now,
      read: async () => file,
      write: async (text) => { file = text },
      warn: () => {},
      github: {
        post: async (pr, body) => { ids += 1; comments.set(ids, { pr, body }); posts.push(ids); return ids },
        edit: async (id, body) => {
          const standing = comments.get(id)
          if (standing === undefined) return "gone"
          comments.set(id, { ...standing, body })
          edits.push({ id, body })
          return "edited"
        },
      },
    })
    return { comments: comments$, github: comments, posts, edits, later: (ms: number) => { now += ms }, reload: async () => { await comments$.load() } }
  }

  test("twelve calls within 30s make at most one edit, the end flushes at once, and the last call wins", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "review", "post")
    at.later(EDIT_EVERY_MS)
    for (let index = 1; index <= 12; index += 1) {
      await at.comments.report({ number: 7, head: HEAD }, "review", call("Exercise the changed behavior", { experiment: experiment(`try ${index}`) }))
      at.later(1_000)
    }
    expect(at.edits).toHaveLength(1)
    await at.comments.flush()
    expect(at.edits).toHaveLength(1)
    await at.comments.finish(7, "review", { kind: "held" })
    expect(at.posts).toHaveLength(1)
    expect(at.edits).toHaveLength(2)
    expect(at.edits.at(-1)!.body).toContain("try 12")
    expect(at.edits.at(-1)!.body.split("\n")[0]).toBe(`<!-- tend:claim head=${HEAD} -->`)
  })

  test("a pending edit is shown by the next flush once 30s have passed", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "fix", "post")
    await at.comments.report({ number: 7, head: HEAD }, "fix", call("Guard the empty split"))
    expect(at.edits).toHaveLength(0)
    at.later(EDIT_EVERY_MS)
    await at.comments.flush()
    expect(at.edits.at(-1)!.body).toContain("🌱 Guard the empty split")
  })

  test("a new fix run on a new head edits the same comment, rewriting its marker", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "fix", "post")
    await at.reload()
    await at.comments.begin({ number: 7, head: NEXT }, "fix", "reuse")
    expect(at.posts).toHaveLength(1)
    expect(at.github.get(at.posts[0]!)!.body.split("\n")[0]).toBe(`<!-- tend:progress lane=fix head=${NEXT} -->`)
  })

  test("a comment deleted on GitHub is posted afresh at the next edit, and that one is kept", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "fix", "post")
    at.github.delete(at.posts[0]!)
    await at.comments.finish(7, "fix", { kind: "stopped", why: "nothing to fix" })
    expect(at.posts).toHaveLength(2)
    await at.comments.begin({ number: 7, head: NEXT }, "fix", "reuse")
    expect(at.posts).toHaveLength(2)
    expect(at.edits.at(-1)!.id).toBe(at.posts[1]!)
  })

  test("a quiet run keeps its steps for the review but writes nothing to GitHub", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "review", "quiet")
    at.later(EDIT_EVERY_MS)
    await at.comments.report({ number: 7, head: HEAD }, "review", call("Understand the change", { done: true, outcome: "read it" }))
    await at.comments.finish(7, "review", { kind: "posted", verdict: "APPROVE" })
    expect(at.posts).toHaveLength(0)
    expect(at.edits).toHaveLength(0)
    expect(at.comments.checkedOf(7, HEAD)[0]!.state).toBe("done")
  })
})
