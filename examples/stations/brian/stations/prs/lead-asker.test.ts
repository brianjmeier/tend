import { expect, test } from "bun:test"

import type { Tend } from "tend"

import { askerOfLead, type BoardAsks } from "./lead-asker"

const lead: BoardAsks = {
  id: "lead",
  refs: [{ kind: "prs-lead" }],
  asks: [
    { id: "ask:open", answer: null },
    { id: "ask:answered", answer: { values: ["Mute it"], by: { kind: "person" } } },
    { id: "ask:withdrawn", answer: { values: ["no longer needed: #1's head moved to f00dfee"], by: { kind: "asker" } } },
    { id: "ask:archived", answer: { values: ["its session was archived"], by: { kind: "closed" } } },
  ],
}
const isLead = (session: BoardAsks) => session.id === "lead"
const sessionsWith = (more: object): Pick<Tend, "sessions"> => ({ sessions: { ask: async () => { throw new Error("no ask here") }, ...more } }) as unknown as Pick<Tend, "sessions">

test("the ladder withdraws its question on the session that holds it, and reads a withdrawn or archive-closed question as unanswered", async () => {
  const withdrawn: unknown[] = []
  const asker = askerOfLead(isLead)(sessionsWith({ withdrawAsk: async (id: string, input: unknown) => { withdrawn.push([id, input]) } }), [lead])
  await asker.withdraw!("ask:open", "no longer needed: #1 is no longer stalled: review asked")
  await asker.withdraw!("ask:gone", "no longer needed")
  expect(withdrawn).toEqual([["lead", { ask: "ask:open", why: "no longer needed: #1 is no longer stalled: review asked" }]])
  expect(asker.answerOf("ask:answered")).toBe("Mute it")
  expect(asker.answerOf("ask:withdrawn")).toBeNull()
  expect(asker.answerOf("ask:archived")).toBeNull()
  expect(asker.answerOf("ask:open")).toBeNull()
})

test("on a Tend without sessions.withdrawAsk, the ladder has nothing to withdraw with", () => {
  expect(askerOfLead(isLead)(sessionsWith({}), [lead]).withdraw).toBeNull()
})
