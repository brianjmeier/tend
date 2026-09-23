/**
 * The file editor (SS-04 foundation): one real TypeScript/TSX file in
 * CodeMirror, beside whatever the caller keeps visible (the board). It
 * reads and writes through an injected transport and keeps an unsaved
 * buffer in an injected store, so the pieces that cross a machine or a
 * reload are the caller's; the editor owns typing, highlighting, the
 * completion picker, the save word and the selection it shares. Droppable
 * source under the §9 deal: copy it, change the shape.
 *
 * Header: file · path · saved word · LSP word · Save · Discard/Reload.
 * Body: the editor, with the selection's bubble hanging at the lines it
 * names (DK-03 — the Share strip that stood under the code is gone); a
 * status line it is described by, carrying the caret's `Ln n, Col m`.
 * Companion: an optional region that stays beside the editor from 900px
 * of container width and under it below that — never a tab that hides one
 * behind the other.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { autocompletion, closeCompletion, completionKeymap, insertCompletionText, type Completion, type CompletionContext } from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { javascript } from "@codemirror/lang-javascript"
import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { Compartment, EditorSelection, EditorState, RangeSet, StateEffect, StateField, type Extension } from "@codemirror/state"
import { Decoration, drawSelection, EditorView, gutterLineClass, GutterMarker, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, WidgetType } from "@codemirror/view"
import { tags } from "@lezer/highlight"

import { cx } from "./cx"
import { useEditMenu, type EditMenuItem } from "./edit-menu"
import {
  createFileEditorController,
  describeState,
  draftKey,
  linesOf,
  sameResource,
  shareOf,
  type DraftStore,
  type FileEditorController,
  type FileEditorResource,
  type FileEditorShare,
  type FileEditorState,
  type FileEditorTransport,
  type FilePosition,
  type FileRange,
  type OpenOutcome,
} from "./file-editor-model"
import { Icon } from "./icons"
import { MarkdownPreview, isMarkdownPath } from "./markdown-preview"
import { Menu } from "./overlays"
import { Chip, IconButton, Press } from "./primitives"
import { useScreen } from "./screen"
import { useDismiss } from "./use-dismiss"

/* ————— the look: every colour a token, so dark is the same theme ————— */

const editorTheme = EditorView.theme({
  "&": { backgroundColor: "var(--color-surface)", color: "var(--color-ink)", height: "100%", fontFamily: "var(--font-mono)", fontSize: "var(--text-meta)" },
  "&.cm-focused": { outline: "2px solid var(--color-accent)", outlineOffset: "-2px" },
  ".cm-scroller": { lineHeight: "1.55", overflow: "auto", fontFamily: "inherit" },
  ".cm-content": { padding: "8px 0", caretColor: "var(--color-ink)" },
  ".cm-line": { padding: "0 12px 0 8px" },
  ".cm-gutters": { backgroundColor: "var(--color-paper)", color: "var(--color-faint)", borderRight: "1px solid var(--color-line)", fontSize: "var(--text-fact)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 12px", minWidth: "40px" },
  ".cm-activeLineGutter": { backgroundColor: "var(--color-hover)", color: "var(--color-muted)" },
  ".cm-activeLine": { backgroundColor: "var(--color-hover)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-ink)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--color-selection)" },
  ".cm-tooltip": { backgroundColor: "var(--color-surface)", border: "0", borderRadius: "var(--radius-menu)", boxShadow: "var(--shadow-pop)", color: "var(--color-ink)", fontFamily: "var(--font-sans)", fontSize: "var(--text-ui)" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", fontSize: "var(--text-meta)", maxHeight: "200px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "4px 10px", lineHeight: "1.5" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--color-selected)", color: "var(--color-ink)" },
  ".cm-completionIcon": { display: "none" },
  ".cm-completionDetail": { color: "var(--color-muted)", fontStyle: "normal", marginLeft: "8px" },
  ".cm-completionMatchedText": { textDecoration: "none", color: "var(--color-accent-text)" },
  /* The agent's cue is a MARK IN THE FILE, not chrome (DK-03): a wash over
     the lines it points at, and a lens line naming it. The wash is the
     accent's, the human's selection the selection token's — the two are
     different colours because they mean different things and must be able
     to stand at once. */
  ".cm-tend-cue": { backgroundColor: "var(--color-accent-wash)" },
  /* The lines wrap, so a block widget is as wide as the box the reader
     sees: the lens row wraps inside it and its verbs follow the words. */
  ".cm-tend-lens": { width: "fit-content", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", padding: "1px 12px", color: "var(--color-accent-text)", fontFamily: "var(--font-sans)", fontSize: "var(--text-meta)", backgroundColor: "var(--color-accent-wash)" },
  ".cm-tend-lens button": { border: "0", background: "transparent", color: "inherit", cursor: "pointer", font: "inherit", padding: "0 2px", whiteSpace: "nowrap" },
  ".cm-tend-lens button:first-of-type": { marginLeft: "6px" },
  /* Under a finger the row and every verb in it are 44px tall — the phone's
     rule and the iPad's alike (DK-06). The class is the host's, off the
     kit's one screen read. */
  "&.cm-tend-touch .cm-tend-lens": { minHeight: "44px", fontSize: "var(--text-ui)", padding: "2px 12px", gap: "10px" },
  "&.cm-tend-touch .cm-tend-lens button": { minHeight: "44px", minWidth: "44px", padding: "0 8px" },
  /* A line the buffer changed since it was read: the gutter says which,
     so an edit is visible without diffing by eye. */
  ".cm-tend-changed": { color: "var(--color-accent-text)" },
})

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword, tags.definitionKeyword, tags.operatorKeyword], color: "var(--color-accent-text)" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--color-green)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--color-amber)" },
  { tag: [tags.comment, tags.meta], color: "var(--color-muted)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--color-ink)", fontWeight: "500" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.definition(tags.variableName)], color: "var(--color-ink)" },
  { tag: [tags.operator, tags.punctuation, tags.separator, tags.bracket], color: "var(--color-muted)" },
  { tag: tags.invalid, color: "var(--color-red)" },
  /* Prose (Markdown): structure in weight, not colour — a heading is
     heavier, a link is the accent, code is what code is everywhere. */
  { tag: tags.heading, fontWeight: "600", color: "var(--color-ink)" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--color-accent-text)" },
  { tag: tags.monospace, color: "var(--color-ink)" },
  { tag: [tags.quote, tags.list, tags.processingInstruction, tags.labelName], color: "var(--color-muted)" },
  { tag: tags.contentSeparator, color: "var(--color-faint)" },
])

/** One compartment holds whichever grammar the file's name asks for, so a
 *  grammar that arrives late (loaded on demand) slots in without a new
 *  state — the buffer, the history and the cue stay. */
const grammar = new Compartment()

/** The grammar for a path: TypeScript, JavaScript and Markdown are here
 *  already — the first two because completion is theirs, the last because
 *  the preview needs its parser anyway — and everything else CodeMirror
 *  knows (JSON, CSS, YAML, Python, Rust, shell…) is fetched the first time
 *  a file of that kind opens, by its name. Unknown names get no grammar:
 *  plain text is honest, TypeScript's keywords over prose are not. */
const grammarFor = (path: string): { readonly now: Extension; readonly later?: Promise<Extension> } => {
  if (/\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i.test(path)) return { now: javascript({ typescript: /\.(ts|tsx|mts|cts)$/i.test(path), jsx: /\.(tsx|jsx)$/i.test(path) }) }
  if (isMarkdownPath(path)) return { now: markdown({ base: markdownLanguage, codeLanguages: languages }) }
  const described = LanguageDescription.matchFilename(languages, baseName(path))
  return described === null ? { now: [] } : { now: [], later: described.load() }
}

/** CodeMirror joins lines with `\n` unless told the file's own separator;
 *  a CRLF file keeps its endings so a save writes what was read. */
const lineSeparatorOf = (text: string): string => (text.includes("\r\n") ? "\r\n" : "\n")

/** The buffer as the file has it: CodeMirror's `Text.toString` always joins
 *  with `\n`; only `sliceDoc` honours the line separator, so every text that
 *  crosses to the transport, the store or a comparison goes through it. */
const textOf = (state: EditorState): string => state.sliceDoc()

/** A doc position as the transport counts it. A line break is one doc
 *  offset whatever its length, so positions — never serialized offsets —
 *  are the coordinates the two sides share. */
const positionAt = (state: EditorState, offset: number): FilePosition => {
  const line = state.doc.lineAt(offset)
  return { line: line.number, column: offset - line.from }
}

/** The doc offset of a transport position, or null when the doc has no
 *  such place. */
const offsetAt = (state: EditorState, position: FilePosition): number | null => {
  if (!Number.isSafeInteger(position.line) || position.line < 1 || position.line > state.doc.lines) return null
  const line = state.doc.line(position.line)
  if (!Number.isSafeInteger(position.column) || position.column < 0 || position.column > line.length) return null
  return line.from + position.column
}

const rangeOf = (state: EditorState): FileRange => {
  const { from, to } = state.selection.main
  return { start: positionAt(state, from), end: positionAt(state, to) }
}

const isEmptyRange = (range: FileRange): boolean => range.start.line === range.end.line && range.start.column === range.end.column

/** The words a span of lines is printed as, everywhere one is: the lens
 *  line says it of doc line numbers, the bubble and the readout of a
 *  `FileRange`, and they must not drift apart. */
const lineWords = (first: number, last: number): string => (first === last ? `line ${first}` : `lines ${first}–${last}`)

const rangeWords = (range: FileRange): string => lineWords(range.start.line, range.end.line)

/** The editor's quiet position readout: where the caret is, and what a
 *  selection covers. Lines count from 1 and columns from 0 on the wire, so
 *  the column is printed one higher — the number an editor shows. */
const positionWords = (range: FileRange): string => {
  const caret = `Ln ${range.end.line}, Col ${range.end.column + 1}`
  return isEmptyRange(range) ? caret : `${caret} · ${rangeWords(range)} selected`
}

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/** A request the caller makes once: the human's explicit Reveal of a range
 *  (an agent's cue pressed, never the cue itself) in the file it names. A
 *  new `nonce` is a new request; the same nonce is never applied twice, and
 *  a request for another file is never applied to this one. */
export type FileEditorReveal = {
  readonly resource: FileEditorResource
  readonly range: FileRange
  /** The range names whole LINES: take each one entire, whatever the
   *  columns say. A caller that knows only line numbers — a board card, an
   *  agent pointing at lines — has no honest column to give, and asking for
   *  column 0 of the last line would leave that line out of the selection
   *  and turn a one-line request into a caret (DK-04). */
  readonly whole?: boolean
  readonly nonce: number
}

/** Find in the buffer: the next single-line, ASCII-case-insensitive match
 *  after the caret, wrapping. Applied once per `nonce`. */
export type FileEditorFind = { readonly query: string; readonly nonce: number }

/** What a host that draws the file's header needs (`chrome="host"`). */
export type FileEditorStatus = {
  readonly resource: FileEditorResource
  readonly saved: { readonly word: string; readonly tone: "neutral" | "amber" | "red" }
  readonly completion: { readonly word: string; readonly tone: "neutral" | "amber"; readonly title?: string }
  readonly dirty: boolean
  readonly conflict: boolean
  readonly saving: boolean
  readonly ready: boolean
  /** Save · ⌘S — the same verb the kit's header presses. */
  readonly save: () => void
  /** Drop the draft: under a conflict it takes the saved copy. */
  readonly discard: () => void
}

/** Length-preserving fold, so a match's width is the query's. */
const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

/** Every single-line match of `query` in the doc, in doc offsets. */
const matchesOf = (state: EditorState, query: string): Array<{ readonly from: number; readonly to: number }> => {
  const needle = fold(query)
  if (needle.length === 0) return []
  const found: Array<{ from: number; to: number }> = []
  for (let number = 1; number <= state.doc.lines; number++) {
    const line = state.doc.line(number)
    const text = fold(line.text)
    let at = text.indexOf(needle)
    while (at >= 0) {
      found.push({ from: line.from + at, to: line.from + at + needle.length })
      at = text.indexOf(needle, at + needle.length)
    }
  }
  return found
}

/** The share for the current selection — none while the range is empty or
 *  belongs to a buffer the view has since replaced. */
const safeShare = (state: FileEditorState, range: FileRange | null): FileEditorShare | null => {
  if (range === null || isEmptyRange(range)) return null
  try {
    return shareOf(state, range)
  } catch {
    return null
  }
}

/* ————— the agent's cue, as marks in the file ————— */

/** What the host points the file at: the lines, the agent's own words for
 *  them, and whose hand it is. One at a time — a cue is *standing*, replaced
 *  by the next one and gone when it is dismissed — where the human's
 *  selection is transient. */
export type FileEditorCue = {
  readonly range: FileRange
  readonly note?: string
  readonly by: "agent" | "context"
  /** A new value is a new cue; the same one is never re-applied. Whatever
   *  the host already uses to tell one cue from the next — the moment it
   *  was set, an id — serves, so nothing has to mint a number for this. */
  readonly nonce: string
}

type CueMarks = { readonly from: number; readonly to: number; readonly note?: string; readonly by: "agent" | "context" } | null

const setCue = StateEffect.define<CueMarks>()

/** The lens line: a row inside the code, above the cued lines, saying what
 *  the cue is and carrying the ONE place that dismisses it. Pressing it
 *  selects the cued range, so the same bubble serves the cue and the hand.
 *
 *  It is built per view (`cueExtensions`) so it can reach the host the way
 *  every other extension here does — through the `latest` ref — rather than
 *  carrying a callback inside editor state. */
class LensWidget extends WidgetType {
  constructor(
    private readonly note: string | undefined,
    private readonly by: "agent" | "context",
    private readonly lines: string,
    private readonly field: StateField<CueMarks>,
    private readonly dismissed: () => void,
  ) {
    super()
  }
  /* The field and the callback are the same for every widget this view
     makes, so the words alone decide whether one can stand for another. */
  eq(other: LensWidget) {
    return other.note === this.note && other.by === this.by && other.lines === this.lines
  }
  toDOM(view: EditorView) {
    const row = document.createElement("div")
    row.className = "cm-tend-lens"
    row.setAttribute("data-file-editor-lens", "")
    const who = document.createElement("span")
    who.textContent = `${this.by === "agent" ? "The agent" : "The context"} points at ${this.lines}`
    row.append(who)
    if (this.note !== undefined) {
      const note = document.createElement("span")
      note.className = "cm-tend-note"
      note.textContent = `— ${this.note}`
      row.append(note)
    }
    const select = document.createElement("button")
    select.type = "button"
    select.textContent = "Select these lines"
    select.setAttribute("data-file-editor-lens-select", "")
    /* The action is on `click`, so Enter, Space and an assistive-technology
       press — none of which send a mousedown — all work. `mousedown` only
       keeps the pointer from taking the caret out of the code. */
    select.addEventListener("mousedown", (event) => event.preventDefault())
    select.addEventListener("click", (event) => {
      event.preventDefault()
      const cue = view.state.field(this.field, false)
      if (cue === null || cue === undefined) return
      view.dispatch({ selection: EditorSelection.single(cue.from, cue.to), scrollIntoView: true })
      view.focus()
    })
    row.append(select)
    const dismiss = document.createElement("button")
    dismiss.type = "button"
    dismiss.textContent = "×"
    dismiss.setAttribute("aria-label", "Dismiss the cue")
    dismiss.setAttribute("data-file-editor-lens-dismiss", "")
    dismiss.addEventListener("mousedown", (event) => event.preventDefault())
    dismiss.addEventListener("click", (event) => {
      event.preventDefault()
      this.dismissed()
    })
    row.append(dismiss)
    return row
  }
  ignoreEvent() {
    return false
  }
}

/** The cue's field and its decorations, made for one view: a wash on the
 *  cued lines and the lens line above them. `dismissed` is the host's, run
 *  when the lens line's `×` is pressed — the widget lives outside React's
 *  tree, so a DOM event would have to bubble out of a row that dropping the
 *  cue has already removed. */
const cueExtensions = (dismissed: () => void): { readonly field: StateField<CueMarks>; readonly extensions: readonly Extension[] } => {
  const field = StateField.define<CueMarks>({
    create: () => null,
    update(cue, transaction) {
      for (const effect of transaction.effects) if (effect.is(setCue)) return effect.value
      if (cue === null || !transaction.docChanged) return cue
      /* The cue follows its own text as the file is edited; a change that
         swallows it whole takes it with it. */
      const from = transaction.changes.mapPos(cue.from, 1)
      const to = transaction.changes.mapPos(cue.to, -1)
      if (to <= from) return null
      /* An edit elsewhere in the file leaves the cue where it was: keeping
         the same value keeps the decorations too, rather than rebuilding a
         widget and a mark per cued line on every keystroke. */
      return from === cue.from && to === cue.to ? cue : { ...cue, from, to }
    },
  })
  const decorations = EditorView.decorations.compute([field], (state) => {
    const cue = state.field(field)
    if (cue === null) return Decoration.none
    const first = state.doc.lineAt(cue.from)
    const last = state.doc.lineAt(Math.max(cue.from, cue.to - 1))
    const marks = [
      Decoration.widget({
        widget: new LensWidget(cue.note, cue.by, lineWords(first.number, last.number), field, dismissed),
        side: -1,
        block: true,
      }).range(first.from),
    ]
    for (let at = first.number; at <= last.number; at += 1) {
      marks.push(Decoration.line({ class: "cm-tend-cue" }).range(state.doc.line(at).from))
    }
    return Decoration.set(marks, true)
  })
  return { field, extensions: [field, decorations] }
}

/** The text the file was read (or last saved) as, split into lines and held
 *  in editor state — so a save, which changes the baseline without touching
 *  the document, recomputes the gutter. Held as state rather than read
 *  through a ref because a computed facet is invalidated by editor state
 *  and nothing else. */
const setSaved = StateEffect.define<readonly string[]>()

const savedField = StateField.define<readonly string[]>({
  create: () => [],
  update(lines, transaction) {
    for (const effect of transaction.effects) if (effect.is(setSaved)) return effect.value
    return lines
  },
})

/** The gutter says which lines this buffer changed since it was read. */
const changedMarker = new (class extends GutterMarker {
  elementClass = "cm-tend-changed"
})()

/** Which line numbers differ from the text the file was opened with. A
 *  line-for-line compare, which is what a gutter mark can honestly say:
 *  it names the lines that are not what was read, not a diff.
 *
 *  It runs on every doc change, so it walks the document once in order
 *  (`iterLines`, not a tree descent per line) and is handed the saved copy
 *  already split — that split only moves on a save. */
const changedLines = (doc: EditorState, was: readonly string[]): readonly number[] => {
  const lines: number[] = []
  let at = 1
  for (const text of doc.doc.iterLines()) {
    if (text !== was[at - 1]) lines.push(at)
    at += 1
  }
  return lines
}

type BubbleAnchor = { readonly x: number; readonly y: number; readonly above: boolean }

/** A painted line's vertical extent, in viewport coordinates. */
type LineEdges = { readonly top: number; readonly bottom: number }

/** What the bubble's place is decided from — the box, and three lines of
 *  the selection as CodeMirror painted them: its first, its last, and the
 *  head, which is the end the pointer let go at. A line that is not
 *  painted (scrolled out of the viewport) is `null`. */
export type BubbleGeometry = {
  readonly box: { readonly top: number; readonly bottom: number; readonly left: number; readonly height: number }
  readonly head: (LineEdges & { readonly left: number }) | null
  readonly first: LineEdges | null
  readonly last: LineEdges | null
  readonly pointerY?: number | undefined
}

/** The room a bubble needs on one side of the selection: its own height
 *  plus the gap it hangs at. A side with less than this is not a place —
 *  the bubble would be clipped by the box, or sit on the lines. */
const BUBBLE_ROOM_PX = 48
/** How far from the selection's line the bubble hangs. */
const BUBBLE_GAP_PX = 6

/** Where the bubble hangs, in the editor box's own coordinates. It covers
 *  none of the selected text (DK-03), so it clears the selection's WHOLE
 *  height: over its first line or under its last, never at the head — for
 *  a selection of many lines the head is inside it, and a bubble hung
 *  there sat on the lines it named.
 *
 *  Which side is the pointer's: a selection that ended low in the box gets
 *  the bubble over it, one that ended high gets it under. A side without
 *  room — the first line at the box's top edge, the last one scrolled
 *  off, a line not painted at all — gives way to the other. When neither
 *  has room the selection fills the box, every place covers something,
 *  and the bubble sits at the box's edge on the pointer's side.
 *
 *  `null` is "no place known": the head is off the box — scrolled away, or
 *  a reveal measured before its own scroll has landed — or nothing is
 *  painted. The caller hangs the bubble at the box's corner then, and the
 *  next scroll measures again. */
export const bubblePlace = ({ box, head, first, last, pointerY }: BubbleGeometry): BubbleAnchor | null => {
  if (head === null || box.height === 0) return null
  if (head.bottom < box.top || head.top > box.bottom) return null
  const endedAt = pointerY ?? head.bottom
  const low = endedAt - box.top > box.height / 2
  const x = Math.round(head.left - box.left)
  const roomOver = first === null ? 0 : first.top - box.top
  const roomUnder = last === null ? 0 : box.bottom - last.bottom
  const over = first === null ? null : { x, y: Math.round(box.bottom - first.top + BUBBLE_GAP_PX), above: true }
  const under = last === null ? null : { x, y: Math.round(last.bottom - box.top + BUBBLE_GAP_PX), above: false }
  const overFits = roomOver >= BUBBLE_ROOM_PX ? over : null
  const underFits = roomUnder >= BUBBLE_ROOM_PX ? under : null
  return (low ? (overFits ?? underFits) : (underFits ?? overFits)) ?? { x, y: BUBBLE_GAP_PX, above: low }
}

/** The slice of an `EditorView` the bubble's place is read from — named so
 *  the reading can be proved on a painted geometry, which the test DOM
 *  never has (`coordsAtPos` is null there). */
export type MeasuredView = {
  readonly state: { readonly selection: { readonly main: { readonly empty: boolean; readonly from: number; readonly to: number; readonly head: number } } }
  readonly dom: { getBoundingClientRect(): BubbleGeometry["box"] }
  /** Where the document's top is in the viewport: line blocks are measured
   *  from it, not from the box. */
  readonly documentTop: number
  lineBlockAt(pos: number): { readonly top: number; readonly height: number }
  coordsAtPos(pos: number): (LineEdges & { readonly left: number }) | null
}

/** `bubblePlace`, read off a painted view: the head is where the selection
 *  ended (or its end, for a selection made without a head in view), and
 *  the first and last lines are the selection's two ends as whole line
 *  BLOCKS — a line and the widgets that ride with it, so a bubble clearing
 *  the first cued line clears the lens line standing over it too. A
 *  selection is a fact; where it is on screen is a measurement, and the
 *  bubble is never withheld for want of one. */
export const anchorFor = (view: MeasuredView, pointerY?: number): BubbleAnchor | null => {
  const selection = view.state.selection.main
  if (selection.empty) return null
  const block = (pos: number): LineEdges => {
    const line = view.lineBlockAt(pos)
    const top = view.documentTop + line.top
    return { top, bottom: top + line.height }
  }
  return bubblePlace({
    box: view.dom.getBoundingClientRect(),
    head: view.coordsAtPos(selection.head) ?? view.coordsAtPos(selection.to),
    first: block(selection.from),
    last: block(selection.to),
    pointerY,
  })
}

/* ————— the component ————— */

export function FileEditor({
  owner,
  resource,
  transport,
  store,
  onShare,
  carry,
  onOpened,
  retry,
  refresh,
  view: viewAs = "source",
  reveal,
  onRevealed,
  cue,
  onCueDismissed,
  onCueMarked,
  find,
  onFound,
  companion,
  companionLabel = "Board",
  chrome = "own",
  onStatus,
  className,
}: {
  /** Who holds the buffer — the session or context id the draft is kept under. */
  readonly owner: string
  readonly resource: FileEditorResource
  readonly transport: FileEditorTransport
  readonly store: DraftStore
  /** The selection, shared: exact text and range with saved/unsaved
   *  provenance. Exposing it is not delivery — the caller carries it. */
  readonly onShare?: (share: FileEditorShare) => void
  /** Each open's outcome for the resource it was asked for, so a caller
   *  that names the open file elsewhere (a tree, an attachment) can follow
   *  the truth: a refused switch leaves the previous file open. */
  readonly onOpened?: (report: { readonly resource: FileEditorResource; readonly outcome: OpenOutcome }) => void
  /** Ask for `resource` again after a read that failed: a new number opens
   *  it again (the file may be readable now) and reports the outcome. It
   *  asks nothing of a file that is open or opening — a buffer, clean or
   *  dirty, is never reloaded by it. */
  readonly retry?: number
  /** A new refresh number reads the open file again: the saved copy is
   *  compared with the one on disk, a clean buffer takes what changed, a
   *  dirty one is shown the conflict — the model's own `refresh`. A host
   *  that has noticed the tree move (a checkout, a commit, an edit in a
   *  terminal) asks this way; the editor watches nothing itself. */
  readonly refresh?: number | string
  /** How a Markdown file is shown: its source in the editor, or read as
   *  prose (`preview`, the buffer as it stands, unsaved typing included).
   *  The editor stays mounted under a preview — the buffer, its history
   *  and its draft are untouched — and a file that is not Markdown is
   *  always its source. */
  readonly view?: "source" | "preview"
  /** Select a range and scroll it into view, once per nonce, without taking
   *  focus. `onRevealed` says whether the file as it stands still has it. */
  readonly reveal?: FileEditorReveal
  readonly onRevealed?: (outcome: { readonly nonce: number; readonly applied: boolean }) => void
  /** The agent's cue, drawn as marks in the file: a wash on its lines, a
   *  lens line naming it, a tick in the overview ruler. Standing — one at a
   *  time, replaced by the next, gone when dismissed. */
  readonly cue?: FileEditorCue
  /** Picking the selection UP (DK-04). Absent, the bubble is not draggable
   *  and carries no such verb — a selection can only be carried somewhere
   *  that has somewhere to put it, and the editor does not know where that
   *  is. `onDrag` writes the drag; `pick` is the same act for a hand that
   *  cannot drag across a rail, and rides in the bubble's `⋯`. */
  readonly carry?: {
    readonly label: string
    readonly onDrag: (share: FileEditorShare, transfer: DataTransfer) => void
    readonly pick: (share: FileEditorShare) => void
  }
  /** The lens line's `×` — the ONE place a cue is dismissed. */
  readonly onCueDismissed?: () => void
  /** Whether the cue could be marked at all, once per nonce, for the file
   *  it names: `false` says the lines are gone, so nothing was washed and
   *  nothing was guessed. A host decides what that means for the cue. */
  readonly onCueMarked?: (outcome: { readonly nonce: string; readonly applied: boolean }) => void
  /** Select the next match, once per nonce; `onFound` reports 'index of
   *  matches' (index 0 when there is none). */
  readonly find?: FileEditorFind
  readonly onFound?: (outcome: { readonly nonce: number; readonly matches: number; readonly index: number }) => void
  /** What stays visible beside the editor (the board). */
  readonly companion?: ReactNode
  readonly companionLabel?: string
  /** Who draws the file's header. `own` (the default) prints the kit's
   *  header — name · machine/root · saved word · LSP word · Discard · Save.
   *  `host` prints none: the host already has a bar for the file (a desk's
   *  path bar) and draws these truths there from `onStatus`, so the file
   *  never wears two headers. */
  readonly chrome?: "own" | "host"
  /** The header's truths, reported whenever they change: the words, the
   *  buffer's dirty/conflict/saving facts and the two verbs. A host that
   *  draws the header itself reads them here; the words are exactly the
   *  ones the kit's own header prints. */
  readonly onStatus?: (status: FileEditorStatus) => void
  readonly className?: string
}) {
  /* The controller's life is an effect's: React may run an effect, clean it
     up and run it again (StrictMode, a Fast Refresh), and a closed controller
     answers nothing, so each run owns a fresh one and closes exactly that
     one. The first render's controller only seeds the store hook, and is
     closed at birth so the open effect cannot start a load nobody owns.
     The owner and the store are the controller's identity — another owner
     is another draft key, another store another keeper. The transport is
     not: a caller that hands a new one (a language service gone or back)
     keeps the same controller and buffer, told to speak to it — never a
     fresh one that would drop a buffer the store refused. */
  const latestTransport = useRef(transport)
  latestTransport.current = transport
  const [controller, setController] = useState(() => {
    const seed = createFileEditorController({ owner, transport, store })
    seed.close()
    return seed
  })
  useEffect(() => {
    const own = createFileEditorController({ owner, transport: latestTransport.current, store })
    setController(own)
    return () => own.close()
  }, [owner, store])
  useEffect(() => {
    controller.setTransport(transport)
  }, [controller, transport])
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)
  const [refusal, setRefusal] = useState<string | null>(null)
  const onOpenedRef = useRef(onOpened)
  onOpenedRef.current = onOpened
  /* Each open is numbered so its outcome lands only while it is the newest
     ask: another resource or controller, and unmount, supersede it. */
  const asked = useRef(0)
  const ask = (own: FileEditorController, which: FileEditorResource) => {
    const mine = ++asked.current
    void own.open(which).then((outcome) => {
      if (asked.current !== mine) return
      setRefusal(outcome.kind === "refused" ? outcome.reason : null)
      /* The closed seed controller answers without opening anything and
         leaves the phase empty; that is no outcome for the caller. */
      if (own.getState().phase !== "empty") onOpenedRef.current?.({ resource: which, outcome })
    })
  }
  useEffect(() => {
    ask(controller, resource)
    return () => {
      asked.current++
    }
    // `ask` reads only refs and state setters; the controller and the resource are what change here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, resource.machine, resource.root, resource.path])
  /* A new retry number asks for the same file again only after a read that
     failed. A file that is open, or still opening, is left as it is: the
     retry in flight keeps its number and reports when it lands. */
  useEffect(() => {
    if (retry === undefined) return
    const held = controller.getState()
    if (held.phase !== "failed" || held.resource === null || !sameResource(held.resource, resource)) return
    ask(controller, resource)
    // The controller and the resource are the open effect's; only the retry number asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retry])
  /* A new refresh number re-reads a file that is open; one still opening or
     failed has nothing to compare, and the open effect (or a retry) is what
     asks for it. */
  useEffect(() => {
    if (refresh === undefined) return
    const held = controller.getState()
    if (held.phase !== "ready" || held.resource === null || !sameResource(held.resource, resource)) return
    void controller.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh])
  /* A refused switch's reason — a dirty buffer the store refused — stands
     only while it is true. Once the store holds the draft (Retry) or the
     buffer is clean again (a save, a discard), the line returns to the
     buffer's own word: a stored draft, a conflict, nothing. A write still
     in flight decides nothing yet, so the refusal stays through it. */
  const unstored = state.dirty && (state.draft.kind === "failed" || state.draft.kind === "writing")
  useEffect(() => {
    if (refusal !== null && !unstored) setRefusal(null)
  }, [refusal, unstored])

  const words = describeState(state)
  /* A finger, not a phone: the iPad presses the same 44px boxes (DK-06). */
  const touch = useScreen().touch
  const pressSize = touch ? "touch" : "sm"
  /* On iPad the selection's verbs are items in the SYSTEM edit menu, which
     the shell installs a host for (edit-menu.ts). Where one stands the
     bubble is not drawn at all: two menus over one selection is the whole
     failure the decision avoids. */
  const editMenu = useEditMenu()
  const shown = state.resource ?? resource
  const name = baseName(shown.path)
  const statusId = useId()
  const [range, setRange] = useState<FileRange | null>(null)
  const share = safeShare(state, range)
  /* Where the selection ended, in the editor's own box, and whether a drag
     is still under way — the bubble hangs from the first and hides during
     the second (DK-03). */
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null)
  const [dragging, setDragging] = useState(false)
  /* Whether the editor holds the caret. CodeMirror keeps its range after
     focus goes elsewhere — which is right for the bubble, whose anchor is
     the lines it hangs at, and wrong for the SYSTEM menu, which is one menu
     shared by every editable on the page (review, #119). */
  const [owns, setOwns] = useState(false)
  const [overflow, setOverflow] = useState(false)
  /* The bubble's `⋯` closes on a press outside it and on Esc, like every
     other menu in the kit; a press inside the menu is the menu's own. */
  const insideOverflow = useCallback((target: EventTarget | null) => target instanceof Element && target.closest("[data-file-editor-bubble-more]") !== null, [])
  const closeOverflow = useCallback(() => setOverflow(false), [])
  useDismiss(overflow, insideOverflow, closeOverflow)

  /* What the system edit menu carries while this selection stands: the same
     verbs the bubble draws, in the same words, with the same one deferred —
     only the container differs (DK-06). The share, the carry and the host's
     callbacks are read through a ref, because each is rebuilt on every draw
     and offering the identical items again would cross the bridge for
     nothing; what the menu is offered FOR is the identity below. */
  const menuFacts = useRef({ share, carry, onShare })
  menuFacts.current = { share, carry, onShare }
  /* What the menu is offered FOR — not what it will do. A verb reads the ref
     when it is pressed, so it can never act on a stale selection; only the
     menu's presence and its wording live in this key, and they are all that
     has to make it re-offer. */
  const offering = share === null || onShare === undefined || dragging || !owns ? null : (carry?.label ?? "")
  useEffect(() => {
    if (editMenu === null || offering === null) return
    const put = () => {
      const { share: held, onShare: send } = menuFacts.current
      if (held !== null && send !== undefined) send(held)
    }
    const carried = () => {
      const { share: held, carry: pick } = menuFacts.current
      if (held !== null && pick !== undefined) pick.pick(held)
    }
    editMenu.offer([
      { id: "share", title: "Put these lines in the conversation", run: put },
      ...(offering === "" ? [] : [{ id: "carry", title: offering, run: carried }]),
      /* Present and refused, exactly as the bubble has it: there is no link
         scheme to copy yet, and a verb that has been thought about and
         deferred reads better than one that is simply missing. */
      { id: "link", title: "Copy link", disabled: true, run: () => {} },
    ] satisfies readonly EditMenuItem[])
    /* Only what stands is taken away: a drag that crosses a dozen lines
       must not post a dozen withdrawals across the bridge. */
    return () => editMenu.withdraw()
  }, [editMenu, offering])
  /* The requests applied so far, kept here rather than in the host: the
     host remounts per file, and a request must not replay on the next one. */
  const applied = useRef<{ reveal: number; find: number; cue: string | null }>({ reveal: -1, find: -1, cue: null })
  /* The header's truths, told to a host that draws them (chrome="host").
     Read through a ref so a host handing a fresh function each render
     never re-fires the report; the facts themselves are what changes. */
  const status = useRef(onStatus)
  status.current = onStatus
  const saving = state.save.kind === "saving"
  const conflicted = state.conflict !== null
  const ready = state.phase === "ready"
  useEffect(() => {
    status.current?.({
      resource: shown,
      saved: words.saved,
      completion: words.completion,
      dirty: state.dirty,
      conflict: conflicted,
      saving,
      ready,
      save: () => void controller.save(),
      discard: () => void controller.discardDraft(),
    })
    // The words are derived from the same state facts listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.machine, shown.root, shown.path, words.saved.word, words.saved.tone, words.completion.word, words.completion.tone, words.completion.title, state.dirty, conflicted, saving, ready, controller])

  return (
    <div data-file-editor="" className={cx("@container flex min-h-0 min-w-0 flex-1 flex-col bg-surface text-ink", className)}>
      <div className="flex min-h-0 flex-1 flex-col @min-[900px]:flex-row">
        <section aria-label={`Editor · ${shown.path}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {chrome === "host" ? null : (
          <header className="flex h-10 flex-none items-center gap-2 border-b border-line bg-paper px-3" data-file-editor-header="">
            <span className="text-muted"><Icon name="file" size={14} /></span>
            <span className="max-w-[45%] flex-none truncate text-ui font-medium text-ink" title={shown.path}>{name}</span>
            <span className="hidden min-w-0 flex-1 truncate font-mono text-fact text-faint @min-[520px]:inline" title={`${shown.machine} · ${shown.root}`}>
              {shown.machine} · {shown.root}/{shown.path}
            </span>
            <span className="flex-1" />
            <Chip tone={words.saved.tone} mono={false} className="flex-none" title={words.saved.word}>{words.saved.word}</Chip>
            <Chip tone={words.completion.tone} mono={false} className="hidden flex-none @min-[420px]:inline-flex" title={words.completion.title}>{words.completion.word}</Chip>
            {/* One explicit way to drop the draft: under a conflict it takes
                the newer copy and wears the danger kind; otherwise it is
                a quiet Discard. Never implicit. */}
            {state.conflict === null && !state.dirty ? null : (
              <Press
                size={pressSize}
                kind={state.conflict === null ? "ghost" : "danger"}
                disabled={state.save.kind === "saving"}
                title={state.save.kind === "saving" ? "Wait for the save to finish" : "Drop this draft and take the saved copy"}
                onClick={() => void controller.discardDraft()}
              >
                {state.conflict === null ? "Discard" : "Reload saved"}
              </Press>
            )}
            <Press
              size={pressSize}
              kind={state.dirty && state.conflict === null ? "primary" : "quiet"}
              busy={state.save.kind === "saving"}
              disabled={!state.dirty || state.conflict !== null || state.save.kind === "saving" || state.phase !== "ready"}
              title={state.conflict !== null ? "The saved file changed: reload it or keep the draft" : "Save · ⌘S"}
              onClick={() => void controller.save()}
            >
              Save
            </Press>
          </header>
          )}
          {/* The bubble's containing block is the editor's own box — the
              one `anchorFor` measures — so its place is the selection's,
              whatever stands beside the editor (a tree, in the desk) or
              under it (the status row). */}
          <div className="relative flex min-h-0 flex-1 flex-col" data-file-editor-stage="">
          <CodeMirrorHost
            key={draftKey(owner, shown)}
            controller={controller}
            state={state}
            label={shown.path}
            describedBy={statusId}
            onRange={setRange}
            reveal={reveal}
            onRevealed={onRevealed}
            cue={cue}
            onCueDismissed={onCueDismissed}
            onCueMarked={onCueMarked}
            onAnchor={setAnchor}
            onDragging={setDragging}
            onOwns={setOwns}
            find={find}
            onFound={onFound}
            touch={touch}
            applied={applied}
            previewing={viewAs === "preview"}
          />
          {share === null || dragging || onShare === undefined || editMenu !== null ? null : (
            /* The bubble hangs from where the pointer let go and covers none
               of the selected text: above the selection when it ended low in
               the box, below it when it ended high. One verb — the range
               goes to the conversation — and `⋯` for what is deferred. */
            <div
              data-file-editor-bubble=""
              /* The bubble IS the handle: what it names is what is carried,
                 so the lines are picked up from the same place their one
                 verb stands. A press that does not travel is still a
                 press. */
              draggable={carry !== undefined}
              onDragStart={(event) => {
                if (carry === undefined) return
                carry.onDrag(share, event.dataTransfer)
                event.dataTransfer.effectAllowed = "copy"
              }}
              className={cx(
                "absolute z-[3] flex items-center gap-1 rounded-card border border-line bg-surface px-1 py-1 shadow-pop",
                carry === undefined ? "" : "cursor-grab active:cursor-grabbing",
              )}
              /* The selection is what raises the bubble; the anchor is only
                 where to put it. A host with no geometry — or a render that
                 landed before the next measurement — still gets a bubble,
                 at the box's corner, rather than losing the verb. */
              style={{
                left: Math.max(4, (anchor?.x ?? 8) - 60),
                ...(anchor?.above === true ? { bottom: anchor.y } : { top: anchor?.y ?? 8 }),
              }}
            >
              <Press
                size={pressSize}
                kind="accent"
                icon="arrow_ur"
                title="Put these lines in the conversation"
                /* The selection stays after sharing, so the bubble does too —
                   at the lines it acted on. Dropping the anchor here would
                   teleport it to the box's corner. */
                onClick={() => onShare(share)}
              >
                {rangeWords(share.range)}
              </Press>
              <span className="relative" data-menu-trigger={overflow ? "" : undefined}>
                <IconButton name="dots" label="More for this selection" size={13} box={touch ? 44 : 24} active={overflow} onClick={() => setOverflow((held) => !held)} />
                {overflow ? (
                  <span className="absolute right-0 top-8 z-[4]" data-file-editor-bubble-more="">
                    <Menu
                      label="More for this selection"
                      items={[
                        /* The drag's equivalent, for a hand that cannot
                           cross a rail with one (DK-04). */
                        ...(carry === undefined
                          ? []
                          : [{ label: carry.label, onSelect: () => { carry.pick(share); setOverflow(false) } }]),
                        { label: "Copy link", disabled: true, title: "Deferred: there is no link scheme to copy yet." },
                      ]}
                    />
                  </span>
                ) : null}
              </span>
            </div>
          )}
          </div>
          <div id={statusId} role="status" aria-live="polite" className={cx("flex min-h-6 flex-none items-center gap-2 border-t border-line px-3 py-1 text-meta", refusal !== null || words.line?.tone === "red" ? "text-red" : "text-muted")} data-file-editor-status="">
            <span className="min-w-0 flex-1 truncate">{refusal ?? words.line?.text}</span>
            {/* Where the caret stands, as an editor says it. The Share strip
                that used to carry the range is gone (DK-03), so this is what
                tells a reader which line they are on. */}
            {range === null || !ready ? null : (
              <span data-file-editor-position="" className="hidden flex-none tabular-nums @min-[420px]:inline">{positionWords(range)}</span>
            )}
            {state.draft.kind === "failed" ? (
              <Press size="sm" kind="ghost" onClick={() => void controller.retryStore()}>Retry</Press>
            ) : null}
          </div>
          {/* The Share strip that stood here is deleted (DK-03): a bar under
              the code, stranded from the lines it acted on. Its job is the
              bubble above — which hangs at the selection itself. */}
        </section>
        {companion === undefined ? null : (
          <section
            aria-label={companionLabel}
            data-file-editor-companion=""
            className="flex h-[40%] min-h-[160px] flex-none flex-col border-t border-line @min-[900px]:h-auto @min-[900px]:w-[38%] @min-[900px]:border-l @min-[900px]:border-t-0"
          >
            {companion}
          </section>
        )}
      </div>
    </div>
  )
}

/* ————— the editor host: one EditorView per resource ————— */

function CodeMirrorHost({
  controller,
  state,
  label,
  describedBy,
  onRange,
  reveal,
  onRevealed,
  cue,
  onCueDismissed,
  onCueMarked,
  onAnchor,
  onDragging,
  onOwns,
  find,
  onFound,
  touch,
  applied: requests,
  previewing,
}: {
  readonly controller: FileEditorController
  readonly state: FileEditorState
  readonly label: string
  readonly describedBy: string
  readonly onRange: (range: FileRange) => void
  readonly reveal: FileEditorReveal | undefined
  readonly onRevealed: ((outcome: { readonly nonce: number; readonly applied: boolean }) => void) | undefined
  readonly cue: FileEditorCue | undefined
  readonly onCueDismissed: (() => void) | undefined
  readonly onCueMarked: ((outcome: { readonly nonce: string; readonly applied: boolean }) => void) | undefined
  /** Where a finished selection ended, in the editor box's own coordinates. */
  readonly onAnchor: (anchor: BubbleAnchor | null) => void
  readonly onDragging: (dragging: boolean) => void
  /** Whether the caret is in THIS editor — what says a selection is ours to
   *  put verbs on the system's one edit menu for (DK-06). */
  readonly onOwns: (owns: boolean) => void
  readonly find: FileEditorFind | undefined
  readonly onFound: ((outcome: { readonly nonce: number; readonly matches: number; readonly index: number }) => void) | undefined
  /** A finger reads this editor: the lens line and its verbs are 44px
   *  (DK-06). A class rather than a prop through the theme, because the
   *  theme is one module-level object shared by every editor. */
  readonly touch: boolean
  readonly applied: { current: { reveal: number; find: number; cue: string | null } }
  /** The host asked for prose: honoured for a Markdown file that is open. */
  readonly previewing: boolean
}) {
  const host = useRef<HTMLDivElement | null>(null)
  /** The path whose grammar the state was made for: a grammar fetched on
   *  demand lands only while that is still the file. */
  const grammarPath = useRef("")
  const view = useRef<EditorView | null>(null)
  /* The buffer version the view last showed: a version it produced itself
     (typing) needs no replacement; one the controller minted (open, discard,
     refresh) does. */
  const applied = useRef(-1)
  /* Whether the pointer is down inside the editor. The bubble hides while
     it is, and a selection made without it (the keyboard, the lens line)
     still gets one. Read here rather than off the DOM: `:active` is not a
     selector every host answers. */
  const pressing = useRef(false)
  const hostFacts = () => ({ controller, onRange, onRevealed, onFound, onAnchor, onDragging, onOwns, onCueDismissed, onCueMarked, saved: state.base?.text ?? state.buffer.text })
  const latest = useRef(hostFacts())
  latest.current = hostFacts()
  /* The cue's own extensions, made once for this view so the lens line can
     reach the host through the ref above. */
  const cueParts = useRef<ReturnType<typeof cueExtensions> | null>(null)
  /* The `×` reports; it does not decide. The cue is the host's standing
     state, so dropping the prop is what removes the mark — the same rule
     reveal and find follow, rather than the editor keeping a second
     opinion about whether a cue is standing. */
  cueParts.current ??= cueExtensions(() => latest.current.onCueDismissed?.())
  const cueOwn = cueParts.current

  const makeState = (text: string, grammarNow: Extension): EditorState => {
    const complete = async (context: CompletionContext) => {
      const asked = textOf(context.state)
      const { controller: current } = latest.current
      context.addEventListener("abort", () => current.cancelCompletion(), { onDocChange: true })
      const items = await current.complete(positionAt(context.state, context.pos))
      if (items === null || context.aborted) return null
      const options: Completion[] = items.map((item) => ({
        label: item.label,
        detail: item.detail,
        apply: (editor) => {
          /* The item was computed for the exact text it was asked about;
             a doc that moved on gets nothing rather than the wrong text.
             Its range is converted in the doc's own offsets, which differ
             from the serialized text's wherever a line break is two chars. */
          if (textOf(editor.state) !== asked) return
          const from = offsetAt(editor.state, item.start)
          const to = offsetAt(editor.state, item.end)
          if (from === null || to === null || to < from) return
          editor.dispatch(insertCompletionText(editor.state, item.text, from, to))
        },
      }))
      const from = context.matchBefore(/[\w$]*$/)?.from ?? context.pos
      return { from, options }
    }
    const extensions: Extension[] = [
      EditorState.lineSeparator.of(lineSeparatorOf(text)),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      drawSelection(),
      EditorView.lineWrapping,
      history(),
      grammar.of(grammarNow),
      syntaxHighlighting(highlight),
      autocompletion({ override: [complete], defaultKeymap: false, activateOnTyping: true, icons: false }),
      keymap.of([
        { key: "Mod-s", run: () => { void latest.current.controller.save(); return true } },
        ...completionKeymap,
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      editorTheme,
      ...cueOwn.extensions,
      /* A changed line wears a mark in the gutter: what this buffer has
         moved since it was read, without diffing by eye. */
      savedField.init(() => linesOf(latest.current.saved)),
      gutterLineClass.compute(["doc", savedField], (editorState) => {
        const marks = changedLines(editorState, editorState.field(savedField)).map((line) => changedMarker.range(editorState.doc.line(line).from))
        return RangeSet.of(marks, true)
      }),
      EditorView.contentAttributes.of({ "aria-label": label, "aria-describedby": describedBy }),
      /* The bubble's own truth: it is hidden while the pointer is down and
         hangs where the selection ended once it comes back up. */
      EditorView.domEventHandlers({
        mousedown: () => {
          pressing.current = true
          latest.current.onDragging(true)
          latest.current.onAnchor(null)
          return false
        },
        mouseup: (event, editor) => {
          pressing.current = false
          latest.current.onDragging(false)
          editor.requestMeasure({ read: (measured) => latest.current.onAnchor(anchorFor(measured, event.clientY)) })
          return false
        },
        /* The bubble hangs at its lines, so it follows them: a scroll — the
           reader's, or the one a reveal asks for — measures again. */
        scroll: (_event, editor) => {
          if (!pressing.current) editor.requestMeasure({ read: (measured) => latest.current.onAnchor(anchorFor(measured)) })
          return false
        },
      }),
      EditorView.updateListener.of((update) => {
        /* The caret arriving or leaving: CodeMirror already tracks it, so
           nothing here polls the document for who is focused. */
        if (update.focusChanged) latest.current.onOwns(update.view.hasFocus)
        if (update.docChanged) latest.current.controller.edit(textOf(update.state))
        if (update.docChanged || update.selectionSet) latest.current.onRange(rangeOf(update.state))
        /* A selection made without the pointer — the keyboard, the lens
           line, a reveal — gets a bubble too: it hangs at the head. */
        /* Read in CodeMirror's own measure phase: `coordsAtPos` inside the
           update listener forces a reflow on every selection change. The
           editor's box changing — a divider dragged, a region tucked beside
           it — re-wraps the lines and moves the selection with them, so the
           bubble is hung again from where the lines now are. */
        if ((update.selectionSet || update.geometryChanged) && !pressing.current) update.view.requestMeasure({ read: (measured) => latest.current.onAnchor(anchorFor(measured)) })
      }),
    ]
    return EditorState.create({ doc: text, extensions })
  }

  useLayoutEffect(() => {
    const parent = host.current
    if (parent === null) return
    const editor = new EditorView({ parent, state: makeState("", []) })
    view.current = editor
    applied.current = -1
    return () => {
      editor.destroy()
      view.current = null
    }
    // The view lives for the host's life; the resource changes remount the host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    view.current?.dom.classList.toggle("cm-tend-touch", touch)
  }, [touch])

  useLayoutEffect(() => {
    const editor = view.current
    if (editor === null || state.phase !== "ready") return
    if (applied.current === state.buffer.version) return
    applied.current = state.buffer.version
    if (textOf(editor.state) === state.buffer.text) return
    const path = state.resource?.path ?? ""
    const chosen = grammarFor(path)
    editor.setState(makeState(state.buffer.text, chosen.now))
    /* A grammar fetched on demand slots in only while this is still the
       file — never into a later one, which chose its own. */
    grammarPath.current = path
    if (chosen.later !== undefined) {
      void chosen.later.then(
        (support) => {
          if (view.current === editor && grammarPath.current === path) editor.dispatch({ effects: grammar.reconfigure(support) })
        },
        () => {},
      )
    }
    /* A replaced state is a fresh cue field — null. The standing cue is the
       host's and it has not been dismissed (Discard and Reload saved both
       land here), so forget that it was applied and let the effect below
       mark it again on the new state. Without this its wash, lens line and
       the one dismissal vanished while its ruler tick stayed. */
    requests.current.cue = null
    latest.current.onRange(rangeOf(editor.state))
    // makeState reads only refs; the doc and resource are what change here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

  /* A successful save moves the baseline without moving the document, so
     nothing in editor state would have changed and the gutter would keep
     its amber marks beside the word "Saved". Handing the new baseline in
     is what recomputes them. */
  const savedShown = state.base?.text ?? state.buffer.text
  useEffect(() => {
    const editor = view.current
    if (editor === null) return
    const lines = linesOf(savedShown)
    if (editor.state.field(savedField, false) === lines) return
    editor.dispatch({ effects: setSaved.of(lines) })
  }, [savedShown, state.phase, state.buffer.version])

  /* The doc the view shows is the buffer, and the request names this file:
     only then is a reveal or a find applied — once, by nonce. Neither takes
     focus: the selection moves, the view scrolls, the hand stays where it
     was (an agent's cue pressed, not an agent's hand on the editor). */
  const ready = (): EditorView | null => {
    const editor = view.current
    if (editor === null || state.phase !== "ready" || state.resource === null) return null
    return textOf(editor.state) === state.buffer.text ? editor : null
  }
  const select = (editor: EditorView, from: number, to: number) => {
    const range = EditorSelection.range(from, to)
    editor.dispatch({ selection: range, effects: EditorView.scrollIntoView(range, { y: "center" }) })
  }
  /* The cue's marks, applied once per nonce while the file it names is the
     one open: a wash on its lines, the lens line above them, and — through
     the ruler beside the code — a tick that finds it when it is scrolled
     off. Dismissing is the lens line's `×`, the one place (DK-03). */
  useEffect(() => {
    const editor = view.current
    if (editor === null || state.phase !== "ready") return
    if (cue === undefined) {
      if (requests.current.cue !== null) {
        requests.current.cue = null
        editor.dispatch({ effects: setCue.of(null) })
      }
      return
    }
    if (requests.current.cue === cue.nonce) return
    requests.current.cue = cue.nonce
    const from = offsetAt(editor.state, cue.range.start)
    const to = offsetAt(editor.state, cue.range.end)
    /* A cue the file cannot carry — the lines are gone — is reported rather
       than guessed onto whatever stands there now, and the host decides what
       that means. Reveal and find are told the same way. */
    const applies = from !== null && to !== null && to >= from
    if (applies) editor.dispatch({ effects: setCue.of({ from, to, note: cue.note, by: cue.by }) })
    latest.current.onCueMarked?.({ nonce: cue.nonce, applied: applies })
    // The cue is applied for the file that is open; a new nonce is a new cue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cue?.nonce, cue === undefined, state.phase, state.buffer.version])

  useEffect(() => {
    if (reveal === undefined || requests.current.reveal === reveal.nonce) return
    const editor = ready()
    if (editor === null || !sameResource(state.resource!, reveal.resource)) return
    requests.current.reveal = reveal.nonce
    const lines = editor.state.doc.lines
    const whole = reveal.whole === true
    /* Whole lines: the first line's start to the last line's end, which is
       the only reading of a request that carries no columns. */
    const from = whole
      ? reveal.range.start.line >= 1 && reveal.range.start.line <= lines
        ? editor.state.doc.line(reveal.range.start.line).from
        : null
      : offsetAt(editor.state, reveal.range.start)
    const to = whole
      ? reveal.range.end.line >= 1 && reveal.range.end.line <= lines
        ? editor.state.doc.line(reveal.range.end.line).to
        : null
      : offsetAt(editor.state, reveal.range.end)
    const applies = from !== null && to !== null && to >= from
    if (applies) select(editor, from, to)
    latest.current.onRevealed?.({ nonce: reveal.nonce, applied: applies })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.nonce, state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

  useEffect(() => {
    if (find === undefined || requests.current.find === find.nonce) return
    const editor = ready()
    if (editor === null) return
    requests.current.find = find.nonce
    const found = matchesOf(editor.state, find.query)
    const { from: selectedFrom, to: selectedTo } = editor.state.selection.main
    /* The next match: past the one selected now, from the caret otherwise,
       wrapping to the first. */
    const after = found.findIndex((match) => (match.from === selectedFrom && match.to === selectedTo ? false : match.from >= selectedFrom))
    const index = found.length === 0 ? -1 : after >= 0 ? after : 0
    if (index >= 0) select(editor, found[index]!.from, found[index]!.to)
    latest.current.onFound?.({ nonce: find.nonce, matches: found.length, index: index + 1 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find?.nonce, state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

  /* Where the cue sits in the whole file, as a fraction — the ruler's tick
     is how a cue is findable when it is scrolled off. */
  const tickAt = (() => {
    const editor = view.current
    if (cue === undefined || editor === null || state.phase !== "ready") return null
    const lines = editor.state.doc.lines
    return lines === 0 ? null : Math.min(1, Math.max(0, (cue.range.start.line - 1) / lines))
  })()

  const proseShown = previewing && state.phase === "ready" && isMarkdownPath(state.resource?.path ?? "")

  return (
    <div className="relative flex min-h-0 flex-1">
      {proseShown ? <MarkdownPreview text={state.buffer.text} /> : null}
      <div
        ref={host}
        data-file-editor-host=""
        hidden={proseShown}
        className={cx("min-h-0 flex-1 overflow-hidden [&_.cm-editor]:h-full", state.phase !== "ready" && "opacity-40")}
        onKeyDownCapture={(event) => {
          /* Escape with no picker open leaves the field to the pane's own
             Escape (a closed picker returns false and the key goes on). */
          if (event.key === "Escape" && view.current !== null && closeCompletion(view.current)) event.stopPropagation()
        }}
      />
      {tickAt === null ? null : (
        /* The overview ruler: one column, one tick, and pressing it takes
           the eye to the cue. Not chrome about the cue — the cue itself,
           where the scrollbar would say the same thing about position. */
        <button
          type="button"
          data-file-editor-ruler=""
          aria-label="Scroll to the agent's lines"
          title="Scroll to the agent's lines"
          className="relative w-[6px] flex-none cursor-pointer border-0 border-l border-line bg-paper p-0"
          onClick={() => {
            const editor = view.current
            if (editor === null || cue === undefined) return
            const from = offsetAt(editor.state, cue.range.start)
            if (from !== null) editor.dispatch({ effects: EditorView.scrollIntoView(from, { y: "center" }) })
          }}
        >
          <span aria-hidden="true" className="absolute inset-x-0 h-[3px] bg-accent" style={{ top: `${tickAt * 100}%` }} />
        </button>
      )}
    </div>
  )
}
