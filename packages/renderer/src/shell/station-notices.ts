/**
 * A station's notices, as the shell raises them (Needs you, 2026-09-30).
 *
 * A notice is a standing fact in a station's presentation — an id and a
 * headline the shell never reads. The shell remembers, per station, the ids
 * it has seen; an id it has not seen raises a corner toast, but only while
 * that station's page is not in view — on the page, the station says it
 * itself. A raised card leaves when the person clears it or the station
 * drops the fact; opening the station's page does not clear it (Catch-up
 * answer 14, 2026-10-01). An info card also fades on its own.
 *
 * What was seen outlives the window, so a relaunch does not raise every
 * fact still standing; the memory holds only ids a station still lists.
 */

import type { TendBoardStation } from "../../../protocol/src/client"
import type { StationNotice } from "../../../protocol/src/presentation"

export type NoticeMemory = ReadonlyMap<string, ReadonlySet<string>>

export type RaisedNotice = { readonly stationId: string; readonly notice: StationNotice }

export type NoticeState = { readonly memory: NoticeMemory; readonly raised: readonly RaisedNotice[] }

/** How long an `info` toast stands before it fades. */
export const INFO_NOTICE_MS = 15_000

const NOTICE_KEY = "tend.notices"

const NO_IDS: ReadonlySet<string> = new Set()

const isSameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((id) => b.has(id))

/** The station's facts this reading, or null while it has said nothing yet
 *  (no presentation) — a station not yet heard from is neither raised nor
 *  forgotten. */
const noticesOf = (station: TendBoardStation): readonly StationNotice[] | null =>
  station.presentation === undefined ? null : (station.presentation.notices ?? [])

export const settleNotices = (
  state: NoticeState,
  stations: readonly TendBoardStation[],
  isInView: (stationId: string) => boolean,
): NoticeState => {
  const byId = new Map(stations.map((station) => [station.id, station]))
  const memory = new Map(state.memory)
  const fresh: RaisedNotice[] = []
  for (const station of stations) {
    const notices = noticesOf(station)
    if (notices !== null) {
      const seen = state.memory.get(station.id) ?? NO_IDS
      if (!isInView(station.id)) {
        fresh.push(...notices.filter((notice) => !seen.has(notice.id)).map((notice) => ({ stationId: station.id, notice })))
      }
      memory.set(station.id, new Set(notices.map((notice) => notice.id)))
    }
  }
  const kept = state.raised.flatMap((raised): readonly RaisedNotice[] => {
    const station = byId.get(raised.stationId)
    if (station === undefined) return []
    const notices = noticesOf(station)
    if (notices === null) return [raised]
    const current = notices.find((notice) => notice.id === raised.notice.id)
    if (current === undefined) return []
    return [current === raised.notice ? raised : { stationId: raised.stationId, notice: current }]
  })
  const isMemoryUnchanged = memory.size === state.memory.size &&
    [...memory].every(([stationId, ids]) => isSameSet(ids, state.memory.get(stationId) ?? NO_IDS))
  const isRaisedUnchanged = fresh.length === 0 && kept.length === state.raised.length &&
    kept.every((raised, index) => raised === state.raised[index])
  return {
    memory: isMemoryUnchanged ? state.memory : memory,
    raised: isRaisedUnchanged ? state.raised : [...kept, ...fresh],
  }
}

export const dismissNotice = (state: NoticeState, stationId: string, id: string): NoticeState => ({
  ...state,
  raised: state.raised.filter((raised) => raised.stationId !== stationId || raised.notice.id !== id),
})

export const readNoticeMemory = (): NoticeMemory => {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(NOTICE_KEY) ?? "{}")
    if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return new Map()
    return new Map(
      Object.entries(stored).flatMap(([stationId, ids]) =>
        Array.isArray(ids) ? [[stationId, new Set(ids.filter((id): id is string => typeof id === "string"))] as const] : [],
      ),
    )
  } catch {
    return new Map()
  }
}

export const writeNoticeMemory = (memory: NoticeMemory): void => {
  try {
    window.localStorage.setItem(NOTICE_KEY, JSON.stringify(Object.fromEntries([...memory].map(([stationId, ids]) => [stationId, [...ids]]))))
  } catch {
    /* Storage refused: the next launch raises what is still standing once more. */
  }
}
