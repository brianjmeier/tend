
export type GuidanceFact = {
  readonly supplied: readonly string[]
  readonly discovered: readonly string[]
  readonly line: string
}

const SUPPLIED_SKILL = /[\\/]sess-[A-Za-z0-9-]+(?:\.launch-files(?:[\\/]|$)|[\\/]tend-skills[\\/]skills[\\/])/

const PROOF = "registration only, not proof a model read or followed it"

const stringsOf = (value: unknown, depth = 3, seen = new Set<object>()): string[] => {
  if (typeof value === "string") return [value]
  if (depth === 0 || typeof value !== "object" || value === null || seen.has(value)) return []
  seen.add(value)
  const children = Array.isArray(value) ? value : Object.values(value)
  return children.slice(0, 32).flatMap((child) => stringsOf(child, depth - 1, seen))
}

const skillNameOf = (name: string) => (name.startsWith("skill:") ? name.slice("skill:".length) : name)

export const guidanceFactOf = (answer: unknown): GuidanceFact | null => {
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) return null
  const commands = (answer as { commands?: unknown }).commands
  if (!Array.isArray(commands)) return null
  const supplied: string[] = []
  const discovered: string[] = []
  for (const entry of commands) {
    if (typeof entry !== "object" || entry === null) continue
    const { name, source, location, sourceInfo } = entry as Record<string, unknown>
    if (source !== "skill" || typeof name !== "string" || name.length === 0) continue
    const launched = [...stringsOf(location), ...stringsOf(sourceInfo)].some((text) => SUPPLIED_SKILL.test(text))
    ;(launched ? supplied : discovered).push(skillNameOf(name))
  }
  return { supplied, discovered, line: lineOf(supplied, discovered) }
}

const lineOf = (supplied: readonly string[], discovered: readonly string[]): string => {
  const own = discovered.length === 0 ? "" : `; Pi's own skills: ${discovered.join(", ")}`
  if (supplied.length > 0) return `Guidance this process registered from Tend: ${supplied.join(", ")}${own} — ${PROOF}.`
  if (discovered.length > 0) return `No Tend-supplied guidance is registered${own} — ${PROOF}.`
  return "No skill guidance is registered in this process."
}
