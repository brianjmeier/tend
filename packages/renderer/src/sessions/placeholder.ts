
export const placeholderOf = (facts: {
  readonly needsYou: boolean
  readonly child?: string
}): string => {
  if (facts.child !== undefined) return `Steer ${facts.child}…`
  return facts.needsYou ? "Answer, or steer…" : "Message…"
}
