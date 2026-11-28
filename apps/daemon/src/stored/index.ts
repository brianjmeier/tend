import { STORED_FACT_BYTES, STORED_FACTS, STORED_NAME_BYTES, STORED_WAIT_MS, type Answer, type Json, type StoredFact } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { thrownWords, type Timers } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import type { Read } from "../serve/index"
import type { Doc, PartKey, Writer } from "../state/index"

export type Stored = {
  read(key: string): Read<StoredFact>
  write(key: string, value: Json | null): Promise<Answer>
  next(key: string, held: Json | null, signal: AbortSignal): Promise<Read<StoredFact>>
}

const SCOPE = "stored"

const PREFIX = `${SCOPE}/`

const bytesOf = (text: string): number => new TextEncoder().encode(text).length

const nameRefusal = (key: string): string | null => {
  if (key.length === 0) return "A stored fact needs a name, and this one has none."
  const bytes = bytesOf(key)
  return bytes > STORED_NAME_BYTES ? `A stored fact's name is at most ${STORED_NAME_BYTES} bytes, and this one is ${bytes} bytes.` : null
}

const partOf = (key: string): PartKey => partKey([SCOPE, key])

const valueIn = (doc: Doc, key: string): Json | null => doc.part(partOf(key))

const countIn = (doc: Doc): number => doc.keys().filter((part) => part.startsWith(PREFIX)).length

const same = (one: Json | null, other: Json | null): boolean => JSON.stringify(one) === JSON.stringify(other)

const factOf = (value: Json | null): Read<StoredFact> => ({ kind: "read", answer: { value } })

const unnamed = (why: string): Read<StoredFact> => ({ kind: "refused", error: "invalid", why })

const FULL = `Tend stores at most ${STORED_FACTS} facts, and all ${STORED_FACTS} are taken: remove one before storing another under a new name.`

type Made = { readonly kind: "written"; readonly answer: Answer; readonly value: Json | null } | { readonly kind: "refused"; readonly answer: Answer }

export const storedOn = (writer: Writer, timers: Timers): Stored => {
  const committed = async (key: string, change: (doc: Doc) => Made): Promise<Answer> => {
    let answer: Answer = done("stored", key)
    try {
      await writer.commit((doc) => {
        const made = change(doc)
        answer = made.answer
        return made.kind === "refused" ? new Map() : new Map([[partOf(key), made.value]])
      })
      return answer
    } catch (error) {
      return refused("unreachable", `Tend could not store ${key}: ${thrownWords(error)}`)
    }
  }

  const next = (key: string, held: Json | null, signal: AbortSignal): Promise<Read<StoredFact>> => {
    const now = (): Read<StoredFact> => factOf(valueIn(writer.doc(), key))
    if (!same(valueIn(writer.doc(), key), held) || signal.aborted) return Promise.resolve(now())
    return new Promise((resolve) => {
      const own = new AbortController()
      const wake = (): void => {
        if (own.signal.aborted) return
        own.abort()
        timers.clearTimeout(timer)
        signal.removeEventListener("abort", wake)
        resolve(now())
      }
      const timer = timers.setTimeout(wake, STORED_WAIT_MS)
      signal.addEventListener("abort", wake, { once: true })
      writer.watch((doc) => {
        if (!same(valueIn(doc, key), held)) wake()
      }, own.signal)
    })
  }

  return {
    read: (key) => {
      const why = nameRefusal(key)
      return why === null ? factOf(valueIn(writer.doc(), key)) : unnamed(why)
    },
    write: async (key, value) => {
      const why = nameRefusal(key)
      if (why !== null) return refused("invalid", why)
      if (value === null) return committed(key, () => ({ kind: "written", answer: done("removed", key), value: null }))
      const bytes = bytesOf(JSON.stringify(value))
      if (bytes > STORED_FACT_BYTES) return refused("invalid", `A stored fact holds at most ${STORED_FACT_BYTES} bytes, and this one is ${bytes} bytes: store less under one name.`)
      return committed(key, (doc) => (valueIn(doc, key) === null && countIn(doc) >= STORED_FACTS ? { kind: "refused", answer: refused("invalid", FULL) } : { kind: "written", answer: done("stored", key), value }))
    },
    next: (key, held, signal) => {
      const why = nameRefusal(key)
      return why === null ? next(key, held, signal) : Promise.resolve(unnamed(why))
    },
  }
}
