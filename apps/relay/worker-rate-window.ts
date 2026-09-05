/** Durable, bounded abuse window for a hibernating relay Durable Object. */

import { sha256Hex } from "../../packages/protocol/src/frames"
import type { WorkerFenceStorage } from "./ownership-fence-worker"
import type { AsyncRateWindow } from "./rate-window"

const STORAGE_KEY = "tend:relay:machine-enrollment-rate-window"
const FORMAT_VERSION = 1
const MAX_ACTIVE_ADDRESSES = 512

type StoredRateWindow = {
  readonly version: typeof FORMAT_VERSION
  readonly attempts: readonly (readonly [string, readonly number[]])[]
}

const decode = (value: unknown): Map<string, number[]> => {
  if (value === undefined) return new Map()
  if (
    typeof value !== "object" ||
    value === null ||
    Object.keys(value).sort().join(",") !== "attempts,version" ||
    (value as Partial<StoredRateWindow>).version !== FORMAT_VERSION ||
    !Array.isArray((value as Partial<StoredRateWindow>).attempts)
  ) {
    throw new Error("corrupt Worker machine-enrollment rate window")
  }
  const decoded = new Map<string, number[]>()
  for (const entry of (value as StoredRateWindow).attempts) {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      typeof entry[0] !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry[0]) ||
      !Array.isArray(entry[1]) ||
      entry[1].some((stamp) =>
        typeof stamp !== "number" ||
        !Number.isSafeInteger(stamp) ||
        stamp < 0
      ) ||
      decoded.has(entry[0])
    ) {
      throw new Error("corrupt Worker machine-enrollment rate window")
    }
    decoded.set(entry[0], [...entry[1]])
  }
  return decoded
}

const encode = (attempts: Map<string, number[]>): StoredRateWindow => ({
  version: FORMAT_VERSION,
  attempts: [...attempts]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([digest, stamps]) => [digest, stamps] as const),
})

export const createWorkerMachineEnrollmentRateWindow = (
  storage: WorkerFenceStorage,
  options: {
    readonly limit: number
    readonly windowMs: number
    readonly now?: () => number
  },
): AsyncRateWindow => ({
  consume: async (address) => {
    const addressDigest = await sha256Hex(address)
    const at = (options.now ?? Date.now)()
    return storage.transactionSync(() => {
      const attempts = decode(storage.kv.get<unknown>(STORAGE_KEY))
      if (
        attempts.size > MAX_ACTIVE_ADDRESSES ||
        [...attempts.values()].some((stamps) => stamps.length > options.limit)
      ) {
        throw new Error("corrupt Worker machine-enrollment rate window")
      }
      for (const [digest, stamps] of attempts) {
        const recent = stamps.filter((stamp) => at - stamp < options.windowMs)
        if (recent.length === 0) attempts.delete(digest)
        else attempts.set(digest, recent)
      }
      const recent = attempts.get(addressDigest)
      if (recent === undefined) {
        if (options.limit < 1) return true
        if (attempts.size >= MAX_ACTIVE_ADDRESSES) return true
        attempts.set(addressDigest, [at])
        storage.kv.put(STORAGE_KEY, encode(attempts))
        return false
      }
      if (recent.length >= options.limit) return true
      recent.push(at)
      attempts.set(addressDigest, recent)
      storage.kv.put(STORAGE_KEY, encode(attempts))
      return recent.length > options.limit
    })
  },
})
