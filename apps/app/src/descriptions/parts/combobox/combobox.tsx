import { useId, useState, type KeyboardEvent } from "react"

import { compareMatches, labelParts, searchScorer, type LabelPart, type SearchMatch } from "../../../../../../packages/view/src/search-match"
import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { Combobox } from "../../../../../../packages/kit/src/parts/combobox/combobox"
import { cx, Icon } from "../../../kit/icons"
import { UNDERLINE_FOCUS_RING, Kbd } from "../../../kit/primitives"
import { drawn, type Acting, type PropsOf } from "../drawing"
import { Sentence } from "../press/press"
import { Cover } from "../../place"

export type HeldPress = { readonly glyph: PropsOf<typeof Press>["glyph"]; readonly press: Acting }

const NOTHING_BY_THAT_NAME = "Nothing by that name."

type Shown = { readonly press: HeldPress; readonly match: SearchMatch }

const narrowed = (presses: readonly HeldPress[], query: string): readonly Shown[] => {
  const score = searchScorer(query)
  return presses
    .flatMap((press) => {
      const match = score(press.press.word, "", [])
      return match === null ? [] : [{ press, match }]
    })
    .sort((a, b) => compareMatches(a.match, b.match))
}

const movedTo = (at: number | null, count: number, step: 1 | -1): number | null => {
  if (count === 0) return null
  if (at === null) return step === 1 ? 0 : count - 1
  return (at + step + count) % count
}

const STEPS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 }

const keepFieldFocus = (event: { readonly preventDefault: () => void }) => event.preventDefault()

function Row({ id, row, parts, selected, onHover }: { readonly id: string; readonly row: HeldPress; readonly parts: readonly LabelPart[]; readonly selected: boolean; readonly onHover: () => void }) {
  return (
    <Sentence told={row.press}>
      {(described) => (
        <div
          role="option"
          id={id}
          aria-selected={selected}
          aria-describedby={described}
          className={cx("flex min-h-9 cursor-pointer items-center gap-[10px] rounded-tab px-3 py-1.5 touch:min-h-11", selected ? "bg-selected" : "bg-transparent hover:bg-hover")}
          onMouseDown={keepFieldFocus}
          onClick={row.press.act}
          onPointerMove={onHover}
        >
          <span className="flex-none text-muted">
            <Icon name={row.glyph} size={15} />
          </span>
          <span className="min-w-0 flex-1 text-ui text-ink [overflow-wrap:anywhere]">
            {parts.map((part, index) => (part.matched ? <strong key={index} className="inline font-semibold">{part.text}</strong> : <span key={index}>{part.text}</span>))}
          </span>
        </div>
      )}
    </Sentence>
  )
}

export function ComboboxFace({ name, close, presses }: Pick<PropsOf<typeof Combobox>, "name"> & { readonly close: Acting; readonly presses: readonly HeldPress[] }) {
  const [query, setQuery] = useState("")
  const rows = JSON.stringify(presses.map(({ press }) => [press.word, press.sentence]))
  const [moved, setMoved] = useState<{ readonly rows: string; readonly at: number | null }>({ rows, at: null })
  const at = moved.rows === rows ? moved.at : null
  const setAt = (next: number | null): void => setMoved({ rows, at: next })
  const list = useId()
  const shown = narrowed(presses, query)
  const press = (one: HeldPress) => one.press.act()
  const rowId = (index: number) => `${list}-${index}`
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = STEPS[event.key]
    if (step !== undefined) {
      event.preventDefault()
      setAt(movedTo(at, shown.length, step))
      return
    }
    if (event.key !== "Enter") return
    event.preventDefault()
    const chosen = at === null ? undefined : shown[at]
    if (chosen !== undefined) press(chosen.press)
  }
  return (
    <Cover name={name} role="dialog" into="input" surface="mx-auto mb-auto mt-[8vh] max-h-[70vh] w-full max-w-[620px] overflow-hidden" onClose={close.act}>
      <div className={cx("flex h-12 flex-none items-center gap-[10px] border-b border-line px-4 text-ink", UNDERLINE_FOCUS_RING)}>
        <span className="text-muted">
          <Icon name="search" size={16} />
        </span>
        <input
          aria-label={name}
          role="combobox"
          aria-expanded="true"
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={at === null ? undefined : rowId(at)}
          autoCorrect="off"
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-touch text-ink outline-none placeholder:text-faint"
          value={query}
          placeholder={name}
          onChange={(event) => {
            setQuery(event.target.value)
            setAt(null)
          }}
          onKeyDown={onKeyDown}
        />
        <span aria-hidden="true">
          <Kbd>Esc</Kbd>
        </span>
      </div>
      <div role="listbox" id={list} aria-label={name} className="min-h-0 flex-1 overflow-y-auto p-[6px]">
        {shown.length === 0 ? (
          <div className="px-3 py-2 text-row-title text-muted">{NOTHING_BY_THAT_NAME}</div>
        ) : (
          shown.map((one, index) => (
            <Row key={index} id={rowId(index)} row={one.press} parts={labelParts(one.press.press.word, one.match.ranges)} selected={index === at} onHover={() => setAt(index)} />
          ))
        )}
      </div>
    </Cover>
  )
}

export const DrawnCombobox = drawn(Combobox, ({ props, kept, press }) => (
  <ComboboxFace name={props.name} close={press("closes")} presses={kept(props.children, Press).map((one) => ({ glyph: one.props.glyph, press: one.press("does") }))} />
))
