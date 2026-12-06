import { useState, type ReactNode } from "react"

import { replacedWords, whyAlone, type DrawnControl, type From, type Json, type ListControl, type ListedSetting, type ListItem, type Setting } from "../../../../packages/protocol/src/index"
import { typedOf } from "../../../../packages/view/src/item-fields"
import { HOME_NAME } from "../../../../packages/view/src/index"
import { FOCUS_RING, Press, TYPED } from "../kit/primitives"
import { cx } from "../kit/icons"
import type { Notice } from "../kit/refusal"
import { useScroll } from "../transcript/scroll"
import { editOf, isHere, ownEdit, same, shown, shownItems, type Shown } from "./edits"
import { FallbackMaps } from "./fallbacks"
import { ListRows } from "./list-items"
import type { MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { SecretEntry } from "../kit/secret-entry"
import { SourceMark, SourceMarkOrNone } from "../kit/source-mark"
import { LongText } from "../kit/long-text"
import { pickedField } from "./kind-fields"
import type { DeclaredState, Listing } from "./use-declared"
import { LABEL, ROW } from "./row"
import { addsToWords, SAFETY_RULES } from "./safety-row"
import { ImportRules } from "./import-rules"
import { fieldPlaceOf, offersOf, type RowAt } from "./row-at"

const FIELD = cx("h-7 touch:min-h-11 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink", FOCUS_RING)

function TextField({ setting, control, value, onCommit }: { readonly setting: Setting; readonly control: DrawnControl; readonly value: string; readonly onCommit: (value: string) => Promise<Notice | null> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const commit = async (): Promise<void> => {
    const typed = draft === null ? null : typedOf(control, draft)
    if (typed === null || typed === value) return setDraft(null)
    const told = await onCommit(typed)
    if (told?.tone === "error") return setRefused(typed)
    setDraft(null)
  }
  const left = (): void => {
    if (draft !== null && draft === refused) return setDraft(null)
    void commit()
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
      onBlur={left}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) void commit()
      }}
    />
  )
}

function Field({ listed, control, now, state, at }: { readonly listed: ListedSetting; readonly control: DrawnControl; readonly now: Shown; readonly state: DeclaredState; readonly at: RowAt }): ReactNode {
  const { setting } = listed
  const choose = (value: Json): Promise<Notice | null> => state.write(setting, editOf(listed, value, at.here))
  if (control.kind === "json") return <LongText label={setting.label} value={JSON.stringify(now.value, null, 2)} json={true} onSave={(text) => void choose(JSON.parse(text) as Json)} onCancel={() => {}} />
  return pickedField({ label: setting.label, control, value: now.value, place: fieldPlaceOf(at), onChoose: (value) => void choose(value) }) ?? <TextField setting={setting} control={control} value={typeof now.value === "string" ? now.value : ""} onCommit={choose} />
}

export const SET_HERE = "set here"

export const asWords = (name: string): string => `as ${name}`

export const markOf = (from: From, at: RowAt): string | null => {
  if (at.marks === "machine" || from.kind === "machine" || from.kind === "unheard") return null
  if (isHere(from, at.here)) return SET_HERE
  if (from.kind === "chosen") return asWords(at.nameOf(from.at))
  return at.marks === "garden" ? asWords(HOME_NAME) : null
}

const NOT_HEARD = "not heard from"

function RowNote({ setting, state }: { readonly setting: Setting; readonly state: DeclaredState }) {
  const notice = state.notes.get(setting.id) ?? null
  return <Note notice={notice === null ? null : { ...notice, words: whyAlone(setting.label, notice.words) }} />
}

export function SecretRow({ listed, state, at }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly at: RowAt }) {
  const { setting } = listed
  const [entering, setEntering] = useState(false)
  const given = isHere(listed.from, at.here)
  const give = async (value: string | null): Promise<void> => {
    if (await state.giveSecret(setting, value)) setEntering(false)
  }
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className={LABEL}>{setting.label}</span>
        <SourceMark from={given ? at.facts.secrets.given : at.facts.secrets.notGiven} />
        {given && !entering ? (
          <Press kind="ghost" icon="undo" onClick={() => void give(null)}>
            Clear
          </Press>
        ) : null}
        {entering ? null : (
          <Press kind="quiet" icon={given ? "retry" : "plus"} onClick={() => setEntering(true)}>
            {given ? "Replace" : "Enter"}
          </Press>
        )}
      </div>
      {entering ? <SecretEntry label={setting.label} onSave={(words) => give(words)} onCancel={() => setEntering(false)} /> : null}
      <RowNote setting={setting} state={state} />
    </div>
  )
}

export const enteredOnWords = (machine: string): string => `Entered on ${machine} itself; only whether each is entered reaches here.`

export function SecretAway({ listed, at, machine }: { readonly listed: ListedSetting; readonly at: RowAt; readonly machine: string }) {
  const { setting } = listed
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className={LABEL}>{setting.label}</span>
        <SourceMark from={isHere(listed.from, at.here) ? at.facts.secrets.given : at.facts.secrets.notGiven} />
      </div>
      <p className="m-0 pb-1 text-meta text-muted">{enteredOnWords(machine)}</p>
    </div>
  )
}

export function ValueRow({ listed, control, state, at, below }: { readonly listed: ListedSetting; readonly control: DrawnControl; readonly state: DeclaredState; readonly at: RowAt; readonly below: ReactNode }) {
  const { setting } = listed
  const now = shown(listed, state.edits.get(setting.id), at.here)
  return (
    <div data-setting={setting.id}>
      <div className={cx(ROW, "flex-wrap [&>:last-child]:ml-auto")}>
        <span className={cx(LABEL, "min-w-[180px]")}>{setting.label}</span>
        <SourceMarkOrNone from={markOf(now.from, at)} />
        <Field listed={listed} control={control} now={now} state={state} at={at} />
      </div>
      {below}
      <RowNote setting={setting} state={state} />
    </div>
  )
}

const replacedLine = (listed: ListedSetting, at: RowAt): string | null =>
  listed.chosen && !Array.isArray(listed.setting.value) && listed.above.kind === "chosen" ? replacedWords(at.nameOf(listed.above.at)).today : null

const addsToLine = (listed: ListedSetting, at: RowAt, replaced: string | null): string | null =>
  listed.setting.id === SAFETY_RULES && replaced === null && at.here.kind === "chosen" && listed.above.kind === "chosen" ? addsToWords(at.nameOf(listed.above.at)) : null

const UNREADABLE = "These rules cannot be read, because they were kept in an older shape that holds something other than rules."

const removedWords = (above: From, at: RowAt): string => {
  const after = above.kind === "chosen" ? `the rules from ${at.nameOf(above.at)} apply here` : "no rules apply here, so Safety asks the reviewer about every call"
  return `Until they are removed, every call here is refused. Once they are removed, ${after}.`
}

const unreadable = (listed: ListedSetting): boolean => !Array.isArray(listed.setting.value) && listed.items?.length === 1 && same(listed.items[0]!.value, listed.setting.value)

export function ListRow({ listed, control, state, at }: { readonly listed: ListedSetting; readonly control: ListControl; readonly state: DeclaredState; readonly at: RowAt }) {
  const { setting } = listed
  const replaced = replacedLine(listed, at)
  const adds = addsToLine(listed, at, replaced)
  const own = isHere(listed.from, at.here)
  if (unreadable(listed))
    return (
      <div data-setting={setting.id}>
        <div className={cx(ROW, "flex-wrap [&>:last-child]:ml-auto")}>
          <span className={cx(LABEL, "min-w-[180px]")}>{setting.label}</span>
          <SourceMarkOrNone from={markOf(listed.from, at)} />
          {own ? (
            <Press kind="ghost" icon="trash" onClick={() => void state.write(setting, { kind: "default" })}>
              Remove these rules
            </Press>
          ) : null}
        </div>
        <p className="m-0 pb-1 text-meta text-muted">{UNREADABLE}</p>
        {own ? <p className="m-0 pb-1 text-meta text-muted">{removedWords(listed.above, at)}</p> : null}
        <RowNote setting={setting} state={state} />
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
        offers={offersOf(at)}
        items={shownItems(listed, state.edits.get(setting.id), at.here)}
        isOwn={(from) => isHere(from, at.here)}
        words={(from) => markOf(from, at)}
        write={(own) => void state.write(setting, ownEdit(own))}
        save={(own) => state.save(setting, own)}
      />
      {setting.id === SAFETY_RULES && at.marks === "home" ? <ImportRules own={(listed.items ?? []).filter((item) => isHere(item.from, at.here)).length} onImport={(value) => state.save(setting, value)} /> : null}
      {replaced === null ? null : <p className="m-0 pb-1 text-meta text-muted">{replaced}</p>}
      {adds === null ? null : <p className="m-0 pb-1 text-meta text-muted">{adds}</p>}
      <RowNote setting={setting} state={state} />
    </div>
  )
}

export function FallbackSetting({ listed, state, at, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly at: RowAt; readonly picks: MachinePicks }) {
  const { setting } = listed
  const maps = shownItems(listed, state.edits.get(setting.id), at.here).map((item) => ({ value: item.value, keptAbove: isHere(item.from, at.here) || item.from.kind === "default" ? null : (markOf(item.from, at) ?? NOT_HEARD) }))
  return (
    <div data-setting={setting.id}>
      <FallbackMaps maps={maps} offers={{ picks, machines: at.facts.machines, roles: at.facts.mapRoles, gardens: at.facts.gardens }} picker={{ recents: at.calls.recents }} measure={useScroll()} write={(own) => state.save(setting, own)} />
      <RowNote setting={setting} state={state} />
    </div>
  )
}

export const programItems = (listing: Listing): readonly ListItem[] => (listing.kind === "read" ? (listing.listed.find((each) => each.setting.control.kind === "programs")?.items ?? []) : [])

export const TENDS_OWN = "Tend"

export const tendFirst = <G extends { readonly name: string }>(groups: readonly G[]): readonly G[] => [...groups.filter((group) => group.name === TENDS_OWN), ...groups.filter((group) => group.name !== TENDS_OWN)]
