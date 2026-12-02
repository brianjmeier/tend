import { describe, expect, test } from "bun:test"
import type { Answer, Json, Tend, TendyId } from "tend"
import type { Garden } from "tend/testing"

import { answer, detailOf, head, ok, pull, status, TEND, why, type Pull } from "../github/fixtures"
import { allSent, doneOf, planted, REST } from "./fixtures"

const LOOK = 2 * 60_000

const GRAPHQL = "https://api.github.com/graphql"
const B = { owner: "o", repo: "r", number: 1 }
const NODE = "PR_tray_1"
const COMMENTS = `${REST}/issues/1/comments`

const DRAFT: Pull = { isDraft: true }
const AUTO: Pull = { autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z" } }
const STACKED: Pull = { baseRefName: "robin/pr-7" }

const shows = (g: Garden, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), { login: TEND }))

const mutates = (g: Garden, times: number): void => Array.from({ length: times }).forEach(() => answer(g.world.http, ok({ data: { done: { pullRequest: { number: 1 } } } })))

const comments = (g: Garden, times: number): void => Array.from({ length: times }).forEach((_, n) => g.world.http.respond("POST", COMMENTS, ok({ id: n + 1, html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}` })))

const runs = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() => g.world.http.respond("GET", `${REST}/commits/${head(1, 1)}/check-runs?per_page=100&page=1`, ok({ total_count: 0, check_runs: [] })))

type State = "open" | "merged" | "closed"

const stands = (g: Garden, number: number, state: State, times: number): void =>
  Array.from({ length: times }).forEach(() => g.world.http.respond("GET", `${REST}/pulls/${number}`, ok({ number, merged: state === "merged", state: state === "open" ? "open" : "closed" })))

const queryOf = (body: Json): string => String((body as { readonly query: Json }).query)

const WRITES: readonly (readonly [string, string])[] = [
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
]

const didFrom = (g: Garden, from: number): readonly string[] =>
  allSent(g)
    .slice(from)
    .flatMap((sent) => {
      if (sent.url === GRAPHQL && queryOf(sent.body).trimStart().startsWith("query")) return []
      if (sent.url === GRAPHQL) return [WRITES.find(([mutation]) => queryOf(sent.body).includes(mutation))?.[1] ?? queryOf(sent.body)]
      if (sent.method === "GET") return []
      if (sent.method === "POST" && sent.url === COMMENTS) return [`comment: ${String((sent.body as { readonly body: Json }).body)}`]
      return [`${sent.method} ${sent.url}`]
    })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const nameOf = (g: Garden, tendy: TendyId): string => g.roster.roster().entries.find((entry) => entry.id === tendy)?.name ?? ""

const lettersTo = (g: Garden, tendy: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === tendy).map((mail) => mail.body)

const look = async (g: Garden): Promise<void> => {
  await g.advance(LOOK)
  await g.acted()
}

type Waiting = { readonly g: Garden; readonly holder: Tend; readonly from: number }

const waitingOn = async (number: number, shown: readonly Pull[]): Promise<Waiting> => {
  const g = planted("t0ken")
  const holder = g.wear("fixer")
  await holder.call("pr.take", B)
  shows(g, AUTO, ...shown)
  runs(g, shown.length)
  stands(g, number, "open", 1)
  mutates(g, 2)
  comments(g, 2)
  doneOf(await holder.call("pr.mergeRules", { ...B, rules: [`after: #${number}`] }))
  return { g, holder, from: allSent(g).length }
}

const READY_NOTE = "comment: Every merge rule holds now, so Tend moved this pull request back to ready."

describe("the keeper looks when a pull request another waits on merges (AFTER-193)", () => {
  test("A merges: one look later B, which Tend drafted with auto-merge on, is ready with auto-merge on again and one comment saying why; a second look reads and writes nothing", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    const first = didFrom(g, from)
    const sent = allSent(g).length
    await look(g)
    expect([first, allSent(g).length - sent]).toEqual([["ready", READY_NOTE, "autoMergeOn"], 0])
  })

  test("A still open: the look reads A and writes nothing to B", async () => {
    const { g, from } = await waitingOn(4, [])
    stands(g, 4, "open", 1)
    await look(g)
    expect([didFrom(g, from), allSent(g).length - from]).toEqual([[], 1])
  })

  test("A closes without merging: B stays as it is, nothing is written to it on GitHub, and its holder is told once; a second look tells nobody", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    stands(g, 4, "closed", 2)
    await look(g)
    await look(g)
    expect([didFrom(g, from), lettersTo(g, idOf(holder))]).toEqual([
      [],
      [`#4 closed without merging, so o/r#1 still waits on it, and Tend leaves it as it is: the person or ${nameOf(g, idOf(holder))} removes "merges after #4" with pr.mergeRules.`],
    ])
    shows(g, DRAFT)
    const rules = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[] }
    expect(rules.unmet).toEqual(["merges after #4"])
  })

  test("the person's Draft press still holds B after A merges: nothing is written, and the next look writes nothing either", async () => {
    const { g, from } = await waitingOn(4, [])
    shows(g, DRAFT)
    doneOf(await g.press(g.home).call("pr.draft", B))
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    await look(g)
    const sent = allSent(g).length
    await look(g)
    expect([didFrom(g, from), allSent(g).length - sent]).toEqual([[], 0])
  })

  test("a named gate still holds B after A merges: the after wait is released and nothing is written", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    doneOf(await holder.call("pr.setGate", { ...B, name: "preview", until: { check: "deploy" } }))
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    await look(g)
    shows(g, DRAFT)
    const gates = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[]; readonly gates: readonly Json[] }
    expect([didFrom(g, from), gates.unmet, gates.gates.length]).toEqual([[], [], 1])
  })

  test("the stack's gate still holds B after A merges: B is not marked ready and nothing merges it", async () => {
    const { g, holder, from } = await waitingOn(4, [STACKED])
    stands(g, 4, "merged", 2)
    shows(g, DRAFT, STACKED)
    runs(g, 1)
    mutates(g, 1)
    await look(g)
    shows(g, DRAFT, STACKED)
    runs(g, 1)
    const gates = doneOf(await holder.call("pr.gates", B)).held as { readonly unmet: readonly string[] }
    expect([didFrom(g, from), gates.unmet]).toEqual([["autoMergeOn"], []])
  })

  test("with automations off in the garden the look writes nothing and reads nothing", async () => {
    const { g, holder, from } = await waitingOn(4, [])
    g.automate(g.home, "off")
    stands(g, 4, "merged", 2)
    shows(g, DRAFT)
    mutates(g, 2)
    comments(g, 1)
    await look(g)
    expect([allSent(g).length - from, lettersTo(g, idOf(holder))]).toEqual([0, []])
  })

  test("an after naming a pull request the repository never had is said to the holder once in words, never thrown, and B stays as it is", async () => {
    const { g, holder, from } = await waitingOn(9, [])
    g.world.http.respond("GET", `${REST}/pulls/9`, status(404, [], '{"message": "Not Found"}'))
    g.world.http.respond("GET", `${REST}/pulls/9`, status(404, [], '{"message": "Not Found"}'))
    await look(g)
    await look(g)
    const outcomes = (await g.acted()).filter((one) => one.listener === "afters").map((one) => one.outcome.kind)
    expect([didFrom(g, from), lettersTo(g, idOf(holder)), outcomes.includes("crashed")]).toEqual([
      [],
      [`o/r has no pull request #9, so o/r#1 waits on what never merges, and Tend leaves it as it is: the person or ${nameOf(g, idOf(holder))} removes "merges after #9" with pr.mergeRules.`],
      false,
    ])
  })

  test("an after naming a pull request in another repository is refused in words when it is written", async () => {
    const g = planted("t0ken")
    const refused: Answer = await g.wear("fixer").call("pr.mergeRules", { ...B, rules: ["after: o/other#4"] })
    expect([refused.kind, why(refused)]).toEqual(["refused", '"after: o/other#4" names no pull request: write after: #<pr>, like after: #41'])
  })
})
