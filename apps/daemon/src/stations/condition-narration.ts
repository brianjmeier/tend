
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type { FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"

export const MAXIMUM_DETAIL_LENGTH = 240

export const narrateCondition = async (
  writer: StateWriter,
  stationId: string,
  kind: FrameKind,
  failure: string | null,
  beforeCommit?: () => boolean | void,
): Promise<void> => {
  await writer.writeIfChanged((document: StateDocument) => {
    if (beforeCommit?.() === false) return undefined
    const station = document.stations.find(
      (candidate) => candidate.id === stationId,
    )
    if (station === undefined) return undefined
    const standing = station.conditions.find(
      (condition) => condition.kind === kind,
    )
    if (
      failure === null
        ? standing === undefined
        : standing?.detail === failure
    ) {
      return undefined
    }
    return {
      ...document,
      stations: document.stations.map((candidate) =>
        candidate.id === stationId
          ? {
              ...candidate,
              conditions: [
                ...candidate.conditions.filter(
                  (condition) => condition.kind !== kind,
                ),
                ...(failure === null ? [] : [{ kind, detail: failure }]),
              ],
            }
          : candidate,
      ),
    }
  })
}
