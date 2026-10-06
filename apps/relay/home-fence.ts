
import { HOME_ID_PATTERN } from "../../packages/protocol/src/frames"
import {
  createMemoryOwnershipFenceStore,
  isImmediateOwnershipFenceSuccessor,
  sameOwnershipFence,
  type OwnershipFenceAuthentication,
  type OwnershipFenceStore,
} from "./ownership-fence"

export type HomeFence = {
  readonly homeId: string
  readonly generation: number
  readonly secretDigest: string
}

export type HomeFenceAuthentication = OwnershipFenceAuthentication<HomeFence>

export type HomeFenceStore = OwnershipFenceStore<HomeFence> & {
  lookup(homeId: string): Promise<HomeFence | undefined>
}

export const isValidHomeFence = (value: unknown): value is HomeFence => {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Partial<HomeFence>
  return (
    typeof candidate.homeId === "string" &&
    HOME_ID_PATTERN.test(candidate.homeId) &&
    typeof candidate.generation === "number" &&
    Number.isSafeInteger(candidate.generation) &&
    candidate.generation >= 0 &&
    typeof candidate.secretDigest === "string" &&
    /^[0-9a-f]{64}$/.test(candidate.secretDigest)
  )
}

export const sameHomeFence = (left: HomeFence, right: HomeFence): boolean =>
  sameOwnershipFence(left, right, ({ homeId }) => homeId)

export const isImmediateHomeFenceSuccessor = (
  current: HomeFence,
  successor: HomeFence,
): boolean =>
  isImmediateOwnershipFenceSuccessor(
    current,
    successor,
    ({ homeId }) => homeId,
  )

export const createMemoryHomeFenceStore = (initial: readonly HomeFence[] = []): HomeFenceStore => {
  const registry = createMemoryOwnershipFenceStore({
    keyOf: ({ homeId }) => homeId,
    isValid: isValidHomeFence,
    initial,
  })
  return {
    authenticateOrRegister: registry.authenticateOrRegister, rotate: registry.rotate,
    lookup: homeId => registry.lookup({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
  }
}
