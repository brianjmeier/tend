/** Relay ownership is separate from live routing. A runtime may supply one
 * atomic authority operation while the durable adapters are built. */

import { HOME_ID_PATTERN } from "./frames"

export type HomeFence = {
  readonly homeId: string
  readonly generation: number
  readonly secretDigest: string
}

export type HomeFenceAuthentication =
  | { readonly kind: "accepted"; readonly fence: HomeFence }
  | { readonly kind: "refused" }

export type HomeFenceStore = {
  authenticateOrRegister(candidate: HomeFence): Promise<HomeFenceAuthentication>
  rotate(current: HomeFence, successor: HomeFence): Promise<HomeFenceAuthentication>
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
  left.homeId === right.homeId &&
  left.generation === right.generation &&
  left.secretDigest === right.secretDigest

export const isImmediateHomeFenceSuccessor = (
  current: HomeFence,
  successor: HomeFence,
): boolean =>
  current.homeId === successor.homeId &&
  current.generation < Number.MAX_SAFE_INTEGER &&
  successor.generation === current.generation + 1 &&
  successor.secretDigest !== current.secretDigest

/** Process-local test adapter. Internet-facing entrypoints must not use it:
 * anonymous first claims would otherwise accumulate until process exit. */
export const createMemoryHomeFenceStore = (): HomeFenceStore => {
  const fences = new Map<string, HomeFence>()
  return {
    authenticateOrRegister: async (candidate) => {
      const standing = fences.get(candidate.homeId)
      if (standing === undefined) {
        if (candidate.generation !== 0) return { kind: "refused" }
        const registered = { ...candidate }
        fences.set(candidate.homeId, registered)
        return { kind: "accepted", fence: registered }
      }
      if (
        standing.generation !== candidate.generation ||
        standing.secretDigest !== candidate.secretDigest
      ) {
        return { kind: "refused" }
      }
      return { kind: "accepted", fence: standing }
    },
    rotate: async (current, successor) => {
      if (!isImmediateHomeFenceSuccessor(current, successor)) return { kind: "refused" }
      const standing = fences.get(current.homeId)
      if (standing === undefined) return { kind: "refused" }
      if (sameHomeFence(standing, successor)) {
        return { kind: "accepted", fence: { ...standing } }
      }
      if (!sameHomeFence(standing, current)) return { kind: "refused" }
      const advanced = { ...successor }
      fences.set(current.homeId, advanced)
      return { kind: "accepted", fence: advanced }
    },
  }
}
