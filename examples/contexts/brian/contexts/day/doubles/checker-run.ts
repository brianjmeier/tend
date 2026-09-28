import type { ConversationTranscriptAnswer, SessionSummary, Tend } from "tend"

import type { DayDraw } from "../context"
import type { DoubleDecision } from "./claims"
import { checkDoubleDecision, type DoubleCheckVerdict } from "./checker"

const CHECK_REF_KIND = "double-check"
const MAX_WAIT_PAGES = 20

const checkSessionFor = (claimId: string, savedSessionId: string | undefined, sessions: readonly SessionSummary[]): SessionSummary | undefined =>
  savedSessionId === undefined
    ? sessions.find((session) => session.refs?.some((ref) => ref.kind === CHECK_REF_KIND && ref.id === claimId))
    : sessions.find((session) => session.id === savedSessionId) ?? { id: savedSessionId, displayName: `Double check · ${claimId}`, alive: true }

const outputOf = async (tend: Tend<DayDraw>, sessionId: string): Promise<unknown> => {
  for (let page = 0; page < MAX_WAIT_PAGES; page += 1) {
    const answer = await tend.sessions.await({ session: { id: sessionId, until: "resting" }, timeoutMs: 30_000 })
    if (answer.kind === "session" && answer.state === "resting") break
    if (answer.kind === "session" && answer.state === "gone") throw new Error("The double checker session ended without a verdict.")
    if (page === MAX_WAIT_PAGES - 1) throw new Error("The double checker session did not settle within its wait budget.")
  }
  const transcript = await tend.sessions.transcript({ id: sessionId }) as ConversationTranscriptAnswer
  const output = transcript.items.flatMap((row) => row.item.role === "agent"
    ? [row.item.parts.flatMap((part) => part.kind === "text" ? [part.text] : []).join("\n")]
    : []).at(-1) ?? ""
  return JSON.parse(output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as unknown
}

/** A checker is a Day-owned conversation with no declared session capabilities
 * or user grant. It has only its own-session base, and its verdict is review
 * advice. Its first prompt contains the bounded saved decision record. The
 * session id is persisted before Day waits, so reloads resume the same run. */
export const runDoubleCheck = async (input: {
  tend: Tend<DayDraw>
  decision: DoubleDecision
  sessionId?: string
  sessions: readonly SessionSummary[]
  onSession: (sessionId: string) => Promise<void>
}): Promise<DoubleCheckVerdict> => checkDoubleDecision(input.decision, async ({ instructions, material }) => {
  const existing = checkSessionFor(input.decision.claimId, input.sessionId, input.sessions)
  if (existing !== undefined && !existing.alive) await input.tend.sessions.revive(existing.id)
  const session = existing === undefined ? await input.tend.sessions.spawn({
    displayName: `Double check · ${input.decision.workerId}`,
    refs: [{ kind: CHECK_REF_KIND, id: input.decision.claimId }],
    conversation: { prompt: `${instructions}\n\n${material}` },
  }) : { id: existing.id }
  await input.onSession(session.id)
  return outputOf(input.tend, session.id)
})
