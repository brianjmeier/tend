/** Atomic credential generations shared by relay route kinds. */

export type OwnershipFence = {
  readonly generation: number
  readonly secretDigest: string
}

export type OwnershipFenceAuthentication<Fence extends OwnershipFence> =
  | { readonly kind: "accepted"; readonly fence: Fence }
  | { readonly kind: "refused" }

export type OwnershipFenceStore<Fence extends OwnershipFence> = {
  authenticateOrRegister(
    candidate: Fence,
  ): Promise<OwnershipFenceAuthentication<Fence>>
  rotate(
    current: Fence,
    successor: Fence,
  ): Promise<OwnershipFenceAuthentication<Fence>>
}

export const sameOwnershipFence = <Fence extends OwnershipFence>(
  left: Fence,
  right: Fence,
  keyOf: (fence: Fence) => string,
): boolean =>
  keyOf(left) === keyOf(right) &&
  left.generation === right.generation &&
  left.secretDigest === right.secretDigest

export const isImmediateOwnershipFenceSuccessor = <
  Fence extends OwnershipFence,
>(
  current: Fence,
  successor: Fence,
  keyOf: (fence: Fence) => string,
): boolean =>
  keyOf(current) === keyOf(successor) &&
  current.generation < Number.MAX_SAFE_INTEGER &&
  successor.generation === current.generation + 1 &&
  successor.secretDigest !== current.secretDigest

export const createMemoryOwnershipFenceStore = <
  Fence extends OwnershipFence,
>(options: {
  readonly keyOf: (fence: Fence) => string
  readonly isValid: (fence: unknown) => fence is Fence
}): OwnershipFenceStore<Fence> => {
  const fences = new Map<string, Fence>()
  return {
    authenticateOrRegister: async (candidate) => {
      if (!options.isValid(candidate)) return { kind: "refused" }
      const key = options.keyOf(candidate)
      const standing = fences.get(key)
      if (standing === undefined) {
        if (candidate.generation !== 0) return { kind: "refused" }
        const registered = { ...candidate }
        fences.set(key, registered)
        return { kind: "accepted", fence: registered }
      }
      return sameOwnershipFence(standing, candidate, options.keyOf)
        ? { kind: "accepted", fence: standing }
        : { kind: "refused" }
    },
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
      const key = options.keyOf(current)
      const standing = fences.get(key)
      if (standing === undefined) return { kind: "refused" }
      if (sameOwnershipFence(standing, successor, options.keyOf)) {
        return { kind: "accepted", fence: { ...standing } }
      }
      if (!sameOwnershipFence(standing, current, options.keyOf)) {
        return { kind: "refused" }
      }
      const advanced = { ...successor }
      fences.set(key, advanced)
      return { kind: "accepted", fence: advanced }
    },
  }
}
