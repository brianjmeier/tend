/** A replay-buffered fan-out: every item pushed before the first subscriber
 *  is held (bounded by count and by encoded size) and replayed to it whole; a
 *  push that would pass either bound is refused outright rather than
 *  truncated, and every later subscriber answers that same refusal. After the
 *  first subscriber, each push goes straight to every current listener and
 *  costs no weighing. One listener's throw is isolated — it must not tear the
 *  stream for anyone else, or strand the pusher. Used identically by the
 *  child owner's frames and the transport driver's events; the only
 *  difference between them is the item type. */

/** The production replay bound. A provider handshake may replay thousands of
 *  frames before the host attaches; past this the history is too big to hold
 *  whole and the stream refuses instead of handing over a partial one. */
export const REPLAY_MAX_ITEMS = 100_000
export const REPLAY_MAX_BYTES = 64 * 1024 * 1024

/** The bound one replay buffer holds — items and the UTF-8 bytes of the
 *  serialised items. Both are weighed only while buffering; an exact bound is
 *  accepted and the next item refuses. */
export type ReplayBudget = {
  readonly maxItems?: number
  readonly maxBytes?: number
}

export type ReplayLimit = "items" | "bytes" | "serialisation"

export class ReplayRefusal extends Error {
  readonly limit: ReplayLimit
  constructor(limit: ReplayLimit, message: string) {
    super(message)
    this.name = "ReplayRefusal"
    this.limit = limit
  }
}

export type Fanout<T> = {
  /** Buffers while no subscriber exists; answers the latched refusal the
   *  moment an item would pass a bound or cannot be weighed. Never throws. */
  push(item: T): ReplayRefusal | undefined
  /** Answers a disposer. The first subscriber drains and clears the replay
   *  buffer; every subsequent one sees only what is pushed from here on.
   *  Throws the latched refusal once the buffer has refused, even after
   *  `clear`. */
  subscribe(listener: (item: T) => void): () => void
  /** Drops every listener and the replay buffer — nothing pushed after this
   *  is held or delivered. A latched refusal stands. */
  clear(): void
}

export const createFanout = <T>(budget: ReplayBudget = {}): Fanout<T> => {
  const { maxItems = REPLAY_MAX_ITEMS, maxBytes = REPLAY_MAX_BYTES } = budget
  const listeners = new Set<(item: T) => void>()
  let buffered: T[] | null = []
  let bufferedBytes = 0
  let refusal: ReplayRefusal | undefined

  const deliver = (listener: (item: T) => void, item: T) => {
    try { listener(item) } catch { /* A listener's bug is the listener's. */ }
  }
  const refuse = (failure: ReplayRefusal): ReplayRefusal => {
    refusal = failure
    buffered = null
    bufferedBytes = 0
    return failure
  }
  const weigh = (item: T): number | ReplayRefusal => {
    let text: string | undefined
    try { text = JSON.stringify(item) }
    catch (error) {
      return new ReplayRefusal("serialisation", `An item in the replay buffer does not serialise; the buffered items were dropped: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (text === undefined) return new ReplayRefusal("serialisation", "An item in the replay buffer does not serialise; the buffered items were dropped.")
    return Buffer.byteLength(text)
  }

  return {
    push: item => {
      if (refusal !== undefined) return refusal
      if (buffered === null) {
        for (const listener of [...listeners]) deliver(listener, item)
        return undefined
      }
      if (buffered.length >= maxItems) {
        return refuse(new ReplayRefusal("items", `The replay buffer reached its ${String(maxItems)}-item bound before the first subscriber attached; the buffered items were dropped.`))
      }
      const weight = weigh(item)
      if (weight instanceof ReplayRefusal) return refuse(weight)
      if (bufferedBytes + weight > maxBytes) {
        return refuse(new ReplayRefusal("bytes", `The replay buffer would pass its ${String(maxBytes)}-byte bound before the first subscriber attached; the buffered items were dropped.`))
      }
      buffered.push(item)
      bufferedBytes += weight
      return undefined
    },
    subscribe: listener => {
      if (refusal !== undefined) throw refusal
      const held = buffered ?? []
      buffered = null
      bufferedBytes = 0
      listeners.add(listener)
      for (const item of held) deliver(listener, item)
      return () => { listeners.delete(listener) }
    },
    clear: () => {
      listeners.clear()
      buffered = null
      bufferedBytes = 0
    },
  }
}
