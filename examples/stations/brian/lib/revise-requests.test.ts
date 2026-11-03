import { expect, test } from "bun:test"
import { requestTestKit } from "tend/testing"

import { createRevising, decodeProgresses, LEAD_PASSES_AT_MOST, MOVE_PASSES_AT_MOST, type Persist, type Progresses, type Reach, type Standing } from "./revise-requests"

const input = { pr: 212, head: "a".repeat(40), branch: "brian/the-1", movingSession: null, brief: "the findings" }

const world = () => {
  const requests = requestTestKit({ stations: ["fixers", "workers"] })
  let saved: Progresses = {}
  const persist: Persist = { read: async () => decodeProgresses(JSON.parse(JSON.stringify(saved))), write: async (all) => { saved = JSON.parse(JSON.stringify(all)) } }
  const mail: { to: string; body: string; id: string }[] = []
  let owner: string | null = null
  let coming = false
  let standing: Standing = { isRunning: false, isAsking: false, hasDone: false, reply: "" }
  const reach: Reach = {
    station: "workers",
    ownerOf: () => owner,
    lead: async () => "lead",
    send: async (to, body, id) => { mail.push({ to, body, id }) },
    standing: async () => standing,
    isComing: async () => coming,
  }
  const pass = () => ({ tend: { requests: requests.handle("workers") }, ctx: { id: "workers", ...requests.props("workers") } })
  const open = (id: string, movingSession: string | null = null) => requests.handle("fixers").open({ to: "workers", kind: "revise", id, input: { ...input, movingSession } })
  const outcome = (id: string) => requests.props("fixers").asked.find((request) => request.id === id)!.outcome
  return { requests, persist, mail, reach, pass, open, outcome, setOwner: (id: string | null) => { owner = id }, setComing: (is: boolean) => { coming = is }, setStanding: (next: Standing) => { standing = next } }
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
  for (let pass = 0; pass < LEAD_PASSES_AT_MOST + 2; pass += 1) await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.outcome("r1")).toMatchObject({ state: "refused", refusal: "No Worker took the findings." })
})

test("an author still on its way to Workers keeps the request waiting however long its turn runs: no Lead mail, the findings sent once to the author", async () => {
  const w = world()
  await w.open("r1", "author")
  w.setComing(true)
  const revising = createRevising(w.persist)
  for (let pass = 0; pass < LEAD_PASSES_AT_MOST + 5; pass += 1) await revising.pass(w.pass(), w.reach)
  expect(w.mail).toEqual([])
  expect(w.outcome("r1")).toMatchObject({ state: "pending" })
  w.setComing(false)
  w.setOwner("author")
  await revising.pass(w.pass(), w.reach)
  await revising.pass(w.pass(), w.reach)
  expect([...new Set(w.mail.map((mail) => `${mail.to}:${mail.id}`))]).toEqual(["author:r1"])
})

test("a Lead mail that could not be sent is tried again, and one that was sent is not repeated after a failed save", async () => {
  const w = world()
  await w.open("r1")
  let failing = true
  const flaky: Persist = { read: w.persist.read, write: async (all) => { if (failing) throw new Error("disk full"); await w.persist.write(all) } }
  await expect(createRevising(flaky).pass(w.pass(), w.reach)).rejects.toThrow("disk full")
  expect(w.outcome("r1")).toMatchObject({ state: "pending" })
  failing = false
  await createRevising(flaky).pass(w.pass(), w.reach)
  expect([...new Set(w.mail.map((mail) => mail.id))]).toEqual(["lead-r1"])
})

test("progress of requests no longer open is dropped", async () => {
  const w = world()
  await w.open("r1")
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(Object.keys(await w.persist.read())).toEqual(["r1"])
  w.setOwner("worker")
  w.setStanding({ isRunning: false, isAsking: false, hasDone: true, reply: "" })
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(await w.persist.read()).toEqual({})
})

test("a departure PRs dropped frees the request at once: the Lead is mailed on the next pass", async () => {
  const w = world()
  await w.open("r1", "author")
  w.setComing(true)
  const revising = createRevising(w.persist)
  await revising.pass(w.pass(), w.reach)
  expect(w.mail).toEqual([])
  await w.requests.handle("fixers").open({ to: "workers", kind: "revise-unmoved", id: "unmoved-r1", input: { request: "r1" } })
  await revising.pass(w.pass(), w.reach)
  expect(w.mail.map((mail) => mail.to)).toEqual(["lead"])
})

test("an author stuck in its turn for more than the bound gets the Lead mailed once; arriving later it still gets the findings once, not a second Worker's", async () => {
  const w = world()
  await w.open("r1", "author")
  w.setComing(true)
  const revising = createRevising(w.persist)
  for (let pass = 0; pass < MOVE_PASSES_AT_MOST + 3; pass += 1) await revising.pass(w.pass(), w.reach)
  expect(w.mail.filter((mail) => mail.to === "lead")).toHaveLength(1)
  w.setOwner("author")
  await revising.pass(w.pass(), w.reach)
  await revising.pass(w.pass(), w.reach)
  expect([...new Set(w.mail.filter((mail) => mail.to === "author").map((mail) => mail.id))]).toEqual(["r1"])
  expect(w.mail.filter((mail) => mail.to === "lead")).toHaveLength(1)
})

test("a malformed request is refused with its reason and the others go on", async () => {
  const w = world()
  await w.requests.handle("fixers").open({ to: "workers", kind: "revise", id: "bad", input: { pr: "nope" } })
  await w.open("r2")
  w.setOwner("worker")
  w.setStanding({ isRunning: false, isAsking: false, hasDone: true, reply: "fine" })
  await createRevising(w.persist).pass(w.pass(), w.reach)
  expect(w.outcome("bad")).toMatchObject({ state: "refused", refusal: "Invalid PR revision request." })
  expect(w.outcome("r2")).toMatchObject({ state: "settled", result: { reply: "fine" } })
})
