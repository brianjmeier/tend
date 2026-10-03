
const keyFor = (sessionId: string): string => `tend.chat.stash.${sessionId}`

export const loadStash = (sessionId: string, storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage): readonly string[] => {
  try {
    const raw = storage?.getItem(keyFor(sessionId)) ?? null
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown)
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
  } catch {
    return []
  }
}

export const saveStash = (sessionId: string, stash: readonly string[], storage: Storage | undefined = typeof window === "undefined" ? undefined : window.localStorage): void => {
  try {
    storage?.setItem(keyFor(sessionId), JSON.stringify(stash))
  } catch {
  }
}

export const stashToggle = (
  draft: string,
  stash: readonly string[],
): { readonly draft: string; readonly stash: readonly string[] } => {
  const words = draft.trim()
  if (words !== "") return { draft: "", stash: [...stash, words] }
  const latest = stash[stash.length - 1]
  return latest === undefined ? { draft, stash } : { draft: latest, stash: stash.slice(0, -1) }
}

export const stashRestore = (
  draft: string,
  stash: readonly string[],
  index: number,
): { readonly draft: string; readonly stash: readonly string[] } => {
  const chosen = stash[index]
  if (chosen === undefined) return { draft, stash }
  const rest = stash.filter((_, at) => at !== index)
  const words = draft.trim()
  return { draft: chosen, stash: words === "" ? rest : [...rest, words] }
}
