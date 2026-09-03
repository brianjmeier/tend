/**
 * The one placeholder rule (h3): 'Message…' on every surface, 'Answer, or
 * steer…' while the session needs you, 'Steer <child>…' on a subagent's
 * own line. The selection never changes it — that prints as a chip.
 */

export const placeholderOf = (facts: {
  readonly needsYou: boolean
  /** The child a steer line belongs to. */
  readonly child?: string
}): string => {
  if (facts.child !== undefined) return `Steer ${facts.child}…`
  return facts.needsYou ? "Answer, or steer…" : "Message…"
}
