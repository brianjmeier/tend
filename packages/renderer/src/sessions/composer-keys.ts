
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

export type Mention = { readonly start: number; readonly query: string }

export const mentionQueryOf = (draft: string, caret: number): Mention | null => {
  const before = draft.slice(0, caret)
  const match = /(^|\s)@([a-z0-9-]*)$/i.exec(before)
  if (match === null) return null
  const after = draft.slice(caret)
  if (/^[a-z0-9-]/i.test(after)) return null
  return { start: before.length - match[2]!.length - 1, query: match[2]! }
}

type Mentionable = { readonly id: string; readonly callsign: string; readonly displayName: string }

export const MENTION_ROWS = 8

export const mentionRowsOf = <S extends Mentionable>(sessions: Iterable<S>, query: string, own: string): S[] => {
  const lower = query.toLowerCase()
  const others = [...sessions].filter((session) => session.id !== own)
  const called = (session: S): string => session.callsign.toLowerCase()
  const starts = others.filter((session) => called(session).startsWith(lower))
  const holds = others.filter((session) => !called(session).startsWith(lower) && called(session).includes(lower))
  const named = others.filter((session) => !called(session).includes(lower) && session.displayName.toLowerCase().includes(lower))
  return [...starts, ...holds, ...named].slice(0, MENTION_ROWS)
}

export const completeMention = (draft: string, mention: Mention, callsign: string): { draft: string; caret: number } => {
  const inserted = `@${callsign} `
  const end = mention.start + 1 + mention.query.length
  return { draft: draft.slice(0, mention.start) + inserted + draft.slice(end), caret: mention.start + inserted.length }
}
