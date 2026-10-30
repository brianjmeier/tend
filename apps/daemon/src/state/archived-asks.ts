import { asksClosedOnArchive } from "../../../../packages/protocol/src/session-ask"
import type { StateDocument } from "./state-document"

export const withArchivedAsksClosed = (document: StateDocument, at: string): StateDocument | undefined => {
  const archived = document.archived.map((entry) => {
    const asks = asksClosedOnArchive(entry.session.asks, at)
    return asks === entry.session.asks ? entry : { ...entry, session: { ...entry.session, asks } }
  })
  return archived.every((entry, index) => entry === document.archived[index]) ? undefined : { ...document, archived }
}
