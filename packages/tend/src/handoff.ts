
import type { AgentModel } from "./agent-model"
import type { AgentChoice, UploadedFile, UsageLimit } from "./handle"

export type HandoffPrompt = {
  readonly message: string
  readonly attachments?: readonly UploadedFile[]
}

/** The choice the conversation runs on now; `isExhausted` is false while
 *  it can still take a turn. */
export type HandoffSource = AgentChoice & { readonly isExhausted: boolean }

/** The conversation Tend carries across: how many rows, the file in the
 *  conversation's state directory holding all of them as text, and how full
 *  its window is — the glance's `contextPercent`, absent while the program
 *  has not said. */
export type CarriedConversation = {
  readonly rows: number
  readonly historyFile: string
  readonly contextPercent?: number
}

/** What a usage warning does to a conversation: it stays until the limit
 *  is spent, or — once the turn the warning arrived in has ended — the same
 *  agent, which still has usage, writes the handoff and the next rung starts
 *  from that. */
export type WarningMove = "stay" | "write-handoff-and-move"

export const WARNING_MOVES: readonly WarningMove[] = Object.freeze(["stay", "write-handoff-and-move"])

/** A tiny turn Tend makes, every `everyMinutes`, on an account a limit
 *  spent without saying when it resets: the account stays spent until the
 *  probe is answered. `program` and `account` name the account; `model` is
 *  the one the probe asks. */
export type FallbackProbe = {
  readonly program: string
  readonly account?: string
  readonly model: AgentModel
  readonly effort: string
  readonly everyMinutes: number
}

/** The fallback's rules, written in Settings › Agents beside the ladder. */
export type FallbackRules = {
  readonly onWarning: WarningMove
  /** On exhaustion and on the way back the target compacts the carried
   *  conversation when it fills at least this share of its window. */
  readonly compactFromPercent: number
  /** Whether a conversation a limit moved goes back to the agent it left
   *  once that limit resets. */
  readonly returnOnReset: boolean
  /** The probes watching accounts a limit spent with no known reset. */
  readonly probes: readonly FallbackProbe[]
}

/** The source and target as their agents are named to each other:
 *  `Claude Code · Opus 5.5`. */
export type HandoffLabels = { readonly source: string; readonly target: string }

export type HandoffInput = {
  readonly source: HandoffSource
  readonly target: AgentChoice
  readonly labels: HandoffLabels
  readonly carried: CarriedConversation
  /** The prompt whose turn the limit refused; absent on a warning and on a
   *  limit that refused no turn. */
  readonly failedPrompt?: HandoffPrompt
  readonly limit: UsageLimit
  /** True when the target is the choice a limit moved the conversation off
   *  and `limit` is that choice's, now reset: Tend is moving it back. */
  readonly isReturning?: boolean
  readonly rules: FallbackRules
}

/** What a strategy may do. Each prompt resolves with the reply's text once
 *  the turn settles. The target stands on its first operation. */
export type HandoffOperations = {
  promptSource(prompt: HandoffPrompt): Promise<string>
  /** Prompts the target with the carried conversation's envelope before
   *  the message; the carried conversation counts as handed over. */
  handOverToTarget(prompt: HandoffPrompt): Promise<string>
  /** Prompts the target with these words in place of the carried
   *  conversation, which then counts as handed over: it is never sent. */
  handOverInstead(prompt: HandoffPrompt): Promise<string>
  promptTarget(prompt: HandoffPrompt): Promise<string>
  compactTarget(): Promise<void>
  /** Writes a file in the conversation's state directory and answers its
   *  path. */
  writeFile(name: string, text: string): Promise<string>
  readFile(name: string): Promise<string>
  /** A system note on the conversation's lane. */
  note(text: string): void
}

/** `moved`: the conversation runs on the target from now on. `stayed`: it
 *  stays on the source. */
export type HandoffOutcome = "moved" | "stayed"

export type HandoffStrategy = {
  readonly id: string
  handOff(input: HandoffInput, operations: HandoffOperations): Promise<HandoffOutcome>
}

const UNNAMED_WINDOW = "usage"

const resetWordsOf = (resetsAt: string | undefined): string => {
  if (resetsAt === undefined) return "it resets"
  const at = new Date(resetsAt).toISOString()
  return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`
}

const limitWordsOf = (limit: UsageLimit): string =>
  limit.window === UNNAMED_WINDOW ? "usage limit" : `${limit.window.replaceAll("_", "-")} usage limit`

/** Who the target is, whom it takes over from, why, and until when. */
export const takeoverLineOf = (input: HandoffInput): string => {
  const reached = input.source.isExhausted ? "hit" : "nearly reached"
  return `You are now ${input.labels.target} taking over this conversation from ${input.labels.source}, ` +
    `which ${reached} its ${limitWordsOf(input.limit)} until ${resetWordsOf(input.limit.resetsAt)}.`
}

/** What the target of a limit move is told first, after the carried
 *  conversation: the limit is the source's, so it carries on now. */
export const takeoverMessageOf = (input: HandoffInput): string =>
  `${takeoverLineOf(input)} That limit is not yours: you have usage, so carry on with the work now; don't wait for the reset. ` +
  "Background tasks or subagents the previous agent started ended with its process; start again any you still need. " +
  `Tend moves you back to ${input.labels.source} when its limit resets. Acknowledge in one line, then continue.`

/** What the agent a limit moved off is told when it takes the conversation
 *  back at the reset; the target is that agent, the source the fallback. */
export const returnMessageOf = (input: HandoffInput): string =>
  `You are ${input.labels.target} again; its limit reset. Carry on where the conversation left off; ` +
  `background work started on ${input.labels.source} ended with it.`

/** What the warned agent is asked for: its own handoff, as its whole reply. */
export const HANDOFF_REQUEST =
  "Your usage limit is nearly reached, so another agent will continue this conversation. " +
  "Reply with a handoff for it and nothing else: the goal, what is done, what is in progress, " +
  "the decisions made and why, the files that matter, and the next step."

/** How the next agent is told where it starts. */
export const HANDOFF_FROM_SOURCE = "You are continuing a conversation another agent started. Its handoff:"

/** The warning path's first prompt to the target: who, why and until,
 *  then the source's handoff. */
export const handoffFromSourceOf = (input: HandoffInput, handoff: string): string =>
  `${takeoverLineOf(input)} ${HANDOFF_FROM_SOURCE}\n\n${handoff}`

/** The fallback as the agent policy writes it: the ladder's rungs, in order,
 *  and the rules they are walked by. A policy without one has no fallback,
 *  and nothing in it applies. */
export type AgentFallback = {
  readonly rungs: readonly AgentChoice[]
  readonly rules: FallbackRules
}

/** Whether a conversation is worth compacting, by the glance's
 *  `contextPercent` against the fallback's `compactFromPercent` — the one
 *  floor every compaction reads: an unknown fill is not. */
export const isWorthCompacting = (contextPercent: number | undefined, floorPercent: number): boolean =>
  contextPercent !== undefined && contextPercent >= floorPercent

const fillOf = (contextPercent: number | undefined): string =>
  contextPercent === undefined ? "an unknown share" : `${String(contextPercent)}%`

/** On a warning, by the rules: stays, or asks the source — it still has
 *  usage — for its handoff and starts the target from that alone. On
 *  exhaustion, on the way back to an agent whose limit has reset, and when
 *  the warned source writes no handoff: the carried conversation and the
 *  takeover (or, going back, the return) message on the target, a compaction there when the
 *  conversation is worth compacting, then the failed prompt again. A skipped
 *  compaction, and one the target refuses, is noted, never a reason to stop. */
export const compactOnTarget: HandoffStrategy = Object.freeze({
  id: "compact-on-target",
  handOff: async (input: HandoffInput, operations: HandoffOperations): Promise<HandoffOutcome> => {
    const isWarning = !input.source.isExhausted && input.isReturning !== true
    if (isWarning && input.rules.onWarning === "stay") return "stayed"
    if (isWarning) {
      const handoff = (await operations.promptSource({ message: HANDOFF_REQUEST })).trim()
      if (handoff !== "") {
        await operations.handOverInstead({ message: handoffFromSourceOf(input, handoff) })
        return "moved"
      }
      operations.note("The agent wrote no handoff, so the whole conversation is handed over.")
    }
    await operations.handOverToTarget({ message: input.isReturning === true ? returnMessageOf(input) : takeoverMessageOf(input) })
    const percent = input.carried.contextPercent
    const floor = input.rules.compactFromPercent
    if (isWorthCompacting(percent, floor)) {
      await operations.compactTarget().catch((refusal: unknown) => {
        operations.note(`The target did not compact, so compaction was skipped: ${refusal instanceof Error ? refusal.message : String(refusal)}`)
      })
    } else {
      operations.note(`The conversation fills ${fillOf(percent)} of its window, under the ${String(floor)}% floor, so compaction was skipped.`)
    }
    if (input.failedPrompt !== undefined) await operations.promptTarget(input.failedPrompt)
    return "moved"
  },
})

/** When the daemon releases a settled conversation: its program stops after
 *  this many idle minutes, its record and words stay, and the next input
 *  wakes it. No release written is no release. */
export type AgentRelease = { readonly afterIdleMinutes: number }

export const RELEASE_MINUTES_MAX = 1440
