export const placeholderOf = (facts: { readonly needsYou: boolean }): string => (facts.needsYou ? "Answer, or steer…" : "Message…")
