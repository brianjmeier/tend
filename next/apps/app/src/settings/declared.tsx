import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import type { Answer, From, Json, ListedSetting, ListItem, RoleId, Setting, SettingId, TendyId } from "../../../../packages/protocol/src/index"
import type { SecretWords } from "../../../../packages/view/src/machines"
import type { Choice } from "../../../../packages/view/src/index"
import { procedureWords } from "../../../../packages/view/src/waiting"
import { EmptyState, FOCUS_RING, Press } from "../kit/primitives"
import { cx } from "../kit/icons"
import type { Notice } from "../kit/refusal"
import type { Recents } from "../kit/route-picker"
import type { ViewerClock } from "../transcript/turn-time"
import { noticeOf, outcomeOf, toldOf } from "../outcome"
import { PressMenu } from "../kit/menu"
import { Segmented } from "../kit/segmented"
import { Switch } from "../kit/switch"
import { groupsOf, isHere, pendingEdits, shown, shownItems, without, type Edit, type Edits, type Shown } from "./edits"
import { LadderRows, MODELS_LADDERS } from "./ladders"
import { ListRows, parsed } from "./list-items"
import { machinesNamed, useMachinePicks, type MachinePicks, type ReadMachinePicks } from "./machine-picks"
import { ProgramRows, PROGRAMS } from "./programs"
import { MODELS_RELEASE, releaseWords } from "./release"
import { McpProxyRows, MCP_PROXY_SERVERS, type McpProxyPlace } from "./mcp-proxy"
import { Note } from "./note"
import { SecretEntry } from "./secret-entry"
import { MARK, ROW, SECTION_BODY } from "./row"

const SEGMENTED_MOST = 4

type Listing = { readonly kind: "reading" } | { readonly kind: "read"; readonly listed: readonly ListedSetting[] } | { readonly kind: "refused"; readonly why: string }

export type SecretsOn = { readonly kind: "here" } | { readonly kind: "away"; readonly machine: string }

export const SECRETS_HERE: SecretsOn = { kind: "here" }

export const enteredOnWords = (machine: string): string => `Entered on ${machine} itself; only whether each is entered reaches here.`

export type Place = {
  readonly here: From
  readonly name: string
  readonly nameOf: (at: TendyId) => string
  readonly secrets: SecretWords
  readonly secretsOn: SecretsOn
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly now: number
  readonly viewer: ViewerClock
  readonly recents: Recents
  readonly readPicks: ReadMachinePicks
  readonly mcpProxy: McpProxyPlace
}

export type ReadListing = () => Promise<readonly ListedSetting[] | Refused | Waits>

export type WriteSetting = (id: SettingId, value: Json | null) => Promise<Answer | Refused | Waits>

export type DeclaredState = {
  readonly listing: Listing
  readonly edits: Edits
  readonly notes: ReadonlyMap<SettingId, Notice>
  readonly write: (setting: Setting, edit: Edit) => void
  readonly save: (setting: Setting, own: readonly Json[]) => Promise<Notice | null>
  readonly giveSecret: (setting: Setting, value: string | null) => Promise<boolean>
  readonly refuse: (setting: Setting, why: string) => void
}

export const useDeclared = (client: Client, writeSetting: WriteSetting, name: string, readListing: ReadListing): DeclaredState => {
  const [listing, setListing] = useState<Listing>({ kind: "reading" })
  const [edits, setEdits] = useState<Edits>(new Map())
  const [notes, setNotes] = useState<ReadonlyMap<SettingId, Notice>>(new Map())
  const note = (setting: Setting, notice: Notice): void => setNotes((held) => new Map(held).set(setting.id, notice))
  const reads = useRef(0)
  const read = useCallback(async (): Promise<void> => {
    reads.current += 1
    const mine = reads.current
    const outcome = outcomeOf(await readListing())
    if (mine !== reads.current) return
    if (outcome.kind !== "answer") return setListing({ kind: "refused", why: outcome.why })
    const listed = outcome.answer
    setListing({ kind: "read", listed })
    setEdits((held) => pendingEdits(held, listed))
  }, [readListing])
  useEffect(() => void read(), [read])
  const sent = async (setting: Setting, edit: Edit): Promise<Notice | null> => {
    setNotes((held) => without(held, setting.id))
    setEdits((held) => new Map(held).set(setting.id, edit))
    const answer = await writeSetting(setting.id, edit.kind === "default" ? null : edit.value)
    const told = toldOf(answer, procedureWords("settings.write", name))
    if (told !== null) setEdits((held) => (held.get(setting.id) === edit ? without(held, setting.id) : held))
    await read()
    return told
  }
  const write = async (setting: Setting, edit: Edit): Promise<void> => {
    const told = await sent(setting, edit)
    if (told !== null) note(setting, told)
  }
  const save = async (setting: Setting, own: readonly Json[]): Promise<Notice | null> => {
    const told = await sent(setting, { kind: "value", value: [...own] })
    if (told === null || told.tone === "error") return told
    note(setting, told)
    return null
  }
  const giveSecret = async (setting: Setting, value: string | null): Promise<boolean> => {
    setNotes((held) => without(held, setting.id))
    const why = noticeOf(await client.call("settings.secret", { id: setting.id, value }))
    if (why !== null) note(setting, { words: why, tone: "error" })
    await read()
    return why === null
  }
  return {
    listing,
    edits,
    notes,
    write: (setting, edit) => void write(setting, edit),
    save,
    giveSecret,
    refuse: (setting, why) => note(setting, { words: why, tone: "error" }),
  }
}

const FIELD = cx("h-7 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

function TextField({ setting, value, onCommit }: { readonly setting: Setting; readonly value: string; readonly onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft !== null && draft !== value) onCommit(draft)
    setDraft(null)
  }
  return (
    <input
      type="text"
      aria-label={setting.label}
      className={cx(FIELD, "w-[220px]")}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
      }}
    />
  )
}

function JsonField({ setting, value, onCommit, onBroken }: { readonly setting: Setting; readonly value: Json; readonly onCommit: (value: Json) => void; readonly onBroken: (why: string) => void }) {
  const written = JSON.stringify(value, null, 2)
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft === null || draft === written) return setDraft(null)
    const read = parsed(draft)
    if (read.kind === "broken") return onBroken(read.why)
    onCommit(read.value)
    setDraft(null)
  }
  return (
    <textarea
      aria-label={setting.label}
      className={cx("basis-full resize-y rounded-card border border-line-strong bg-card px-[10px] py-2 font-mono text-meta text-ink outline-none", FOCUS_RING)}
      rows={4}
      value={draft ?? written}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
    />
  )
}

type Words = (option: string) => string

const AS_WRITTEN: Words = (option) => option

function SelectField({ setting, options, value, words, onChoose }: { readonly setting: Setting; readonly options: readonly string[]; readonly value: string; readonly words: Words; readonly onChoose: (value: string) => void }) {
  if (options.length <= SEGMENTED_MOST)
    return <Segmented label={setting.label} value={value} options={options.map((option) => ({ value: option, label: words(option) }))} onChange={onChoose} />
  return (
    <PressMenu
      label={setting.label}
      menuLabel={setting.label}
      word={words(value)}
      icon="chevron_d"
      width={200}
      items={options.map((option) => ({ kind: "item", label: words(option), onSelect: () => onChoose(option) }))}
    />
  )
}

function Field({ setting, now, state, words }: { readonly setting: Setting; readonly now: Shown; readonly state: DeclaredState; readonly words: Words }): ReactNode {
  const choose = (value: Json): void => state.write(setting, { kind: "value", value })
  const control = setting.control
  if (control.kind === "select") return <SelectField setting={setting} options={control.options} value={String(now.value)} words={words} onChoose={choose} />
  if (control.kind === "toggle") return <Switch label={setting.label} on={now.value === true} onFlip={choose} />
  if (control.kind === "text") return <TextField setting={setting} value={typeof now.value === "string" ? now.value : ""} onCommit={choose} />
  if (control.kind === "json") return <JsonField setting={setting} value={now.value} onCommit={choose} onBroken={(why) => state.refuse(setting, why)} />
  return null
}

const fromWords = (from: From, place: Place): string => {
  if (from.kind === "default") return "default"
  if (isHere(from, place.here)) return "chosen here"
  if (from.kind === "machine") return "chosen on this machine"
  return `from ${place.nameOf(from.at)}`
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
        <span className="min-w-0 flex-1 truncate">{setting.label}</span>
        <span className={MARK}>{given ? place.secrets.given : place.secrets.notGiven}</span>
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

function SettingRow({ listed, state, place, words }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly words: Words }) {
  const { setting } = listed
  const now = shown(listed, state.edits.get(setting.id), place.here)
  return (
    <div data-setting={setting.id}>
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 truncate">{setting.label}</span>
        <span className={MARK}>{fromWords(now.from, place)}</span>
        {isHere(now.from, place.here) ? (
          <Press kind="ghost" icon="undo" onClick={() => state.write(setting, { kind: "default" })}>
            {listed.above.kind === "chosen" ? "Use what is above" : "Use the default"}
          </Press>
        ) : null}
        <Field setting={setting} now={now} state={state} words={words} />
      </div>
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

function ListRow({ listed, titledBy, starts, state, place }: { readonly listed: ListedSetting; readonly titledBy: string; readonly starts: Json; readonly state: DeclaredState; readonly place: Place }) {
  const { setting } = listed
  return (
    <div data-setting={setting.id}>
      <ListRows
        label={setting.label}
        titledBy={titledBy}
        starts={starts}
        items={shownItems(listed, state.edits.get(setting.id), place.here)}
        isOwn={(from) => isHere(from, place.here)}
        words={(from) => fromWords(from, place)}
        write={(own) => state.write(setting, { kind: "value", value: [...own] })}
        save={(own) => state.save(setting, own)}
      />
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}

function SettingAt({ listed, state, place, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks }) {
  const control = listed.setting.control
  if (control.kind === "list" && listed.setting.id === PROGRAMS) return <ProgramRows listed={listed} state={state} place={place} picks={picks} now={place.now} words={(item) => fromWords(item.from, place)} />
  if (control.kind === "list" && listed.setting.id === MODELS_LADDERS) return <LadderRows listed={listed} state={state} place={place} picks={picks} words={(item) => fromWords(item.from, place)} />
  if (control.kind === "list" && listed.setting.id === MCP_PROXY_SERVERS && place.mcpProxy.kind === "here") return <McpProxyRows listed={listed} state={state} calls={place.mcpProxy.calls} />
  if (control.kind === "secret") return <SecretRow listed={listed} state={state} place={place} />
  if (control.kind === "list") return <ListRow listed={listed} titledBy={control.titledBy} starts={control.starts} state={state} place={place} />
  return <SettingRow listed={listed} state={state} place={place} words={listed.setting.id === MODELS_RELEASE ? releaseWords : AS_WRITTEN} />
}

const programItems = (listing: Listing): readonly ListItem[] => (listing.kind === "read" ? (listing.listed.find((each) => each.setting.id === PROGRAMS)?.items ?? []) : [])

export function DeclaredSettings({ settings, place }: { readonly settings: DeclaredState; readonly place: Place }) {
  const { listing } = settings
  const routed = listing.kind === "read" && listing.listed.some((each) => each.setting.id === PROGRAMS || each.setting.id === MODELS_LADDERS)
  const picks = useMachinePicks(place.readPicks, routed ? machinesNamed(place.machines.map((one) => one.value), programItems(listing)) : [], listing)
  if (listing.kind === "reading") return <EmptyState icon="settings">{`Reading ${place.name}'s settings.`}</EmptyState>
  if (listing.kind === "refused")
    return (
      <p role="alert" className="m-0 px-[10px] py-1 text-meta text-red">
        {listing.why}
      </p>
    )
  if (listing.listed.length === 0) return <EmptyState icon="settings">{`Nothing declares a setting for ${place.name}.`}</EmptyState>
  return (
    <div className={SECTION_BODY}>
      {groupsOf(listing.listed).map((group) => (
        <section key={group.name} aria-label={group.name} data-setting-group={group.name}>
          <h3 className="m-0 mt-2 flex h-7 items-center px-[10px] text-meta font-medium text-muted">{group.name}</h3>
          {group.listed.map((listed) => (
            <SettingAt key={listed.setting.id} listed={listed} state={settings} place={place} picks={picks} />
          ))}
        </section>
      ))}
    </div>
  )
}
