/**
 * The file editor, tested the way a hand meets it: a real CodeMirror view
 * in happy-dom, driven through its public API (`EditorView.findFromDOM`,
 * `startCompletion`, `acceptCompletion`) and the kit's presses; a fake
 * transport and store the test settles. Behaviour and the words — never a
 * snapshot, never a stand-in for the editor.
 *
 * happy-dom exposes the observers CodeMirror needs on its window, not on
 * the global the library reads; the shared preload (test-dom.ts) hands
 * them across once per process, so nothing here writes a global. What
 * this DOM cannot do is layout: the completion picker's tooltip never gets
 * a position, so the tests read the completion state, not the popup.
 *
 * Nothing here waits a number of milliseconds. CodeMirror's own pauses —
 * the 100 ms after typing before it asks, the 75 ms before a pick is
 * taken — are waited for as positives (`waitFor`, `acceptWhenTaken`); a
 * "nothing more happens" is asserted after one `turn()` of the loop, once
 * every settled promise has run.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { StrictMode } from "react"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../renderer/test-support/render"
import { acceptCompletion, completionStatus, currentCompletions, startCompletion } from "@codemirror/autocomplete"
import { EditorView } from "@codemirror/view"
import { syntaxTree } from "@codemirror/language"

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildStationViewModule } from "../../../apps/daemon/src/stations/station-view"
import { publishStationViewRuntime } from "../../renderer/src/stations/tend-view-runtime"
import { setScreenWidth } from "../../renderer/test-support/test-dom"
import { installEditMenu, type EditMenuItem } from "./edit-menu"
import { anchorFor, bubblePlace, FileEditor, type FileEditorStatus, type MeasuredView } from "./file-editor"
import { draftKey, memoryDraftStore, type CompletionReply, type CompletionRequest, type DraftStore, type FileEditorResource, type FileEditorShare, type FileEditorTransport, type SaveOutcome, type SavedFile } from "./file-editor-model"
import * as tendKit from "./index"

const draftKeyOf = (resource: FileEditorResource) => draftKey("s:w-extract", resource)

afterEach(cleanup)

/* ————— settling without the wall clock ————— */

/** One turn of the event loop: every continuation of a promise that has
 *  already settled has run — the controller's, the kit's, CodeMirror's —
 *  and nothing still waiting on a timer or on the transport has. What a
 *  "nothing more happens" assertion stands on, in place of a window of
 *  milliseconds that a loaded machine can outrun. */
const turn = () => act(async () => { await new Promise<void>((resolve) => setImmediate(resolve)) })

/* Typing asks the service by itself once the hand pauses (CodeMirror's own
   100 ms debounce). A test that types and then wants a completion waits
   for THAT ask rather than starting another: an explicit start landing on
   a typing's ask that has already gone out makes CodeMirror discard its
   answer and ask again — a second request the test never answers, which
   is exactly what a loaded machine used to hit. `startCompletion` is
   reserved for a caret that has not typed. */

/** The picker refuses a pick inside its 75 ms interaction delay, as it
 *  would a hand's: press until it takes. A positive wait on the product's
 *  own delay, never a window that a slow machine could miss. */
const acceptWhenTaken = (editor: EditorView) => waitFor(() => expect(acceptCompletion(editor)).toBe(true), { interval: 10 })

/* ————— fakes ————— */

type Deferred<T> = { readonly promise: Promise<T>; resolve: (value: T) => void; reject: (failure: unknown) => void }
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void
  let reject!: (failure: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const focus: FileEditorResource = { machine: "dev-brian", root: "monorepo", path: "apps/dashboard/focus.tsx" }
const other: FileEditorResource = { machine: "dev-brian", root: "monorepo", path: "apps/dashboard/prefetch.ts" }

function fakeTransport({ lsp = true }: { readonly lsp?: boolean } = {}) {
  const files = new Map<string, SavedFile>([
    [focus.path, { revision: "abcdef1234", text: "const scope = 1\n// 😀 wide\n" }],
    [other.path, { revision: "fedcba9876", text: "export const prefetch = true\n" }],
  ])
  const saves: Array<{ readonly input: { resource: FileEditorResource; expectedRevision: string; text: string }; readonly answer: Deferred<SaveOutcome> }> = []
  const completions: Array<{ readonly request: CompletionRequest; readonly signal: AbortSignal; readonly answer: Deferred<CompletionReply> }> = []
  const loads: Array<{ readonly resource: FileEditorResource; readonly signal: AbortSignal }> = []
  const transport: FileEditorTransport = {
    load: async (resource, signal) => {
      loads.push({ resource, signal })
      const file = files.get(resource.path)
      if (file === undefined) throw new Error(`No such file: ${resource.path}`)
      return file
    },
    save: (input) => {
      const answer = deferred<SaveOutcome>()
      saves.push({ input, answer })
      return answer.promise
    },
    ...(lsp
      ? {
          complete: (request: CompletionRequest, signal: AbortSignal) => {
            const answer = deferred<CompletionReply>()
            completions.push({ request, signal, answer })
            return answer.promise
          },
        }
      : {}),
  }
  return { files, saves, completions, loads, transport }
}

function refusingStore(): DraftStore {
  const inner = memoryDraftStore()
  return { ...inner, write: async () => { throw new Error("Quota exceeded") } }
}

/** Mount the editor and wait until the file is open; hand back the view. */
async function mount(props: { readonly transport: FileEditorTransport; readonly store?: DraftStore; readonly resource?: FileEditorResource; readonly onShare?: (share: FileEditorShare) => void; readonly companion?: React.ReactNode; readonly carry?: { label: string; onDrag: (share: FileEditorShare, transfer: DataTransfer) => void; pick: (share: FileEditorShare) => void } }) {
  const store = props.store ?? memoryDraftStore()
  const resource = props.resource ?? focus
  const view = render(<FileEditor owner="s:w-extract" resource={resource} transport={props.transport} store={store} onShare={props.onShare} companion={props.companion} carry={props.carry} />)
  await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
  return { view, store, editor: editorOf(view.container) }
}

const editorOf = (container: HTMLElement): EditorView => {
  const editor = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement)
  if (editor === null) throw new Error("No CodeMirror view mounted")
  return editor
}

/** Type at the end of the doc, as a hand would. */
const type = (editor: EditorView, text: string) => {
  const at = editor.state.doc.length
  editor.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.type" })
}

const select = (editor: EditorView, from: number, to: number) => editor.dispatch({ selection: { anchor: from, head: to } })

/* ————— the file, opened ————— */

/** The status line's sentence alone. Beside it the row carries the caret's
 *  position readout (DK-03) and, after a refused write, a Retry press —
 *  neither is a word about the file. */
const statusWords = (view: ReturnType<typeof render>): string => view.getByRole("status").firstElementChild?.textContent ?? ""

describe("opening a file", () => {
  test("the field is a labelled multiline textbox described by the status line; the header prints the name, the saved word and the LSP word", async () => {
    const { view, editor } = await mount({ transport: fakeTransport().transport })
    const field = view.getByRole("textbox", { name: focus.path })
    expect(field.getAttribute("aria-multiline")).toBe("true")
    expect(field).toBe(editor.contentDOM)
    const status = view.getByRole("status")
    expect(field.getAttribute("aria-describedby")).toBe(status.id)
    expect(view.getByText("focus.tsx")).toBeDefined()
    expect(view.getByText("Saved").getAttribute("data-tone")).toBe("neutral")
    expect(view.getByText("LSP on")).toBeDefined()
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
    /* TSX is highlighted by the language, not by a fixed colour list. */
    expect(view.container.querySelectorAll(".cm-line span").length).toBeGreaterThan(0)
    expect((view.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("a transport without a language service says 'LSP off' and still edits", async () => {
    const { view, editor } = await mount({ transport: fakeTransport({ lsp: false }).transport })
    expect(view.getByText("LSP off").getAttribute("title")).toBe("No language service is configured for this file")
    type(editor, "x")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
  })

  test("a long line wraps inside the editor rather than scrolling it sideways", async () => {
    const { editor } = await mount({ transport: fakeTransport().transport })
    expect(editor.lineWrapping).toBe(true)
  })

  test("a companion stays a labelled region beside the editor, never a tab", async () => {
    const { view } = await mount({ transport: fakeTransport().transport, companion: <div>the board</div> })
    const board = view.getByRole("region", { name: "Board" })
    expect(within(board).getByText("the board")).toBeDefined()
    expect(view.queryByRole("tab")).toBeNull()
    expect(view.getByRole("region", { name: `Editor · ${focus.path}` })).toBeDefined()
  })

  test("under StrictMode's effect re-run the editor still opens, types and saves: the controller's life is the effect's, not the memo's", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const view = render(
      <StrictMode>
        <FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />
      </StrictMode>,
    )
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    await waitFor(() => expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n"))
    type(editor, "strict\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(fake.saves[0]!.input.text).toBe("const scope = 1\n// 😀 wide\nstrict\n")
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    view.unmount()
    /* The draft the effect's controller wrote is the one the store holds. */
    expect(await store.read(draftKeyOf(focus))).toBeNull()
  })

  test("every load the editor issues belongs to a controller it owns: one load per mount, plain or StrictMode, and each aborted on unmount", async () => {
    for (const strict of [false, true]) {
      const fake = fakeTransport()
      const editor = <FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={memoryDraftStore()} />
      const view = render(strict ? <StrictMode>{editor}</StrictMode> : editor)
      await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
      await turn()
      expect(fake.loads.map((load) => load.resource.path)).toEqual([focus.path])
      expect(fake.loads[0]!.signal.aborted).toBe(false)
      view.unmount()
      expect(fake.loads.every((load) => load.signal.aborted)).toBe(true)
      cleanup()
    }
  })

  test("the status line carries the caret's own readout beside its sentence — and what a selection covers, since the Share strip that used to say it is gone", async () => {
    const { view, editor } = await mount({ transport: fakeTransport().transport })
    const readout = () => view.container.querySelector("[data-file-editor-position]")?.textContent ?? null
    /* The document is `const scope = 1\n// 😀 wide\n`: offset 6 is the `s`
       of `scope`, the seventh column of the first line. */
    select(editor, 6, 6)
    await waitFor(() => expect(readout()).toBe("Ln 1, Col 7"))
    select(editor, 6, 21)
    await waitFor(() => expect(readout()).toBe("Ln 2, Col 6 · lines 1–2 selected"))
  })

  test("a file that cannot be read prints the reason in the status line", async () => {
    const view = render(<FileEditor owner="s:w-extract" resource={{ ...focus, path: "missing.ts" }} transport={fakeTransport().transport} store={memoryDraftStore()} />)
    await waitFor(() => expect(statusWords(view)).toBe("Could not open the file: No such file: missing.ts"))
  })
})

/* ————— typing, saving ————— */

describe("typing and saving", () => {
  test("typing turns the word unsaved and enables Save; ⌘S sends the buffer against the base revision; typing during the save stays unsaved", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    type(editor, "let x = 2\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    const save = view.getByRole("button", { name: "Save" }) as HTMLButtonElement
    expect(save.disabled).toBe(false)

    fireEvent.keyDown(editor.contentDOM, { key: "s", code: "KeyS", ctrlKey: true })
    if (fake.saves.length === 0) fireEvent.keyDown(editor.contentDOM, { key: "s", code: "KeyS", metaKey: true })
    expect(fake.saves).toHaveLength(1)
    expect(fake.saves[0]!.input).toEqual({ resource: focus, expectedRevision: "abcdef1234", text: "const scope = 1\n// 😀 wide\nlet x = 2\n" })
    await waitFor(() => expect(view.getByText("Saving…")).toBeDefined())
    expect(view.getByRole("button", { name: "Save" }).getAttribute("aria-busy")).toBe("true")

    type(editor, "let y = 3\n")
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
    await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nlet x = 2\nlet y = 3\n")

    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(fake.saves[1]!.input.expectedRevision).toBe("0123456789")
    fake.saves[1]!.answer.resolve({ kind: "saved", revision: "9999999999" })
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
  })

  test("the changed-line gutter marks clear when the save lands: the baseline moves without the document moving, and the marks move with it", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    const marked = () => view.container.querySelectorAll(".cm-tend-changed").length
    expect(marked()).toBe(0)

    type(editor, "let x = 2\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    await waitFor(() => expect(marked()).toBeGreaterThan(0))

    /* A successful save changes the text the file was read as and nothing
       else — no edit follows it — so the marks have to clear on that alone. */
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(marked()).toBe(0))
  })

  test("a conflict keeps the buffer, says so in red, and 'Reload saved' is the only way the newer copy replaces it", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    type(editor, "mine\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    fake.saves[0]!.answer.resolve({ kind: "conflict", saved: { revision: "aaaaaaa111", text: "theirs\n" } })
    await waitFor(() => expect(view.getByText("Conflict")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nmine\n")
    expect(view.getByRole("status").className).toContain("text-red")
    expect(view.getByRole("status").textContent).toContain("abcdef1 → aaaaaaa")
    expect((view.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(view.getByRole("button", { name: "Reload saved" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("theirs\n")
  })

  test("a failed save keeps the buffer and the reason; Discard is explicit", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    type(editor, "mine\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    fake.saves[0]!.answer.reject(new Error("The machine \"dev-brian\" is unreachable."))
    await waitFor(() => expect(view.getByText("Save failed")).toBeDefined())
    expect(editor.state.doc.toString()).toContain("mine")
    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
  })
})

/* ————— completion ————— */

describe("completion", () => {
  test("a request names the buffer's version, text and UTF-16 position; accepting inserts the item's exact range", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    type(editor, "// 😀 sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    /* The hand pauses: the editor asks. */
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    expect(fake.completions[0]!.request).toEqual({ resource: focus, version: 2, text: "const scope = 1\n// 😀 wide\n// 😀 sc", position: { line: 3, column: 8 } })
    expect(view.getByText("LSP…")).toBeDefined()
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 3, column: 6 }, end: { line: 3, column: 8 }, detail: "const" }] })
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label)).toEqual(["scope"]))
    await acceptWhenTaken(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n// 😀 scope")
    await waitFor(() => expect(view.getByText("LSP on")).toBeDefined())
  })

  test("typing while a completion is in flight cancels it: the daemon's signal aborts and its late reply lands nowhere", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    type(editor, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    type(editor, "o")
    await waitFor(() => expect(fake.completions[0]!.signal.aborted).toBe(true))
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 3, column: 0 }, end: { line: 3, column: 2 } }] })
    await turn()
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nsco")
    expect(currentCompletions(editor.state)).toEqual([])
  })

  test("a service that fails says 'LSP unavailable' with the reason and leaves typing and saving alone", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    startCompletion(editor)
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    fake.completions[0]!.answer.reject(new Error("TypeScript server exited"))
    await waitFor(() => expect(view.getByText("LSP unavailable")).toBeDefined())
    expect(view.getByText("LSP unavailable").getAttribute("title")).toBe("TypeScript server exited")
    expect(view.getByText("LSP unavailable").getAttribute("data-tone")).toBe("amber")
    type(editor, "still typing\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(fake.saves).toHaveLength(1)
  })

  test("unmounting aborts the completion in flight", async () => {
    const fake = fakeTransport()
    const { view, editor } = await mount({ transport: fake.transport })
    startCompletion(editor)
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    view.unmount()
    expect(fake.completions[0]!.signal.aborted).toBe(true)
  })
})

/* ————— the selection, shared ————— */

describe("sharing a selection", () => {
  test("selecting raises a bubble at the selection carrying one verb; it hands over the exact text, and there is no bar under the code", async () => {
    const shares: FileEditorShare[] = []
    const { view, editor } = await mount({ transport: fakeTransport().transport, onShare: (share) => shares.push(share) })
    /* The strip that used to stand under the code is gone (DK-03), and
       nothing stands in its place until there is a selection to act on. */
    expect(view.container.querySelector("[data-file-editor-selection]")).toBeNull()
    expect(view.container.querySelector("[data-file-editor-bubble]")).toBeNull()
    expect(view.queryByRole("button", { name: "Share" })).toBeNull()

    /* From 'scope' on line 1 through the emoji on line 2 — UTF-16 columns. */
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    /* One verb, and it says what it will take. */
    const bubble = view.container.querySelector("[data-file-editor-bubble]") as HTMLElement
    expect(within(bubble).getByText(/lines 1–2/)).toBeDefined()
    fireEvent.click(within(bubble).getByText(/lines 1–2/))
    expect(shares).toEqual([
      { owner: "s:w-extract", resource: focus, range: { start: { line: 1, column: 6 }, end: { line: 2, column: 5 } }, text: "scope = 1\n// 😀", provenance: { kind: "saved", revision: "abcdef1234" } },
    ])

    type(editor, "more\n")
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    fireEvent.click(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByText(/lines 1–2/))
    expect(shares[1]!.provenance).toEqual({ kind: "unsaved", version: 2, baseRevision: "abcdef1234", stored: true })
    expect(shares[1]!.text).toBe("scope = 1\n// 😀")
  })

  test("the bubble hides while the pointer is down — a drag under way has nothing over it — and hangs again once the pointer lets go (DK-03)", async () => {
    const { view, editor } = await mount({ transport: fakeTransport().transport, onShare: () => {} })
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    /* The press lands on the editor's content, as a drag starts. (CodeMirror's
       own press handling runs too and, with nothing painted, moves the
       selection; it stays a selection, which is all the bubble needs.) */
    fireEvent.mouseDown(editor.contentDOM)
    expect(view.container.querySelector("[data-file-editor-bubble]")).toBeNull()
    expect(editor.state.selection.main.empty).toBe(false)
    fireEvent.mouseUp(editor.contentDOM)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
  })

  test("the bubble's containing block is the editor's own box — a stage holding the editor alone, not the region around it (DK-03)", async () => {
    const { view, editor } = await mount({ transport: fakeTransport().transport, onShare: () => {} })
    select(editor, 6, 21)
    const bubble = await waitFor(() => {
      const held = view.container.querySelector("[data-file-editor-bubble]")
      expect(held).not.toBeNull()
      return held as HTMLElement
    })
    /* `anchorFor` measures against the editor's box; an `absolute` bubble
       hangs from its nearest positioned ancestor, so that ancestor must be
       a `relative` stage holding the editor and nothing that shifts the
       box's origin — positioned against the region, the bubble was off by
       the file tree's width beside the editor. */
    const stage = view.container.querySelector("[data-file-editor-stage]") as HTMLElement
    expect(stage).not.toBeNull()
    expect(stage.className.split(" ")).toContain("relative")
    expect(bubble.className.split(" ")).toContain("absolute")
    expect(bubble.parentElement).toBe(stage)
    expect(stage.contains(editor.dom)).toBe(true)
    expect(stage.contains(view.container.querySelector("[data-file-editor-status]"))).toBe(false)
    expect(stage.querySelector("header")).toBeNull()
  })
})

/* The reading behind the bubble: `anchorFor` on a painted view. happy-dom
   paints nothing, so the view is the slice `anchorFor` measures, with the
   selection's lines where CodeMirror would have put them: a 600px box at
   the viewport's top, the document starting 4px into it, 20px lines of ten
   characters, and — when asked for — a 40px lens line standing over line
   10 inside that line's block. */
describe("the bubble's anchor, read off the view", () => {
  const LENS_LINE = 10
  const painted = ({ from, to, head, lens = false }: { readonly from: number; readonly to: number; readonly head: number; readonly lens?: boolean }): MeasuredView => {
    const lineOf = (pos: number) => Math.floor(pos / 10)
    /* Document-relative, as CodeMirror's blocks are: the lens adds 40px to
       its line's block and pushes every later line down by as much. */
    const blockTop = (line: number) => line * 20 + (lens && line > LENS_LINE ? 40 : 0)
    return {
      state: { selection: { main: { empty: from === to, from, to, head } } },
      dom: { getBoundingClientRect: () => ({ top: 0, bottom: 600, left: 0, height: 600 }) },
      documentTop: 4,
      lineBlockAt: (pos) => ({ top: blockTop(lineOf(pos)), height: lens && lineOf(pos) === LENS_LINE ? 60 : 20 }),
      /* The text line itself, in the viewport: under the lens where there is one. */
      coordsAtPos: (pos) => {
        const line = lineOf(pos)
        const top = 4 + blockTop(line) + (lens && line === LENS_LINE ? 40 : 0)
        return { top, bottom: top + 20, left: 120 + (pos % 10) * 8 }
      },
    }
  }

  test("a selection over three lines that ended low hangs the bubble over its FIRST line's block, measured from the document's top — not over the head's line", () => {
    const view = painted({ from: 105, to: 125, head: 125 })
    /* Line 10's block stands at 204–224 in the viewport; the head's line
       (12) at 244–264. Hung from the head the bubble would sit on lines
       10–11: `bottom: 362` instead of `402`. */
    expect(anchorFor(view, 500)).toEqual({ x: 160, y: 402, above: true })
  })

  test("one that ended high hangs it under its LAST line's block", () => {
    const view = painted({ from: 105, to: 125, head: 125 })
    expect(anchorFor(view, 60)).toEqual({ x: 160, y: 270, above: false })
  })

  test("a block carries the widgets riding with its line: over a cued line the bubble clears the lens line standing over it, not just the text", () => {
    const view = painted({ from: 105, to: 108, head: 108, lens: true })
    /* The text of line 10 is painted at 244; its block, lens included,
       starts at 204 — and that is what the bubble clears. */
    expect(view.coordsAtPos(105)?.top).toBe(244)
    expect(anchorFor(view, 500)).toEqual({ x: 184, y: 402, above: true })
  })

  test("the head is the end the pointer let go at, whichever end that is; an empty selection has no anchor", () => {
    expect(anchorFor(painted({ from: 103, to: 125, head: 103 }), 60)?.x).toBe(144)
    expect(anchorFor(painted({ from: 103, to: 125, head: 125 }), 60)?.x).toBe(160)
    expect(anchorFor(painted({ from: 107, to: 107, head: 107 }))).toBeNull()
  })
})

/* DK-03: the bubble hangs at the selection and covers none of the selected
   text. happy-dom paints nothing, so the rule is proved on the arithmetic
   with the lines as CodeMirror would have painted them: a 600px box at the
   viewport's top, 20px lines. */
describe("the bubble's place", () => {
  const box = { top: 0, bottom: 600, left: 0, height: 600 }
  const line = (top: number) => ({ top, bottom: top + 20 })
  const headAt = (top: number) => ({ ...line(top), left: 120 })

  test("a selection of many lines that ended LOW gets the bubble over its FIRST line — not over the head, which is inside it", () => {
    const place = bubblePlace({ box, head: headAt(400), first: line(200), last: line(400), pointerY: 415 })
    /* `bottom: 406` clears the first line's top at 200 by the gap; hung at
       the head it would have been `bottom: 206`, sitting on lines 200–400. */
    expect(place).toEqual({ x: 120, y: 406, above: true })
  })

  test("one made upward, ending HIGH, gets the bubble under its LAST line", () => {
    const place = bubblePlace({ box, head: headAt(100), first: line(100), last: line(300), pointerY: 110 })
    expect(place).toEqual({ x: 120, y: 326, above: false })
  })

  test("a single line is its own first and last, so the head's own side is taken as before", () => {
    expect(bubblePlace({ box, head: headAt(100), first: line(100), last: line(100), pointerY: 110 })).toEqual({ x: 120, y: 126, above: false })
    expect(bubblePlace({ box, head: headAt(500), first: line(500), last: line(500), pointerY: 510 })).toEqual({ x: 120, y: 106, above: true })
  })

  test("a side without room gives way: a first line at the box's top edge, or scrolled off it, puts the bubble under the last", () => {
    /* Ended low, but the first line is at the top: nothing fits over it. */
    expect(bubblePlace({ box, head: headAt(400), first: line(10), last: line(400), pointerY: 415 })).toEqual({ x: 120, y: 426, above: false })
    /* Ended low, and the first line is not painted at all. */
    expect(bubblePlace({ box, head: headAt(400), first: null, last: line(400), pointerY: 415 })).toEqual({ x: 120, y: 426, above: false })
    /* Ended high, but the last line is past the box's foot: over the first. */
    expect(bubblePlace({ box, head: headAt(100), first: line(100), last: line(590), pointerY: 110 })).toEqual({ x: 120, y: 506, above: true })
    expect(bubblePlace({ box, head: headAt(100), first: line(100), last: null, pointerY: 110 })).toEqual({ x: 120, y: 506, above: true })
  })

  test("when the selection fills the box every place covers something, and the bubble sits at the box's edge on the pointer's side", () => {
    expect(bubblePlace({ box, head: headAt(560), first: line(10), last: line(570), pointerY: 570 })).toEqual({ x: 120, y: 6, above: true })
    expect(bubblePlace({ box, head: headAt(10), first: line(10), last: line(570), pointerY: 20 })).toEqual({ x: 120, y: 6, above: false })
  })

  test("without a pointer the head's own bottom says which half it ended in", () => {
    expect(bubblePlace({ box, head: headAt(400), first: line(200), last: line(400) })).toEqual({ x: 120, y: 406, above: true })
    expect(bubblePlace({ box, head: headAt(100), first: line(100), last: line(300) })).toEqual({ x: 120, y: 326, above: false })
  })

  test("no place is known for a head off the box or a box that has not painted", () => {
    expect(bubblePlace({ box, head: headAt(-40), first: line(-40), last: line(-40) })).toBeNull()
    expect(bubblePlace({ box, head: headAt(620), first: line(600), last: line(620) })).toBeNull()
    expect(bubblePlace({ box, head: null, first: null, last: null })).toBeNull()
    expect(bubblePlace({ box: { ...box, height: 0, bottom: 0 }, head: headAt(0), first: line(0), last: line(0) })).toBeNull()
  })
})

/* ————— an authored view reaches the editor through the served runtime ————— */

describe("the served tend/kit runtime", () => {
  test("an authored view imports the editor, the controller and the stores from tend/kit, and the published runtime answers the kit's own values", async () => {
    const names = ["FileEditor", "createFileEditorController", "memoryDraftStore", "webStorageDraftStore", "draftKey"]
    const root = mkdtempSync(join(tmpdir(), "tend-file-editor-view-"))
    const directory = join(root, "stations", "demo")
    mkdirSync(directory, { recursive: true })
    const viewPath = join(directory, "tend.view.tsx")
    writeFileSync(viewPath, [
      `import { ${names.join(", ")} } from "tend/kit"`,
      `export default function View() { return [${names.join(", ")}] }`,
    ].join("\n"))
    const built = await buildStationViewModule(viewPath)
    publishStationViewRuntime()
    const published = Reflect.get(globalThis, Symbol.for("tend.view.tend/kit")) as Record<string, unknown>
    for (const name of names) {
      expect(built).toContain(`runtime["${name}"]`)
      expect(published[name]).toBe((tendKit as Record<string, unknown>)[name])
    }
    expect(published.FileEditor).toBe(FileEditor)
  })
})

/* ————— a CRLF file keeps its endings through every boundary ————— */

describe("a CRLF file", () => {
  const crlf: FileEditorResource = { machine: "dev-brian", root: "monorepo", path: "apps/dashboard/windows.ts" }

  test("typing, saving and completing all speak the file's own line endings and UTF-16 columns", async () => {
    const fake = fakeTransport()
    fake.files.set(crlf.path, { revision: "crlf000001", text: "const a = 1\r\n// 😀 x\r\n" })
    const { view, editor } = await mount({ transport: fake.transport, resource: crlf })
    expect(editor.state.lineBreak).toBe("\r\n")

    type(editor, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(fake.saves[0]!.input.text).toBe("const a = 1\r\n// 😀 x\r\nsc")
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "crlf000002" })
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())

    /* The typing's own ask, in the file's endings. */
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    expect(fake.completions[0]!.request.text).toBe("const a = 1\r\n// 😀 x\r\nsc")
    expect(fake.completions[0]!.request.position).toEqual({ line: 3, column: 2 })
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 3, column: 0 }, end: { line: 3, column: 2 } }] })
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label)).toEqual(["scope"]))
    await acceptWhenTaken(editor)
    expect(editor.state.sliceDoc()).toBe("const a = 1\r\n// 😀 x\r\nscope")
    await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())

    /* A completion on the emoji line lands after the emoji, not inside it. */
    select(editor, editor.state.doc.line(2).to, editor.state.doc.line(2).to)
    startCompletion(editor)
    await waitFor(() => expect(fake.completions).toHaveLength(2))
    /* "// 😀 x" is seven UTF-16 units: the emoji counts two, so "x" is 6–7. */
    expect(fake.completions[1]!.request.position).toEqual({ line: 2, column: 7 })
    fake.completions[1]!.answer.resolve({ version: 3, items: [{ label: "xy", text: "xy", start: { line: 2, column: 6 }, end: { line: 2, column: 7 } }] })
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label)).toEqual(["xy"]))
    await acceptWhenTaken(editor)
    expect(editor.state.sliceDoc()).toBe("const a = 1\r\n// 😀 xy\r\nscope")
  })
})

/* ————— drafts across a remount, a store that refuses, a switch ————— */

describe("drafts", () => {
  test("an unsaved buffer survives a remount through the store and is announced as restored", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const first = await mount({ transport: fake.transport, store })
    type(first.editor, "kept\n")
    await waitFor(() => expect(statusWords(first.view)).toBe("Draft kept in memory only — a reload loses it."))
    first.view.unmount()

    const second = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />)
    await waitFor(() => expect(second.getByText("Unsaved · v2")).toBeDefined())
    expect(editorOf(second.container).state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nkept\n")
    expect(statusWords(second)).toBe("Restored an unsaved draft (v2) from memory.")
  })

  test("a store that refuses is said in red with Retry, and a switch to another file is refused rather than losing the buffer", async () => {
    const fake = fakeTransport()
    const store = refusingStore()
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    type(editor, "fragile\n")
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("Draft not stored: Quota exceeded. It lives only in this editor."))
    expect(view.getByRole("status").className).toContain("text-red")
    expect(within(view.getByRole("status")).getByRole("button", { name: "Retry" })).toBeDefined()

    view.rerender(<FileEditor owner="s:w-extract" resource={other} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("Unsaved changes to apps/dashboard/focus.tsx are not stored"))
    expect(view.getByText("focus.tsx")).toBeDefined()
    expect(editorOf(view.container).state.doc.toString()).toContain("fragile")
  })

  test("switching files with a stored draft keeps the draft; the other file opens clean", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    type(editorOf(view.container), "kept\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    view.rerender(<FileEditor owner="s:w-extract" resource={other} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByText("prefetch.ts")).toBeDefined())
    await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toBe("export const prefetch = true\n"))
    expect(view.getByText("Saved")).toBeDefined()
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    expect(editorOf(view.container).state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nkept\n")
  })
})

/* ————— the open's outcome, reported for the resource it was asked for ————— */

describe("onOpened", () => {
  test("reports opened, refused (the previous file stays open) and failed, each for the resource asked, and nothing for the seed", async () => {
    const fake = fakeTransport()
    const store = refusingStore()
    const reports: Array<{ path: string; kind: string }> = []
    const onOpened = ({ resource, outcome }: { resource: FileEditorResource; outcome: { kind: string } }) => reports.push({ path: resource.path, kind: outcome.kind })
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onOpened={onOpened} />)
    await waitFor(() => expect(reports).toEqual([{ path: focus.path, kind: "opened" }]))
    const editor = editorOf(view.container)
    type(editor, "fragile\n")
    await waitFor(() => expect(view.getByRole("status").textContent).toContain("Draft not stored"))
    select(editor, 0, 5)

    view.rerender(<FileEditor owner="s:w-extract" resource={other} transport={fake.transport} store={store} onOpened={onOpened} />)
    await waitFor(() => expect(reports[1]).toEqual({ path: other.path, kind: "refused" }))
    /* The buffer, its selection and the field's label are the first file's still. */
    expect(editorOf(view.container)).toBe(editor)
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([0, 5])
    expect(view.getByRole("textbox", { name: focus.path })).toBeDefined()

    view.rerender(<FileEditor owner="s:w-extract" resource={{ ...focus, path: "missing.ts" }} transport={fake.transport} store={store} onOpened={onOpened} />)
    await waitFor(() => expect(reports[2]).toEqual({ path: "missing.ts", kind: "refused" }))
    expect(reports).toHaveLength(3)
  })

  test("a file that cannot be read reports failed", async () => {
    const reports: string[] = []
    render(<FileEditor owner="s:w-extract" resource={{ ...focus, path: "missing.ts" }} transport={fakeTransport().transport} store={memoryDraftStore()} onOpened={({ outcome }) => reports.push(outcome.kind)} />)
    await waitFor(() => expect(reports).toEqual(["failed"]))
  })
})

/* ————— the status line after a refused switch ————— */

/** The reason the controller gives a switch away from a dirty buffer the store refused. */
const REFUSAL = "Unsaved changes to apps/dashboard/focus.tsx are not stored: save or discard them first"
const NOT_STORED = "Draft not stored: Quota exceeded. It lives only in this editor."
/** The draft's word once the memory-backed store holds the buffer. */
const KEPT = "Draft kept in memory only — a reload loses it."

/** A store that refuses every write while `gate.refusing` (a full storage)
 *  and keeps drafts once the gate is lifted — the refusing store with a
 *  way back. */
function gatedStore() {
  const inner = memoryDraftStore()
  const gate = { refusing: true }
  const store: DraftStore = {
    ...inner,
    write: async (key, record) => {
      if (gate.refusing) throw new Error("Quota exceeded")
      await inner.write(key, record)
    },
  }
  return { store, gate }
}

describe("the status line after a refused switch", () => {
  const status = (view: ReturnType<typeof render>): HTMLElement => view.getByRole("status")
  /** The status line's words alone — the first span, before any Retry press. */
  const line = (view: ReturnType<typeof render>): string => status(view).firstElementChild?.textContent ?? ""
  const saveButton = (view: ReturnType<typeof render>) => view.getByRole("button", { name: "Save" }) as HTMLButtonElement

  /** Mount focus.tsx over `store` with no language service, collecting
   *  each open's report; `ask` hands the editor another resource. */
  async function mountReporting(store: DraftStore) {
    const fake = fakeTransport({ lsp: false })
    const reports: Array<{ path: string; kind: string }> = []
    const onOpened = ({ resource, outcome }: { resource: FileEditorResource; outcome: { kind: string } }) => reports.push({ path: resource.path, kind: outcome.kind })
    const at = (resource: FileEditorResource) => <FileEditor owner="s:w-extract" resource={resource} transport={fake.transport} store={store} onOpened={onOpened} />
    const view = render(at(focus))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(reports).toEqual([{ path: focus.path, kind: "opened" }]))
    const editor = editorOf(view.container)
    await waitFor(() => expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n"))
    return { fake, reports, view, editor, ask: (resource: FileEditorResource) => view.rerender(at(resource)) }
  }

  /** A dirty buffer the store refused, then a switch the editor refuses,
   *  then the request withdrawn to the file the editor kept — what the
   *  pairing desk does on a refused open (its echo is refused too). Ends
   *  with the refusal standing on the status line. */
  async function refusedSwitch(store: DraftStore) {
    const h = await mountReporting(store)
    type(h.editor, "fragile\n")
    await waitFor(() => expect(line(h.view)).toBe(NOT_STORED))
    expect(within(status(h.view)).getByRole("button", { name: "Retry" })).toBeDefined()

    h.ask(other)
    await waitFor(() => expect(h.reports[1]).toEqual({ path: other.path, kind: "refused" }))
    await waitFor(() => expect(line(h.view)).toBe(REFUSAL))
    expect(status(h.view).className).toContain("text-red")
    expect(h.view.getByRole("textbox", { name: focus.path })).toBeDefined()

    h.ask(focus)
    await waitFor(() => expect(h.reports[2]).toEqual({ path: focus.path, kind: "refused" }))
    expect(h.reports).toHaveLength(3)
    expect(editorOf(h.view.container)).toBe(h.editor)
    expect(h.editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nfragile\n")
    expect(line(h.view)).toBe(REFUSAL)
    return h
  }

  test("with no switch refused, Retry stores the draft and the line follows it; a save leaves nothing to say", async () => {
    const { store, gate } = gatedStore()
    const h = await mountReporting(store)
    type(h.editor, "fragile\n")
    await waitFor(() => expect(line(h.view)).toBe(NOT_STORED))
    expect(status(h.view).className).toContain("text-red")

    gate.refusing = false
    fireEvent.click(within(status(h.view)).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(line(h.view)).toBe(KEPT))
    expect(status(h.view).className).toContain("text-muted")
    expect(within(status(h.view)).queryByRole("button", { name: "Retry" })).toBeNull()
    expect(await store.read(draftKeyOf(focus))).toMatchObject({ version: 2, text: "const scope = 1\n// 😀 wide\nfragile\n" })

    fireEvent.click(saveButton(h.view))
    expect(h.fake.saves).toHaveLength(1)
    h.fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
    await waitFor(() => expect(h.view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(line(h.view)).toBe(""))
    expect(status(h.view).className).toContain("text-muted")
    expect(h.reports).toHaveLength(1)
  })

  test("a refused switch's reason leaves the status line once Retry stores the draft: the line is the draft's word", async () => {
    const { store, gate } = gatedStore()
    const h = await refusedSwitch(store)

    gate.refusing = false
    fireEvent.click(within(status(h.view)).getByRole("button", { name: "Retry" }))

    /* Controls: the recovery itself succeeds — the store holds the buffer,
       Retry withdraws, the buffer is the same unsaved v2, nothing was
       opened again. */
    await waitFor(async () => expect(await store.read(draftKeyOf(focus))).toMatchObject({ version: 2, text: "const scope = 1\n// 😀 wide\nfragile\n" }))
    await waitFor(() => expect(within(status(h.view)).queryByRole("button", { name: "Retry" })).toBeNull())
    expect(h.view.getByText("Unsaved · v2")).toBeDefined()
    expect(editorOf(h.view.container)).toBe(h.editor)
    expect(h.reports).toHaveLength(3)

    /* The line is the draft's word now: the refusal's reason — "are not
       stored" — is no longer true. */
    await waitFor(() => expect(line(h.view)).toBe(KEPT))
    expect(status(h.view).className).not.toContain("text-red")
  })

  test("a refused switch's reason leaves the status line once the buffer is saved, and a later conflict is said instead of it", async () => {
    const { store } = gatedStore()
    const h = await refusedSwitch(store)

    fireEvent.click(saveButton(h.view))
    expect(h.fake.saves).toHaveLength(1)
    expect(h.fake.saves[0]!.input).toEqual({ resource: focus, expectedRevision: "abcdef1234", text: "const scope = 1\n// 😀 wide\nfragile\n" })
    h.fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })

    /* Controls: the save lands — the word is Saved, Save is disabled, the
       buffer stands, nothing was opened again. */
    await waitFor(() => expect(h.view.getByText("Saved")).toBeDefined())
    expect(saveButton(h.view).disabled).toBe(true)
    expect(h.editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nfragile\n")
    expect(h.reports).toHaveLength(3)

    /* A clean saved buffer has nothing to say. */
    await waitFor(() => expect(line(h.view)).toBe(""))
    expect(status(h.view).className).not.toContain("text-red")

    /* And a conflict after it is said, not masked (open v1 → typed v2 →
       saved, version kept → typed v3). */
    type(h.editor, "again\n")
    await waitFor(() => expect(h.view.getByText("Unsaved · v3")).toBeDefined())
    fireEvent.click(saveButton(h.view))
    expect(h.fake.saves).toHaveLength(2)
    expect(h.fake.saves[1]!.input.expectedRevision).toBe("0123456789")
    h.fake.saves[1]!.answer.resolve({ kind: "conflict", saved: { revision: "aaaaaaa111", text: "theirs\n" } })
    await waitFor(() => expect(h.view.getByText("Conflict")).toBeDefined())
    await waitFor(() => expect(line(h.view)).toContain("The saved file changed under this draft (0123456 → aaaaaaa)"))
    expect(status(h.view).className).toContain("text-red")
  })
})

/* ————— a transport that changes under the buffer ————— */

describe("a transport that changes under the buffer", () => {
  test("the buffer the store refused, its view and its selection stay; the LSP word follows the new transport; nothing is read again — plain or StrictMode", async () => {
    for (const strict of [false, true]) {
      const fake = fakeTransport()
      const store = refusingStore()
      const at = (transport: FileEditorTransport) => {
        const editor = <FileEditor owner="s:w-extract" resource={focus} transport={transport} store={store} />
        return strict ? <StrictMode>{editor}</StrictMode> : editor
      }
      const view = render(at(fake.transport))
      await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
      const editor = editorOf(view.container)
      type(editor, "fragile\n")
      await waitFor(() => expect(view.getByRole("status").textContent).toContain("Draft not stored: Quota exceeded. It lives only in this editor."))
      /* Typing asks the service once the hand pauses (CodeMirror's own
         100 ms): settled here, so the switch below is measured from a
         known count rather than racing that pause. */
      await waitFor(() => expect(fake.completions).toHaveLength(1))
      select(editor, 6, 21)

      const off = fakeTransport({ lsp: false })
      view.rerender(at(off.transport))
      await waitFor(() => expect(view.getByText("LSP off")).toBeDefined())
      expect(editorOf(view.container)).toBe(editor)
      expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nfragile\n")
      expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([6, 21])
      expect(view.getByText("Unsaved · v2")).toBeDefined()
      expect(view.getByRole("status").textContent).toContain("Draft not stored: Quota exceeded")
      expect(fake.loads).toHaveLength(1)
      expect(off.loads).toHaveLength(0)
      /* No service: the ask runs its course and reaches no transport — not
         the old one, whose one request is the typing's from before. */
      startCompletion(editor)
      expect(completionStatus(editor.state)).toBe("pending")
      await waitFor(() => expect(completionStatus(editor.state)).toBeNull())
      expect(fake.completions).toHaveLength(1)
      expect(view.getByText("LSP off")).toBeDefined()

      /* The service back: the same buffer is what it is asked about. */
      const on = fakeTransport()
      view.rerender(at(on.transport))
      await waitFor(() => expect(view.getByText("LSP on")).toBeDefined())
      expect(editorOf(view.container)).toBe(editor)
      startCompletion(editor)
      await waitFor(() => expect(on.completions).toHaveLength(1))
      expect(on.completions[0]!.request.text).toBe("const scope = 1\n// 😀 wide\nfragile\n")
      expect(on.loads).toHaveLength(0)
      /* Typing goes on; a save goes through the transport that stands now. */
      type(editor, "more\n")
      await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())
      fireEvent.click(view.getByRole("button", { name: "Save" }))
      expect(fake.saves).toHaveLength(0)
      expect(on.saves).toHaveLength(1)
      expect(on.saves[0]!.input.text).toBe("const scope = 1\n// 😀 wide\nfragile\nmore\n")
      view.unmount()
      cleanup()
    }
  })

  test("a completion in flight when the transport changes is cancelled, and its late reply lands nowhere", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    type(editor, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    await waitFor(() => expect(fake.completions).toHaveLength(1))
    expect(view.getByText("LSP…")).toBeDefined()

    const off = fakeTransport({ lsp: false })
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={off.transport} store={store} />)
    await waitFor(() => expect(view.getByText("LSP off")).toBeDefined())
    expect(fake.completions[0]!.signal.aborted).toBe(true)
    fake.completions[0]!.answer.resolve({ version: 2, items: [{ label: "scope", text: "scope", start: { line: 3, column: 0 }, end: { line: 3, column: 2 } }] })
    await turn()
    expect(currentCompletions(editor.state).map((item) => item.label)).toEqual([])
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nsc")
    expect(view.getByText("LSP off")).toBeDefined()
    expect(editorOf(view.container)).toBe(editor)
  })
})

/* ————— a read that failed, asked for again ————— */

describe("retry", () => {
  test("a new retry number opens the same resource again after a failed read and reports the outcome; the same number asks nothing more; a file that is open, clean or dirty, is never reloaded by it", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const reports: string[] = []
    const onOpened = ({ resource, outcome }: { resource: FileEditorResource; outcome: { kind: string } }) => reports.push(`${resource.path}:${outcome.kind}`)
    const late: FileEditorResource = { ...focus, path: "apps/dashboard/late.ts" }
    const at = (retry: number) => <FileEditor owner="s:w-extract" resource={late} transport={fake.transport} store={store} onOpened={onOpened} retry={retry} />
    const view = render(at(0))
    await waitFor(() => expect(statusWords(view)).toBe("Could not open the file: No such file: apps/dashboard/late.ts"))
    expect(reports).toEqual(["apps/dashboard/late.ts:failed"])
    expect(fake.loads).toHaveLength(1)

    /* The same number again: nothing more is asked. */
    view.rerender(at(0))
    await turn()
    expect(fake.loads).toHaveLength(1)
    expect(reports).toHaveLength(1)

    /* Still unreadable: the retry reads again, fails again, and says so. */
    view.rerender(at(1))
    await waitFor(() => expect(reports).toEqual(["apps/dashboard/late.ts:failed", "apps/dashboard/late.ts:failed"]))
    expect(fake.loads).toHaveLength(2)
    await waitFor(() => expect(statusWords(view)).toBe("Could not open the file: No such file: apps/dashboard/late.ts"))

    /* Readable now: the retry opens it. */
    fake.files.set(late.path, { revision: "late000001", text: "export const late = true\n" })
    view.rerender(at(2))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(reports).toHaveLength(3))
    expect(reports[2]).toBe("apps/dashboard/late.ts:opened")
    expect(fake.loads).toHaveLength(3)
    const editor = editorOf(view.container)
    await waitFor(() => expect(editor.state.doc.toString()).toBe("export const late = true\n"))
    await waitFor(() => expect(statusWords(view)).toBe(""))

    /* Open and clean: another number reloads nothing. */
    view.rerender(at(3))
    await turn()
    expect(fake.loads).toHaveLength(3)
    expect(reports).toHaveLength(3)

    /* Open and dirty: neither. */
    type(editor, "typed\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    view.rerender(at(4))
    await turn()
    expect(fake.loads).toHaveLength(3)
    expect(reports).toHaveLength(3)
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("export const late = true\ntyped\n")
    expect(view.getByText("Unsaved · v2")).toBeDefined()
  })
})

describe("refresh", () => {
  test("a new refresh number reads an open file again: an unchanged disk is nothing, a clean buffer takes what changed, a dirty one is shown the conflict; a failed open is left to retry", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const at = (refresh: number, resource: FileEditorResource = focus) => <FileEditor owner="s:w-extract" resource={resource} transport={fake.transport} store={store} refresh={refresh} />
    const view = render(at(0))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    expect(fake.loads).toHaveLength(1)

    /* The disk is as it was: read, compared, nothing said. */
    view.rerender(at(1))
    await waitFor(() => expect(fake.loads).toHaveLength(2))
    await turn()
    expect(view.getByText("Saved")).toBeDefined()

    /* A checkout changed it under a clean buffer: the buffer takes it. */
    fake.files.set(focus.path, { revision: "moved00001", text: "const scope = 2\n" })
    view.rerender(at(2))
    await waitFor(() => expect(editor.state.doc.toString()).toBe("const scope = 2\n"))
    expect(view.getByText("Saved")).toBeDefined()

    /* And under a dirty one: the typing stands, the conflict is said. */
    type(editor, "typed\n")
    await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())
    fake.files.set(focus.path, { revision: "moved00002", text: "const scope = 3\n" })
    view.rerender(at(3))
    await waitFor(() => expect(view.getByText("Reload saved")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("const scope = 2\ntyped\n")

    /* The same number again asks nothing. */
    const loads = fake.loads.length
    view.rerender(at(3))
    await turn()
    expect(fake.loads).toHaveLength(loads)

    /* A file that never opened has nothing to compare: that is retry's. */
    const late: FileEditorResource = { ...focus, path: "apps/dashboard/late.ts" }
    view.rerender(at(3, late))
    await waitFor(() => expect(statusWords(view)).toBe("Could not open the file: No such file: apps/dashboard/late.ts"))
    const failedLoads = fake.loads.length
    view.rerender(at(4, late))
    await turn()
    expect(fake.loads).toHaveLength(failedLoads)
  })
})

describe("the grammar and the preview", () => {
  test("a file is highlighted by its own name's grammar — TypeScript, Markdown, and one fetched on demand — and an unknown name is plain text", async () => {
    const fake = fakeTransport()
    fake.files.set("notes.md", { revision: "md00000001", text: "# Title\n\nSome *prose* with `code`.\n" })
    fake.files.set("data.json", { revision: "js00000001", text: "{ \"a\": 1 }\n" })
    fake.files.set("LICENSE", { revision: "tx00000001", text: "plain words\n" })
    const store = memoryDraftStore()
    const at = (path: string) => <FileEditor owner="s:w-extract" resource={{ ...focus, path }} transport={fake.transport} store={store} />
    const view = render(at(focus.path))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    expect(syntaxTree(editorOf(view.container).state).topNode.name).toBe("Script")

    view.rerender(at("notes.md"))
    await waitFor(() => expect(view.getByRole("textbox", { name: "notes.md" })).toBeDefined())
    await waitFor(() => expect(syntaxTree(editorOf(view.container).state).topNode.name).toBe("Document"))
    /* And a Markdown heading is one: the words are not TypeScript's. */
    expect(syntaxTree(editorOf(view.container).state).topNode.firstChild?.name).toBe("ATXHeading1")

    /* JSON's grammar is not in the bundle until a JSON file opens; it lands
       into the state that asked, and the buffer never moved for it. */
    view.rerender(at("data.json"))
    await waitFor(() => expect(view.getByRole("textbox", { name: "data.json" })).toBeDefined())
    await waitFor(() => expect(syntaxTree(editorOf(view.container).state).topNode.name).toBe("JsonText"))
    expect(editorOf(view.container).state.doc.toString()).toBe("{ \"a\": 1 }\n")

    view.rerender(at("LICENSE"))
    await waitFor(() => expect(view.getByRole("textbox", { name: "LICENSE" })).toBeDefined())
    expect(syntaxTree(editorOf(view.container).state).topNode.name).not.toBe("Script")
    expect(view.container.querySelector(".cm-line")?.textContent).toBe("plain words")
  })

  test("a Markdown file asked for as a preview reads as prose — the buffer as it stands — over an editor that stays mounted; source is one prop away, and a file that is not Markdown is always its source", async () => {
    const fake = fakeTransport()
    fake.files.set("notes.md", { revision: "md00000001", text: "# Title\n\n- [x] done\n- [ ] later\n\nSee [the kit](https://example.com) and [bad](javascript:alert(1)).\n\n| a | b |\n| - | - |\n| 1 | 2 |\n" })
    const store = memoryDraftStore()
    const at = (as: "source" | "preview", path = "notes.md") => <FileEditor owner="s:w-extract" resource={{ ...focus, path }} transport={fake.transport} store={store} view={as} />
    const view = render(at("preview"))
    await waitFor(() => expect(view.container.querySelector("[data-markdown-preview]")).not.toBeNull())
    const preview = view.container.querySelector("[data-markdown-preview]") as HTMLElement
    expect(within(preview).getByRole("heading", { level: 1 }).textContent).toBe("Title")
    expect(within(preview).getByRole("checkbox", { name: "done" }).hasAttribute("checked")).toBe(true)
    expect(within(preview).getByRole("checkbox", { name: "to do" }).hasAttribute("checked")).toBe(false)
    expect(within(preview).getByRole("link", { name: "the kit" }).getAttribute("href")).toBe("https://example.com")
    /* A scheme the kit does not follow is words, not a link. */
    expect(within(preview).queryByRole("link", { name: "bad" })).toBeNull()
    expect(within(preview).getByText("bad")).toBeDefined()
    expect(within(preview).getByRole("columnheader", { name: "a" })).toBeDefined()
    expect(within(preview).getByRole("cell", { name: "2" })).toBeDefined()
    /* The editor is there under it, hidden, its buffer intact. */
    const host = view.container.querySelector("[data-file-editor-host]") as HTMLElement
    expect(host.hidden).toBe(true)
    const editor = editorOf(view.container)
    type(editor, "\nTyped under the preview\n")
    await waitFor(() => expect(within(preview).getByText("Typed under the preview")).toBeDefined())

    view.rerender(at("source"))
    expect(view.container.querySelector("[data-markdown-preview]")).toBeNull()
    expect(host.hidden).toBe(false)
    expect(editorOf(view.container)).toBe(editor)

    /* TypeScript has no prose to read. */
    view.rerender(at("preview", focus.path))
    await waitFor(() => expect(view.getByRole("textbox", { name: focus.path })).toBeDefined())
    expect(view.container.querySelector("[data-markdown-preview]")).toBeNull()
    expect((view.container.querySelector("[data-file-editor-host]") as HTMLElement).hidden).toBe(false)
  })
})

/* ————— a reveal and a find: the caller's explicit requests, once each ————— */

describe("reveal and find", () => {
  const selection = (editor: EditorView) => [editor.state.selection.main.from, editor.state.selection.main.to]

  test("the agent's cue is a mark in the file: a wash on its lines, a lens line naming it, a ruler tick, one dismissal — and the human's selection can stand beside it", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const dismissed: number[] = []
    const marked: Array<{ nonce: string; applied: boolean }> = []
    const cue = { range: { start: { line: 1, column: 0 }, end: { line: 2, column: 5 } }, note: "this is the race", by: "agent" as const, nonce: "2026-09-06T10:00:00Z" }
    const at = (standing: typeof cue | undefined) => (
      <FileEditor
        owner="s:w-extract"
        resource={focus}
        transport={fake.transport}
        store={store}
        {...(standing === undefined ? {} : { cue: standing })}
        onCueDismissed={() => dismissed.push(1)}
        onCueMarked={(outcome) => marked.push(outcome)}
        onShare={() => {}}
      />
    )
    const view = render(at(cue))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())

    /* The wash is on the cued lines, and the lens line says whose it is and
       what it points at — in the agent's own words. */
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())
    const lens = view.container.querySelector("[data-file-editor-lens]") as HTMLElement
    expect(lens.textContent).toContain("The agent points at lines 1–2")
    expect(lens.textContent).toContain("this is the race")
    expect(view.container.querySelectorAll(".cm-tend-cue").length).toBeGreaterThan(0)
    /* Findable when it is scrolled off: a tick in a ruler beside the code. */
    expect(view.container.querySelector("[data-file-editor-ruler]")).not.toBeNull()

    /* Tapping the lens selects the cued range, so one bubble serves both. */
    const editor = editorOf(view.container)
    fireEvent.click(view.container.querySelector("[data-file-editor-lens-select]") as HTMLElement)
    expect(selection(editor)).toEqual([0, 21])

    /* The cue landed, and the editor said so once. */
    await waitFor(() => expect(marked).toEqual([{ nonce: "2026-09-06T10:00:00Z", applied: true }]))

    /* Exactly one place dismisses it: the lens line's own ×. It REPORTS —
       the cue is the host's standing state, so the mark leaves when the
       host drops it, the same rule a reveal follows. */
    fireEvent.click(view.container.querySelector("[data-file-editor-lens-dismiss]") as HTMLElement)
    expect(dismissed).toEqual([1])
    view.rerender(at(undefined))
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull())
    expect(view.container.querySelectorAll(".cm-tend-cue")).toHaveLength(0)
  })

  test("the standing cue survives a Discard: replacing the editor's state is not the host dismissing it", async () => {
    const dismissed: number[] = []
    const view = render(
      <FileEditor
        owner="s:w-extract"
        resource={focus}
        transport={fakeTransport().transport}
        store={memoryDraftStore()}
        cue={{ range: { start: { line: 1, column: 0 }, end: { line: 2, column: 5 } }, note: "this is the race", by: "agent", nonce: "standing" }}
        onCueDismissed={() => dismissed.push(1)}
      />,
    )
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())

    type(editorOf(view.container), "fragile\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())

    /* Discard hands the editor a fresh state, whose cue field is empty. The
       cue is still the host's and was never dismissed, so it is marked
       again rather than leaving a ruler tick pointing at nothing. */
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())
    expect(view.container.querySelectorAll(".cm-tend-cue").length).toBeGreaterThan(0)
    expect(dismissed).toEqual([])
  })

  test("the lens line's verbs answer a keyboard press: Enter and Space reach a focused button, which sends no mousedown", async () => {
    const dismissed: number[] = []
    const view = render(
      <FileEditor
        owner="s:w-extract"
        resource={focus}
        transport={fakeTransport().transport}
        store={memoryDraftStore()}
        cue={{ range: { start: { line: 1, column: 0 }, end: { line: 2, column: 5 } }, by: "agent", nonce: "keyboard" }}
        onCueDismissed={() => dismissed.push(1)}
      />,
    )
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())

    /* A native button turns Enter/Space into a click with no mousedown
       before it, and so does assistive technology. */
    const editor = editorOf(view.container)
    const chooseLines = view.container.querySelector("[data-file-editor-lens-select]") as HTMLButtonElement
    chooseLines.focus()
    fireEvent.click(chooseLines)
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([0, 21])

    const dismiss = view.container.querySelector("[data-file-editor-lens-dismiss]") as HTMLButtonElement
    dismiss.focus()
    fireEvent.click(dismiss)
    expect(dismissed).toEqual([1])
  })

  test("a reveal of whole LINES takes each one entire: a one-line request is a selection, not a caret, and the last line is not left out", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const at = (from: number, to: number, nonce: number) => ({
      resource: focus,
      range: { start: { line: from, column: 0 }, end: { line: to, column: 0 } },
      whole: true,
      nonce,
    })
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} reveal={at(1, 1, 1)} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    /* The doc is `const scope = 1\n// 😀 wide\n`: line 1 entire, not the
       caret at its head. */
    await waitFor(() => expect(editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)).toBe("const scope = 1"))

    /* And a span keeps its last line rather than stopping at its first
       column. */
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} reveal={at(1, 2, 2)} />)
    await waitFor(() => expect(editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)).toBe("const scope = 1\n// 😀 wide"))
  })

  test("a cue whose lines the file no longer has is reported, never guessed onto whatever stands there now", async () => {
    const marked: Array<{ nonce: string; applied: boolean }> = []
    const view = render(
      <FileEditor
        owner="s:w-extract"
        resource={focus}
        transport={fakeTransport().transport}
        store={memoryDraftStore()}
        cue={{ range: { start: { line: 9, column: 0 }, end: { line: 9, column: 4 } }, by: "agent", nonce: "gone" }}
        onCueMarked={(outcome) => marked.push(outcome)}
      />,
    )
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await waitFor(() => expect(marked).toEqual([{ nonce: "gone", applied: false }]))
    expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull()
    expect(view.container.querySelectorAll(".cm-tend-cue")).toHaveLength(0)
  })

  test("a reveal selects the range of the file it names once per nonce, never takes focus, waits for that file to be open, and reports a range the file no longer has", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const outcomes: Array<{ nonce: number; applied: boolean }> = []
    const onRevealed = (outcome: { nonce: number; applied: boolean }) => outcomes.push(outcome)
    const at = (resource: FileEditorResource, range: { start: { line: number; column: number }; end: { line: number; column: number } }, nonce: number) => ({ resource, range, nonce })
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onRevealed={onRevealed} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    const before = document.activeElement

    /* 'scope = 1\n// 😀' — the same range the share test selects by hand. */
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onRevealed={onRevealed} reveal={at(focus, { start: { line: 1, column: 6 }, end: { line: 2, column: 5 } }, 1)} />)
    await waitFor(() => expect(outcomes).toEqual([{ nonce: 1, applied: true }]))
    expect(selection(editor)).toEqual([6, 21])
    expect(document.activeElement).toBe(before)
    expect(document.activeElement).not.toBe(editor.contentDOM)

    /* The same nonce again applies nothing more. */
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onRevealed={onRevealed} reveal={at(focus, { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }, 1)} />)
    await turn()
    expect(outcomes).toHaveLength(1)
    expect(selection(editor)).toEqual([6, 21])

    /* A reveal naming the other file waits until that file is the one open. */
    view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onRevealed={onRevealed} reveal={at(other, { start: { line: 1, column: 7 }, end: { line: 1, column: 12 } }, 2)} />)
    await turn()
    expect(outcomes).toHaveLength(1)
    expect(selection(editor)).toEqual([6, 21])
    view.rerender(<FileEditor owner="s:w-extract" resource={other} transport={fake.transport} store={store} onRevealed={onRevealed} reveal={at(other, { start: { line: 1, column: 7 }, end: { line: 1, column: 12 } }, 2)} />)
    await waitFor(() => expect(outcomes).toEqual([{ nonce: 1, applied: true }, { nonce: 2, applied: true }]))
    const second = editorOf(view.container)
    expect(second.state.sliceDoc(7, 12)).toBe("const")
    expect(selection(second)).toEqual([7, 12])

    /* A range the file does not have (it changed since the cue) is reported, not guessed. */
    view.rerender(<FileEditor owner="s:w-extract" resource={other} transport={fake.transport} store={store} onRevealed={onRevealed} reveal={at(other, { start: { line: 9, column: 0 }, end: { line: 9, column: 4 } }, 3)} />)
    await waitFor(() => expect(outcomes[2]).toEqual({ nonce: 3, applied: false }))
    expect(selection(second)).toEqual([7, 12])
  })

  test("a find selects the next single-line match after the caret, wrapping, and reports 'index of matches'", async () => {
    const fake = fakeTransport()
    const store = memoryDraftStore()
    const found: Array<{ nonce: number; matches: number; index: number }> = []
    const onFound = (outcome: { nonce: number; matches: number; index: number }) => found.push(outcome)
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onFound={onFound} />)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const editor = editorOf(view.container)
    const find = (query: string, nonce: number) =>
      view.rerender(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={store} onFound={onFound} find={{ query, nonce }} />)

    find("SCOPE", 1)
    await waitFor(() => expect(found).toEqual([{ nonce: 1, matches: 1, index: 1 }]))
    expect(editor.state.sliceDoc(...(selection(editor) as [number, number]))).toBe("scope")

    /* 'e' sits at 10 (scope) and at 25 (wide, after the two-unit emoji). */
    find("e", 2)
    await waitFor(() => expect(found[1]).toEqual({ nonce: 2, matches: 2, index: 1 }))
    expect(selection(editor)).toEqual([10, 11])
    find("e", 3)
    await waitFor(() => expect(found[2]).toEqual({ nonce: 3, matches: 2, index: 2 }))
    expect(selection(editor)).toEqual([25, 26])
    find("e", 4)
    await waitFor(() => expect(found[3]).toEqual({ nonce: 4, matches: 2, index: 1 }))
    expect(selection(editor)).toEqual([10, 11])

    find("nowhere", 5)
    await waitFor(() => expect(found[4]).toEqual({ nonce: 5, matches: 0, index: 0 }))
    expect(selection(editor)).toEqual([10, 11])
    find("", 6)
    await waitFor(() => expect(found[5]).toEqual({ nonce: 6, matches: 0, index: 0 }))
  })
})

describe("a host that draws the header itself", () => {
  test("chrome=host prints no header; the header's truths reach the host, and its verbs are the kit's", async () => {
    const statuses: FileEditorStatus[] = []
    const fake = fakeTransport()
    const view = render(<FileEditor owner="s:w-extract" resource={focus} transport={fake.transport} store={memoryDraftStore()} chrome="host" onStatus={(status) => statuses.push(status)} />)
    await waitFor(() => expect(statuses.at(-1)?.saved.word).toBe("Saved"))
    expect(view.container.querySelector("[data-file-editor-header]")).toBeNull()
    expect(view.queryByText("Saved")).toBeNull()
    expect(view.queryByRole("button", { name: "Save" })).toBeNull()
    expect(statuses.at(-1)).toMatchObject({ resource: focus, dirty: false, conflict: false, saving: false, ready: true, completion: { word: "LSP on" } })

    type(editorOf(view.container), "x")
    await waitFor(() => expect(statuses.at(-1)?.dirty).toBe(true))
    expect(statuses.at(-1)?.saved.word).toMatch(/^Unsaved/)

    statuses.at(-1)!.save()
    await waitFor(() => expect(fake.saves).toHaveLength(1))
    fake.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
    await waitFor(() => expect(statuses.at(-1)?.saved.word).toBe("Saved"))
    expect(statuses.at(-1)?.dirty).toBe(false)
  })
})

/* ————— the iPad (DK-06) ————— */

describe("the system edit menu", () => {
  /** A host standing in for the iOS shell's: it keeps what it was last
   *  offered, exactly as the native one does. */
  const fakeMenu = () => {
    const offered: Array<readonly EditMenuItem[]> = []
    let held: readonly EditMenuItem[] = []
    const remove = installEditMenu({
      offer: (items) => {
        held = items
        offered.push(items)
      },
      withdraw: () => {
        held = []
        offered.push([])
      },
    })
    /* Installing and removing a host is a React update like any other. */
    return { offered, uninstall: () => act(remove), items: () => held }
  }

  test("where the system's menu carries our verbs, we draw no bubble — and the verbs are the bubble's, in the same words", async () => {
    const shares: FileEditorShare[] = []
    const carried: FileEditorShare[] = []
    const menu = fakeMenu()
    try {
      const { view, editor } = await mount({
        transport: fakeTransport().transport,
        onShare: (share) => shares.push(share),
        carry: { label: "Add these lines to the board", onDrag: () => {}, pick: (share) => carried.push(share) },
      })
      editor.focus()
      select(editor, 6, 21)
      await waitFor(() => expect(menu.items()).toHaveLength(3))
      /* Never both: two menus over one selection is the whole failure the
         decision avoids. */
      expect(view.container.querySelector("[data-file-editor-bubble]")).toBeNull()
      expect(menu.items().map((item) => [item.id, item.title, item.disabled === true])).toEqual([
        ["share", "Put these lines in the conversation", false],
        ["carry", "Add these lines to the board", false],
        /* Present and refused, as the bubble has it. */
        ["link", "Copy link", true],
      ])

      /* The item does what the bubble's press does, down to the provenance. */
      menu.items()[0]!.run()
      expect(shares).toEqual([
        { owner: "s:w-extract", resource: focus, range: { start: { line: 1, column: 6 }, end: { line: 2, column: 5 } }, text: "scope = 1\n// 😀", provenance: { kind: "saved", revision: "abcdef1234" } },
      ])
      menu.items()[1]!.run()
      expect(carried).toEqual(shares)

      /* The selection goes, and the verbs go with it. */
      select(editor, 6, 6)
      await waitFor(() => expect(menu.items()).toHaveLength(0))
    } finally {
      menu.uninstall()
    }
  })

  /* The verbs read the selection when they are PRESSED, not when they were
     offered: two selections on the same lines differ in their columns, and
     an item that closed over the first would hand over the wrong text. */
  test("a second selection on the same lines is the one the verb acts on", async () => {
    const shares: FileEditorShare[] = []
    const menu = fakeMenu()
    try {
      const { editor } = await mount({ transport: fakeTransport().transport, onShare: (share) => shares.push(share) })
      editor.focus()
      select(editor, 6, 21)
      await waitFor(() => expect(menu.items()).toHaveLength(2))
      /* Settled, the way a hand's second selection is before it can reach
         the menu: the verbs are the same objects, and read the new range. */
      await act(async () => select(editor, 0, 15))
      menu.items()[0]!.run()
      expect(shares).toHaveLength(1)
      expect(shares[0]!.text).toBe("const scope = 1")
      expect(shares[0]!.range).toEqual({ start: { line: 1, column: 0 }, end: { line: 1, column: 15 } })
    } finally {
      menu.uninstall()
    }
  })

  /* Review (#119): the system's edit menu is ONE menu, shared by every
     editable on the page. CodeMirror keeps its range after the caret leaves
     — right for the bubble, which hangs at the lines it names — so the verbs
     were still offered while the hand was selecting in the composer, and the
     native side would have put them on that selection's menu. */
  test("the verbs are withdrawn when the caret leaves the editor, and offered again when it comes back", async () => {
    const menu = fakeMenu()
    try {
      const { view, editor } = await mount({ transport: fakeTransport().transport, onShare: () => {} })
      const elsewhere = document.createElement("input")
      document.body.append(elsewhere)

      editor.focus()
      select(editor, 6, 21)
      await waitFor(() => expect(menu.items()).toHaveLength(2))

      /* Another field takes the caret. The editor still HAS the range —
         the bubble would still hang at those lines — but the selection the
         system menu is about is no longer ours. */
      await act(async () => {
        editor.contentDOM.dispatchEvent(new window.Event("blur"))
        elsewhere.focus()
      })
      await waitFor(() => expect(menu.items()).toHaveLength(0))
      expect(editor.hasFocus).toBe(false)

      await act(async () => editor.focus())
      await waitFor(() => expect(menu.items()).toHaveLength(2))
      elsewhere.remove()
      /* And the bubble is not what changed: the range is the same one. */
      expect(view.container.querySelector("[data-file-editor-bubble]")).toBeNull()
    } finally {
      menu.uninstall()
    }
  })

  test("with the host taken away the desktop's bubble is what stands again", async () => {
    const menu = fakeMenu()
    const { view, editor } = await mount({ transport: fakeTransport().transport, onShare: () => {} })
    editor.focus()
    select(editor, 6, 21)
    await waitFor(() => expect(menu.items()).toHaveLength(2))
    expect(view.container.querySelector("[data-file-editor-bubble]")).toBeNull()
    menu.uninstall()
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
  })
})

describe("the lens line under a finger", () => {
  afterEach(() => setScreenWidth(1440))

  test("an iPad's editor wears the touch mark, and the mark is what makes the lens line and its verbs 44px", async () => {
    setScreenWidth(1024, 768)
    const { view } = await mount({ transport: fakeTransport().transport })
    const editor = view.container.querySelector(".cm-editor") as HTMLElement
    expect(editor.classList.contains("cm-tend-touch")).toBe(true)
    /* The rule itself, in the sheet CodeMirror injected: a class nothing
       reads would prove nothing. */
    const sheets = [...document.querySelectorAll("style")].map((style) => style.textContent ?? "").join("\n")
    const rule = sheets.split("}").find((block) => block.includes("cm-tend-touch") && block.includes("cm-tend-lens") && !block.includes("button"))
    expect(rule).toContain("min-height: 44px")
    const verbs = sheets.split("}").find((block) => block.includes("cm-tend-touch") && block.includes("cm-tend-lens button"))
    expect(verbs).toContain("min-height: 44px")
    expect(verbs).toContain("min-width: 44px")
  })

  test("a desk's editor does not: 44px targets are the finger's, not everyone's", async () => {
    const { view } = await mount({ transport: fakeTransport().transport })
    expect((view.container.querySelector(".cm-editor") as HTMLElement).classList.contains("cm-tend-touch")).toBe(false)
  })
})
