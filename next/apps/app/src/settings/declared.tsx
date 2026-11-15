import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { isRefused, type Client, type Refused } from "../../../../packages/client/src/index"
import type { Answer, Json, ListedSetting, Setting, SettingId, TendyId } from "../../../../packages/protocol/src/index"
import { EmptyState, FOCUS_RING, Press } from "../kit/primitives"
import { cx } from "../kit/icons"
import { PressMenu } from "../kit/menu"
import { Segmented } from "../kit/segmented"
import { Switch } from "../kit/switch"
import { groupsOf, pendingEdits, shown, without, type Edit, type Edits, type Shown } from "./edits"
import { ROW, SECTION_BODY } from "./row"

const SEGMENTED_MOST = 4

const SECRET_LATER = "Entering a secret is not in this version yet."

type Listing = { readonly kind: "reading" } | { readonly kind: "read"; readonly listed: readonly ListedSetting[] } | { readonly kind: "refused"; readonly why: string }

export type HomeSettingsState = {
  readonly listing: Listing
  readonly edits: Edits
  readonly refusals: ReadonlyMap<SettingId, string>
  readonly write: (setting: Setting, edit: Edit) => void
  readonly refuse: (setting: Setting, why: string) => void
}

const refusalOf = (answer: Answer | Refused): string | null => {
  if (isRefused(answer)) return answer.why
  if (answer.kind === "refused") return answer.refusal.why
  if (answer.kind === "queued") return `It waits for ${answer.condition.waitsFor}.`
  return null
}

export const useHomeSettings = (client: Client, home: TendyId): HomeSettingsState => {
  const [listing, setListing] = useState<Listing>({ kind: "reading" })
  const [edits, setEdits] = useState<Edits>(new Map())
  const [refusals, setRefusals] = useState<ReadonlyMap<SettingId, string>>(new Map())
  const reads = useRef(0)
  const read = useCallback(async (): Promise<void> => {
    reads.current += 1
    const mine = reads.current
    const answer = await client.call("settings.list", {})
    if (mine !== reads.current) return
    if (isRefused(answer)) return setListing({ kind: "refused", why: answer.why })
    setListing({ kind: "read", listed: answer })
    setEdits((held) => pendingEdits(held, answer))
  }, [client])
  useEffect(() => void read(), [read])
  const write = async (setting: Setting, edit: Edit): Promise<void> => {
    setRefusals((held) => without(held, setting.id))
    setEdits((held) => new Map(held).set(setting.id, edit))
    const answer = await client.call("settings.write", { tendy: home, id: setting.id, path: [], value: edit.kind === "default" ? null : edit.value })
    const why = refusalOf(answer)
    if (why !== null) {
      setEdits((held) => (held.get(setting.id) === edit ? without(held, setting.id) : held))
      setRefusals((held) => new Map(held).set(setting.id, why))
    }
    await read()
  }
  return {
    listing,
    edits,
    refusals,
    write: (setting, edit) => void write(setting, edit),
    refuse: (setting, why) => setRefusals((held) => new Map(held).set(setting.id, why)),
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

type Parsed = { readonly kind: "parsed"; readonly value: Json } | { readonly kind: "broken"; readonly why: string }

const parsed = (text: string): Parsed => {
  try {
    return { kind: "parsed", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "broken", why: `This is not JSON, so nothing was sent: ${error instanceof Error ? error.message : String(error)}` }
  }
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

function SelectField({ setting, options, value, onChoose }: { readonly setting: Setting; readonly options: readonly string[]; readonly value: string; readonly onChoose: (value: string) => void }) {
  if (options.length <= SEGMENTED_MOST)
    return <Segmented label={setting.label} value={value} options={options.map((option) => ({ value: option, label: option }))} onChange={onChoose} />
  return (
    <PressMenu
      label={setting.label}
      menuLabel={setting.label}
      word={value}
      icon="chevron_d"
      width={200}
      items={options.map((option) => ({ kind: "item", label: option, onSelect: () => onChoose(option) }))}
    />
  )
}

function Field({ setting, now, state }: { readonly setting: Setting; readonly now: Shown; readonly state: HomeSettingsState }): ReactNode {
  const choose = (value: Json): void => state.write(setting, { kind: "value", value })
  const control = setting.control
  if (control.kind === "select") return <SelectField setting={setting} options={control.options} value={String(now.value)} onChoose={choose} />
  if (control.kind === "toggle") return <Switch label={setting.label} on={now.value === true} onFlip={choose} />
  if (control.kind === "text") return <TextField setting={setting} value={typeof now.value === "string" ? now.value : ""} onCommit={choose} />
  if (control.kind === "json") return <JsonField setting={setting} value={now.value} onCommit={choose} onBroken={(why) => state.refuse(setting, why)} />
  return <span className="font-mono text-fact text-muted">{now.chosen ? "given" : "not given"}</span>
}

function SettingRow({ listed, state }: { readonly listed: ListedSetting; readonly state: HomeSettingsState }) {
  const { setting } = listed
  const now = shown(listed, state.edits.get(setting.id))
  const secret = setting.control.kind === "secret"
  const refusal = state.refusals.get(setting.id)
  return (
    <div data-setting={setting.id}>
      <div className={cx(ROW, setting.control.kind === "json" && "flex-wrap")}>
        <span className="min-w-0 flex-1 truncate">{setting.label}</span>
        {secret ? null : <span className="font-mono text-fact text-muted">{now.chosen ? "chosen" : "default"}</span>}
        {now.chosen && !secret ? (
          <Press kind="ghost" icon="undo" onClick={() => state.write(setting, { kind: "default" })}>
            Use the default
          </Press>
        ) : null}
        <Field setting={setting} now={now} state={state} />
      </div>
      {secret ? <p className="m-0 pb-1 text-meta text-muted">{SECRET_LATER}</p> : null}
      {refusal === undefined ? null : (
        <p role="alert" className="m-0 pb-1 text-meta text-red">
          {refusal}
        </p>
      )}
    </div>
  )
}

export function HomeSettings({ settings }: { readonly settings: HomeSettingsState }) {
  const { listing } = settings
  if (listing.kind === "reading") return <EmptyState icon="settings">Reading Home's settings.</EmptyState>
  if (listing.kind === "refused")
    return (
      <p role="alert" className="m-0 px-[10px] py-1 text-meta text-red">
        {listing.why}
      </p>
    )
  if (listing.listed.length === 0) return <EmptyState icon="settings">Nothing declares a setting for Home.</EmptyState>
  return (
    <div className={SECTION_BODY}>
      {groupsOf(listing.listed).map((group) => (
        <section key={group.name} aria-label={group.name} data-setting-group={group.name}>
          <h3 className="m-0 mt-2 flex h-7 items-center px-[10px] text-meta font-medium text-muted">{group.name}</h3>
          {group.listed.map((listed) => (
            <SettingRow key={listed.setting.id} listed={listed} state={settings} />
          ))}
        </section>
      ))}
    </div>
  )
}
