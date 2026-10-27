import { expect, test } from "bun:test"

import type { TendBoardSession } from "../../../protocol/src/client"
import { askerStandingOf, type BoardPlace } from "./asker-standing"

const DEV_BRIAN = "brian_theoai_ai@dev-brian"

const session = (id: string, callsign: string, overrides: Partial<TendBoardSession> = {}): BoardPlace["sessions"][number] => ({
  id,
  callsign,
  alive: true,
  refs: [],
  createdAt: "2026-10-22T18:16:00.000Z",
  ...overrides,
})

const LEAD_REF = [{ kind: "backlog-lead", id: "lead" }]

const backlogOnDevBrian = (amberHawkAlive: boolean, merryTernAlive: boolean): BoardPlace[] => [
  {
    id: "backlog",
    sessions: [
      session("sess-3fa96774-ee58", "merry-tern", { alive: merryTernAlive, refs: LEAD_REF, createdAt: "2026-10-22T18:16:08.841Z" }),
      session("sess-83d26bb8-d953", "amber-hawk", { alive: amberHawkAlive, refs: LEAD_REF, createdAt: "2026-10-22T18:16:21.708Z" }),
      session("sess-f785d823-42e0", "grand-pelican", { alive: false, refs: LEAD_REF, createdAt: "2026-10-22T18:16:35.345Z" }),
      session("sess-c4322ec0-1a6c", "rustic-panda", { refs: [{ kind: "ticket", id: "THE-5689" }] }),
    ],
  },
]

const brianCard = { sessionId: "sess-83d26bb8-d953", machine: DEV_BRIAN }

test("Brian's Backlog lead card: its asker amber-hawk stopped while merry-tern, carrying the same lead ref, works on, so the card opens merry-tern", () => {
  expect(askerStandingOf(brianCard, backlogOnDevBrian(false, true), false)).toEqual({ kind: "replaced", sessionId: "sess-3fa96774-ee58", callsign: "merry-tern" })
})

test("Brian's Backlog lead card while dev-brian does not answer: out of reach, named by its short machine name", () => {
  expect(askerStandingOf(brianCard, backlogOnDevBrian(false, true), true)).toEqual({ kind: "out-of-reach", machine: "dev-brian" })
})

test("an asker that is still working opens itself, even beside other sessions carrying its ref", () => {
  expect(askerStandingOf(brianCard, backlogOnDevBrian(true, true), false)).toEqual({ kind: "here", sessionId: "sess-83d26bb8-d953" })
})

test("a stopped asker that no working session took over still opens itself", () => {
  expect(askerStandingOf(brianCard, backlogOnDevBrian(false, false), false)).toEqual({ kind: "here", sessionId: "sess-83d26bb8-d953" })
})

test("a stopped asker carrying no ref is never taken over by another session", () => {
  const board: BoardPlace[] = [{ id: "workers", sessions: [session("sess-old", "old-owl", { alive: false }), session("sess-new", "new-owl")] }]
  expect(askerStandingOf({ sessionId: "sess-old", machine: "local" }, board, false)).toEqual({ kind: "here", sessionId: "sess-old" })
})

test("a session carrying the ref on another station does not take over", () => {
  const board: BoardPlace[] = [
    { id: "backlog", sessions: [session("sess-old", "old-owl", { alive: false, refs: LEAD_REF })] },
    { id: "workers", sessions: [session("sess-new", "new-owl", { refs: LEAD_REF })] },
  ]
  expect(askerStandingOf({ sessionId: "sess-old", machine: "local" }, board, false)).toEqual({ kind: "here", sessionId: "sess-old" })
})

test("of several working sessions carrying the ref, the newest takes over", () => {
  const board: BoardPlace[] = [{
    id: "backlog",
    sessions: [
      session("sess-old", "old-owl", { alive: false, refs: LEAD_REF, createdAt: "2026-10-20T00:00:00.000Z" }),
      session("sess-mid", "mid-owl", { refs: LEAD_REF, createdAt: "2026-10-21T00:00:00.000Z" }),
      session("sess-new", "new-owl", { refs: LEAD_REF, createdAt: "2026-10-22T00:00:00.000Z" }),
    ],
  }]
  expect(askerStandingOf({ sessionId: "sess-old", machine: "local" }, board, false)).toEqual({ kind: "replaced", sessionId: "sess-new", callsign: "new-owl" })
})

test("an asker on no station of the board is gone", () => {
  expect(askerStandingOf({ sessionId: "sess-archived", machine: "local" }, backlogOnDevBrian(false, true), false)).toEqual({ kind: "gone" })
})
