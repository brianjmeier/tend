import { describe, expect, test } from "bun:test"
import { type Answer, type Tend, type TendyId } from "tend"
import { type Garden } from "tend/testing"

import { answer, detailOf, ok, pull, TEND, why, type Pull } from "../github/fixtures"
import { doneOf, planted, REST } from "./fixtures"

const A = { owner: "o", repo: "r", number: 1 }
const B = { owner: "o", repo: "r", number: 2 }

const DEVBOX = "devbox"

const shows = (g: Garden, n: number, ...changes: readonly Pull[]): void => answer(g.world.http, detailOf(Object.assign({ ...pull(n, 1), id: `PR_tray_${n}` }, ...changes), { login: TEND }))

const stands = (g: Garden, number: number): void => g.world.http.respond("GET", `${REST}/pulls/${number}`, ok({ number, merged: false, state: "open" }))

const comments = (g: Garden, n: number): void => g.world.http.respond("POST", `${REST}/issues/${n}/comments`, ok({ id: n, html_url: `https://github.com/o/r/pull/${n}#issuecomment-${n}` }))

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const refusal = (answered: Answer): readonly string[] => [answered.kind, why(answered)]

const blocked = async (g: Garden, tend: Tend, waits: number, on: number): Promise<Answer> => {
  shows(g, waits, { isDraft: true })
  stands(g, on)
  stands(g, on)
  comments(g, waits)
  return tend.call("pr.block", { owner: "o", repo: "r", number: waits, by: `#${on}` })
}

const onDevbox = (g: Garden): Tend => {
  const here = g.wear("fixer")
  const entry = g.roster.roster().entries.find((one) => one.id === idOf(here))!
  g.roster.put({ ...entry, machine: DEVBOX as never })
  return g.tendOf(idOf(here))
}

describe("a wait that closes a loop through another machine is refused like one here", () => {
  test("B waiting on A, kept on the devbox, refuses A waiting on B here with the path; an unrelated wait goes through", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    const near = g.wear("fixer")
    doneOf(await blocked(g, far, 2, 1))
    const closing = await blocked(g, near, 1, 2)
    const unrelated = await blocked(g, near, 3, 2)
    expect([refusal(closing), unrelated.kind]).toEqual([["refused", "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop"], "done"])
  })

  test("a linked machine that does not answer leaves the wait unwritten, saying Tend cannot tell, rather than guessing there is no loop", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    onDevbox(g)
    const near = g.wear("fixer")
    g.breakOnce("onMachine", 0)
    const unread = await blocked(g, near, 1, 2)
    expect(refusal(unread)[0]).toBe("refused")
    expect(refusal(unread)[1]).toStartWith("Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, because devbox did not answer")
  })

  test("a wait kept on a linked machine whose setter has ended still closes the loop, and a silent linked machine with no Tendy leaves the wait unwritten", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    doneOf(await blocked(g, far, 2, 1))
    await g.leave(idOf(far), { kind: "person" })
    g.link("laptop", { kind: "silent", reach: { kind: "trying" } })
    const near = g.wear("fixer")
    const closing = await blocked(g, near, 1, 2)
    expect(refusal(closing)).toEqual(["refused", "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, because laptop is not answering: Tend is still reaching it, so nothing was changed"])
  })

  test("with only answering machines linked, a wait whose setter has ended there is read and refuses the loop with its path", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    doneOf(await blocked(g, far, 2, 1))
    await g.leave(idOf(far), { kind: "person" })
    const closing = await blocked(g, g.wear("fixer"), 1, 2)
    expect(refusal(closing)).toEqual(["refused", "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop"])
  })

  test("two machines adding the two halves of a loop at the same moment leave no loop: the one that reads last takes its wait back off and is refused with the path", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    const near = g.wear("fixer")
    for (const n of [1, 2]) {
      shows(g, n, { isDraft: true })
      stands(g, n)
      stands(g, n)
      comments(g, n)
    }
    const both = await Promise.all([near.call("pr.block", { owner: "o", repo: "r", number: 1, by: "#2" }), far.call("pr.block", { owner: "o", repo: "r", number: 2, by: "#1" })])
    const sides = [{ tend: near, number: 1 }, { tend: far, number: 2 }]
    const refusedSides = sides.filter((_, at) => both[at]!.kind === "refused")
    const left = await Promise.all(refusedSides.map((side) => side.tend.call("pr.unblock", { owner: "o", repo: "r", number: side.number, by: `#${3 - side.number}` })))
    expect([both.map((one) => one.kind).includes("refused"), both.filter((one) => one.kind === "refused").every((one) => why(one).endsWith("so that would close a loop")), left.map((one) => why(one))]).toEqual([true, true, refusedSides.map((side) => `nothing blocks #${side.number}`)])
  })

  test("a train arrow drawn here while the devbox adds the other half of the loop leaves no loop either", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    const near = g.wear("fixer")
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n })
      shows(g, n)
      doneOf(await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }))
    }
    for (const n of [1, 2]) {
      shows(g, n, { isDraft: true })
      stands(g, n)
      stands(g, n)
      comments(g, n)
    }
    const both = await Promise.all([near.call("pr.trainEdge", { from: B, to: A, kind: "after", steps: [] }), far.call("pr.block", { owner: "o", repo: "r", number: 2, by: "#1" })])
    expect([both.map((one) => one.kind).includes("refused"), both.filter((one) => one.kind === "refused").every((one) => why(one).endsWith("so that would close a loop"))]).toEqual([true, true])
  })

  test("a train arrow that would close a loop with a wait kept on the devbox is refused with the path, and a Tendy cannot call the machine read itself", async () => {
    const g = planted("t0ken")
    g.link(DEVBOX, { kind: "answers", held: [] })
    const far = onDevbox(g)
    const near = g.wear("fixer")
    doneOf(await blocked(g, far, 2, 1))
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n })
      shows(g, n)
      doneOf(await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }))
    }
    shows(g, 1, { isDraft: true })
    stands(g, 2)
    comments(g, 1)
    const drawn = await near.call("pr.trainEdge", { from: B, to: A, kind: "after", steps: [] })
    const direct = await near.call("pr.waitsHere", { owner: "o", repo: "r" })
    expect([refusal(drawn), direct.kind]).toEqual([["refused", "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop"], "refused"])
  })
})
