import { expect, test } from "bun:test"
import type { ProgramEvent } from "./index"
import { eventQueue } from "./queue"

const read = async (events: AsyncIterable<ProgramEvent>): Promise<ProgramEvent[]> => {
  const seen: ProgramEvent[] = []
  for await (const event of events) seen.push(event)
  return seen
}

test("the queue hands over its first events, then what is pushed while it is read, and stops once it is ended and drained", async () => {
  const queue = eventQueue([{ kind: "turn-started" }])
  const taken: ProgramEvent[] = []
  const reading = read(queue.events((event) => { taken.push(event) }))
  await Promise.resolve()
  queue.push({ kind: "compacting" }, { kind: "turn-ended" })
  queue.push({ kind: "exited", code: 0 })
  queue.end()
  const expected: ProgramEvent[] = [{ kind: "turn-started" }, { kind: "compacting" }, { kind: "turn-ended" }, { kind: "exited", code: 0 }]
  expect(await reading).toEqual(expected)
  expect(taken).toEqual(expected)
})

test("events pushed before the queue is ended are still handed over after it ends", async () => {
  const queue = eventQueue([])
  queue.push({ kind: "compacting" })
  queue.end()
  expect(await read(queue.events(() => undefined))).toEqual([{ kind: "compacting" }])
})
