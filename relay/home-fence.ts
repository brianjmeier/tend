/** Relay ownership is separate from live routing. A runtime may supply one
 * atomic authority operation while the durable adapters are built. */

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
}

/** Process-local test adapter. Internet-facing entrypoints must not use it:
 * anonymous first claims would otherwise accumulate until process exit. */
export const createMemoryHomeFenceStore = (): HomeFenceStore => {
  const fences = new Map<string, HomeFence>()
  return {
    authenticateOrRegister: async (candidate) => {
      const standing = fences.get(candidate.homeId)
      if (standing === undefined) {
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
  }
}
