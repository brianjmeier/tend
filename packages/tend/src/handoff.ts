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

/** The conversation Tend carries across: how many rows, and the file in
 *  the conversation's state directory holding all of them as text. */
export type CarriedConversation = {
  readonly rows: number
  readonly historyFile: string
}

export type HandoffInput = {
  readonly source: HandoffSource
  readonly target: AgentChoice
  readonly carried: CarriedConversation
  /** The prompt whose turn the limit refused; absent on a warning and on a
   *  limit that refused no turn. */
  readonly failedPrompt?: HandoffPrompt
  readonly limit: UsageLimit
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

/** Stays on a warning. On exhaustion: the carried conversation and a one-word
 *  acknowledgement on the target, a compaction there, then the failed prompt
 *  again. A target that refuses to compact (a conversation under its
 *  program's floor) is noted and skipped, never a reason to stop. */
export const compactOnTarget: HandoffStrategy = Object.freeze({
  id: "compact-on-target",
  handOff: async (input: HandoffInput, operations: HandoffOperations): Promise<HandoffOutcome> => {
    if (!input.source.isExhausted) return "stayed"
    await operations.handOverToTarget({ message: HANDOFF_ACKNOWLEDGEMENT })
    await operations.compactTarget().catch((refusal: unknown) => {
      operations.note(`The target did not compact, so compaction was skipped: ${refusal instanceof Error ? refusal.message : String(refusal)}`)
    })
    if (input.failedPrompt !== undefined) await operations.promptTarget(input.failedPrompt)
    return "moved"
  },
})
