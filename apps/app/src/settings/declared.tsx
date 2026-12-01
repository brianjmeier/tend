import { Fragment, useMemo, useState, type ReactNode } from "react"

import { REPOSITORY, replacedWords, type Control, type From, type Json, type ListControl, type ListedSetting, type ListItem, type RoleId, type Setting, type TendyId } from "../../../../packages/protocol/src/index"
import type { SecretWords } from "../../../../packages/view/src/machines"
import { typedOf } from "../../../../packages/view/src/item-fields"
import { backWords } from "../../../../packages/view/src/repository"
import type { Choice } from "../../../../packages/view/src/index"
import type { ProgramsRead } from "../../../../packages/view/src/set-up"
import { EmptyState, FOCUS_RING, Press, TYPED } from "../kit/primitives"
import { cx } from "../kit/icons"
import type { Recents } from "../kit/route-picker"
import type { Measure } from "../kit/measure"
import { useScroll } from "../transcript/scroll"
import type { ViewerClock } from "../transcript/turn-time"
import { groupsOf, isHere, same, shown, shownItems, type Shown } from "./edits"
import { FallbackMaps, MODELS_LADDERS } from "./fallbacks"
import { ListRows } from "./list-items"
import { fieldPlaceOf, offersOf } from "./item-entry"
import { machinesNamed, useMachineReads, type MachinePicks, type ReadMachinePicks } from "./machine-picks"
import { ProgramRows, PROGRAMS } from "./programs"
import { McpProxyRows, MCP_PROXY_SERVERS, type McpProxyPlace } from "./mcp-proxy"
import { Note } from "./note"
import { SecretEntry } from "../kit/secret-entry"
import { SourceMark, SourceMarkOrNone } from "../kit/source-mark"
import { LongText } from "../kit/long-text"
import { YourFolderRows, YOUR_FOLDER, type YourFolderPlace } from "./your-folder"
import type { FolderPlace } from "../kit/folder-picker"
import { LinkedMachineRows, MACHINES_LINKED, type LinkingPlace } from "./linked-machines"
import { CarryRows, ROLES_CARRY, type ReadCarried } from "./carrying"
import { ROLES_BOARD, StartRows, type ReadStarts } from "./starting"
import type { ReadHosts } from "./use-hosts"
import { pickedField } from "./kind-fields"
import type { DeclaredState, Listing } from "./use-declared"
import { LABEL, ROW } from "./row"
import { Group, SettingsCard } from "./group"
import { addsToWords, GATE_SAFETY, SAFETY_RULES, SafetyRow, type ReviewerPlace } from "./safety-row"
import { ImportRules } from "./import-rules"

export type SecretsOn = { readonly kind: "here" } | { readonly kind: "away"; readonly machine: string }

export const SECRETS_HERE: SecretsOn = { kind: "here" }

export const enteredOnWords = (machine: string): string => `Entered on ${machine} itself; only whether each is entered reaches here.`

export type Place = {
  readonly here: From
  readonly name: string
  readonly importsRules: boolean
  readonly repositoryBack: string
  readonly nameOf: (at: TendyId) => string
  readonly secrets: SecretWords
  readonly secretsOn: SecretsOn
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly mapRoles: readonly Choice<RoleId>[]
  readonly gardens: readonly Choice<TendyId>[]
  readonly now: number
  readonly viewer: ViewerClock
  readonly recents: Recents
  readonly readPicks: ReadMachinePicks
  readonly mcpProxy: McpProxyPlace
  readonly yourFolder: YourFolderPlace
  readonly folders: FolderPlace
  readonly hosts: ReadHosts
  readonly linking: LinkingPlace
  readonly programsOn: (machine: string) => Promise<ProgramsRead>
  readonly readCarried: ReadCarried
  readonly readStarts: ReadStarts
  readonly reviewer: ReviewerPlace
}

const FIELD = cx("h-7 touch:min-h-11 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink", FOCUS_RING)

function TextField({ setting, control, value, onCommit }: { readonly setting: Setting; readonly control: Control; readonly value: string; readonly onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    const typed = draft === null ? null : typedOf(control, draft)
    if (typed !== null && typed !== value) onCommit(typed)
    setDraft(null)
  }
  const shown = draft ?? value
  return (
    <input
      type="text"
      {...TYPED}
      aria-label={setting.label}
      size={shown.length + 2}
      className={cx(FIELD, "min-w-[220px] max-w-full")}
      value={shown}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
      }}
    />
  )
}

function Field({ setting, now, state, place }: { readonly setting: Setting; readonly now: Shown; readonly state: DeclaredState; readonly place: Place }): ReactNode {
  const choose = (value: Json): void => state.write(setting, { kind: "value", value })
  const control = setting.control
  if (control.kind === "secret" || control.kind === "list") return null
  if (control.kind === "json") return <LongText label={setting.label} value={JSON.stringify(now.value, null, 2)} json={true} onSave={(text) => choose(JSON.parse(text) as Json)} onCancel={() => {}} />
  return pickedField({ label: setting.label, control, value: now.value, place: fieldPlaceOf(place), onChoose: choose }) ?? <TextField setting={setting} control={control} value={typeof now.value === "string" ? now.value : ""} onCommit={choose} />
}

const fromWords = (from: From, place: Place): string | null => {
  if (from.kind === "default") return null
  if (isHere(from, place.here)) return "Set here"
  if (from.kind === "machine") return "Set on this machine"
  if (from.kind === "unheard") return `${place.nameOf(from.at)} cannot be heard from this machine, so this is the default`
  return `From ${place.nameOf(from.at)}`
}

function SecretRow({ listed, state, place }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place }) {
  const { setting } = listed
  const [entering, setEntering] = useState(false)
  const given = isHere(listed.from, place.here)
  const give = async (value: string | null): Promise<void> => {
    if (await state.giveSecret(setting, value)) setEntering(false)
  }
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className={LABEL}>{setting.label}</span>
        <SourceMark from={given ? place.secrets.given : place.secrets.notGiven} back={null} />
        {place.secretsOn.kind === "away" ? null : (
          <SecretPresses given={given} entering={entering} onClear={() => void give(null)} onEnter={() => setEntering(true)} />
        )}
      </div>
      {place.secretsOn.kind === "away" ? <p className="m-0 pb-1 text-meta text-muted">{enteredOnWords(place.secretsOn.machine)}</p> : null}
      {entering ? <SecretEntry label={setting.label} onSave={(words) => give(words)} onCancel={() => setEntering(false)} /> : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

function SecretPresses({ given, entering, onClear, onEnter }: { readonly given: boolean; readonly entering: boolean; readonly onClear: () => void; readonly onEnter: () => void }) {
  return (
    <>
      {given && !entering ? (
        <Press kind="ghost" icon="undo" onClick={onClear}>
          Clear
        </Press>
      ) : null}
      {entering ? null : (
        <Press kind="quiet" icon={given ? "retry" : "plus"} onClick={onEnter}>
          {given ? "Replace" : "Enter"}
        </Press>
      )}
    </>
  )
}

function SettingRow({ listed, state, place, below }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly below: ReactNode }) {
  const { setting } = listed
  const now = shown(listed, state.edits.get(setting.id), place.here)
  return (
    <div data-setting={setting.id}>
      <div className={cx(ROW, "flex-wrap [&>:last-child]:ml-auto")}>
        <span className={cx(LABEL, "min-w-[180px]")}>{setting.label}</span>
        <SourceMarkOrNone from={fromWords(now.from, place)} back={isHere(now.from, place.here) ? { word: setting.id === REPOSITORY ? place.repositoryBack : backWords(listed.above), glyph: "undo", onPress: () => state.write(setting, { kind: "default" }) } : null} />
        <Field setting={setting} now={now} state={state} place={place} />
      </div>
      {below}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

const replacedLine = (listed: ListedSetting, place: Place): string | null =>
  listed.chosen && !Array.isArray(listed.setting.value) && listed.above.kind === "chosen" ? replacedWords(place.nameOf(listed.above.at)).today : null

const addsToLine = (listed: ListedSetting, place: Place, replaced: string | null): string | null =>
  listed.setting.id === SAFETY_RULES && replaced === null && place.here.kind === "chosen" && listed.above.kind === "chosen" ? addsToWords(place.nameOf(listed.above.at)) : null

const UNREADABLE = "These rules cannot be read, because they were kept in an older shape that holds something other than rules."

const removedWords = (above: From, place: Place): string => {
  const after = above.kind === "chosen" ? `the rules from ${place.nameOf(above.at)} apply here` : "no rules apply here, so Safety asks the reviewer about every call"
  return `Until they are removed, every call here is refused. Once they are removed, ${after}.`
}

const unreadable = (listed: ListedSetting): boolean => !Array.isArray(listed.setting.value) && listed.items?.length === 1 && same(listed.items[0]!.value, listed.setting.value)

function ListRow({ listed, control, state, place }: { readonly listed: ListedSetting; readonly control: ListControl; readonly state: DeclaredState; readonly place: Place }) {
  const { setting } = listed
  const replaced = replacedLine(listed, place)
  const adds = addsToLine(listed, place, replaced)
  const own = isHere(listed.from, place.here)
  if (unreadable(listed))
    return (
      <div data-setting={setting.id}>
        <div className={cx(ROW, "flex-wrap [&>:last-child]:ml-auto")}>
          <span className={cx(LABEL, "min-w-[180px]")}>{setting.label}</span>
          <SourceMarkOrNone from={fromWords(listed.from, place)} back={null} />
          {own ? (
            <Press kind="ghost" icon="trash" onClick={() => state.write(setting, { kind: "default" })}>
              Remove these rules
            </Press>
          ) : null}
        </div>
        <p className="m-0 pb-1 text-meta text-muted">{UNREADABLE}</p>
        {own ? <p className="m-0 pb-1 text-meta text-muted">{removedWords(listed.above, place)}</p> : null}
        <Note notice={state.notes.get(setting.id) ?? null} />
      </div>
    )
  return (
    <div data-setting={setting.id}>
      <ListRows
        label={setting.label}
        titledBy={control.titledBy}
        shows={control.shows}
        starts={control.starts}
        fields={control.fields}
        offers={offersOf(place)}
        items={shownItems(listed, state.edits.get(setting.id), place.here)}
        isOwn={(from) => isHere(from, place.here)}
        words={(from) => fromWords(from, place)}
        write={(own) => state.write(setting, { kind: "value", value: [...own] })}
        save={(own) => state.save(setting, own)}
      />
      {setting.id === SAFETY_RULES && place.importsRules ? <ImportRules own={(listed.items ?? []).filter((item) => isHere(item.from, place.here)).length} onImport={(value) => state.save(setting, value)} /> : null}
      {replaced === null ? null : <p className="m-0 pb-1 text-meta text-muted">{replaced}</p>}
      {adds === null ? null : <p className="m-0 pb-1 text-meta text-muted">{adds}</p>}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

function FallbackSetting({ listed, state, place, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks }) {
  const { setting } = listed
  const maps = shownItems(listed, state.edits.get(setting.id), place.here).map((item) => ({ value: item.value, keptAbove: isHere(item.from, place.here) ? null : fromWords(item.from, place) }))
  const scroll = useScroll()
  const measure = useMemo((): Measure => ({ size: scroll.size, resized: scroll.resized }), [scroll])
  return (
    <div data-setting={setting.id}>
      <FallbackMaps maps={maps} offers={{ picks, machines: place.machines, roles: place.mapRoles, gardens: place.gardens }} picker={{ now: place.now, viewer: place.viewer, recents: place.recents }} measure={measure} write={(own) => state.save(setting, own)} />
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

function SettingAt({ listed, state, place, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks }) {
  const control = listed.setting.control
  if (control.kind === "list" && listed.setting.id === PROGRAMS) return <ProgramRows listed={listed} state={state} place={place} picks={picks} now={place.now} words={(item) => fromWords(item.from, place)} />
  if (control.kind === "list" && listed.setting.id === MCP_PROXY_SERVERS && place.mcpProxy.kind === "here") return <McpProxyRows listed={listed} state={state} calls={place.mcpProxy.calls} place={place} />
  if (listed.setting.id === MACHINES_LINKED && place.linking.kind !== "none") return <LinkedMachineRows listed={listed} state={state} place={place} linking={place.linking} />
  if (listed.setting.id === ROLES_CARRY && place.here.kind === "chosen") return <CarryRows listed={listed} state={state} place={place} garden={place.here.at} />
  if (listed.setting.id === ROLES_BOARD && place.here.kind === "chosen") return <StartRows listed={listed} state={state} place={place} garden={place.here.at} />
  if (control.kind === "secret") return <SecretRow listed={listed} state={state} place={place} />
  if (control.kind === "list") return <ListRow listed={listed} control={control} state={state} place={place} />
  if (listed.setting.id === YOUR_FOLDER && place.yourFolder.kind === "here")
    return (
      <YourFolderRows place={place.yourFolder} value={listed.setting.value}>
        <SettingRow listed={listed} state={state} place={place} below={null} />
      </YourFolderRows>
    )
  if (listed.setting.id === GATE_SAFETY) return <SafetyRow listed={listed} state={state} place={place} row={(below) => <SettingRow listed={listed} state={state} place={place} below={below} />} />
  return <SettingRow listed={listed} state={state} place={place} below={null} />
}

const programItems = (listing: Listing): readonly ListItem[] => (listing.kind === "read" ? (listing.listed.find((each) => each.setting.id === PROGRAMS)?.items ?? []) : [])

export const TENDS_OWN = "Tend"

const tendFirst = <G extends { readonly name: string }>(groups: readonly G[]): readonly G[] => [...groups.filter((group) => group.name === TENDS_OWN), ...groups.filter((group) => group.name !== TENDS_OWN)]

export function DeclaredSettings({ settings, place, tendIs }: { readonly settings: DeclaredState; readonly place: Place; readonly tendIs: string }) {
  const { listing } = settings
  const routed = listing.kind === "read" && listing.listed.some((each) => each.setting.id === PROGRAMS || each.setting.id === MODELS_LADDERS)
  const picks = useMachineReads(place.readPicks, routed ? machinesNamed(place.machines.map((one) => one.value), programItems(listing)) : [], listing)
  if (listing.kind === "reading") return <EmptyState icon="settings">{`Reading ${place.name}'s settings.`}</EmptyState>
  if (listing.kind === "refused")
    return (
      <p role="alert" className="m-0 py-1 text-meta text-red">
        {listing.why}
      </p>
    )
  if (listing.listed.length === 0) return <EmptyState icon="settings">{`Nothing declares a setting for ${place.name}.`}</EmptyState>
  return (
    <>
      {tendFirst(groupsOf(listing.listed)).map((group) => (
        <Fragment key={group.name}>
          <section aria-label={group.name} data-setting-group={group.name} className="flex min-w-0 flex-col gap-2">
            <h3 className="m-0 text-row-title font-semibold text-ink">{group.name === TENDS_OWN ? tendIs : group.name}</h3>
            <SettingsCard>
              {group.listed.filter((listed) => listed.setting.id !== MODELS_LADDERS).map((listed) => (
                <SettingAt key={listed.setting.id} listed={listed} state={settings} place={place} picks={picks} />
              ))}
            </SettingsCard>
          </section>
          {group.listed.filter((listed) => listed.setting.id === MODELS_LADDERS).map((listed) => (
            <Group key={listed.setting.id} name={listed.setting.label}>
              <FallbackSetting listed={listed} state={settings} place={place} picks={picks} />
            </Group>
          ))}
        </Fragment>
      ))}
    </>
  )
}
