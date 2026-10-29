import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { applied, bodyOf, EDIT_EVERY_MS, freshRun, LEAVES, LINE_CAP, LOADING_PHRASES, phraseOf, ProgressRefused, REVIEW_STEPS, runCommentsOf, closingOf, CLOSING_VERBS, signOffOf, SIGN_OFFS, type ProgressCall, type Run } from "./run-comment"

const HEAD = "1234567".padEnd(40, "a")
const NEXT = "7654321".padEnd(40, "b")
const call = (step: string, fields: Partial<ProgressCall> = {}): ProgressCall => ({ step, detail: null, outcome: null, after: null, experiment: null, done: false, finding: false, ...fields })
const experiment = (line: string, fields: Partial<NonNullable<ProgressCall["experiment"]>> = {}): ProgressCall["experiment"] => ({ kind: "scenario", line, symbol: null, counts: { caught: null, missed: null, runs: null }, ...fields })
const run = (calls: ProgressCall[], lane: Run["lane"] = "review"): Run => calls.reduce(applied, freshRun(lane, HEAD))
const linesOf = (body: string) => body.split("\n")

const TALLY = /^🌱 Tend is (.+) in head 1234567 · (\d+) of (\d+) steps$/
const LEAF_SYMBOLS: readonly string[] = [LEAVES.done, LEAVES.underway, LEAVES.experiment, LEAVES.stopped, LEAVES.mutation]
const leavesIn = (text: string) => [...text].filter((char) => LEAF_SYMBOLS.includes(char) || char === "☘").length
const beforeClosing = (body: string) => linesOf(body).slice(0, -1).join("\n")

describe("the progress comment's body", () => {
  test("while running, only the header carries a leaf: steps are plain, steps to come are left to the tally, experiments sit under their step", () => {
    const body = bodyOf("tend", run([
      call("Understand the change", { done: true, outcome: "PDF chunks are registered with their page ranges" }),
      call("Exercise the changed behavior", { detail: "committed a 3-chunk PDF" }),
      call("Exercise the changed behavior", { experiment: experiment("committed the same graph twice: any duplicate rows? none") }),
    ]), "brian", 0)
    const lines = linesOf(body)
    expect(lines[0]).toBe(`<!-- tend:claim head=${HEAD} -->`)
    const tally = lines[1]!.match(TALLY)
    expect(tally).not.toBeNull()
    expect(LOADING_PHRASES).toContain(tally![1]!)
    expect([tally![2], tally![3]]).toEqual(["1", "8"])
    expect(lines).toContain("Understand the change: PDF chunks are registered with their page ranges")
    const exercised = lines.indexOf("Exercise the changed behavior: committed a 3-chunk PDF")
    expect(lines[exercised + 1]).toBe("🍃 committed the same graph twice: any duplicate rows? none")
    for (const step of REVIEW_STEPS.slice(2)) expect(body).not.toContain(step)
    expect(body).not.toContain("Bye for now")
    expect(body).not.toContain(LEAVES.wind)
    expect(body).not.toMatch(/🤖|🪴|❧|⸙/)
  })

  test("a finished comment has exactly one leaf before its sign-off when no experiment, mutation or stop happened", () => {
    const body = bodyOf("tend", { ...run([
      ...REVIEW_STEPS.slice(0, 2).map((step) => call(step, { done: true, outcome: "read it" })),
      ...REVIEW_STEPS.slice(2, -1).map((step) => call(step, { done: true, outcome: "skipped: nothing changed since 53dc69d" })),
      call("Write the review", { done: true, outcome: "filed" }),
    ]), ending: { kind: "posted", verdict: "APPROVE" } }, "brian", 3)
    expect(leavesIn(beforeClosing(body))).toBe(1)
    expect(body).not.toContain("Write the review")
  })

  test("skipped steps fold into one Not rerun line with their shared reason, each keeping its own note", () => {
    const lines = linesOf(bodyOf("tend", run([
      call("Understand the change", { done: true, outcome: "a rebase onto main only" }),
      call("Mutation testing", { done: true, outcome: "skipped: nothing changed since 53dc69d (14/15 caught there)" }),
      call("Security boundaries", { done: true, outcome: "not rerun: nothing changed since 53dc69d" }),
      call("Leanness review", { done: true, outcome: "unchanged since 53dc69d" }),
    ]), "brian", 0))
    expect(lines.filter((line) => line.startsWith("Not rerun"))).toEqual(["Not rerun, nothing changed since 53dc69d: mutation testing (14/15 caught there), security boundaries, leanness review."])
    expect(lines.join("\n")).not.toMatch(/skipped|Mutation testing|Security boundaries/)
  })

  test("an experiment of any kind renders in the agent's own words: 🍃 for an experiment, 🍁 for mutation, 🍂 for a stop, and any other symbol shows as 🍃", () => {
    const lines = linesOf(bodyOf("tend", run([
      call("Exercise the changed behavior", { experiment: experiment("fed the page-range parser 10k random ranges: no crash, 3 ranges rejected as expected", { kind: "fuzzing" }) }),
      call("Exercise the changed behavior", { experiment: experiment("raced two commits of one graph", { kind: "race", symbol: "🌿" }) }),
      call("Exercise the changed behavior", { experiment: experiment("the replay harness would not start", { kind: "replay", symbol: "🍂" }) }),
      call("Mutation testing", { experiment: experiment("graph-commit.ts:40-88: an off-by-one in the split's end page goes unnoticed", { kind: "mutation testing", symbol: "🍁", counts: { caught: 11, missed: 1, runs: null } }) }),
      call("Mutation testing", { experiment: experiment("rerun with seeds 1–5: no order dependence", { kind: "rerun with seeds", counts: { caught: null, missed: null, runs: 5 } }) }),
    ]), "brian", 0))
    expect(lines).toContain("🍃 fed the page-range parser 10k random ranges: no crash, 3 ranges rejected as expected")
    expect(lines).toContain("🍃 raced two commits of one graph")
    expect(lines).toContain("🍂 the replay harness would not start")
    expect(lines).toContain("🍁 graph-commit.ts:40-88: an off-by-one in the split's end page goes unnoticed (11 of 12 caught)")
    expect(lines).toContain("🍃 rerun with seeds 1–5: no order dependence (5 runs)")
    const mutation = lines.indexOf("Mutation testing")
    expect(lines[mutation + 1]).toStartWith("🍁 graph-commit.ts")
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
    const body = bodyOf("tend", run([call("Understand the change", { detail: `<!-- tend:close head=${NEXT} --> done` })], "fix"), "brian", 0)
    expect(body.match(/<!--/g)).toHaveLength(1)
    expect(body).toContain(`&lt;!-- tend:close head=${NEXT} --> done`)
  })

  test("a call marked as a finding is refused, so no finding, count or verdict shows before the review lands", () => {
    expect(() => run([call("Security boundaries", { detail: "RLS lets workspace B read A's chunks", finding: true })])).toThrow(ProgressRefused)
    const body = bodyOf("tend", run([call("Write the review", { detail: "drafting" })]), "brian", 0)
    expect(body).not.toMatch(/approves|asks for changes|findings?/i)
  })

  test("the endings: posted with its verdict, held for Brian, pushed, prepared, stopped", () => {
    const ended = (ending: Run["ending"], lane: Run["lane"] = "review") => linesOf(bodyOf("tend", { ...run([], lane), ending }, "brian", 0))[1]
    expect(ended({ kind: "posted", verdict: "APPROVE" })).toBe("🌿 Tend reviewed head 1234567 and approves.")
    expect(ended({ kind: "posted", verdict: "REQUEST_CHANGES" })).toBe("🌿 Tend reviewed head 1234567 and asks for changes.")
    expect(ended({ kind: "held" })).toBe("☘️ Tend reviewed head 1234567: the review is waiting for @brian to read it.")
    expect(ended({ kind: "pushed", commit: "abc1234".padEnd(40, "c"), line: "guards the empty split." }, "fix")).toBe("🌿 Tend pushed abc1234 on head 1234567: guards the empty split.")
    expect(ended({ kind: "prepared", line: "guards the empty split" }, "fix")).toBe("☘️ Tend prepared a fix on head 1234567, waiting for @brian to push it: guards the empty split.")
    expect(ended({ kind: "stopped", why: "the worker crashed four times" })).toBe("🍂 Tend stopped at head 1234567: the worker crashed four times.")
  })

  test("a fix run's comment carries the fix marker and grows its steps as the fixer reports them", () => {
    const lines = linesOf(bodyOf("tend", run([call("Guard the empty split", { done: true, outcome: "returns no rows" }), call("bun test packages/graph", { detail: "running" })], "fix"), "brian", 0))
    expect(lines[0]).toBe(`<!-- tend:progress lane=fix head=${HEAD} -->`)
    expect(lines[1]).toMatch(/^🌱 Tend is .+ in head 1234567 · 1 of 2 steps$/)
    expect(lines).toContain("Guard the empty split: returns no rows")
    expect(lines).toContain("bun test packages/graph: running")
  })
})

describe("the words change from comment to comment, never from render to render", () => {
  const heads = Array.from({ length: 40 }, (_, index) => index.toString(16).padStart(7, "0").padEnd(40, "d"))

  test("the loading phrase is the same for the same head and edit, differs between consecutive edits, and always comes from the list", () => {
    for (const head of heads) {
      for (let edit = 0; edit < 12; edit += 1) {
        expect(LOADING_PHRASES).toContain(phraseOf(head, edit))
        expect(phraseOf(head, edit)).toBe(phraseOf(head, edit))
        expect(phraseOf(head, edit + 1)).not.toBe(phraseOf(head, edit))
      }
    }
    expect(new Set(heads.map((head) => phraseOf(head, 0))).size).toBeGreaterThan(1)
  })

  test("the sign-off is the same for the same comment, always ༄ moving leaves from the list, and varies across comments", () => {
    for (const head of heads) {
      expect(SIGN_OFFS).toContain(signOffOf(head))
      expect(signOffOf(head)).toBe(signOffOf(head))
      expect(signOffOf(head)).toContain(LEAVES.wind)
    }
    expect(new Set(heads.map(signOffOf)).size).toBeGreaterThan(1)
  })
})

describe("a finished comment says goodbye; a running one does not", () => {
  const CLOSING = new RegExp(`^Bye for now, I'll (${CLOSING_VERBS.join("|")}) away (${SIGN_OFFS.join("|")})$`, "u")
  const endings: Run["ending"][] = [
    { kind: "posted", verdict: "APPROVE" },
    { kind: "posted", verdict: "REQUEST_CHANGES" },
    { kind: "held" },
    { kind: "pushed", commit: NEXT, line: "guarded it" },
    { kind: "prepared", line: "guarded it" },
    { kind: "stopped", why: "the worker crashed" },
  ]
  const heads = Array.from({ length: 30 }, (_, index) => index.toString(16).padStart(7, "0").padEnd(40, "e"))

  test("every finished comment's last line is Bye for now, I'll <listed verb> away <listed sign-off>, the same each render", () => {
    for (const head of heads) {
      for (const ending of endings) {
        const finished = { ...freshRun("review", head), ending }
        const last = linesOf(bodyOf("tend", finished, "brian", 3)).at(-1)!
        expect(last).toMatch(CLOSING)
        expect(linesOf(bodyOf("tend", finished, "brian", 3)).at(-1)).toBe(last)
      }
    }
    expect(new Set(heads.map((head) => closingOf(head).split(" ")[4])).size).toBeGreaterThan(1)
  })

  test("a running comment has no closing line", () => {
    for (const head of heads) expect(bodyOf("tend", freshRun("review", head), "brian", 2)).not.toContain("Bye for now")
  })
})

describe("the approved examples", () => {
  const sha = (seven: string) => seven.padEnd(40, "0")
  const shown = (body: string) => linesOf(body).slice(1).filter((line) => line !== "")

  test("running: the phrase, the head and the tally, then plain lines and the experiment underway", () => {
    const head = sha("71641ea")
    const body = bodyOf("tend", [
      call("Understand the change", { done: true, outcome: "a rebase onto main only; the commit's content is unchanged." }),
      call("Exercise the changed behavior", { done: true, outcome: "the broker test passes on the rebased head" }),
      call("Mutation testing", { done: true, outcome: "not rerun: nothing changed since 53dc69d" }),
      call("Looking for stand-in tables", { after: "Exercise the changed behavior", experiment: experiment("Looking for anything rebased in from main that still uses the stand-in table…") }),
    ].reduce(applied, freshRun("review", head)), "brian", 0)
    const lines = shown(body)
    expect(lines[0]).toBe(`🌱 Tend is ${phraseOf(head, 0)} in head 71641ea · 3 of 9 steps`)
    expect(lines).toContain("Understand the change: a rebase onto main only; the commit's content is unchanged.")
    expect(lines).toContain("🍃 Looking for anything rebased in from main that still uses the stand-in table…")
  })

  test("a finished re-review", () => {
    const head = sha("71641ea")
    const body = bodyOf("tend", { ...[
      call("Understand the change", { done: true, outcome: "a rebase onto main only; the commit's content is unchanged." }),
      call("Exercise the changed behavior", { experiment: experiment("Looked for anything rebased in from main that still uses the stand-in table: only the broker test, which this PR already moves.") }),
      call("Exercise the changed behavior", { done: true, outcome: "the broker test passes on the rebased head" }),
      call("Mutation testing", { done: true, outcome: "not rerun: nothing changed since 53dc69d (14/15 caught there)" }),
      call("Security boundaries", { done: true, outcome: "not rerun: nothing changed since 53dc69d" }),
      call("Independent security review", { done: true, outcome: "not rerun: nothing changed since 53dc69d" }),
      call("Leanness review", { done: true, outcome: "not rerun: nothing changed since 53dc69d" }),
      call("Architecture and project fit", { done: true, outcome: "unchanged since 53dc69d" }),
      call("Write the review", { done: true, outcome: "filed" }),
    ].reduce(applied, freshRun("review", head)), ending: { kind: "posted", verdict: "APPROVE" } }, "brian", 4)
    expect(shown(body)).toEqual([
      "🌿 Tend reviewed head 71641ea and approves.",
      "Understand the change: a rebase onto main only; the commit's content is unchanged.",
      "Exercise the changed behavior: the broker test passes on the rebased head",
      "🍃 Looked for anything rebased in from main that still uses the stand-in table: only the broker test, which this PR already moves.",
      "Not rerun, nothing changed since 53dc69d: mutation testing (14/15 caught there), security boundaries, independent security review, leanness review, architecture and project fit.",
      closingOf(`<!-- tend:claim head=${head} -->`),
    ])
  })

  test("a full review that asks for changes", () => {
    const head = sha("9c2e1d4")
    const body = bodyOf("tend", { ...[
      call("Understand the change", { done: true, outcome: "the ID parser now accepts tenant-scoped IDs" }),
      call("Exercise the changed behavior", { experiment: experiment("Fuzzed the ID parser with 2,000 shapes: two malformed IDs pass as valid (below).", { kind: "fuzzing" }) }),
      call("Exercise the changed behavior", { done: true, outcome: "parsed every ID in the fixtures" }),
      call("Mutation testing", { done: true, outcome: "11 of 14 caught; the three that lived are all in the tenant check." }),
      call("Security boundaries", { done: true, outcome: "the tenant check runs before every read" }),
      call("Independent security review", { done: true, outcome: "nothing beyond the parser" }),
      call("Leanness review", { done: true, outcome: "stopped: the diff tool timed out on the generated types." }),
      call("Architecture and project fit", { done: true, outcome: "the parser stays in its package" }),
      call("Write the review", { done: true, outcome: "filed" }),
    ].reduce(applied, freshRun("review", head)), ending: { kind: "posted", verdict: "REQUEST_CHANGES" } }, "brian", 9)
    expect(shown(body)).toEqual([
      "🌿 Tend reviewed head 9c2e1d4 and asks for changes.",
      "Understand the change: the ID parser now accepts tenant-scoped IDs",
      "Exercise the changed behavior: parsed every ID in the fixtures",
      "🍃 Fuzzed the ID parser with 2,000 shapes: two malformed IDs pass as valid (below).",
      "🍁 Mutation testing: 11 of 14 caught; the three that lived are all in the tenant check.",
      "Security boundaries: the tenant check runs before every read",
      "Independent security review: nothing beyond the parser",
      "🍂 Leanness review stopped: the diff tool timed out on the generated types.",
      "Architecture and project fit: the parser stays in its package",
      closingOf(`<!-- tend:claim head=${head} -->`),
    ])
  })

  test("a fix", () => {
    const head = sha("4a1b2c3")
    const body = bodyOf("tend", { ...[
      call("Answer the thread on the empty split", { done: true, outcome: "guarded it; a test covers the zero-page PDF" }),
      call("Answer the thread on the retry delay", { done: true, outcome: "kept it; the delay is the provider's documented floor" }),
      call("bun test packages/graph", { done: true, outcome: "green" }),
    ].reduce(applied, freshRun("fix", head)), ending: { kind: "pushed", commit: sha("5d6e7f8"), line: "both threads are answered and CI is green" } }, "brian", 4)
    expect(shown(body)).toEqual([
      "🌿 Tend pushed 5d6e7f8 on head 4a1b2c3: both threads are answered and CI is green.",
      "Answer the thread on the empty split: guarded it; a test covers the zero-page PDF",
      "Answer the thread on the retry delay: kept it; the delay is the provider's documented floor",
      "bun test packages/graph: green",
      closingOf(`<!-- tend:progress lane=fix head=${head} -->`),
    ])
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
        remove: async (id) => (comments.delete(id) ? "deleted" : "gone"),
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

  test("each edit of a running comment moves on to a new loading phrase, and a reload keeps the count", async () => {
    const at = world()
    const phraseIn = (body: string) => body.split("\n")[1]!.match(/^🌱 Tend is (.+) in head/)![1]
    await at.comments.begin({ number: 7, head: HEAD }, "review", "post")
    const bodies = [at.github.get(at.posts[0]!)!.body]
    for (const step of REVIEW_STEPS.slice(0, 4)) {
      at.later(EDIT_EVERY_MS)
      await at.reload()
      await at.comments.report({ number: 7, head: HEAD }, "review", call(step, { done: true, outcome: "read it" }))
      bodies.push(at.edits.at(-1)!.body)
    }
    const phrases = bodies.map(phraseIn)
    expect(phrases).toEqual([0, 1, 2, 3, 4].map((edit) => phraseOf(HEAD, edit)))
    for (let index = 1; index < phrases.length; index += 1) expect(phrases[index]).not.toBe(phrases[index - 1])
  })

  test("a pending edit is shown by the next flush once 30s have passed", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "fix", "post")
    await at.comments.report({ number: 7, head: HEAD }, "fix", call("Guard the empty split"))
    expect(at.edits).toHaveLength(0)
    at.later(EDIT_EVERY_MS)
    await at.comments.flush()
    expect(at.edits.at(-1)!.body).toMatch(/\nGuard the empty split$/)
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
    expect(at.comments.checkedOf(7, HEAD)[0]!.state).toBe("done")
    await at.comments.finish(7, "review", { kind: "posted", verdict: "APPROVE" })
    expect(at.posts).toHaveLength(0)
    expect(at.edits).toHaveLength(0)
    expect(at.comments.standing(7, "review")).toBeNull()
  })

  test("a posted review deletes its comment instead of flushing it, forgets it, and nothing later reposts it", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "review", "post")
    at.later(EDIT_EVERY_MS)
    await at.comments.report({ number: 7, head: HEAD }, "review", call("Understand the change", { done: true, outcome: "read it" }))
    const editsBefore = at.edits.length
    await at.comments.finish(7, "review", { kind: "posted", verdict: "APPROVE" })
    expect(at.github.size).toBe(0)
    expect(at.edits).toHaveLength(editsBefore)
    expect(at.comments.standing(7, "review")).toBeNull()
    at.later(EDIT_EVERY_MS)
    await at.comments.report({ number: 7, head: HEAD }, "review", call("Write the review", { done: true }))
    await at.comments.flush()
    await at.reload()
    await at.comments.flush()
    expect(at.posts).toHaveLength(1)
    expect(at.comments.standing(7, "review")).toBeNull()
  })

  test("a held or stopped review, and a fix that pushed, keep their comment", async () => {
    const at = world()
    await at.comments.begin({ number: 7, head: HEAD }, "review", "post")
    await at.comments.finish(7, "review", { kind: "held" })
    await at.comments.begin({ number: 8, head: HEAD }, "review", "post")
    await at.comments.finish(8, "review", { kind: "stopped", why: "it gave up" })
    await at.comments.begin({ number: 9, head: HEAD }, "fix", "post")
    await at.comments.finish(9, "fix", { kind: "pushed", commit: NEXT, line: "guards it" })
    expect(at.github.size).toBe(3)
    expect([7, 8].map((pr) => at.comments.standing(pr, "review")?.id)).toEqual([at.posts[0], at.posts[1]])
    expect(at.comments.standing(9, "fix")?.id).toBe(at.posts[2])
  })
})
