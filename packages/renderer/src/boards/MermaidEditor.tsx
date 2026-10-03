
import type { KeyboardEvent } from "react"

import { Press } from "../../../kit/src/primitives"

export const DIAGRAM_EDITOR_LABEL = "Diagram source"
export const DIAGRAM_EMPTY_REFUSAL = "The source is empty; a diagram keeps at least one character. Type one, or press Esc to keep the diagram that stands."
const DIAGRAM_EDITOR_NOTE_ID = "tend-diagram-editor-note"
export const DIAGRAM_EDITOR_WIDTH = 360
export const DIAGRAM_EDITOR_HEIGHT = 320
export const DIAGRAM_SHEET_SHARE = 0.45

export type DiagramEditorPlace =
  | { readonly kind: "panel"; readonly left: number; readonly top: number; readonly width: number; readonly height: number }
  | { readonly kind: "sheet"; readonly height: number; readonly bottom: number }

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
  readonly touch?: boolean
  readonly error?: string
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
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-meta text-muted">Mermaid source</span>
        {touch ? null : <span className="text-meta text-faint">⌘↩ apply · esc cancel</span>}
      </div>
      {


}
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
