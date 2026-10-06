
import {
  isImmediateOwnershipFenceSuccessor,
  sameOwnershipFence,
  type OwnershipFence,
  type OwnershipFenceAuthentication,
  type OwnershipFenceRegistry,
} from "./ownership-fence"

export type WorkerFenceStorage = {
  readonly kv: {
    get<T = unknown>(key: string): T | undefined
    put(key: string, value: unknown): void
    list<T = unknown>(
      options?: { prefix?: string; limit?: number },
    ): Iterable<readonly [string, T]>
  }
  transactionSync<T>(callback: () => T): T
}

export type WorkerOwnershipFenceRegistry<Fence extends OwnershipFence> =
  OwnershipFenceRegistry<Fence> & {
    lookupSync(candidate: Fence): Fence | undefined
    authenticateExistingSync(
      candidate: Fence,
    ): OwnershipFenceAuthentication<Fence>
  }

export const createWorkerOwnershipFenceRegistry = <
  Fence extends OwnershipFence,
>(options: {
  readonly storage: WorkerFenceStorage
  readonly storageKey: (fence: Fence) => string
  readonly keyOf: (fence: Fence) => string
  readonly isValid: (value: unknown) => value is Fence
  readonly encode: (fence: Fence) => unknown
  readonly decode: (value: unknown, candidate: Fence) => Fence
}): WorkerOwnershipFenceRegistry<Fence> => {
  const standing = (candidate: Fence): Fence | undefined => {
    const stored = options.storage.kv.get<unknown>(options.storageKey(candidate))
    if (stored === undefined) return undefined
    const found = options.decode(stored, candidate)
    if (
      !options.isValid(found) ||
      options.keyOf(found) !== options.keyOf(candidate)
    ) {
      throw new Error("corrupt Worker ownership fence")
    }
    return found
  }
  const authenticateExistingSync = (
    candidate: Fence,
  ): OwnershipFenceAuthentication<Fence> => {
    if (!options.isValid(candidate)) return { kind: "refused" }
    const found = standing(candidate)
    return found !== undefined &&
      sameOwnershipFence(found, candidate, options.keyOf)
      ? { kind: "accepted", fence: found }
      : { kind: "refused" }
  }

  return {
    lookup: async candidate => options.isValid(candidate) ? standing(candidate) : undefined,
    lookupSync: candidate => options.isValid(candidate) ? standing(candidate) : undefined,
    authenticateOrRegister: async (candidate) => {
      if (!options.isValid(candidate)) return { kind: "refused" }
      return options.storage.transactionSync(() => {
        const found = standing(candidate)
        if (found === undefined) {
          if (candidate.generation !== 0) return { kind: "refused" }
          options.storage.kv.put(
            options.storageKey(candidate),
            options.encode(candidate),
          )
          return { kind: "accepted", fence: { ...candidate } }
        }
        return sameOwnershipFence(found, candidate, options.keyOf)
          ? { kind: "accepted", fence: found }
          : { kind: "refused" }
      })
    },
    enroll: async (candidate) => {
      if (!options.isValid(candidate) || candidate.generation !== 0) {
        return { kind: "refused" }
      }
      return options.storage.transactionSync(() => {
        const found = standing(candidate)
        if (found === undefined) {
          options.storage.kv.put(
            options.storageKey(candidate),
            options.encode(candidate),
          )
          return { kind: "accepted", fence: { ...candidate } }
        }
        return sameOwnershipFence(found, candidate, options.keyOf)
          ? { kind: "accepted", fence: found }
          : { kind: "refused" }
      })
    },
    authenticateExisting: async (candidate) =>
      authenticateExistingSync(candidate),
    authenticateExistingSync,
    rotate: async (current, successor) => {
      if (
        !options.isValid(current) ||
        !options.isValid(successor) ||
        !isImmediateOwnershipFenceSuccessor(
          current,
          successor,
          options.keyOf,
        )
      ) {
        return { kind: "refused" }
      }
      return options.storage.transactionSync(() => {
        const found = standing(current)
        if (found === undefined) return { kind: "refused" }
        if (sameOwnershipFence(found, successor, options.keyOf)) {
          return { kind: "accepted", fence: found }
        }
        if (!sameOwnershipFence(found, current, options.keyOf)) {
          return { kind: "refused" }
        }
        options.storage.kv.put(
          options.storageKey(successor),
          options.encode(successor),
        )
        return { kind: "accepted", fence: { ...successor } }
      })
    },
  }
}
