import { useMemo, type ReactNode } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { SettingRow } from "../../../../../../packages/kit/src/parts/settingrow/settingrow"
import { idRefusalWords, TendyId, type RoleId } from "../../../../../../packages/protocol/src/index"
import { homeOf, type Choice, type Data, type Tendy } from "../../../../../../packages/view/src/index"
import { machineWords, secretWords } from "../../../../../../packages/view/src/machines"
import { FallbackSetting, programItems, SettingAt, type Place } from "../../../settings/declared"
import { mapRolesOf, MODELS_LADDERS } from "../../../settings/fallbacks"
import { gardensOf } from "../../../settings/gardens"
import { machinesNamed, useMachineReads } from "../../../settings/machine-picks"
import { PROGRAMS } from "../../../settings/programs"
import { KEPT_UNDER_SECRETS, useGardenSettings, type SettingsReaders } from "../../../settings/readers"
import type { DeclaredState } from "../../../settings/use-declared"
import type { ViewerClock } from "../../../transcript/turn-time"
import { Reading, type Live } from "../../live"
import { useSettingsPort, useSettingsReaders } from "../../settings-port"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { gardenPlaces, placeCallsOn, PLACE_CALLS_NONE, type GardenPlaces, type PlaceFacts } from "../settings/places"

export type SettingsAt = { readonly readers: SettingsReaders; readonly facts: PlaceFacts; readonly places: GardenPlaces; readonly moved: unknown; readonly here: TendyId | null }

const NO_HOME = { words: "Settings appear once Home is here." }

const homeIn = (live: Live): Tendy | null => homeOf(live.data)

const factsOf = (data: Data, home: Tendy, now: number, viewer: ViewerClock): PlaceFacts => {
  const roles: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  return {
    home: home.id,
    homeOn: machineWords(home.machine),
    gardens: gardensOf(data),
    secrets: secretWords(data),
    machines: data.machines.map((one) => ({ value: one.machine, label: machineWords(one.machine) })),
    roles,
    mapRoles: mapRolesOf(data.roles),
    now,
    viewer,
  }
}

export const useSettingsAt = (call: Call | null, machine: string | null, facts: PlaceFacts, moved: unknown, here: TendyId | null): SettingsAt => {
  const readers = useSettingsReaders()
  const calls = useMemo(() => (call === null ? PLACE_CALLS_NONE : placeCallsOn(call, machine)), [call, machine])
  return { readers, facts, places: gardenPlaces(calls, facts, readers), moved, here }
}

function LiveAt({ home, live, children }: { readonly home: Tendy; readonly live: Live; readonly children: (at: SettingsAt) => ReactNode }) {
  const port = useSettingsPort()
  const { viewer } = useWindowPorts()
  const machine = live.data.machines.find((one) => one.kind === "here")?.machine ?? null
  return children(useSettingsAt(port.kind === "open" ? port.call : null, machine, factsOf(live.data, home, live.now, viewer), live.data, live.here))
}

export function FromLive({ children }: { readonly children: (at: SettingsAt) => ReactNode }) {
  return <Reading find={homeIn} missing={NO_HOME}>{(home, live) => <LiveAt home={home} live={live}>{children}</LiveAt>}</Reading>
}

export const HOME_GARDEN = "home"

export type GardenNamed = { readonly kind: "garden"; readonly garden: TendyId } | { readonly kind: "refused"; readonly why: string }

export const gardenNamed = (places: GardenPlaces, garden: string): GardenNamed => {
  if (garden === HOME_GARDEN) return { kind: "garden", garden: places.home }
  const parsed = TendyId.parse(garden)
  return parsed.kind === "id" ? { kind: "garden", garden: parsed.id } : { kind: "refused", why: `This names no garden: ${idRefusalWords(parsed.refusal)}.` }
}

export function Refused({ why }: { readonly why: string }) {
  return (
    <p role="alert" className="m-0 py-1 break-words text-meta text-red">
      {why}
    </p>
  )
}

export const useRouted = (state: DeclaredState, place: Place, routes: boolean) => useMachineReads(place.readPicks, routes ? machinesNamed(place.machines.map((one) => one.value), programItems(state.listing)) : [], state.listing)

function RowIn({ at, garden, id }: { readonly at: SettingsAt; readonly garden: TendyId; readonly id: string }) {
  const named = at.places.atOf(garden)
  const state = useGardenSettings(at.readers, named, at.moved, KEPT_UNDER_SECRETS)
  const place = at.places.placeOf(garden)
  const listed = state.listing.kind === "read" ? (state.listing.listed.find((one) => one.setting.id === id) ?? null) : null
  const picks = useRouted(state, place, listed !== null && (listed.setting.id === PROGRAMS || listed.setting.id === MODELS_LADDERS))
  const body = (): ReactNode => {
    if (state.listing.kind === "reading") return <p className="m-0 py-2 text-meta text-muted">{`Reading ${named.name}'s settings.`}</p>
    if (state.listing.kind === "refused") return <Refused why={state.listing.why} />
    if (listed === null) return <p className="m-0 py-2 break-words text-meta text-muted">{`${named.name} declares no setting ${id}.`}</p>
    if (listed.setting.id === MODELS_LADDERS) return <FallbackSetting listed={listed} state={state} place={place} picks={picks} />
    return <SettingAt listed={listed} state={state} place={place} picks={picks} />
  }
  return (
    <div data-setting-row={id} data-setting-garden={garden} className="flex w-full min-w-0 flex-col">
      {at.here === null || at.here === garden ? null : <p className="m-0 pt-1 break-words text-meta text-muted">{named.name}</p>}
      {body()}
    </div>
  )
}

export function SettingRowAt({ at, garden, id }: { readonly at: SettingsAt; readonly garden: string; readonly id: string }) {
  const named = gardenNamed(at.places, garden)
  return named.kind === "refused" ? <Refused why={named.why} /> : <RowIn at={at} garden={named.garden} id={id} />
}

export const DrawnSettingRow = drawn(SettingRow, ({ props }) => <FromLive>{(at) => <SettingRowAt at={at} garden={props.garden} id={props.id} />}</FromLive>)
