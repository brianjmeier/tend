import type { OpenAskSession } from "../../../../packages/protocol/src/open-asks-wire"
import type { StateDocument } from "../state/state-document"
import { tendiesOfRole } from "../state/tendies"

export const openAskSessionsOf = (document: Pick<StateDocument, "stations" | "tendies">): OpenAskSession[] =>
  document.stations.flatMap((station) =>
    tendiesOfRole(document, station.id).flatMap((session) => {
      const asks = session.asks.filter((ask) => ask.answer === null)
      if (asks.length === 0) return []
      return [{ id: session.id, displayName: session.displayName, stationId: station.id, stationTitle: station.title, asks }]
    }),
  )
