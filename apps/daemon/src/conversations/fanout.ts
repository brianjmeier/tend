
export const REPLAY_MAX_ITEMS = 100_000
export const REPLAY_MAX_BYTES = 64 * 1024 * 1024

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
  push(item: T): ReplayRefusal | undefined
  subscribe(listener: (item: T) => void): () => void
  clear(): void
}

export const createFanout = <T>(budget: ReplayBudget = {}): Fanout<T> => {
  const { maxItems = REPLAY_MAX_ITEMS, maxBytes = REPLAY_MAX_BYTES } = budget
  const listeners = new Set<(item: T) => void>()
  let buffered: T[] | null = []
  let bufferedBytes = 0
  let refusal: ReplayRefusal | undefined

  const deliver = (listener: (item: T) => void, item: T) => {
    try { listener(item) } catch {  }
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
