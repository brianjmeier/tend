import type { TendSessionVerbsPort } from "../../../protocol/src/client"

export const restoreAndOpen = async (
  sessions: Pick<TendSessionVerbsPort, "restore">,
  sessionId: string,
  open: (sessionId: string) => void,
): Promise<void> => {
  await sessions.restore(sessionId)
  open(sessionId)
}
