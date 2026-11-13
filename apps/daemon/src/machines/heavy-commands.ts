import type { OwnerClock } from "../runtime/timers"
import { GIB, type MemoryAdmission } from "./memory-admission"

export const HEAVY_COMMAND_BYTES = 2 * GIB
export const HEAVY_PATIENCE_MS = 60_000

/** How a shell command met the memory line: `light` never joined it,
 *  `past-patience` waited as long as a turn may and runs anyway. */
export type HeavyOutcome = "light" | "at-once" | "after-waiting" | "past-patience"

export type HeavyCommand = {
  readonly sessionId: string
  readonly command: string
  readonly signal: AbortSignal | null
  readonly onWaiting: () => void
}

export type HeavyCommands = { admit(command: HeavyCommand): Promise<HeavyOutcome> }

const WRAPPERS = new Set(["env", "npx", "bunx", "sudo", "time", "nice", "exec", "command"])
const VALUED_FLAGS = new Set(["-u", "--unset", "-C", "--chdir", "-n"])
const SCRIPT = /^(build|test)([:-][\w:.-]*)?$/

const basename = (word: string): string => word.slice(word.lastIndexOf("/") + 1)

const commandWords = (segment: string): readonly string[] => {
  const words = segment.trim().split(/\s+/).filter((word) => word !== "")
  let at = 0
  while (at < words.length) {
    const word = words[at]!
    if (VALUED_FLAGS.has(word)) at += 2
    else if (/^[A-Za-z_]\w*=/.test(word) || word.startsWith("-") || WRAPPERS.has(basename(word))) at += 1
    else break
  }
  return words.slice(at)
}

const isHeavyWords = (words: readonly string[]): boolean => {
  const [program, first] = [basename(words[0] ?? ""), words[1]]
  const rest = words.slice(1)
  if (program === "bun") return first === "test" || (first === "run" && rest.slice(1).some((word) => SCRIPT.test(word)))
  if (program === "next") return first === "build"
  if (program === "playwright") return first === "test"
  if (program === "docker") return first === "compose" && rest.includes("up")
  if (program === "docker-compose") return rest.includes("up")
  return false
}

/** A shell command that runs test suites, builds, browsers or containers:
 *  the work that takes gigabytes, not megabytes. */
export const isHeavyCommand = (command: string): boolean =>
  command.split(/[;&|()\n]+/).some((segment) => isHeavyWords(commandWords(segment)))

export const createHeavyCommands = (options: {
  readonly admission: Pick<MemoryAdmission, "wait">
  readonly clock: OwnerClock
}): HeavyCommands => {
  const { clock } = options
  let asked = 0

  const admit = async (heavy: HeavyCommand): Promise<HeavyOutcome> => {
    if (!isHeavyCommand(heavy.command)) return "light"
    const patience = new AbortController()
    const pastPatience = new Error("The command waited for memory as long as a turn may.")
    const timer = clock.setTimeout(() => { patience.abort(pastPatience) }, HEAVY_PATIENCE_MS)
    const stopped = (): void => { patience.abort(heavy.signal?.reason) }
    heavy.signal?.addEventListener("abort", stopped, { once: true })
    let waited = false
    try {
      await options.admission.wait({
        key: `heavy:${heavy.sessionId}:${String(++asked)}`,
        bytes: HEAVY_COMMAND_BYTES,
        by: "automatic",
        waitsForCpu: false,
        signal: patience.signal,
        onWaiting: () => {
          waited = true
          heavy.onWaiting()
        },
      })
      return waited ? "after-waiting" : "at-once"
    } catch (error) {
      if (patience.signal.reason === pastPatience) return "past-patience"
      throw error
    } finally {
      clock.clearTimeout(timer)
      heavy.signal?.removeEventListener("abort", stopped)
    }
  }

  return { admit }
}
