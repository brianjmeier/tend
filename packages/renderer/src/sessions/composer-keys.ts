
export type ComposerKeyFacts = {
  readonly key: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly composing?: boolean
}

export type ComposerCommand =
  | { readonly kind: "send" }
  | { readonly kind: "follow-up" }
  | { readonly kind: "queue" }
  | { readonly kind: "stash" }
  | { readonly kind: "abort" }
  | { readonly kind: "thinking"; readonly delta: 1 | -1 }
  | { readonly kind: "history"; readonly delta: 1 | -1 }

export const composerCommandOf = (
  event: ComposerKeyFacts,
  facts: {
    readonly running: boolean
    readonly draft: string
    readonly caretAtStart?: boolean
    readonly caretAtEnd?: boolean
  },
): ComposerCommand | null => {
  if (event.composing === true) return null
  const cmd = event.metaKey || event.ctrlKey
  if (event.altKey) {
    if (cmd || event.shiftKey) return null
    if (event.key === "ArrowUp") return { kind: "thinking", delta: 1 }
    if (event.key === "ArrowDown") return { kind: "thinking", delta: -1 }
    return null
  }
  if (!cmd && !event.shiftKey) {
    if (event.key === "ArrowUp" && facts.caretAtStart === true) return { kind: "history", delta: -1 }
    if (event.key === "ArrowDown" && facts.caretAtEnd === true) return { kind: "history", delta: 1 }
  }
  if (event.key === "Escape") return facts.running ? { kind: "abort" } : null
  if (cmd && event.key.toLowerCase() === "s" && !event.shiftKey) return { kind: "stash" }
  if (event.key === "Enter") {
    if (event.shiftKey) return null
    return cmd && facts.running ? { kind: "follow-up" } : { kind: "send" }
  }
  if (event.key === "Tab" && !event.shiftKey && !cmd) {
    return facts.running && facts.draft.trim() !== "" ? { kind: "queue" } : null
  }
  return null
}

export const slashQueryOf = (draft: string): string | null => {
  if (!draft.startsWith("/")) return null
  const token = draft.slice(1)
  return /\s/.test(token) ? null : token
}
