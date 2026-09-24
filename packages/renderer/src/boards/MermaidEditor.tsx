/**
 * The source editor for a Mermaid diagram (BD-53): a mono textarea that
 * holds the exact source, beside the shape on a desktop or an iPad and as
 * a sheet at the foot of a phone. The draft redraws into the shape as it
 * settles (the canvas debounces it); the line under the textarea prints
 * where the draft is broken, or why a commit was refused.
 *
 * ⌘/Ctrl+Enter and a blur commit; Esc drops the draft; a phone, which
 * has neither, gets Apply and Cancel. The editor owns no board state: the
 * canvas holds the draft and sends the one `set` a commit is worth.
 */

import type { KeyboardEvent } from "react"

import { Press } from "../../../kit/src/primitives"

export const DIAGRAM_EDITOR_LABEL = "Diagram source"
/** Why an emptied draft is not applied: a diagram keeps at least one character. */
export const DIAGRAM_EMPTY_REFUSAL = "The source is empty; a diagram keeps at least one character. Type one, or press Esc to keep the diagram that stands."
/** The id of the line under the textarea, which describes it. */
const DIAGRAM_EDITOR_NOTE_ID = "tend-diagram-editor-note"
/** The panel's width beside the shape, in CSS px. */
export const DIAGRAM_EDITOR_WIDTH = 360
/** The panel's height beside the shape. */
export const DIAGRAM_EDITOR_HEIGHT = 320
/** The phone sheet's share of the visible viewport. */
export const DIAGRAM_SHEET_SHARE = 0.45

export type DiagramEditorPlace =
  | { readonly kind: "panel"; readonly left: number; readonly top: number; readonly width: number; readonly height: number }
  | { readonly kind: "sheet"; readonly height: number; readonly bottom: number }

/**
 * Where the panel stands beside a shape's screen box: to its right when
 * the sheet has the room, else to its left, else over the shape's own
 * right edge — and always inside the sheet.
 */
export const diagramPanelPlace = (
  box: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  room: { readonly width: number; readonly height: number },
  gap = 8,
  size: { readonly width: number; readonly height: number } = { width: DIAGRAM_EDITOR_WIDTH, height: DIAGRAM_EDITOR_HEIGHT },
): Extract<DiagramEditorPlace, { kind: "panel" }> => {
  const width = Math.min(size.width, Math.max(160, room.width - gap * 2))
  const height = Math.min(size.height, Math.max(120, room.height - gap * 2))
  let left: number
  if (box.left + box.width + gap + width <= room.width - gap) left = box.left + box.width + gap
  else if (box.left - gap - width >= gap) left = box.left - gap - width
  else left = room.width - gap - width
  left = Math.max(gap, Math.min(room.width - gap - width, left))
  const top = Math.max(gap, Math.min(room.height - gap - height, box.top))
  return { kind: "panel", left, top, width, height }
}

export function MermaidEditor({
  value,
  place,
  touch = false,
  error,
  refusal,
  onInput,
  onCommit,
  onCancel,
}: {
  readonly value: string
  readonly place: DiagramEditorPlace
  /** A touch screen: Apply and Cancel presses, no key hint. */
  readonly touch?: boolean
  /** Where the draft is broken, as the shape's face says it. */
  readonly error?: string
  /** Why the last commit was refused; the draft stands. */
  readonly refusal?: string
  readonly onInput: (value: string) => void
  readonly onCommit: () => void
  readonly onCancel: () => void
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onCommit()
    }
  }
  const style =
    place.kind === "panel"
      ? { left: place.left, top: place.top, width: place.width, height: place.height }
      : { left: 0, right: 0, bottom: place.bottom, height: place.height }
  return (
    <div
      data-diagram-editor={place.kind}
      className={`absolute z-[5] flex flex-col gap-2 bg-surface p-3 text-ink shadow-pop ${
        place.kind === "panel" ? "rounded-card" : "rounded-t-palette"
      }`}
      style={style}
      /* A press inside the editor is the editor's: the sheet under it
         starts no gesture and takes no selection. */
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-meta text-muted">Mermaid source</span>
        {touch ? null : <span className="text-meta text-faint">⌘↩ apply · esc cancel</span>}
      </div>
      {/* A long line wraps — the panel fits some forty characters, and
          most statements run longer — so the start of every line stays in
          view; the value itself is never wrapped. The line under the
          textarea describes it, and says so when it changes. */}
      <textarea
        aria-label={DIAGRAM_EDITOR_LABEL}
        aria-describedby={DIAGRAM_EDITOR_NOTE_ID}
        autoFocus
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className="min-h-0 w-full flex-1 resize-none rounded-press border border-line bg-paper p-2 font-mono text-[12px] leading-[1.45] text-ink outline-none focus:border-accent"
        style={{ tabSize: 2, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
        value={value}
        onInput={(event) => onInput(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onBlur={touch ? undefined : onCommit}
      />
      {refusal !== undefined ? (
        <p id={DIAGRAM_EDITOR_NOTE_ID} role="alert" data-diagram-refusal="" className="m-0 text-meta text-red">
          {refusal}
        </p>
      ) : error !== undefined ? (
        <p id={DIAGRAM_EDITOR_NOTE_ID} role="status" data-diagram-error="" className="m-0 text-meta text-red">
          {error}
        </p>
      ) : (
        <p id={DIAGRAM_EDITOR_NOTE_ID} role="status" data-diagram-ok="" className="m-0 text-meta text-faint">
          Draws as you type.
        </p>
      )}
      {touch ? (
        <div className="flex justify-end gap-2">
          <Press size="touch" onClick={onCancel}>
            Cancel
          </Press>
          <Press kind="primary" size="touch" onClick={onCommit}>
            Apply
          </Press>
        </div>
      ) : null}
    </div>
  )
}
