/**
 * Which guidance this program registered — derived from the program's own
 * palette when it keeps one in its description's `detail` (pi: the
 * `get_commands` answer with each command's `location` / `sourceInfo`).
 * This is the one tolerant read Tend makes inside a program's `detail`,
 * and it proves only what it says. Pure: it never throws on a stranger.
 *
 * What it proves is narrow and stated in its own line: a listed skill was
 * supplied to and accepted by the process (registration). It says nothing
 * about whether a model read or followed it — that is a separate behavioral
 * demonstration, never inferred here. It never claims the shipped default:
 * an answer without skills reads as none registered.
 */

export type GuidanceFact = {
  /** Skill names Pi registered from Tend's private launch files (the `pi({guidance})` selection). */
  readonly supplied: readonly string[]
  /** Skill names Pi registered through its own discovery (user, project or path skills). */
  readonly discovered: readonly string[]
  /** The one line the command picker prints. */
  readonly line: string
}

/* The conversation owner materializes program files under a private
   `<session>.launch-files` directory (apps/daemon launch-files). A skill whose
   recorded source is inside one was supplied by Tend for this process. */
const LAUNCH_FILES = /[\\/]sess-[A-Za-z0-9-]+\.launch-files(?:[\\/]|$)/

const PROOF = "registration only, not proof a model read or followed it"

/** Every string in a value tree, bounded so a cyclic or huge `sourceInfo` cannot run away. */
const stringsOf = (value: unknown, depth = 3, seen = new Set<object>()): string[] => {
  if (typeof value === "string") return [value]
  if (depth === 0 || typeof value !== "object" || value === null || seen.has(value)) return []
  seen.add(value)
  const children = Array.isArray(value) ? value : Object.values(value)
  return children.slice(0, 32).flatMap((child) => stringsOf(child, depth - 1, seen))
}

const skillNameOf = (name: string) => (name.startsWith("skill:") ? name.slice("skill:".length) : name)

/** The fact, or null when the answer is not a `get_commands` shape at all. */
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
    const launched = [...stringsOf(location), ...stringsOf(sourceInfo)].some((text) => LAUNCH_FILES.test(text))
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
