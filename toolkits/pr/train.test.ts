import { describe, expect, test } from "bun:test"
import type { Answer, Json, Tend, TendyId } from "tend"
import type { Garden } from "tend/testing"

import { answer, detailOf, head, ok, pull, status, TEND, why, type Pull } from "../github/fixtures"
import { doneOf, planted, REST } from "./fixtures"

const A = { owner: "o", repo: "r", number: 1 }
const B = { owner: "o", repo: "r", number: 2 }

const GRAPHQL = "https://api.github.com/graphql"

const DRAFT: Pull = { isDraft: true }

const shows = (g: Garden, n: number, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(n, 1), id: `PR_tray_${n}` }, ...changes), { login: TEND }))

const comments = (g: Garden, n: number, times: number): void =>
  Array.from({ length: times }).forEach((_, at) => g.world.http.respond("POST", `${REST}/issues/${n}/comments`, ok({ id: at + 1, html_url: `https://github.com/o/r/pull/${n}#issuecomment-${at + 1}` })))

const stands = (g: Garden, number: number, merged: boolean): void => g.world.http.respond("GET", `${REST}/pulls/${number}`, ok({ number, merged, state: merged ? "closed" : "open" }))

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const nameOf = (g: Garden, tend: Tend): string => g.roster.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? ""

const add = async (g: Garden, tend: Tend, n: number): Promise<Answer> => {
  if (tend.caller.who.kind === "tendy") await tend.call("pr.take", { owner: "o", repo: "r", number: n })
  shows(g, n)
  return tend.call("pr.trainAdd", { owner: "o", repo: "r", number: n })
}

const after = async (g: Garden, tend: Tend, from: number, to: number): Promise<Answer> => {
  shows(g, to, DRAFT)
  stands(g, from, false)
  comments(g, to, 1)
  return tend.call("pr.trainEdge", { from: { owner: "o", repo: "r", number: from }, to: { owner: "o", repo: "r", number: to }, kind: "after", steps: [] })
}

const edge = (tend: Tend, from: number, to: number, kind: "after" | "stacked", steps: readonly Json[]): Promise<Answer> =>
  tend.call("pr.trainEdge", { from: { owner: "o", repo: "r", number: from }, to: { owner: "o", repo: "r", number: to }, kind, steps })

const unedge = (g: Garden, tend: Tend, from: number, to: number): Promise<Answer> => {
  shows(g, to, DRAFT)
  comments(g, to, 1)
  return tend.call("pr.trainUnedge", { from: { owner: "o", repo: "r", number: from }, to: { owner: "o", repo: "r", number: to } })
}

const blocksOf = async (g: Garden, tend: Tend, ref: typeof A): Promise<readonly Json[]> => {
  shows(g, ref.number, DRAFT)
  return (doneOf(await tend.call("pr.gates", ref)).blocked as readonly { readonly by: Json }[]).map((one) => one.by)
}

const refusal = (answered: Answer): readonly string[] => [answered.kind, why(answered)]

const trainOf = async (tend: Tend): Promise<{ readonly members: readonly Json[]; readonly edges: readonly Json[] }> => doneOf(await tend.call("pr.train", {})) as never

const twoOn = async (): Promise<{ readonly g: Garden; readonly fern: Tend; readonly moss: Tend }> => {
  const g = planted("t0ken")
  const fern = g.wear("fixer")
  const moss = g.wear("fixer")
  doneOf(await add(g, fern, 1))
  doneOf(await add(g, fern, 2))
  return { g, fern, moss }
}

describe("the train holds pull requests and edges (PULL-10)", () => {
  test("Fern adds A and B and draws A→B: B is blocked by #A, set by Fern; Moss's removal is refused in words; the person's removal goes through; a Tendy's add waits for the person", async () => {
    const { g, fern, moss } = await twoOn()
    doneOf(await after(g, fern, 1, 2))
    shows(g, 2, DRAFT)
    const blocked = doneOf(await fern.call("pr.gates", B)).blocked
    const train = await trainOf(moss)
    const refused = await unedge(g, moss, 1, 2)
    const person = g.press(g.home)
    const removed = await unedge(g, person, 1, 2)
    expect([blocked, train, refusal(refused), removed.kind, await blocksOf(g, fern, B), (await trainOf(moss)).edges]).toEqual([
      [expect.objectContaining({ by: "#1", setBy: nameOf(g, fern) })],
      {
        members: [
          { pull: "o/r#1", link: "https://github.com/o/r/pull/1", addedBy: nameOf(g, fern), merges: "waits for you" },
          { pull: "o/r#2", link: "https://github.com/o/r/pull/2", addedBy: nameOf(g, fern), merges: "waits for you" },
        ],
        edges: [{ from: "o/r#1", to: "o/r#2", kind: "after", steps: [], drawnBy: nameOf(g, fern) }],
      },
      ["refused", `${nameOf(g, fern)} drew o/r#1→o/r#2: keep it, or ask the person`],
      "done",
      [],
      [],
    ] as never)
  })

  test("the person's add waits for the person too, and the drawer itself removes its edge with the block", async () => {
    const g = planted("t0ken")
    const person = g.press(g.home)
    const fern = g.wear("fixer")
    await fern.call("pr.take", A)
    doneOf(await add(g, person, 1))
    doneOf(await add(g, fern, 2))
    doneOf(await after(g, fern, 1, 2))
    const removed = await unedge(g, fern, 1, 2)
    expect([(await trainOf(fern)).members.map((one) => (one as { readonly merges: string }).merges), removed.kind, await blocksOf(g, fern, B)]).toEqual([["waits for you", "waits for you"], "done", []] as never)
  })

  test("a pull request already on the train is refused, saying so", async () => {
    const { g, fern } = await twoOn()
    expect(refusal(await add(g, fern, 1))).toEqual(["refused", "o/r#1 is on this garden's train already"])
  })

  test("the train holds 40 pull requests at most, the most a graph draws", async () => {
    const g = planted("t0ken")
    const fern = g.wear("fixer")
    for (const n of Array.from({ length: 40 }, (_, at) => at + 1)) doneOf(await add(g, fern, n))
    expect(refusal(await add(g, fern, 41))).toEqual(["refused", "the train holds 40 pull requests, the most a graph draws"])
  })

  test("a closed pull request is refused", async () => {
    const g = planted("t0ken")
    const fern = g.wear("fixer")
    await fern.call("pr.take", B)
    shows(g, 2, { state: "CLOSED" })
    expect(refusal(await fern.call("pr.trainAdd", B))).toEqual(["refused", "o/r#2 is closed"])
  })

  test("an edge from a pull request to itself is refused", async () => {
    const { fern } = await twoOn()
    expect(refusal(await edge(fern, 1, 1, "after", []))).toEqual(["refused", "an edge from o/r#1 to o/r#1 waits on itself"])
  })

  test("an edge that closes a loop is refused, naming the pull request it loops through", async () => {
    const { g, fern } = await twoOn()
    doneOf(await add(g, fern, 3))
    doneOf(await after(g, fern, 1, 2))
    doneOf(await after(g, fern, 2, 3))
    expect(refusal(await edge(fern, 3, 1, "after", []))).toEqual(["refused", "o/r#3→o/r#1 would close a loop through o/r#2"])
  })

  test("a stacked edge whose waiting pull request is not based on the other's branch is refused", async () => {
    const { g, fern } = await twoOn()
    shows(g, 1)
    shows(g, 2)
    expect(refusal(await edge(fern, 1, 2, "stacked", []))).toEqual(["refused", "stacked: o/r#2's base is not o/r#1's branch"])
  })

  test("a stacked edge whose waiting pull request is based on the other's branch is drawn, and writes no block", async () => {
    const { g, fern } = await twoOn()
    shows(g, 1)
    shows(g, 2, { baseRefName: "robin/pr-1" })
    g.world.http.respond("GET", `${REST}/commits/${head(2, 1)}/check-runs?per_page=100&page=1`, ok({ total_count: 0, check_runs: [] }))
    doneOf(await edge(fern, 1, 2, "stacked", []))
    expect([(await trainOf(fern)).edges, await blocksOf(g, fern, B)]).toEqual([[{ from: "o/r#1", to: "o/r#2", kind: "stacked", steps: [], drawnBy: nameOf(g, fern) }], []] as never)
  })

  test("a step that merges or releases a merge is refused at drawing (ruling 6)", async () => {
    const { fern } = await twoOn()
    const calls = ["pr.merge", "pr.autoMerge", "pr.ready", "pr.unblock", "pr.keepBlocks", "pr.proved", "pr.trainUnedge", "pr.trainOff", "pr.dismiss", "pr.resolve", "pr.Merge", "PR.keepblocks"]
    const refused = await Promise.all(calls.map((call) => edge(fern, 1, 2, "after", [{ call, input: { owner: "o", repo: "r", number: 2 } }])))
    expect(refused.map(refusal)).toEqual(
      calls.map(() => ["refused", "a step merges or releases a merge: pr.merge, pr.autoMerge, pr.ready, pr.unblock, pr.keepBlocks, pr.proved, pr.trainUnedge, pr.trainOff, pr.dismiss and pr.resolve are not steps"]),
    )
  })

  test("a step whose input is over 2,000 characters of JSON is refused, saying how long it is", async () => {
    const { fern } = await twoOn()
    const input = { owner: "o", repo: "r", number: 2, body: "x".repeat(2_000) }
    expect(refusal(await edge(fern, 1, 2, "after", [{ call: "pr.comment", input }]))).toEqual(["refused", `a step's input is at most 2000 characters of JSON, and pr.comment's is ${JSON.stringify(input).length}`])
  })

  test("an edge with steps from a pull request that merged already is refused", async () => {
    const { g, fern } = await twoOn()
    shows(g, 1, { state: "MERGED" })
    expect(refusal(await edge(fern, 1, 2, "after", [{ call: "pr.view", input: { owner: "o", repo: "r", number: 2 } }]))).toEqual(["refused", "o/r#1 merged already: its steps would never run"])
  })

  test("steps are stored with the edge and nothing runs them", async () => {
    const { g, fern } = await twoOn()
    shows(g, 1)
    shows(g, 2, DRAFT)
    stands(g, 1, false)
    comments(g, 2, 1)
    const step = { call: "pr.view", input: { owner: "o", repo: "r", number: 2 } }
    doneOf(await edge(fern, 1, 2, "after", [step]))
    const sent = g.world.http.sent().length
    await g.advance(4 * 60_000)
    await g.acted()
    expect([(await trainOf(fern)).edges, g.world.http.sent().slice(sent).filter((one) => one.method !== "GET" && (one.url !== GRAPHQL || JSON.stringify(one.body ?? null).includes("mutation"))).map((one) => one.url)]).toEqual([
      [{ from: "o/r#1", to: "o/r#2", kind: "after", steps: [step], drawnBy: nameOf(g, fern) }],
      [],
    ] as never)
  })

  test("a draw whose GitHub writes fail keeps the edge and its block and says what failed and when a look tries again", async () => {
    const { g, fern } = await twoOn()
    answer(g.world.http, detailOf({ ...pull(2, 1), id: "PR_tray_2", autoMergeRequest: { enabledAt: "2026-01-04T00:00:00Z", mergeMethod: "SQUASH" } }, { login: TEND }))
    stands(g, 1, false)
    answer(g.world.http, status(502, [], ""))
    answer(g.world.http, status(502, [], ""))
    comments(g, 2, 1)
    const drawn = await edge(fern, 1, 2, "after", [])
    expect([drawn.kind, why(drawn).startsWith("o/r#1→o/r#2 is drawn and o/r#2 waits on o/r#1, but"), why(drawn).endsWith("a look tries again while automations are on in the looker's garden and Safety lets the call through; otherwise call pr.keepBlocks once the trouble clears"), (await trainOf(fern)).edges.length, (await blocksOf(g, fern, B)).length]).toEqual(["refused", true, true, 1, 1])
  })

  test("two Tendies drawing A→B and B→A at once: one is drawn with its block, the other is refused as a loop and writes no block", async () => {
    const { g, fern, moss } = await twoOn()
    shows(g, 2, DRAFT)
    shows(g, 1, DRAFT)
    stands(g, 1, false)
    stands(g, 2, false)
    comments(g, 2, 1)
    comments(g, 1, 1)
    const both = await Promise.all([edge(fern, 1, 2, "after", []), edge(moss, 2, 1, "after", [])])
    const kinds = both.map((one) => one.kind).sort()
    expect([kinds, (await trainOf(fern)).edges.length, (await blocksOf(g, fern, A)).length + (await blocksOf(g, fern, B)).length]).toEqual([["done", "refused"], 1, 1])
  })

  test("a wait written outside the train counts toward a loop: B already waiting on A by pr.block refuses A waiting on B", async () => {
    const { g, fern } = await twoOn()
    shows(g, 2, DRAFT)
    stands(g, 1, false)
    stands(g, 1, false)
    comments(g, 2, 1)
    doneOf(await g.press(g.home).call("pr.block", { ...B, by: "#1" }))
    expect(refusal(await edge(fern, 2, 1, "after", []))).toEqual(["refused", "o/r#2→o/r#1 would close a loop: o/r#2 already waits on o/r#1"])
  })

  test("taking a pull request off is refused when a stacked edge with steps that another drew touches it", async () => {
    const { g, fern, moss } = await twoOn()
    shows(g, 1)
    shows(g, 2, { baseRefName: "robin/pr-1" })
    g.world.http.respond("GET", `${REST}/commits/${head(2, 1)}/check-runs?per_page=100&page=1`, ok({ total_count: 0, check_runs: [] }))
    doneOf(await edge(fern, 1, 2, "stacked", [{ call: "pr.view", input: { owner: "o", repo: "r", number: 2 } }]))
    expect(refusal(await moss.call("pr.trainOff", A))).toEqual(["refused", `taking o/r#1 off removes o/r#1→o/r#2, which ${nameOf(g, fern)} drew: ask the person`])
  })

  test("an edge needs both pull requests on the train", async () => {
    const { fern } = await twoOn()
    expect(refusal(await edge(fern, 1, 3, "after", []))).toEqual(["refused", "o/r#3 is not on this garden's train: add it with pr.trainAdd first"])
  })

  test("an edge drawn already is refused", async () => {
    const { g, fern } = await twoOn()
    doneOf(await after(g, fern, 1, 2))
    expect(refusal(await edge(fern, 1, 2, "after", []))).toEqual(["refused", "o/r#1→o/r#2 is drawn already"])
  })

  test("taking a pull request off removes its edges and their blocks; one whose edge another drew is refused", async () => {
    const { g, fern, moss } = await twoOn()
    doneOf(await after(g, fern, 1, 2))
    const refused = await moss.call("pr.trainOff", A)
    shows(g, 2, DRAFT)
    comments(g, 2, 1)
    const off = await fern.call("pr.trainOff", A)
    expect([refusal(refused), off.kind, (await trainOf(fern)).members.length, (await trainOf(fern)).edges, await blocksOf(g, fern, B)]).toEqual([
      ["refused", `taking o/r#1 off removes o/r#1→o/r#2, which ${nameOf(g, fern)} drew: ask the person`],
      "done",
      1,
      [],
      [],
    ] as never)
  })

  test("a Tendy with Tendies under it acts on the train of the garden it heads, and one with none on the train of the garden it stands in", async () => {
    const g = planted("t0ken")
    const fern = g.wear("fixer")
    const moss = g.wear("fixer")
    doneOf(await add(g, fern, 1))
    const entry = g.roster.roster().entries.find((one) => one.id === idOf(fern))!
    g.roster.put({ ...entry, id: "t-sprout" as TendyId, name: "Sprout", parent: idOf(fern) })
    doneOf(await add(g, fern, 2))
    const pulls = async (tend: Tend): Promise<readonly Json[]> => (await trainOf(tend)).members.map((one) => (one as { readonly pull: Json }).pull)
    expect([await pulls(fern), await pulls(g.tendOf("t-sprout" as TendyId)), await pulls(moss)]).toEqual([["o/r#2"], ["o/r#2"], ["o/r#1"]])
  })

  test("a pull request tended by nobody, or by a Tendy of another garden, is refused in words that say who takes it; one tended by a Tendy of this garden is added", async () => {
    const g = planted("t0ken")
    const fern = g.wear("fixer")
    const moss = g.wear("fixer")
    const entry = g.roster.roster().entries.find((one) => one.id === idOf(moss))!
    g.roster.put({ ...entry, id: "t-sprout" as TendyId, name: "Sprout", parent: idOf(moss) })
    const nobody = await fern.call("pr.trainAdd", A)
    await moss.call("pr.take", B)
    shows(g, 2)
    const sibling = await fern.call("pr.trainAdd", B)
    await g.tendOf("t-sprout" as TendyId).call("pr.take", { owner: "o", repo: "r", number: 3 })
    const outside = await fern.call("pr.trainAdd", { owner: "o", repo: "r", number: 3 })
    expect([refusal(nobody), sibling.kind, refusal(outside)]).toEqual([
      ["refused", "nobody tends o/r#1: a Tendy of this garden takes it with pr.take first"],
      "done",
      ["refused", "Sprout tends o/r#3, in another garden: a train takes only pull requests tended in its own garden"],
    ])
  })

  test("a pull request on another garden's train is refused, naming that garden", async () => {
    const g = planted("t0ken")
    const fern = g.wear("fixer")
    doneOf(await add(g, fern, 1))
    const entry = g.roster.roster().entries.find((one) => one.id === idOf(fern))!
    g.roster.put({ ...entry, id: "t-sprout" as TendyId, name: "Sprout", parent: idOf(fern) })
    shows(g, 1)
    const home = g.roster.roster().entries.find((one) => one.id === g.home)?.name ?? ""
    expect(refusal(await fern.call("pr.trainAdd", A))).toEqual(["refused", `o/r#1 is on the train of ${home}'s garden: a pull request rides one train`])
  })

  test("a loop through a pull request that is not on the train is refused: A waits on C and C on B by blocks, so B waiting on A is refused", async () => {
    const { g, fern } = await twoOn()
    await fern.call("pr.take", { owner: "o", repo: "r", number: 3 })
    shows(g, 1, DRAFT)
    stands(g, 3, false)
    stands(g, 3, false)
    comments(g, 1, 1)
    doneOf(await fern.call("pr.block", { ...A, by: "#3" }))
    shows(g, 3, DRAFT)
    stands(g, 2, false)
    stands(g, 2, false)
    comments(g, 3, 1)
    doneOf(await fern.call("pr.block", { owner: "o", repo: "r", number: 3, by: "#2" }))
    expect(refusal(await edge(fern, 1, 2, "after", []))).toEqual(["refused", "o/r#1→o/r#2 would close a loop through o/r#3"])
  })

  test("a pull request block removed with pr.unblock takes its edge off the train too", async () => {
    const { g, fern } = await twoOn()
    doneOf(await after(g, fern, 1, 2))
    shows(g, 2, DRAFT)
    comments(g, 2, 1)
    doneOf(await g.press(g.home).call("pr.unblock", { ...B, by: "#1" }))
    expect((await trainOf(fern)).edges).toEqual([])
  })
})
