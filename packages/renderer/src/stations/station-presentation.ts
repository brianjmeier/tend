import { useEffect, useMemo, useState } from "react"
import type { TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import type { StationPresenter } from "../../../protocol/src/presentation"
import { loadView } from "./RegionView"
import { validPresentation } from "./presentation-validation"
import { useNow } from "../shell/clock"

/** A presentation failure cannot take down the station's view or session list. */
export const presentStation = (station: TendBoardStation, now: number, present?: StationPresenter): TendBoardStation => {
  if (present === undefined) return station
  try {
    const presentation = present({ draw: station.draw, sessions: station.sessions, now })
    if (!validPresentation(presentation)) throw new Error("The view returned an invalid presentation.")
    return { ...station, presentation }
  } catch (error) {
    console.error(`The presentation for ${station.id} failed.`, error)
    return station
  }
}

const EMPTY: readonly TendBoardStation[] = []
export function usePresentedStations(stations: readonly TendBoardStation[] = EMPTY, fetch: TendClientPort["fetchViewBundle"]) {
  const [presenters, setPresenters] = useState<ReadonlyMap<string, StationPresenter>>(new Map())
  const hrefs = [...new Set(stations.flatMap((station) => station.view === null ? [] : [station.view.href]))]
  // A new reading retries a failed load even when its immutable href is unchanged.
  const key = JSON.stringify(stations.map((station) => [station.view?.href, station.updatedRevision]))
  useEffect(() => {
    let disposed = false
    for (const href of hrefs) {
      void loadView(href, fetch).then((view) => {
        if (disposed || view.present === undefined) return
        setPresenters((current) => current.get(href) === view.present ? current : new Map(current).set(href, view.present!))
      }, () => { /* The region owns its view-load failure; navigation stays generic. */ })
    }
    return () => { disposed = true }
  }, [key, fetch])
  const now = useNow()
  return useMemo(() => stations.map((station) => presentStation(station, now, station.view === null ? undefined : presenters.get(station.view.href))), [stations, presenters, now])
}
