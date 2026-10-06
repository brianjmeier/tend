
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

export type OwnershipFenceRegistry<Fence extends OwnershipFence> =
  OwnershipFenceStore<Fence> & {
    lookup(candidate: Fence): Promise<Fence | undefined>
    enroll(candidate: Fence): Promise<OwnershipFenceAuthentication<Fence>>
    authenticateExisting(
      candidate: Fence,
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
  readonly initial?: readonly Fence[]
}): OwnershipFenceRegistry<Fence> => {
  const fences = new Map<string, Fence>()
  for (const initial of options.initial ?? []) {
    if (!options.isValid(initial) || fences.has(options.keyOf(initial))) throw new Error("Invalid or duplicate initial ownership fence")
    fences.set(options.keyOf(initial), { ...initial })
  }
  const authenticateExisting = async (
    candidate: Fence,
  ): Promise<OwnershipFenceAuthentication<Fence>> => {
    if (!options.isValid(candidate)) return { kind: "refused" }
    const standing = fences.get(options.keyOf(candidate))
    return standing !== undefined &&
      sameOwnershipFence(standing, candidate, options.keyOf)
      ? { kind: "accepted", fence: standing }
      : { kind: "refused" }
  }
  const enroll = async (
    candidate: Fence,
  ): Promise<OwnershipFenceAuthentication<Fence>> => {
    if (!options.isValid(candidate) || candidate.generation !== 0) {
      return { kind: "refused" }
    }
    const key = options.keyOf(candidate)
    const standing = fences.get(key)
    if (standing !== undefined) {
      return sameOwnershipFence(standing, candidate, options.keyOf)
        ? { kind: "accepted", fence: standing }
        : { kind: "refused" }
    }
    const registered = { ...candidate }
    fences.set(key, registered)
    return { kind: "accepted", fence: registered }
  }
  const authenticateOrRegister = async (
    candidate: Fence,
  ): Promise<OwnershipFenceAuthentication<Fence>> => {
    if (!options.isValid(candidate)) return { kind: "refused" }
    const key = options.keyOf(candidate)
    const standing = fences.get(key)
    if (standing !== undefined) {
      return sameOwnershipFence(standing, candidate, options.keyOf)
        ? { kind: "accepted", fence: standing }
        : { kind: "refused" }
    }
    if (candidate.generation !== 0) return { kind: "refused" }
    const registered = { ...candidate }
    fences.set(key, registered)
    return { kind: "accepted", fence: registered }
  }

  return {
    lookup: async candidate => options.isValid(candidate) ? fences.get(options.keyOf(candidate)) : undefined,
    authenticateOrRegister,
    enroll,
    authenticateExisting,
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
