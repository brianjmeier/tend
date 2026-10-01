/**
 * How a conversation moves from one agent choice to another when a usage
 * limit warns or bites (docs/adr/2026-09-30-agent-policy.md). Tend calls the
 * strategy; the strategy decides how the target starts. Plain async/await.
 */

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

export type HandoffInput = {
  readonly source: HandoffSource
  readonly target: AgentChoice
  readonly carried: CarriedConversation
  /** The prompt whose turn the limit refused; absent on a warning and on a
   *  limit that refused no turn. */
  readonly failedPrompt?: HandoffPrompt
  readonly limit: UsageLimit
  /** True when the target is the choice a limit moved the conversation off
   *  and `limit` is that choice's, now reset: Tend is moving it back. */
  readonly isReturning?: boolean
}

/** What a strategy may do. Each prompt resolves with the reply's text once
 *  the turn settles. The target stands on its first operation. */
export type HandoffOperations = {
  promptSource(prompt: HandoffPrompt): Promise<string>
  /** Prompts the target with the carried conversation's envelope before
   *  the message; the carried conversation counts as handed over. */
  handOverToTarget(prompt: HandoffPrompt): Promise<string>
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

export const HANDOFF_ACKNOWLEDGEMENT = "Acknowledge with one word."

/** Under this share of its window a conversation is not worth compacting:
 *  above pi's floor (about 20k tokens) for any window of 100k or more, and
 *  Claude Code's two message groups are long behind it. */
export const COMPACTION_FLOOR_PERCENT = 20

/** The one rule for whether a conversation is worth compacting, by the
 *  glance's `contextPercent`: an unknown fill is not. Stations that compact
 *  on their own ask the same question. */
export const isWorthCompacting = (contextPercent: number | undefined): boolean =>
  contextPercent !== undefined && contextPercent >= COMPACTION_FLOOR_PERCENT

const fillOf = (contextPercent: number | undefined): string =>
  contextPercent === undefined ? "an unknown share" : `${String(contextPercent)}%`

/** Stays on a warning. On exhaustion, and on the way back to an agent whose
 *  limit has reset: the carried conversation and a one-word
 *  acknowledgement on the target, a compaction there when the conversation
 *  is worth compacting, then the failed prompt again. A skipped compaction,
 *  and one the target refuses, is noted, never a reason to stop. */
export const compactOnTarget: HandoffStrategy = Object.freeze({
  id: "compact-on-target",
  handOff: async (input: HandoffInput, operations: HandoffOperations): Promise<HandoffOutcome> => {
    if (!input.source.isExhausted && input.isReturning !== true) return "stayed"
    await operations.handOverToTarget({ message: HANDOFF_ACKNOWLEDGEMENT })
    const percent = input.carried.contextPercent
    if (isWorthCompacting(percent)) {
      await operations.compactTarget().catch((refusal: unknown) => {
        operations.note(`The target did not compact, so compaction was skipped: ${refusal instanceof Error ? refusal.message : String(refusal)}`)
      })
    } else {
      operations.note(`The conversation fills ${fillOf(percent)} of its window, under the ${String(COMPACTION_FLOOR_PERCENT)}% floor, so compaction was skipped.`)
    }
    if (input.failedPrompt !== undefined) await operations.promptTarget(input.failedPrompt)
    return "moved"
  },
})
