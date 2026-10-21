import { expect, test } from "bun:test"
import { continueSession } from "../lane-session"
import { startWorker, type LaneIo } from "./lane"
import { emptyMemory, type Remembered, type Session } from "./memory"

const worker = (startedAt: number): Session => ({ id: "sess-1", running: false, checkout: "/clone", startedAt, lastActiveAt: startedAt, heldBy: null })

const briefing = () => {
  const kept = new Set<string>()
  const heard: string[] = []
  const sessions = {
    send: async ({ body, requestId }: { body: string; requestId: string }) => {
      if (!kept.has(requestId)) heard.push(body)
      kept.add(requestId)
    },
    prompt: async () => {},
    revive: async () => {},
  }
  const io = {
    now: () => 50,
    workers: {
      findOrCreate: async (remembered: Session | null) => ({ session: remembered!, isNew: false }),
      send: (session: Session, body: string, tags: string[], requestId: string) => continueSession(sessions, session, body, tags, requestId),
      relay: async () => {},
    },
  } as unknown as LaneIo<unknown>
  const brief = (startedAt: number, words: string, refusal: string | null = null) => {
    const subject: Remembered<unknown, "fix"> = { memory: { ...emptyMemory<unknown, "fix">(), sessions: { fix: worker(startedAt) }, refusal: refusal === null ? null : { why: refusal } } }
    return startWorker(subject, "fix", io, { brief: words, instruction: null, stamp: "head-1", branch: "b" })
  }
  return { heard, brief }
}

test("a brief sent again before its start is recorded is heard once; the next start's brief, or other words, is heard as its own", async () => {
  const { heard, brief } = briefing()
  await brief(10, "Fix it.")
  await brief(10, "Fix it.")
  await brief(10, "Fix it, with assignment 2.")
  await brief(50, "Fix it.")
  expect(heard).toEqual(["Fix it.", "Fix it, with assignment 2.", "Fix it."])
})

test("a lane whose last report was refused asks for it again in the next brief it sends", async () => {
  const { heard, brief } = briefing()
  await brief(10, "Fix it.", "needs `why`")
  expect(heard).toEqual(["Fix it.\n\nYour last report was refused: it needs `why`. File it again in the shape the brief asks for."])
})
