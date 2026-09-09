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
 * Body: the editor; a status line it is described by; the selection line
 * (name · lines a–b · saved/unsaved) with Share. Companion: an optional
 * region that stays beside the editor from 900px of container width and
 * under it below that — never a tab that hides one behind the other.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { autocompletion, closeCompletion, completionKeymap, insertCompletionText, type Completion, type CompletionContext } from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { javascript } from "@codemirror/lang-javascript"
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { EditorSelection, EditorState, type Extension } from "@codemirror/state"
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view"
import { tags } from "@lezer/highlight"

import { cx } from "./cx"
import {
  createFileEditorController,
  describeState,
  draftKey,
  sameResource,
  shareOf,
  shortRevision,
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
import { Chip, Press } from "./primitives"
import { useScreen } from "./screen"

/* ————— the look: every colour a token, so dark is the same theme ————— */

const editorTheme = EditorView.theme({
  "&": { backgroundColor: "var(--color-surface)", color: "var(--color-ink)", height: "100%", fontFamily: "var(--font-mono)", fontSize: "12px" },
  "&.cm-focused": { outline: "2px solid var(--color-accent)", outlineOffset: "-2px" },
  ".cm-scroller": { lineHeight: "1.55", overflow: "auto", fontFamily: "inherit" },
  ".cm-content": { padding: "8px 0", caretColor: "var(--color-ink)" },
  ".cm-line": { padding: "0 12px 0 8px" },
  ".cm-gutters": { backgroundColor: "var(--color-paper)", color: "var(--color-faint)", borderRight: "1px solid var(--color-line)", fontSize: "10.5px" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 12px", minWidth: "40px" },
  ".cm-activeLineGutter": { backgroundColor: "var(--color-hover)", color: "var(--color-muted)" },
  ".cm-activeLine": { backgroundColor: "var(--color-hover)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-ink)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "var(--color-selection)" },
  ".cm-tooltip": { backgroundColor: "var(--color-surface)", border: "0", borderRadius: "var(--radius-menu)", boxShadow: "var(--shadow-pop)", color: "var(--color-ink)", fontFamily: "var(--font-sans)", fontSize: "12.5px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono)", fontSize: "11.5px", maxHeight: "200px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "4px 10px", lineHeight: "1.5" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--color-selected)", color: "var(--color-ink)" },
  ".cm-completionIcon": { display: "none" },
  ".cm-completionDetail": { color: "var(--color-muted)", fontStyle: "normal", marginLeft: "8px" },
  ".cm-completionMatchedText": { textDecoration: "none", color: "var(--color-accent-text)" },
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
])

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

const rangeWords = (range: FileRange): string =>
  range.start.line === range.end.line ? `line ${range.start.line}` : `lines ${range.start.line}–${range.end.line}`

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

/** A request the caller makes once: the human's explicit Reveal of a range
 *  (an agent's cue pressed, never the cue itself) in the file it names. A
 *  new `nonce` is a new request; the same nonce is never applied twice, and
 *  a request for another file is never applied to this one. */
export type FileEditorReveal = {
  readonly resource: FileEditorResource
  readonly range: FileRange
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

/* ————— the component ————— */

export function FileEditor({
  owner,
  resource,
  transport,
  store,
  onShare,
  onOpened,
  retry,
  reveal,
  onRevealed,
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
  /** Select a range and scroll it into view, once per nonce, without taking
   *  focus. `onRevealed` says whether the file as it stands still has it. */
  readonly reveal?: FileEditorReveal
  readonly onRevealed?: (outcome: { readonly nonce: number; readonly applied: boolean }) => void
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
  const phone = useScreen().kind === "phone"
  const pressSize = phone ? "touch" : "sm"
  const shown = state.resource ?? resource
  const name = baseName(shown.path)
  const statusId = useId()
  const [range, setRange] = useState<FileRange | null>(null)
  const share = safeShare(state, range)
  /* The requests applied so far, kept here rather than in the host: the
     host remounts per file, and a request must not replay on the next one. */
  const applied = useRef({ reveal: -1, find: -1 })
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
          <CodeMirrorHost
            key={draftKey(owner, shown)}
            controller={controller}
            state={state}
            label={shown.path}
            describedBy={statusId}
            onRange={setRange}
            reveal={reveal}
            onRevealed={onRevealed}
            find={find}
            onFound={onFound}
            applied={applied}
          />
          <div id={statusId} role="status" aria-live="polite" className={cx("flex min-h-6 flex-none items-center gap-2 border-t border-line px-3 py-1 text-meta", refusal !== null || words.line?.tone === "red" ? "text-red" : "text-muted")} data-file-editor-status="">
            <span className="min-w-0 flex-1 truncate">{refusal ?? words.line?.text}</span>
            {state.draft.kind === "failed" ? (
              <Press size="sm" kind="ghost" onClick={() => void controller.retryStore()}>Retry</Press>
            ) : null}
          </div>
          <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-t border-line bg-paper px-3 py-1" data-file-editor-selection="">
            <span className="min-w-0 flex-1 truncate text-meta text-muted">
              {share === null ? "Select lines to share them with the exact text and revision." : (
                <>
                  <span className="font-medium text-ink">{name}</span>
                  {" · "}{rangeWords(share.range)}
                  {" · "}
                  {share.provenance.kind === "saved" ? `saved ${shortRevision(share.provenance.revision)}` : `unsaved v${share.provenance.version} over ${shortRevision(share.provenance.baseRevision)}`}
                </>
              )}
            </span>
            <Press size={pressSize} kind="accent" icon="shapes" disabled={share === null || onShare === undefined} title={share === null ? "Select lines first" : "Share the selected lines"} onClick={() => { if (share !== null) onShare?.(share) }}>
              Share
            </Press>
          </div>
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
  find,
  onFound,
  applied: requests,
}: {
  readonly controller: FileEditorController
  readonly state: FileEditorState
  readonly label: string
  readonly describedBy: string
  readonly onRange: (range: FileRange) => void
  readonly reveal: FileEditorReveal | undefined
  readonly onRevealed: ((outcome: { readonly nonce: number; readonly applied: boolean }) => void) | undefined
  readonly find: FileEditorFind | undefined
  readonly onFound: ((outcome: { readonly nonce: number; readonly matches: number; readonly index: number }) => void) | undefined
  readonly applied: { current: { reveal: number; find: number } }
}) {
  const host = useRef<HTMLDivElement | null>(null)
  const view = useRef<EditorView | null>(null)
  /* The buffer version the view last showed: a version it produced itself
     (typing) needs no replacement; one the controller minted (open, discard,
     refresh) does. */
  const applied = useRef(-1)
  const latest = useRef({ controller, onRange, onRevealed, onFound })
  latest.current = { controller, onRange, onRevealed, onFound }

  const makeState = (text: string, tsx: boolean): EditorState => {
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
      history(),
      javascript({ typescript: true, jsx: tsx }),
      syntaxHighlighting(highlight),
      autocompletion({ override: [complete], defaultKeymap: false, activateOnTyping: true, icons: false }),
      keymap.of([
        { key: "Mod-s", run: () => { void latest.current.controller.save(); return true } },
        ...completionKeymap,
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      editorTheme,
      EditorView.contentAttributes.of({ "aria-label": label, "aria-describedby": describedBy }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) latest.current.controller.edit(textOf(update.state))
        if (update.docChanged || update.selectionSet) latest.current.onRange(rangeOf(update.state))
      }),
    ]
    return EditorState.create({ doc: text, extensions })
  }

  useLayoutEffect(() => {
    const parent = host.current
    if (parent === null) return
    const editor = new EditorView({ parent, state: makeState("", false) })
    view.current = editor
    applied.current = -1
    return () => {
      editor.destroy()
      view.current = null
    }
    // The view lives for the host's life; the resource changes remount the host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    const editor = view.current
    if (editor === null || state.phase !== "ready") return
    if (applied.current === state.buffer.version) return
    applied.current = state.buffer.version
    if (textOf(editor.state) === state.buffer.text) return
    editor.setState(makeState(state.buffer.text, /\.tsx$/i.test(state.resource?.path ?? "")))
    latest.current.onRange(rangeOf(editor.state))
    // makeState reads only refs; the doc and resource are what change here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.buffer.version, state.buffer.text, state.resource?.path])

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
  useEffect(() => {
    if (reveal === undefined || requests.current.reveal === reveal.nonce) return
    const editor = ready()
    if (editor === null || !sameResource(state.resource!, reveal.resource)) return
    requests.current.reveal = reveal.nonce
    const from = offsetAt(editor.state, reveal.range.start)
    const to = offsetAt(editor.state, reveal.range.end)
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

  return (
    <div
      ref={host}
      data-file-editor-host=""
      className={cx("min-h-0 flex-1 overflow-hidden [&_.cm-editor]:h-full", state.phase !== "ready" && "opacity-40")}
      onKeyDownCapture={(event) => {
        /* Escape with no picker open leaves the field to the pane's own
           Escape (a closed picker returns false and the key goes on). */
        if (event.key === "Escape" && view.current !== null && closeCompletion(view.current)) event.stopPropagation()
      }}
    />
  )
}
