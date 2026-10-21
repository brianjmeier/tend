import type { TendBoardSession } from "../../../protocol/src/client"
import type { LifeState } from "../../../kit/src/index"

export const sessionState = (session: TendBoardSession): LifeState => {
  if (!session.alive) return "resting"
  const conversation = session.conversation
  if (conversation === undefined) return "settled"
  if (conversation.waitingForMemory !== undefined) return "queued"
  if (conversation.status === "stopping") return "stopping"
  if (conversation.pendingRequests > 0 || conversation.asks.waiting > 0 || conversation.status === "waiting") return "needs"
  if (conversation.status === "running" || conversation.status === "compacting") return "working"
  if (conversation.status === "exited") return "resting"
  if (conversation.status === "failed") return "broken"
  return "settled"
}
