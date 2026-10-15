import type { GatedAsk, ProgramCall } from "../../../../packages/tend/src/program-calls"

export type ProgramJudgment = { readonly verdict: "allowed" | "refused" | "unavailable" | "pending"; readonly reason: string; readonly text: string; readonly stopsTurn: boolean }

export type GatedAskPorts = {
  readonly judge: (call: ProgramCall) => Promise<ProgramJudgment>
  readonly answer: (value: string) => Promise<void>
  readonly tell: (text: string) => Promise<void>
}

type Refusal = { readonly text: string; readonly stopsTurn: boolean }

const firstRefusal = async (ports: GatedAskPorts, calls: readonly ProgramCall[]): Promise<Refusal | null> => {
  for (const call of calls) {
    const judgment = await ports.judge(call)
    if (judgment.verdict !== "allowed") return judgment
  }
  return null
}

/** Answers a program's own approval ask through the gate: the program's
 *  allow when every call it carries is allowed, its refusal otherwise —
 *  with the gate's words told to the agent, since the program drops them. */
export const answerGatedAsk = async (ports: GatedAskPorts, ask: GatedAsk): Promise<void> => {
  let refusal: Refusal | null
  try {
    refusal = await firstRefusal(ports, ask.calls)
  } catch (error) {
    refusal = { text: `PERMISSION_CHECKER_UNAVAILABLE\nTend could not judge this call, so it was refused: ${error instanceof Error ? error.message : String(error)}`, stopsTurn: false }
  }
  if (refusal === null) {
    await ports.answer(ask.allow)
    return
  }
  await ports.answer(ask.refuse)
  if (!refusal.stopsTurn) await ports.tell(refusal.text)
}
