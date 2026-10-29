import { describe, expect, test } from "bun:test"

import { createGitHubCommandService } from "./github-service"
import type { ManagedCommandResult } from "./managed-command"
import { PhaseOverran, tickWatch } from "./tick-watch"

const clock = () => {
  let now = 0
  const timers: { at: number; fire: () => void }[] = []
  return {
    now: () => now,
    pause: (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
      const timer = { at: now + ms, fire: resolve }
      timers.push(timer)
      signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    }),
    advance: (ms: number) => {
      now += ms
      for (const timer of timers.filter((each) => each.at <= now)) timer.fire()
    },
  }
}

describe("tickWatch", () => {
  test("a pass over its limit logs its slowest phases and pull requests with their times", async () => {
    const time = clock()
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: (line) => warnings.push(line) })
    await watch.watched(async () => {
      await watch.phase("the review lane", async () => {
        await watch.subject("#7", async () => { time.advance(12_000) })
        await watch.subject("#8", async () => { time.advance(500) })
      })
      await watch.phase("drawing", async () => { time.advance(100) })
    })
    expect(warnings).toEqual(["the pull requests tick took 12.6 s; slowest phases: the review lane 12.5 s, drawing 0.1 s; slowest pull requests: #7 12.0 s, #8 0.5 s."])
  })

  test("a quick pass logs nothing", async () => {
    const time = clock()
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: (line) => warnings.push(line) })
    await watch.watched(() => watch.phase("drawing", async () => { time.advance(100) }))
    expect(warnings).toEqual([])
  })

  test("a pause that ends before the clock reaches the deadline does not cut the wait short", async () => {
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { now: () => 0, pause: async () => {}, githubLine: () => null, warn: (line) => warnings.push(line) })
    let answer!: () => void
    const answering = new Promise<void>((resolve) => { answer = resolve })
    let answered = false
    const waiting = watch.subject("#3", async () => {
      await answering
      answered = true
    })
    await Promise.resolve()
    answer()
    await waiting
    expect(answered).toBe(true)
    expect(warnings).toEqual([])
  })

  test("a phase that waits past its deadline ends with an error naming it", async () => {
    const time = clock()
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: () => {} })
    const hung = watch.phase("reading Backlog and sessions", () => new Promise<never>(() => {}))
    expect(watch.where()).toBe("the pull requests tick, in reading Backlog and sessions")
    time.advance(180_000)
    const error = await hung.catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PhaseOverran)
    expect((error as Error).message).toContain("reading Backlog and sessions waited past 180 s")
  })
  test("a sub-step past its bound logs one line naming it inside its phase, and the phase keeps waiting", async () => {
    const time = clock()
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: (line) => warnings.push(line) })
    let answer!: () => void
    const reading = watch.phase("reading the source", () => watch.step("the lease reconcile", () => new Promise<void>((resolve) => { answer = resolve })))
    await Promise.resolve()
    expect(watch.where()).toBe("the pull requests tick, in reading the source, at the lease reconcile")
    time.advance(30_000)
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnings).toEqual(["reading the source: the lease reconcile waited past 30 s."])
    answer()
    await reading
    expect(warnings).toHaveLength(1)
  })

  test("a phase that overruns inside a sub-step names the sub-step", async () => {
    const time = clock()
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: () => {} })
    const hung = watch.phase("reading the source", () => watch.step("the GitHub list read (graphql pullRequests)", () => new Promise<never>(() => {})))
    time.advance(180_000)
    const error = await hung.catch((caught: unknown) => caught)
    expect((error as Error).message).toContain("reading the source (at the GitHub list read (graphql pullRequests)) waited past 180 s")
  })

  test("an attempt past its bound is skipped with a line naming it, and the phase goes on", async () => {
    const time = clock()
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: () => null, warn: (line) => warnings.push(line) })
    const reading = watch.phase("reading the source", async () => [
      await watch.attempt("the GitHub read of #2 (graphql pullRequest)", () => new Promise<never>(() => {})),
      await watch.attempt("the GitHub read of #3 (graphql pullRequest)", async () => 3),
    ])
    await Promise.resolve()
    time.advance(45_000)
    expect(await reading).toEqual([{ kind: "skipped" }, { kind: "done", value: 3 }])
    expect(warnings).toEqual(["reading the source: the GitHub read of #2 (graphql pullRequest) waited past 45 s, so it was skipped this pass; the next pass tries it again."])
  })

  const slowGitHub = (time: ReturnType<typeof clock>) => {
    const answers: (() => void)[] = []
    const runner = { run: () => new Promise<ManagedCommandResult>((resolve) => { answers.push(() => resolve({ exitCode: 0, stdout: "{}", stderr: "" })) }) }
    const service = createGitHubCommandService({ record: () => {}, now: time.now, requestId: () => `r${answers.length}`, pid: 1, concurrency: 4 })
    return { read: (number: number) => service.run(runner, ["gh", "pr", "view", String(number)]), line: service.line }
  }

  test("a read that waits in line behind slow GitHub calls says it waited in line, not on GitHub", async () => {
    const time = clock()
    const github = slowGitHub(time)
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: github.line, warn: (line) => warnings.push(line) })
    for (const number of [1, 2, 3, 4, 5, 6]) void github.read(number)
    time.advance(5_000)
    const reading = watch.phase("reading the source", () => watch.attempt("the GitHub read of #3646 (graphql pullRequest)", () => github.read(3646)))
    await Promise.resolve()
    time.advance(45_000)
    expect(await reading).toEqual({ kind: "skipped" })
    expect(warnings).toEqual(["reading the source: the GitHub read of #3646 (graphql pullRequest) waited past 45 s: it waited 45 s in line behind 6 GitHub calls, so it was skipped this pass; the next pass tries it again."])
  })

  test("a read GitHub is slow to answer says GitHub was slow", async () => {
    const time = clock()
    const github = slowGitHub(time)
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: github.line, warn: () => {} })
    const hung = watch.phase("reading the source", () => watch.step("the GitHub list read (graphql pullRequests)", () => github.read(1)))
    time.advance(180_000)
    const error = await hung.catch((caught: unknown) => caught)
    expect((error as Error).message).toBe("reading the source (at the GitHub list read (graphql pullRequests)) waited past 180 s: GitHub was slow, taking 180 s to answer, so this pass stopped there; the next pass tries again.")
  })

  test("a step that is not a GitHub read says nothing of GitHub's line", async () => {
    const time = clock()
    const github = slowGitHub(time)
    const warnings: string[] = []
    const watch = tickWatch("the pull requests tick", { ...time, githubLine: github.line, warn: (line) => warnings.push(line) })
    const writing = watch.phase("reading the source", () => watch.step("the last-read file write", () => github.read(1)))
    await Promise.resolve()
    time.advance(30_000)
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnings).toEqual(["reading the source: the last-read file write waited past 30 s."])
    void writing
  })
})
