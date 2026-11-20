import type { ProgramEvent } from "./index"

export type EventQueue = {
  push(...events: readonly ProgramEvent[]): void
  end(): void
  events(taken: (event: ProgramEvent) => void): AsyncGenerator<ProgramEvent>
}

export const eventQueue = (first: readonly ProgramEvent[]): EventQueue => {
  const queued: ProgramEvent[] = [...first]
  const wakes: (() => void)[] = []
  let ended = false

  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken()
  }

  return {
    push: (...events) => {
      queued.push(...events)
      wake()
    },
    end: () => {
      ended = true
      wake()
    },
    events: async function* (taken) {
      while (!ended || queued.length > 0) {
        const event = queued.shift()
        if (event === undefined) {
          await new Promise<void>((resolve) => { wakes.push(resolve) })
        } else {
          taken(event)
          yield event
        }
      }
    },
  }
}
