import type { OpenAskSession } from "../../../../packages/protocol/src/open-asks-wire"
import type { StateDocument } from "../state/state-document"

export const openAskSessionsOf = (document: Pick<StateDocument, "stations">): OpenAskSession[] =>
  document.stations.flatMap((station) =>
    station.sessions.flatMap((session) => {
      const asks = session.asks.filter((ask) => ask.answer === null)
      if (asks.length === 0) return []
      return [{ id: session.id, displayName: session.displayName, stationId: station.id, stationTitle: station.title, asks }]
    }),
  )
