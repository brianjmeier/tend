import { useEffect, useState, type ReactNode } from "react"

import { SettingId, type ListedSetting, type Picked, type TendyId } from "../../../../packages/protocol/src/index"
import { ReviewerPick } from "../kit/reviewer-pick"
import type { Picks } from "../kit/route-picker"
import type { Place } from "./declared"
import { shown } from "./edits"
import { allPicks, useMachinePicks } from "./machine-picks"
import type { DeclaredState } from "./use-declared"

export const GATE_SAFETY = SettingId.spelled("gate.safety")

export type ReviewerPlace = { readonly served: (garden: TendyId) => Promise<Picks>; readonly keep: (picked: Picked) => Promise<void> }

const READING: Picks = { kind: "reading" }

const noneStartsWords = (name: string): string => `No reviewer can start for ${name}, so every call Safety judges is refused. Choose what the reviewer runs on, or let every call through.`

export function SafetyRow({ listed, state, place, row }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly row: (below: ReactNode) => ReactNode }) {
  const garden = place.here.kind === "chosen" ? place.here.at : null
  const reviewing = shown(listed, state.edits.get(listed.setting.id), place.here).value === "reviewing"
  const [served, setServed] = useState<Picks>(READING)
  const [asked, setAsked] = useState(0)
  const read = place.reviewer.served
  useEffect(() => {
    if (garden === null || !reviewing) return
    let live = true
    void read(garden).then((read) => {
      if (live) setServed(read)
    })
    return () => {
      live = false
    }
  }, [garden, reviewing, read, asked])
  const none = reviewing && served.kind === "read" && served.pickable.ladders.length === 0
  const picks = allPicks(useMachinePicks(place.readPicks, none ? place.machines.map((one) => one.value) : [], asked))
  const keep = async (picked: Picked): Promise<void> => {
    await place.reviewer.keep(picked)
    setAsked((was) => was + 1)
  }
  return row(
    none ? (
      <div data-reviewer-missing="" className="flex flex-col gap-2 pb-2">
        <p className="m-0 text-meta text-red">{noneStartsWords(place.name)}</p>
        <ReviewerPick picks={picks} host={{ now: place.now, viewer: place.viewer, recents: place.recents }} chosen={null} onChoose={(picked) => void keep(picked)} />
      </div>
    ) : null,
  )
}
