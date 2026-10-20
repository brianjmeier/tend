import { expect, test } from "bun:test"
import { requestTestKit } from "tend/testing"

import { createRevising, decodeProgresses, LEAD_PASSES_AT_MOST, type Persist, type Progresses, type Reach, type Standing } from "./revise-requests"

const input = { pr: 212, head: "a".repeat(40), branch: "brian/the-1", movingSession: null, brief: "the findings" }

const world = () => {
  const requests = requestTestKit({ stations: ["prs", "workers"] })
  let saved: Progresses = {}
  const persist: Persist = { read: async () => decodeProgresses(JSON.parse(JSON.stringify(saved))), write: async (all) => { saved = JSON.parse(JSON.stringify(all)) } }
  const mail: { to: string; body: string; id: string }[] = []
  let owner: string | null = null
  let standing: Standing = { isRunning: false, isAsking: false, hasDone: false, reply: "" }
  const reach: Reach = {
    station: "workers",
    ownerOf: () => owner,
    lead: async () => "lead",
    send: async (to, body, id) => { mail.push({ to, body, id }) },
    standing: async () => standing,
  }
  const pass = () => ({ tend: { requests: requests.handle("workers") }, ctx: { id: "workers", ...requests.props("workers") } })
  const open = (id: string) => requests.handle("prs").open({ to: "workers", kind: "revise", id, input })
  const outcome = (id: string) => requests.props("prs").asked.find((request) => request.id === id)!.outcome
  return { persist, mail, reach, pass, open, outcome, setOwner: (id: string | null) => { owner = id }, setStanding: (next: Standing) => { standing = next } }
}

test("a restart mid-request neither mails the Lead twice nor forgets that the Worker ran", async () => {
  const w = world()
  await w.open("r1")
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.mail.filter((mail) => mail.to === "lead")).toHaveLength(1)
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.mail.filter((mail) => mail.to === "lead").map((mail) => mail.id)).toEqual(["lead-r1"])
  w.setOwner("worker")
  w.setStanding({ isRunning: true, isAsking: false, hasDone: false, reply: "" })
  await createRevising(w.persist).pass(w.pass(), w.reach)
  w.setStanding({ isRunning: false, isAsking: false, hasDone: false, reply: "" })
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.outcome("r1")).toMatchObject({ state: "settled", result: { sessionId: "worker", reply: "" } })
})

test("a Worker that finished its turn between two passes is answered from its done report, never refused", async () => {
  const w = world()
  await w.open("r1")
  w.setOwner("worker")
  w.setStanding({ isRunning: false, isAsking: false, hasDone: true, reply: "I disagree: it is guarded upstream." })
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.outcome("r1")).toMatchObject({ state: "settled", result: { sessionId: "worker", reply: "I disagree: it is guarded upstream." } })
})

test("a Worker still asking the person keeps the request pending", async () => {
  const w = world()
  await w.open("r1")
  w.setOwner("worker")
  w.setStanding({ isRunning: false, isAsking: true, hasDone: false, reply: "" })
  const revising = createRevising(w.persist)
  for (let pass = 0; pass < 8; pass += 1) await revising.pass(w.pass(), w.reach)
  expect(w.outcome("r1")).toMatchObject({ state: "pending" })
})

test("a request no Worker resolves is refused after the bound, and the bound survives a restart", async () => {
  const w = world()
  await w.open("r1")
  for (let pass = 0; pass < LEAD_PASSES_AT_MOST + 1; pass += 1) await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.outcome("r1")).toMatchObject({ state: "refused", refusal: "No Worker took the findings." })
})
