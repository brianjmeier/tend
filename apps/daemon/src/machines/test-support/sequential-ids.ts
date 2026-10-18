let instances = 0

/** Deterministic UUID-shaped ids for a test's injected randomness. Each call
 * takes its own instance number, so two sources never mint the same id. */
export const sequentialIds = (): (() => string) => {
  instances += 1
  const instance = instances.toString(16).padStart(8, "0")
  let next = 0
  return () => {
    next += 1
    return `${instance}-0000-4000-8000-${next.toString(16).padStart(12, "0")}`
  }
}
