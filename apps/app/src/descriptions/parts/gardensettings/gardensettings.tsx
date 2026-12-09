import { Fragment, useId, useState, type ReactNode } from "react"

import { GardenSettings, type GARDEN_SHOWS } from "../../../../../../packages/kit/src/parts/gardensettings/gardensettings"
import { plainOf, type ListedSetting, type SettingId, type TendyId } from "../../../../../../packages/protocol/src/index"
import { HOME_NAME } from "../../../../../../packages/view/src/index"
import { GlyphPress } from "../../../kit/glyph-press"
import { EmptyState } from "../../../kit/primitives"
import { asWords, tendFirst, TENDS_OWN } from "../../../settings/declared"
import { groupsOf, isHere } from "../../../settings/edits"
import { CardDivider, Eyebrow, Group, GROUP, GROUPS, SettingsCard } from "../../../settings/group"
import { KEPT_UNDER_SECRETS, useGardenSettings } from "../../../settings/readers"
import type { GardenRowAt, RowAt } from "../../../settings/row-at"
import { only, type DeclaredState } from "../../../settings/use-declared"
import { drawn } from "../drawing"
import { ByKind, PlainRow, routesPicks, standsApart } from "../settingrow/by-kind"
import { FromLive, gardenNamed, Refused, useRouted, type SettingsAt } from "../settingrow/settingrow"

export type Shows = (typeof GARDEN_SHOWS)[number]

export type RowOf = (listed: ListedSetting) => ReactNode

function Listed({ settings, name, children }: { readonly settings: DeclaredState; readonly name: string; readonly children: (listed: readonly ListedSetting[]) => ReactNode }) {
  const { listing } = settings
  if (listing.kind === "reading") return <EmptyState icon="settings">{`Reading ${name}'s settings.`}</EmptyState>
  if (listing.kind === "refused") return <Refused why={listing.why} />
  if (listing.listed.length === 0) return <EmptyState icon="settings">{`Nothing declares a setting for ${name}.`}</EmptyState>
  return children(listing.listed)
}

function GroupedRows({ listed, row }: { readonly listed: readonly ListedSetting[]; readonly row: RowOf }) {
  const groups = tendFirst(groupsOf(listed.filter((one) => !standsApart(one))))
  const divided = groups.length > 1
  return groups.map((group) => (
    <section key={group.name} aria-label={group.name} data-setting-group={group.name}>
      {divided && group.name !== TENDS_OWN ? <CardDivider name={group.name} /> : null}
      {group.listed.map((listed) => (
        <Fragment key={listed.setting.id}>{row(listed)}</Fragment>
      ))}
    </section>
  ))
}

export function SettingRows({ settings, name, row }: { readonly settings: DeclaredState; readonly name: string; readonly row: RowOf }) {
  return <Listed settings={settings} name={name}>{(listed) => tendFirst(groupsOf(listed)).flatMap((group) => group.listed).map((one) => <Fragment key={one.setting.id}>{row(one)}</Fragment>)}</Listed>
}

export function SettingGroups({ settings, name, row }: { readonly settings: DeclaredState; readonly name: string; readonly row: RowOf }) {
  return (
    <Listed settings={settings} name={name}>
      {(listed) => (
        <div className={GROUPS}>
          {listed.some((one) => !standsApart(one)) ? (
            <SettingsCard>
              <GroupedRows listed={listed} row={row} />
            </SettingsCard>
          ) : null}
          {listed.filter(standsApart).map((one) => (
            <Group key={one.setting.id} name={one.setting.label} note={null}>
              {row(one)}
            </Group>
          ))}
        </div>
      )}
    </Listed>
  )
}

export const plainIn = (settings: DeclaredState, at: RowAt): RowOf => (listed) => <PlainRow listed={listed} control={plainOf(listed.setting.control)} state={settings} at={at} />

function GardenGroups({ settings, at }: { readonly settings: DeclaredState; readonly at: GardenRowAt }) {
  const picks = useRouted(settings, at, settings.listing.kind === "read" && settings.listing.listed.some(routesPicks))
  return <SettingGroups settings={settings} name={at.name} row={(listed) => <ByKind listed={listed} state={settings} at={at} picks={picks} />} />
}

type Held = { readonly kind: "own"; readonly ids: ReadonlySet<SettingId> } | { readonly kind: "all" }

const isSecret = (listed: ListedSetting): boolean => listed.setting.control.kind === "secret"

const unheardWords = (listed: readonly ListedSetting[], at: RowAt): string | null => {
  const far = listed.find((one) => one.from.kind === "unheard")?.from
  return far === undefined || far.kind !== "unheard" ? null : `${at.nameOf(far.at)} is on a machine not heard from, so these are the defaults until it answers.`
}

export const EVERY_GARDEN_STARTS = "every garden starts from these"

const noteOf = (home: boolean, rest: number): string | null => {
  if (home) return EVERY_GARDEN_STARTS
  return rest === 0 ? null : `${rest} more ${asWords(HOME_NAME)}`
}

function GardenIn({ at, garden, shows }: { readonly at: SettingsAt; readonly garden: TendyId; readonly shows: Shows }) {
  const named = at.places.atOf(garden)
  const rowAt = at.places.rowAtOf(garden)
  const settings = only(useGardenSettings(at.readers, named, at.moved, KEPT_UNDER_SECRETS), (listed) => !isSecret(listed))
  const [held, setHeld] = useState<Held>(shows === "all" ? { kind: "all" } : { kind: "own", ids: new Set() })
  const listed = settings.listing.kind === "read" ? settings.listing.listed : []
  const fresh = held.kind === "own" ? listed.filter((one) => isHere(one.from, rowAt.here) && !held.ids.has(one.setting.id)) : []
  if (held.kind === "own" && fresh.length > 0) setHeld({ kind: "own", ids: new Set([...held.ids, ...fresh.map((one) => one.setting.id)]) })
  const shown = held.kind === "all" ? settings : only(settings, (one) => held.ids.has(one.setting.id) || isHere(one.from, rowAt.here))
  const count = shown.listing.kind === "read" ? shown.listing.listed.length : 0
  const rest = listed.length - count
  const unheard = unheardWords(listed, rowAt)
  const heading = useId()
  return (
    <div data-garden-settings={garden} className={GROUP}>
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1">
          <Eyebrow level="h3" id={heading} name={named.name} note={noteOf(named.home, rest)} />
        </div>
        {rest === 0 ? null : <GlyphPress glyph="chevron_d" words={`Show the ${rest} more ${asWords(HOME_NAME)}`} keys={null} look="row" current={false} disabled={false} onPress={() => setHeld({ kind: "all" })} />}
      </div>
      {unheard === null ? null : (
        <p role="status" className="m-0 break-words text-meta text-muted">
          {unheard}
        </p>
      )}
      {held.kind === "own" && settings.listing.kind === "read" && count === 0 ? null : <GardenGroups settings={shown} at={rowAt} />}
    </div>
  )
}

const setsAnything = (settings: DeclaredState, at: GardenRowAt): boolean => settings.listing.kind === "read" && settings.listing.listed.some((one) => !isSecret(one) && isHere(one.from, at.here))

export function GardenIfSet({ at, garden }: { readonly at: SettingsAt; readonly garden: TendyId }) {
  const settings = useGardenSettings(at.readers, at.places.atOf(garden), at.moved, KEPT_UNDER_SECRETS)
  const [listed, setListed] = useState(false)
  if (!listed && setsAnything(settings, at.places.rowAtOf(garden))) setListed(true)
  return listed ? <GardenIn at={at} garden={garden} shows="set here" /> : null
}

export function GardenSettingsAt({ at, garden, shows }: { readonly at: SettingsAt; readonly garden: string; readonly shows: Shows }) {
  const named = gardenNamed(at.places, garden)
  return named.kind === "refused" ? <Refused why={named.why} /> : <GardenIn key={`${named.garden} ${shows}`} at={at} garden={named.garden} shows={shows} />
}

export const DrawnGardenSettings = drawn(GardenSettings, ({ props }) => <FromLive>{(at) => <GardenSettingsAt at={at} garden={props.garden} shows={props.shows} />}</FromLive>)
