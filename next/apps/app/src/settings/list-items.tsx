import { useState } from "react"

import { isRecord, type From, type Json, type ListItem } from "../../../../packages/protocol/src/index"
import { cx } from "../kit/icons"
import { FOCUS_RING, Press } from "../kit/primitives"
import { MARK, ROW } from "./row"

type Parsed = { readonly kind: "parsed"; readonly value: Json } | { readonly kind: "broken"; readonly why: string }

export const parsed = (text: string): Parsed => {
  try {
    return { kind: "parsed", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "broken", why: `This is not JSON, so nothing was sent: ${error instanceof Error ? error.message : String(error)}` }
  }
}

export const titleOf = (item: Json, field: string): string => {
  const titled = isRecord(item) ? item[field] : undefined
  return typeof titled === "string" && titled.trim() !== "" ? titled : JSON.stringify(item)
}

type Opened = { readonly kind: "closed" } | { readonly kind: "adding" } | { readonly kind: "editing"; readonly at: number }

const CLOSED: Opened = { kind: "closed" }

function JsonEntry({ label, start, onSave, onCancel, onBroken }: { readonly label: string; readonly start: string; readonly onSave: (value: Json) => void; readonly onCancel: () => void; readonly onBroken: (why: string) => void }) {
  const [draft, setDraft] = useState(start)
  const save = (): void => {
    const read = parsed(draft)
    if (read.kind === "broken") return onBroken(read.why)
    onSave(read.value)
  }
  return (
    <div className="flex flex-col gap-2 py-2" data-list-entry="">
      <textarea
        aria-label={label}
        autoFocus
        rows={4}
        value={draft}
        className={cx("resize-y rounded-card border border-line-strong bg-card px-[10px] py-2 font-mono text-meta text-ink outline-none", FOCUS_RING)}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={save}>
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
  readonly items: readonly ListItem[]
  readonly isOwn: (from: From) => boolean
  readonly words: (from: From) => string
  readonly write: (own: readonly Json[]) => void
  readonly refuse: (why: string) => void
}

export function ListRows({ label, titledBy, items, isOwn, words, write, refuse }: ListItems) {
  const [opened, setOpened] = useState<Opened>(CLOSED)
  const own = items.filter((item) => isOwn(item.from)).map((item) => item.value)
  const saved = (next: readonly Json[]): void => {
    setOpened(CLOSED)
    write(next)
  }
  const close = (): void => setOpened(CLOSED)
  return (
    <>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 truncate">{label}</span>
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
              <JsonEntry label={titleOf(item.value, titledBy)} start={JSON.stringify(item.value, null, 2)} onSave={(value) => saved(own.map((one, index) => (index === at ? value : one)))} onCancel={close} onBroken={refuse} />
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
                <Press kind="ghost" icon="trash" onClick={() => saved(own.filter((_, index) => index !== at))}>
                  Remove
                </Press>
              ) : null}
            </li>
          ),
        )}
      </ul>
      {opened.kind === "adding" ? <JsonEntry label={`New item for ${label}`} start="" onSave={(value) => saved([...own, value])} onCancel={close} onBroken={refuse} /> : null}
    </>
  )
}
