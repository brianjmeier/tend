import { Fragment, useState, type ReactNode } from "react"

import { isRecord, type From, type Json, type ListedSetting, type ListItem } from "../../../../packages/protocol/src/index"
import { cx } from "../kit/icons"
import { FOCUS_RING, Press } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import type { Place } from "./declared"
import type { DeclaredState } from "./use-declared"
import { isHere, shownItems } from "./edits"
import { textOf } from "./machine-picks"
import { Note } from "./note"
import { MARK, ROW } from "./row"
import { thrownWords } from "../../../../packages/world/src/index"

type Parsed = { readonly kind: "parsed"; readonly value: Json } | { readonly kind: "broken"; readonly why: string }

export const parsed = (text: string): Parsed => {
  try {
    return { kind: "parsed", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "broken", why: `This is not JSON, so nothing was sent: ${thrownWords(error)}` }
  }
}

export const titleOf = (item: Json, field: string): string => {
  const titled = isRecord(item) ? item[field] : undefined
  return typeof titled === "string" && titled.trim() !== "" ? titled : JSON.stringify(item)
}

type Opened = { readonly kind: "closed" } | { readonly kind: "adding" } | { readonly kind: "editing"; readonly at: number }

const CLOSED: Opened = { kind: "closed" }

const MIN_ROWS = 4

type Save = (value: Json) => Promise<Notice | null>

function JsonEntry({ label, start, onSave, onCancel }: { readonly label: string; readonly start: string; readonly onSave: Save; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState(start)
  const [notice, setNotice] = useState<Notice | null>(null)
  const save = async (): Promise<void> => {
    const read = parsed(draft)
    if (read.kind === "broken") return setNotice({ words: read.why, tone: "error" })
    setNotice(null)
    const told = await onSave(read.value)
    if (told !== null) setNotice(told)
  }
  return (
    <div className="flex flex-col gap-2 py-2" data-list-entry="">
      <textarea
        aria-label={label}
        autoFocus
        rows={Math.max(MIN_ROWS, start.split("\n").length)}
        value={draft}
        className={cx("resize-y rounded-card border border-line-strong bg-card px-[10px] py-2 font-mono text-meta text-ink outline-none", FOCUS_RING)}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={() => void save()}>
          Save
        </Press>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

export type ListItems = {
  readonly label: string
  readonly titledBy: string
  readonly starts: Json
  readonly items: readonly ListItem[]
  readonly isOwn: (from: From) => boolean
  readonly words: (from: From) => string
  readonly write: (own: readonly Json[]) => void
  readonly save: (own: readonly Json[]) => Promise<Notice | null>
}

export function ListRows({ label, titledBy, starts, items, isOwn, words, write, save }: ListItems) {
  const [opened, setOpened] = useState<Opened>(CLOSED)
  const own = items.filter((item) => isOwn(item.from)).map((item) => item.value)
  const removed = (next: readonly Json[]): void => {
    setOpened(CLOSED)
    write(next)
  }
  const saved = async (next: readonly Json[]): Promise<Notice | null> => {
    const told = await save(next)
    if (told === null) setOpened(CLOSED)
    return told
  }
  const close = (): void => setOpened(CLOSED)
  return (
    <>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 break-words">{label}</span>
        {opened.kind === "adding" ? null : (
          <Press kind="quiet" icon="plus" onClick={() => setOpened({ kind: "adding" })}>
            Add
          </Press>
        )}
      </div>
      <ul aria-label={label} className="m-0 list-none p-0">
        {items.map((item, at) =>
          opened.kind === "editing" && opened.at === at ? (
            <li key={at} data-list-item="">
              <JsonEntry label={titleOf(item.value, titledBy)} start={JSON.stringify(item.value, null, 2)} onSave={(value) => saved(own.map((one, index) => (index === at ? value : one)))} onCancel={close} />
            </li>
          ) : (
            <li key={at} data-list-item="" className={cx(ROW, "pl-3")}>
              {isOwn(item.from) ? (
                <button type="button" className={cx("min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-ui text-ink", FOCUS_RING)} onClick={() => setOpened({ kind: "editing", at })}>
                  {titleOf(item.value, titledBy)}
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate">{titleOf(item.value, titledBy)}</span>
              )}
              <span className={MARK}>{words(item.from)}</span>
              {isOwn(item.from) ? (
                <Press kind="ghost" icon="trash" onClick={() => removed(own.filter((_, index) => index !== at))}>
                  Remove
                </Press>
              ) : null}
            </li>
          ),
        )}
      </ul>
      {opened.kind === "adding" ? <JsonEntry label={`New item for ${label}`} start={JSON.stringify(starts, null, 2)} onSave={(value) => saved([...own, value])} onCancel={close} /> : null}
    </>
  )
}

export type SaveOwn = (own: readonly Json[]) => Promise<Notice | null>

export type AddableRow = { readonly item: ListItem; readonly at: number | null; readonly own: readonly Json[]; readonly save: SaveOwn }

export type Adding = { readonly starts: Json; readonly onSave: (entry: Json) => Promise<Notice | null>; readonly onCancel: () => void }

export function AddableRows({ listed, state, place, addLabel, row, adding }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly addLabel: string; readonly row: (shown: AddableRow) => ReactNode; readonly adding: (entry: Adding) => ReactNode }) {
  const { setting } = listed
  const [open, setOpen] = useState(false)
  const items = shownItems(listed, state.edits.get(setting.id), place.here)
  const own = items.filter((item) => isHere(item.from, place.here)).map((item) => item.value)
  const starts = setting.control.kind === "list" ? setting.control.starts : {}
  const save: SaveOwn = (next) => state.save(setting, next)
  const added = async (entry: Json): Promise<Notice | null> => {
    const told = await save([...own, entry])
    if (told === null) setOpen(false)
    return told
  }
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 break-words">{setting.label}</span>
        {open ? null : (
          <Press kind="quiet" icon="plus" onClick={() => setOpen(true)}>
            {addLabel}
          </Press>
        )}
      </div>
      <ul aria-label={setting.label} className="m-0 list-none p-0">
        {items.map((item, index) => (
          <Fragment key={`${index}-${textOf(item.value, "name")}`}>{row({ item, at: isHere(item.from, place.here) ? index : null, own, save })}</Fragment>
        ))}
      </ul>
      {open ? adding({ starts, onSave: added, onCancel: () => setOpen(false) }) : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}
