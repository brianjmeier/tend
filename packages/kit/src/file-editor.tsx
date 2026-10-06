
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


const editorTheme = EditorView.theme({
  "&": { backgroundColor: "var(--color-surface)", color: "var(--color-ink)", height: "100%", fontFamily: "var(--font-mono)", fontSize: "var(--text-meta)" },
  "&.cm-tend-phone": { fontSize: "var(--text-base)" },
  "&.cm-tend-phone .cm-gutters": { fontSize: "inherit" },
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
  ".cm-tend-cue": { backgroundColor: "var(--color-accent-wash)" },
  ".cm-tend-lens": { width: "fit-content", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", padding: "1px 12px", color: "var(--color-accent-text)", fontFamily: "var(--font-sans)", fontSize: "var(--text-meta)", backgroundColor: "var(--color-accent-wash)" },
  ".cm-tend-lens button": { border: "0", background: "transparent", color: "inherit", cursor: "pointer", font: "inherit", padding: "0 2px", whiteSpace: "nowrap" },
  ".cm-tend-lens button:first-of-type": { marginLeft: "6px" },
  "&.cm-tend-touch .cm-tend-lens": { minHeight: "44px", fontSize: "var(--text-ui)", padding: "2px 12px", gap: "10px" },
  "&.cm-tend-touch .cm-tend-lens button": { minHeight: "44px", minWidth: "44px", padding: "0 8px" },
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
  { tag: tags.heading, fontWeight: "600", color: "var(--color-ink)" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--color-accent-text)" },
  { tag: tags.monospace, color: "var(--color-ink)" },
  { tag: [tags.quote, tags.list, tags.processingInstruction, tags.labelName], color: "var(--color-muted)" },
  { tag: tags.contentSeparator, color: "var(--color-faint)" },
])

const grammar = new Compartment()
const screenMarks = new Compartment()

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

const positionAt = (state: EditorState, offset: number): FilePosition => {
  const line = state.doc.lineAt(offset)
  return { line: line.number, column: offset - line.from }
}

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

const lineWords = (first: number, last: number): string => (first === last ? `line ${first}` : `lines ${first}–${last}`)

const rangeWords = (range: FileRange): string => lineWords(range.start.line, range.end.line)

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

const fold = (text: string): string => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase())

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

const safeShare = (state: FileEditorState, range: FileRange | null): FileEditorShare | null => {
  if (range === null || isEmptyRange(range)) return null
  try {
    return shareOf(state, range)
  } catch {
    return null
  }
}


/** What the host points the file at: the lines, the agent's own words for
 *  them, and whose hand it is. One at a time — a cue is *standing*, replaced
 *  by the next one and gone when it is dismissed — where the human's
 *  selection is transient. */
export type FileEditorCue = {
  readonly range: FileRange
  readonly note?: string
  readonly by: "agent" | "station"
  /** A new value is a new cue; the same one is never re-applied. Whatever
   *  the host already uses to tell one cue from the next — the moment it
   *  was set, an id — serves, so nothing has to mint a number for this. */
  readonly nonce: string
}

type CueMarks = { readonly from: number; readonly to: number; readonly note?: string; readonly by: "agent" | "station" } | null

const setCue = StateEffect.define<CueMarks>()

class LensWidget extends WidgetType {
  constructor(
    private readonly note: string | undefined,
    private readonly by: "agent" | "station",
    private readonly lines: string,
    private readonly field: StateField<CueMarks>,
    private readonly dismissed: () => void,
  ) {
    super()
  }
  eq(other: LensWidget) {
    return other.note === this.note && other.by === this.by && other.lines === this.lines
  }
  toDOM(view: EditorView) {
    const row = document.createElement("div")
    row.className = "cm-tend-lens"
    row.setAttribute("data-file-editor-lens", "")
    const who = document.createElement("span")
    who.textContent = `${this.by === "agent" ? "The agent" : "The station"} points at ${this.lines}`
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

const cueExtensions = (dismissed: () => void): { readonly field: StateField<CueMarks>; readonly extensions: readonly Extension[] } => {
  const field = StateField.define<CueMarks>({
    create: () => null,
    update(cue, transaction) {
      for (const effect of transaction.effects) if (effect.is(setCue)) return effect.value
      if (cue === null || !transaction.docChanged) return cue
      const from = transaction.changes.mapPos(cue.from, 1)
      const to = transaction.changes.mapPos(cue.to, -1)
      if (to <= from) return null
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

const setSaved = StateEffect.define<readonly string[]>()

const savedField = StateField.define<readonly string[]>({
  create: () => [],
  update(lines, transaction) {
    for (const effect of transaction.effects) if (effect.is(setSaved)) return effect.value
    return lines
  },
})

const changedMarker = new (class extends GutterMarker {
  elementClass = "cm-tend-changed"
})()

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

type LineEdges = { readonly top: number; readonly bottom: number }

export type BubbleGeometry = {
  readonly box: { readonly top: number; readonly bottom: number; readonly left: number; readonly height: number }
  readonly head: (LineEdges & { readonly left: number }) | null
  readonly first: LineEdges | null
  readonly last: LineEdges | null
  readonly pointerY?: number | undefined
}

const BUBBLE_ROOM_PX = 48
const BUBBLE_GAP_PX = 6

export const bubblePlace = ({ box, head, first, last, pointerY }: BubbleGeometry): BubbleAnchor | null => {
  if (head === null || box.height === 0) return null
  if (head.bottom < box.top || head.top > box.bottom) return null
  const endedAt = pointerY ?? head.bottom
  const low = endedAt - box.top > box.height / 2
  const x = Math.round(head.left - box.left)
  const over = first !== null && first.top - box.top >= BUBBLE_ROOM_PX ? { x, y: Math.round(box.bottom - first.top + BUBBLE_GAP_PX), above: true } : null
  const under = last !== null && box.bottom - last.bottom >= BUBBLE_ROOM_PX ? { x, y: Math.round(last.bottom - box.top + BUBBLE_GAP_PX), above: false } : null
  return (low ? (over ?? under) : (under ?? over)) ?? { x, y: BUBBLE_GAP_PX, above: low }
}

export type MeasuredView = {
  readonly state: { readonly selection: { readonly main: { readonly empty: boolean; readonly from: number; readonly to: number; readonly head: number } } }
  readonly dom: { getBoundingClientRect(): BubbleGeometry["box"] }
  readonly documentTop: number
  lineBlockAt(pos: number): { readonly top: number; readonly height: number }
  coordsAtPos(pos: number): (LineEdges & { readonly left: number }) | null
}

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
  readonly owner: string
  readonly resource: FileEditorResource
  readonly transport: FileEditorTransport
  readonly store: DraftStore
  readonly onShare?: (share: FileEditorShare) => void
  readonly onOpened?: (report: { readonly resource: FileEditorResource; readonly outcome: OpenOutcome }) => void
  readonly retry?: number
  readonly refresh?: number | string
  readonly view?: "source" | "preview"
  readonly reveal?: FileEditorReveal
  readonly onRevealed?: (outcome: { readonly nonce: number; readonly applied: boolean }) => void
  readonly cue?: FileEditorCue
  readonly carry?: {
    readonly label: string
    readonly onDrag: (share: FileEditorShare, transfer: DataTransfer) => void
    readonly pick: (share: FileEditorShare) => void
  }
  readonly onCueDismissed?: () => void
  readonly onCueMarked?: (outcome: { readonly nonce: string; readonly applied: boolean }) => void
  readonly find?: FileEditorFind
  readonly onFound?: (outcome: { readonly nonce: number; readonly matches: number; readonly index: number }) => void
  readonly companion?: ReactNode
  readonly companionLabel?: string
  readonly chrome?: "own" | "host"
  readonly onStatus?: (status: FileEditorStatus) => void
  readonly className?: string
}) {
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
  const asked = useRef(0)
  const ask = (own: FileEditorController, which: FileEditorResource) => {
    const mine = ++asked.current
    void own.open(which).then((outcome) => {
      if (asked.current !== mine) return
      setRefusal(outcome.kind === "refused" ? outcome.reason : null)
      if (own.getState().phase !== "empty") onOpenedRef.current?.({ resource: which, outcome })
    })
  }
  useEffect(() => {
    ask(controller, resource)
    return () => {
      asked.current++
    }
  }, [controller, resource.machine, resource.root, resource.path])
  useEffect(() => {
    if (retry === undefined) return
    const held = controller.getState()
    if (held.phase !== "failed" || held.resource === null || !sameResource(held.resource, resource)) return
    ask(controller, resource)
  }, [retry])
  useEffect(() => {
    if (refresh === undefined) return
    const held = controller.getState()
    if (held.phase !== "ready" || held.resource === null || !sameResource(held.resource, resource)) return
    void controller.refresh()
  }, [refresh])
  const unstored = state.dirty && (state.draft.kind === "failed" || state.draft.kind === "writing")
  useEffect(() => {
    if (refusal !== null && !unstored) setRefusal(null)
  }, [refusal, unstored])

  const words = describeState(state)
  const screen = useScreen()
  const touch = screen.touch
  const pressSize = touch ? "touch" : "sm"
  const editMenu = useEditMenu()
  const shown = state.resource ?? resource
  const name = baseName(shown.path)
  const statusId = useId()
  const [range, setRange] = useState<FileRange | null>(null)
  const share = safeShare(state, range)
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null)
  const [dragging, setDragging] = useState(false)
  const [owns, setOwns] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const insideOverflow = useCallback((target: EventTarget | null) => target instanceof Element && target.closest("[data-file-editor-bubble-more]") !== null, [])
  const closeOverflow = useCallback(() => setOverflow(false), [])
  useDismiss(overflow, insideOverflow, closeOverflow)

  const menuFacts = useRef({ share, carry, onShare })
  menuFacts.current = { share, carry, onShare }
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
      { id: "link", title: "Copy link", disabled: true, run: () => {} },
    ] satisfies readonly EditMenuItem[])
    return () => editMenu.withdraw()
  }, [editMenu, offering])
  const applied = useRef<{ reveal: number; find: number; cue: string | null }>({ reveal: -1, find: -1, cue: null })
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
            {

}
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
          {


}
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
            phone={screen.kind === "phone"}
            applied={applied}
            previewing={viewAs === "preview"}
          />
          {share === null || dragging || onShare === undefined || editMenu !== null ? null : (
            <div
              data-file-editor-bubble=""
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
            {

}
            {range === null || !ready ? null : (
              <span data-file-editor-position="" className="hidden flex-none tabular-nums @min-[420px]:inline">{positionWords(range)}</span>
            )}
            {state.draft.kind === "failed" ? (
              <Press size="sm" kind="ghost" onClick={() => void controller.retryStore()}>Retry</Press>
            ) : null}
          </div>
          {

}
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
  phone,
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
  readonly onAnchor: (anchor: BubbleAnchor | null) => void
  readonly onDragging: (dragging: boolean) => void
  readonly onOwns: (owns: boolean) => void
  readonly find: FileEditorFind | undefined
  readonly onFound: ((outcome: { readonly nonce: number; readonly matches: number; readonly index: number }) => void) | undefined
  readonly touch: boolean
  readonly phone: boolean
  readonly applied: { current: { reveal: number; find: number; cue: string | null } }
  readonly previewing: boolean
}) {
  const host = useRef<HTMLDivElement | null>(null)
  const grammarPath = useRef("")
  const view = useRef<EditorView | null>(null)
  const applied = useRef(-1)
  const pressing = useRef(false)
  const hostFacts = () => ({ controller, onRange, onRevealed, onFound, onAnchor, onDragging, onOwns, onCueDismissed, onCueMarked, saved: state.base?.text ?? state.buffer.text })
  const latest = useRef(hostFacts())
  latest.current = hostFacts()
  const cueParts = useRef<ReturnType<typeof cueExtensions> | null>(null)
  cueParts.current ??= cueExtensions(() => latest.current.onCueDismissed?.())
  const cueOwn = cueParts.current

  const makeState = (text: string, grammarNow: Extension): EditorState => {
    const complete = async (station: CompletionContext) => {
      const asked = textOf(station.state)
      const { controller: current } = latest.current
      station.addEventListener("abort", () => current.cancelCompletion(), { onDocChange: true })
      const items = await current.complete(positionAt(station.state, station.pos))
      if (items === null || station.aborted) return null
      const options: Completion[] = items.map((item) => ({
        label: item.label,
        detail: item.detail,
        apply: (editor) => {
          if (textOf(editor.state) !== asked) return
          const from = offsetAt(editor.state, item.start)
          const to = offsetAt(editor.state, item.end)
          if (from === null || to === null || to < from) return
          editor.dispatch(insertCompletionText(editor.state, item.text, from, to))
        },
      }))
      const from = station.matchBefore(/[\w$]*$/)?.from ?? station.pos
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
      screenMarks.of(EditorView.editorAttributes.of({ class: cx(touch && "cm-tend-touch", phone && "cm-tend-phone") })),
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
      savedField.init(() => linesOf(latest.current.saved)),
      gutterLineClass.compute(["doc", savedField], (editorState) => {
        const marks = changedLines(editorState, editorState.field(savedField)).map((line) => changedMarker.range(editorState.doc.line(line).from))
        return RangeSet.of(marks, true)
      }),
      EditorView.contentAttributes.of({ "aria-label": label, "aria-describedby": describedBy }),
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
        scroll: (_event, editor) => {
          if (!pressing.current) editor.requestMeasure({ read: (measured) => latest.current.onAnchor(anchorFor(measured)) })
          return false
        },
      }),
      EditorView.updateListener.of((update) => {
        if (update.focusChanged) latest.current.onOwns(update.view.hasFocus)
        if (update.docChanged) latest.current.controller.edit(textOf(update.state))
        if (update.docChanged || update.selectionSet) latest.current.onRange(rangeOf(update.state))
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
  }, [])

  useLayoutEffect(() => {
    const editor = view.current
    if (editor === null) return
    editor.dispatch({ effects: screenMarks.reconfigure(EditorView.editorAttributes.of({ class: cx(touch && "cm-tend-touch", phone && "cm-tend-phone") })) })
    editor.requestMeasure()
  }, [touch, phone])

  useLayoutEffect(() => {
    const editor = view.current
    if (editor === null || state.phase !== "ready") return
    if (applied.current === state.buffer.version) return
    applied.current = state.buffer.version
    if (textOf(editor.state) === state.buffer.text) return
    const path = state.resource?.path ?? ""
    const chosen = grammarFor(path)
    editor.setState(makeState(state.buffer.text, chosen.now))
    grammarPath.current = path
    if (chosen.later !== undefined) {
      void chosen.later.then(
        (support) => {
          if (view.current === editor && grammarPath.current === path) editor.dispatch({ effects: grammar.reconfigure(support) })
        },
        () => {},
      )
    }
    requests.current.cue = null
    latest.current.onRange(rangeOf(editor.state))
  }, [state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

  const savedShown = state.base?.text ?? state.buffer.text
  useEffect(() => {
    const editor = view.current
    if (editor === null) return
    const lines = linesOf(savedShown)
    if (editor.state.field(savedField, false) === lines) return
    editor.dispatch({ effects: setSaved.of(lines) })
  }, [savedShown, state.phase, state.buffer.version])

  const ready = (): EditorView | null => {
    const editor = view.current
    if (editor === null || state.phase !== "ready" || state.resource === null) return null
    return textOf(editor.state) === state.buffer.text ? editor : null
  }
  const select = (editor: EditorView, from: number, to: number) => {
    const range = EditorSelection.range(from, to)
    editor.dispatch({ selection: range, effects: EditorView.scrollIntoView(range, { y: "center" }) })
  }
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
    const applies = from !== null && to !== null && to >= from
    if (applies) editor.dispatch({ effects: setCue.of({ from, to, note: cue.note, by: cue.by }) })
    latest.current.onCueMarked?.({ nonce: cue.nonce, applied: applies })
  }, [cue?.nonce, cue === undefined, state.phase, state.buffer.version])

  useEffect(() => {
    if (reveal === undefined || requests.current.reveal === reveal.nonce) return
    const editor = ready()
    if (editor === null || !sameResource(state.resource!, reveal.resource)) return
    requests.current.reveal = reveal.nonce
    const lines = editor.state.doc.lines
    const whole = reveal.whole === true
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
  }, [reveal?.nonce, state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

  useEffect(() => {
    if (find === undefined || requests.current.find === find.nonce) return
    const editor = ready()
    if (editor === null) return
    requests.current.find = find.nonce
    const found = matchesOf(editor.state, find.query)
    const { from: selectedFrom, to: selectedTo } = editor.state.selection.main
    const after = found.findIndex((match) => (match.from === selectedFrom && match.to === selectedTo ? false : match.from >= selectedFrom))
    const index = found.length === 0 ? -1 : after >= 0 ? after : 0
    if (index >= 0) select(editor, found[index]!.from, found[index]!.to)
    latest.current.onFound?.({ nonce: find.nonce, matches: found.length, index: index + 1 })
  }, [find?.nonce, state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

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
          if (event.key === "Escape" && view.current !== null && closeCompletion(view.current)) event.stopPropagation()
        }}
      />
      {tickAt === null ? null : (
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
