import type { HeaderStateAction } from "../../../kit/src/index"
import type { TendBoardStation } from "../../../protocol/src/client"
import { isIconName, isStationFailureFrame } from "../../../protocol/src/wire-vocabulary"

export type LentPress = { readonly offerer: string; readonly action: string }

const RUNNING_AGAIN = "restarted-after-failure"

const isDown = (station: TendBoardStation): boolean =>
  station.frame !== null && station.frame.kind !== RUNNING_AGAIN && isStationFailureFrame(station.frame.kind)

export const failureOffersFor = (
  failing: TendBoardStation,
  stations: readonly TendBoardStation[],
  press: (lent: LentPress) => void,
): HeaderStateAction[] =>
  stations.flatMap((offerer) =>
    offerer.id === failing.id || isDown(offerer)
      ? []
      : (offerer.actions ?? []).filter((action) => action.offers === "station-failure").map((action) => ({
          label: action.title,
          ...(offerer.icon !== undefined && isIconName(offerer.icon) ? { icon: offerer.icon } : {}),
          onPress: () => press({ offerer: offerer.id, action: action.name }),
        })))

export const sessionToOpen = (answer: unknown): string | null => {
  if (typeof answer !== "object" || answer === null) return null
  const open = (answer as { open?: unknown }).open
  if (typeof open !== "object" || open === null) return null
  const session = (open as { session?: unknown }).session
  return typeof session === "string" ? session : null
}
