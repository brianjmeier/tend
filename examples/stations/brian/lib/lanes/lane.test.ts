import { expect, test } from "bun:test"
import { startWorker, type LaneIo } from "./lane"
import { emptyMemory, type Remembered, type Session } from "./memory"

const worker = (startedAt: number): Session => ({ id: "sess-1", running: false, checkout: "/clone", startedAt, lastActiveAt: startedAt, heldBy: null })

const briefing = () => {
  const keys: string[] = []
  const io = {
    now: () => 50,
    workers: {
      findOrCreate: async (remembered: Session | null) => ({ session: remembered!, isNew: false }),
      send: async (_session: Session, _body: string, _tags: string[], requestId: string) => { keys.push(requestId) },
      relay: async () => {},
    },
  } as unknown as LaneIo<unknown>
  const brief = (startedAt: number, words: string) => {
    const subject: Remembered<unknown, "fix"> = { memory: { ...emptyMemory<unknown, "fix">(), sessions: { fix: worker(startedAt) } } }
    return startWorker(subject, "fix", io, { brief: words, instruction: null, stamp: "head-1", branch: "b" })
  }
  return { keys, brief }
}

test("a brief sent again before its start is recorded is the same send; the next start's brief, or other words, is a send of its own", async () => {
  const { keys, brief } = briefing()
  await brief(10, "Fix it.")
  await brief(10, "Fix it.")
  await brief(10, "Fix it, with assignment 2.")
  await brief(50, "Fix it.")
  expect(keys[0]).toBe(keys[1])
  expect(new Set(keys).size).toBe(3)
})
