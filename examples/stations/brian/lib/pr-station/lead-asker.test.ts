import { expect, test } from "bun:test"

import type { Tend } from "tend"

import { askerOfLead, type BoardAsks } from "./lead-asker"

const PRS = { kind: "station", stationId: "fixers" }
const lead: BoardAsks = {
  id: "lead",
  refs: [{ kind: "fixers-lead" }],
  asks: [
    { id: "ask:open", raisedBy: PRS, answer: null },
    { id: "ask:answered", raisedBy: PRS, answer: { values: ["Mute it"], by: { kind: "person" } } },
    { id: "ask:withdrawn", raisedBy: PRS, answer: { values: ["no longer needed: #1's head moved to f00dfee"], by: { kind: "asker" } } },
    { id: "ask:archived", raisedBy: PRS, answer: { values: ["its session was archived"], by: { kind: "closed" } } },
    { id: "ask:workers", raisedBy: { kind: "station", stationId: "workers" }, answer: null },
    { id: "ask:agent", raisedBy: { kind: "agent" }, answer: null },
  ],
}
const worker: BoardAsks = { id: "worker", asks: [{ id: "ask:elsewhere", raisedBy: PRS, answer: null }] }
const isLead = (session: BoardAsks) => session.id === "lead"
const sessionsWith = (more: object): Pick<Tend, "sessions"> => ({ sessions: { ask: async () => { throw new Error("no ask here") }, ...more } }) as unknown as Pick<Tend, "sessions">

test("the ladder withdraws its question on the session that holds it, and reads a withdrawn or archive-closed question as unanswered", async () => {
  const withdrawn: unknown[] = []
  const asker = askerOfLead(isLead, "fixers")(sessionsWith({ withdrawAsk: async (id: string, input: unknown) => { withdrawn.push([id, input]) } }), [lead])
  expect(await asker.withdraw!("ask:open", "no longer needed: #1 is no longer stalled: review asked")).toBe(true)
  expect(withdrawn).toEqual([["lead", { ask: "ask:open", why: "no longer needed: #1 is no longer stalled: review asked" }]])
  expect(asker.answerOf("ask:answered")).toBe("Mute it")
  expect(asker.answerOf("ask:withdrawn")).toBeNull()
  expect(asker.answerOf("ask:archived")).toBeNull()
  expect(asker.answerOf("ask:open")).toBeNull()
})

test("a question no session holds is not withdrawn, and the asker says so instead of counting it done", async () => {
  const withdrawn: unknown[] = []
  const asker = askerOfLead(isLead, "fixers")(sessionsWith({ withdrawAsk: async (id: string, input: unknown) => { withdrawn.push([id, input]) } }), [lead])
  expect(await asker.withdraw!("ask:gone", "no longer needed")).toBe(false)
  expect(withdrawn).toEqual([])
})

test("the open questions it lists are the ones this station raised on the lead's board, not another station's, an agent's, an answered one or one on another board", () => {
  expect(askerOfLead(isLead, "fixers")(sessionsWith({}), [lead, worker]).raised()).toEqual(["ask:open"])
})

test("a question stands open while any board holds it unanswered, and not once it was withdrawn or its session is gone", () => {
  const asker = askerOfLead(isLead, "fixers")(sessionsWith({}), [lead, worker])
  expect(asker.isOpen("ask:open")).toBe(true)
  expect(asker.isOpen("ask:elsewhere")).toBe(true)
  expect(asker.isOpen("ask:withdrawn")).toBe(false)
  expect(asker.isOpen("ask:gone")).toBe(false)
})

test("on a Tend without sessions.withdrawAsk, the ladder has nothing to withdraw with", () => {
  expect(askerOfLead(isLead, "fixers")(sessionsWith({}), [lead]).withdraw).toBeNull()
})
