/**
 * The three small error idioms every daemon feature spelled for itself:
 * a speakable refusal, the one line of an unknown failure, and a set of
 * failures thrown as one. Vocabulary-level and dependency-free, so the
 * relay and the daemon share them; the `tend` SDK keeps its own copies on
 * purpose — the authoring surface and its droppable files import nothing.
 */

/** Throw `message` as the speakable refusal a caller hears verbatim. The
 *  explicit annotation is what lets a `speakably(...)` branch end control
 *  flow for the checker, so a guard needs no cast behind it. */
export const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

/** The failure's message, or the value's string when it is not an Error. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** One failure is thrown as itself; several become an AggregateError whose
 *  message is the first failure's (or the fallback when it has none). */
export const throwFailures = (failures: readonly unknown[], fallbackMessage: string): never => {
  if (failures.length === 1) throw failures[0]
  const first = failures[0]
  throw new AggregateError(failures, first instanceof Error ? first.message : fallbackMessage)
}
