
import "../../../testing/test-dom"
import { setScreenWidth } from "../../../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useEffect, useState, type ReactNode, type ComponentType } from "react"
import { act, cleanup, fireEvent, render, renderOnIO, waitFor, within } from "../../../../../../packages/renderer/test-support/render"

import { BOARD_CARD_DRAG_TYPE, cardKindType } from "tend/kit"
import { acceptCompletion, currentCompletions, startCompletion } from "@codemirror/autocomplete"
import { EditorView } from "@codemirror/view"

import { memoryDraftStore, type DeskProps, type DraftStore, type RegionLayout, type RegionStage, type ConversationToolBodyProps } from "tend/kit"
import {
  FIRST_DESK,
  openInArrangement,
  restoreArrangement,
  settleFile,
  settleLayout,
  writeArrangement,
  type DeskArrangement,
} from "../lib/desk-arrangement"

import { grepFiles } from "../lib/grep-output"
import { NO_FILES, WorkerDesk, decodeCompleteAnswer, decodeListAnswer, decodeSaveAnswer, fileBlockOf } from "./worker-desk"
import { TEND_FILE_HEADER, type DeskFiles, type DeskLsp, type DeskReveal, type FilesListEntry } from "../lib/desk-types"
import type { Card } from "../lib/card"

type DeskDraw = {
  readonly roots: readonly { readonly name: string; readonly label: string }[]
  readonly lsp: DeskLsp
  readonly reveal: Readonly<Record<string, DeskReveal>>
  readonly treeMoved?: Readonly<Record<string, string>>
}
const EMPTY_DESK_DRAW: DeskDraw = { roots: [], lsp: { kind: "off", reason: "The station has not drawn yet." }, reveal: {} }

afterEach(cleanup)
afterEach(() => setScreenWidth(1440))
afterEach(() => window.localStorage.clear())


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

type Call = { readonly action: string; readonly input: Record<string, unknown> }

function fakeDaemon() {
  const files = new Map<string, { revision: string; text: string }>([
    ["apps/dashboard/focus.tsx", { revision: "abcdef1234", text: "const scope = 1\n// 😀 wide\n" }],
    ["apps/dashboard/prefetch.ts", { revision: "fedcba9876", text: "export const prefetch = true\n" }],
    ["apps/dashboard/nested/deep/proof.ts", { revision: "fedcba1234", text: "export const proof = true\n" }],
    ["README.md", { revision: "1111111111", text: "# readme\n" }],
  ])
  const folders: Record<string, FilesListEntry[]> = {
    "": [
      { name: "apps", kind: "directory" },
      { name: "README.md", kind: "file", bytes: 9 },
      { name: "link", kind: "link" },
    ],
    apps: [{ name: "dashboard", kind: "directory" }, { name: "locked", kind: "directory" }],
    "apps/dashboard": [
      { name: "focus.tsx", kind: "file" },
      { name: "prefetch.ts", kind: "file" },
      { name: "ghost.ts", kind: "file" },
      { name: "nested", kind: "directory" },
    ],
    "apps/dashboard/nested": [{ name: "deep", kind: "directory" }],
    "apps/dashboard/nested/deep": [{ name: "proof.ts", kind: "file" }],
  }
  const calls: Call[] = []
  const saves: Array<{ readonly input: Record<string, unknown>; readonly answer: Deferred<object> }> = []
  const completions: Array<{ readonly input: Record<string, unknown>; readonly answer: Deferred<object> }> = []
  const documents = new Map<string, { readonly version: number; readonly text: string }>()
  let truncated = false
  let partialIndex = false
  let status: object = { kind: "git", branch: "main", head: "0123456789abcdef0123456789abcdef01234567", changes: [], truncated: false, fingerprint: "clean" }
  const dispatch = async (action: string, input: object): Promise<object> => {
    const record = input as Record<string, unknown>
    calls.push({ action, input: record })
    switch (action) {
      case "filesStatus":
        return status
      case "filesIndex":
        {
          const paths = Object.keys(Object.fromEntries(files)).sort()
          const directories = new Set(paths.flatMap((path) => {
            const parts = path.split("/")
            return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"))
          }))
          const rows: { path: string; kind: "directory" | "file" }[] = [...directories].map((path) => ({ path, kind: "directory" }))
          rows.push(...paths.map((path) => ({ path, kind: "file" as const })))
          const partialReasons = partialIndex ? [{ kind: "row-limit" as const }] : []
          return { rows, paths, partialReasons, truncated: partialIndex, source: "walk" }
        }
      case "filesGrep":
        return grepFiles([...files].map(([path, file]) => [path, file.text] as const), record.query as string)
      case "filesSymbols": {
        const query = (record.query as string).toLowerCase()
        const known = [
          { name: "scope", kind: "constant", path: "apps/dashboard/focus.tsx", line: 1, column: 6 },
          { name: "prefetch", kind: "constant", path: "apps/dashboard/prefetch.ts", line: 1, column: 13 },
        ]
        return { symbols: known.filter((symbol) => symbol.name.includes(query)), truncated: false, anchor: record.anchorPath }
      }
      case "filesList": {
        const path = record.path as string
        if (path === "apps/locked") throw new Error("Cannot list apps/locked: permission denied")
        const entries = folders[path]
        if (entries === undefined) throw new Error(`No such folder: ${path}`)
        return { root: record.root, path, entries, truncated: truncated && path === "apps/dashboard", limit: 500 }
      }
      case "filesRead": {
        const file = files.get(record.path as string)
        if (file === undefined) throw new Error(`No such file: ${String(record.path)}`)
        return file
      }
      case "filesSave": {
        const answer = deferred<object>()
        saves.push({ input: record, answer })
        return answer.promise
      }
      case "filesComplete": {
        const key = [record.sessionId, record.editorId, record.root, record.path].map(String).join("/")
        const version = record.version as number
        const text = record.text as string
        const last = documents.get(key)
        if (last !== undefined && (version < last.version || (version === last.version && text !== last.text))) {
          throw new Error(`Completion version ${version} is stale for ${key}`)
        }
        documents.set(key, { version, text })
        const answer = deferred<object>()
        completions.push({ input: record, answer })
        return answer.promise
      }
      default:
        throw new Error(`No such action: ${action}`)
    }
  }
  return { dispatch, calls, saves, completions, files, truncate: () => (truncated = true), partialIndex: () => (partialIndex = true), setStatus: (next: object) => (status = next), of: (action: string) => calls.filter((call) => call.action === action) }
}

function refusingStore(): DraftStore {
  const inner = memoryDraftStore()
  return { ...inner, write: async () => { throw new Error("Quota exceeded") } }
}

function FakeConversation({ sessionId, attach, composerLead }: { readonly sessionId: string; readonly attach?: () => string | null; readonly composerLead?: ReactNode }) {
  const [read, setRead] = useState<string[]>([])
  return (
    <div data-conversation={sessionId}>
      <div data-transcript="">the words so far</div>
      {

}
      {composerLead === undefined ? null : <div data-composer-lead="">{composerLead}</div>}
      {
}
      <div data-composer="">
        <textarea aria-label="Message" rows={1} />
      </div>
      <button type="button" onClick={() => setRead((held) => [...held, attach?.() ?? "(nothing)"])}>
        Send
      </button>
      <button
        type="button"
        onClick={() => {
          const block = attach?.() ?? "(nothing)"
          setRead((held) => [...held, `refused:${block}`])
        }}
      >
        Send refused
      </button>
      {read.map((block, index) => (
        <pre key={index} data-sent="">
          {block}
        </pre>
      ))}
    </div>
  )
}

const boardPlaced: Array<unknown> = []
function FakeBoards({
  address,
  boardId,
  place,
  onOpenCard,
  reachOf,
}: {
  readonly address: { readonly session: string } | { readonly station: string }
  readonly boardId?: string
  readonly place?: { readonly card: unknown; readonly nonce: number }
  readonly onOpenCard?: (card: { readonly machine: string; readonly root: string; readonly path: string; readonly range?: { readonly from: number; readonly to: number } }) => void
  readonly reachOf?: (source: { readonly machine: string; readonly root: string; readonly path: string }) => "here" | "away" | "gone"
}) {
  useEffect(() => {
    if (place !== undefined) boardPlaced.push(place.card)
  }, [place?.nonce])
  return (
    <div data-boards={JSON.stringify(address)} data-board-id={boardId}>
      <button type="button" onClick={() => onOpenCard?.({ machine: "dev-example", root: "monorepo", path: "apps/dashboard/prefetch.ts", range: { from: 2, to: 3 } })}>
        press the card
      </button>
      { }
      <button type="button" onClick={() => onOpenCard?.({ machine: "far-box", root: "monorepo", path: "apps/dashboard/prefetch.ts" })}>
        press the card on another machine
      </button>
      {
}
      <span data-card-reach={reachOf?.({ machine: "far-box", root: "monorepo", path: "apps/dashboard/prefetch.ts" })} />
      <span data-card-reach-here={reachOf?.({ machine: "dev-example", root: "monorepo", path: "apps/dashboard/prefetch.ts" })} />
    </div>
  )
}

const pi = {
  id: "sess-a1",
  callsign: "called-sess-a1",
  displayName: "Extract",
  alive: true,
  machine: "dev-example",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 },
}
const { conversation: _piConversation, ...piFacts } = pi
const shell = { ...piFacts, id: "sess-b2", callsign: "called-sess-b2", displayName: "Shell", alive: false }

const SEARCH_WAIT = 250

const draw = (over: Partial<DeskDraw> = {}): DeskDraw => ({ roots: [{ name: "monorepo", label: "Monorepo" }], lsp: { kind: "on" }, reveal: {}, ...over })

const stageOf = (opened: Array<{ readonly key: string; readonly how: string | undefined }>, key: string | null = null): RegionStage => ({
  key,
  open: (which, how) => opened.push({ key: which, how }),
  close: () => opened.push({ key: "(closed)", how: undefined }),
})

const editorOf = (container: HTMLElement): EditorView => {
  const editor = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement)
  if (editor === null) throw new Error("No CodeMirror view mounted")
  return editor
}
const type = (editor: EditorView, text: string) => {
  const at = editor.state.doc.length
  editor.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.type" })
}
const paste = (editor: EditorView, text: string) => {
  const at = editor.state.doc.length
  editor.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: "input.paste" })
}
const select = (editor: EditorView, from: number, to: number) => editor.dispatch({ selection: { anchor: from, head: to } })
const selection = (editor: EditorView) => [editor.state.selection.main.from, editor.state.selection.main.to]
const sent = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll("[data-sent]")].map((node) => node.textContent)
const filesStatus = (view: ReturnType<typeof render>) => view.container.querySelector("[data-desk-files-status]")!.textContent
const editorStatus = (view: ReturnType<typeof render>) => view.container.querySelector("[data-file-editor-status]")!.firstElementChild!.textContent
const attached = (view: ReturnType<typeof render>) => {
  const card = view.container.querySelector("[data-desk-attached]")
  return card === null ? null : [...card.children].map((line) => line.textContent).join(" · ")
}
const pathBar = (view: ReturnType<typeof render>) => view.container.querySelector("[data-desk-path-bar]") as HTMLElement | null
const editorHeader = pathBar
const completionWord = (view: ReturnType<typeof render>, word: string) => view.getByText(word)
const noCompletionWord = (view: ReturnType<typeof render>, word: string) => {
  const header = editorHeader(view)
  return header === null ? null : within(header).queryByText(word)
}
const openFind = (view: ReturnType<typeof render>) => {
  fireEvent.click(view.getByRole("button", { name: "Find in file" }))
  return view.getByRole("searchbox", { name: "Find in file" }) as HTMLInputElement
}


const deskFacts = (region: DeskDraw | null, sessions: readonly { readonly id: string }[]) => {
  const drawn = region ?? EMPTY_DESK_DRAW
  const first = drawn.roots[0]
  const entry: DeskFiles | undefined = first === undefined ? undefined : { root: first.name, label: first.label, lsp: drawn.lsp }
  return {
    files: entry === undefined ? {} : Object.fromEntries(sessions.map((session) => [session.id, entry])),
    reveal: drawn.reveal,
    ...(drawn.treeMoved === undefined ? {} : { treeMoved: drawn.treeMoved }),
  }
}

type Mounted = DeskProps<DeskDraw, Card>

const FILE_AND_CHAT: DeskArrangement = {
  opened: ["files", "chat"],
  layout: { sizes: { files: 6, chat: 3 }, tucked: [] },
}

const left = <S extends Mounted["sessions"][number]>(session: S, arrangement: DeskArrangement): S => ({
  ...session,
  desk: writeArrangement(arrangement),
})

const tuckedIn = (arrangement: DeskArrangement, key: string): DeskArrangement =>
  settleLayout(arrangement, {
    sizes: arrangement.layout.sizes,
    tucked: [...arrangement.layout.tucked, key],
  })

function mountDesk({
  daemon,
  region = draw(),
  staged = pi.id,
  sessions = [pi, shell],
  desk = FILE_AND_CHAT,
  opened = [],
  drafts,
  arrangement,
  onArrangement,
  rememberDesk,
  boards,
  toolBody,
  crumb,
  active,
  renameSession,
  Conversation = FakeConversation,
}: {
  readonly crumb?: (_session: unknown, label: string | undefined) => string
  readonly toolBody?: ComponentType<ConversationToolBodyProps>
  readonly Conversation?: Mounted["Conversation"]
  readonly daemon: ReturnType<typeof fakeDaemon>
  readonly region?: DeskDraw
  readonly staged?: string
  readonly sessions?: Mounted["sessions"]
  readonly desk?: DeskArrangement | null
  readonly opened?: Array<{ readonly key: string; readonly how: string | undefined }>
  readonly drafts?: DraftStore
  readonly arrangement?: DeskArrangement
  readonly onArrangement?: (next: DeskArrangement) => void
  readonly rememberDesk?: (session: string, desk: string | null) => void
  readonly boards?: null
  readonly active?: boolean
  readonly renameSession?: (id: string, name: string) => Promise<void>
}) {
  const remembering = (on: string): Mounted["sessions"] =>
    desk === null
      ? sessions
      : sessions.map((session) =>
          session.id === on ? { ...session, desk: writeArrangement(desk) } : session,
        )
  const props: Mounted = {
    draw: region,
    sessions: remembering(staged),
    frame: null,
    dispatch: daemon.dispatch,
    stage: stageOf(opened, staged),
    staged,
    Conversation,
    ...(boards === null ? {} : { Boards: FakeBoards }),
  }
  const extra = {
    ...(crumb === undefined ? {} : { crumb }),
    ...(toolBody === undefined ? {} : { toolBody }),
    ...(drafts === undefined ? {} : { drafts }),
    ...(arrangement === undefined ? {} : { arrangement }),
    ...(onArrangement === undefined ? {} : { onArrangement }),
    ...(rememberDesk === undefined ? {} : { rememberDesk }),
    ...(active === undefined ? {} : { active }),
  }
  type Over = Partial<Mounted> & { readonly arrangement?: DeskArrangement }
  const mount = (over: Over) => {
    const merged = {
      ...props,
      ...(over.staged === undefined || over.sessions !== undefined
        ? {}
        : { sessions: remembering(over.staged) }),
      ...over,
    }
    const arranged = {
      ...extra,
      ...(renameSession === undefined ? {} : { renameSession }),
      ...(over.arrangement === undefined ? {} : { arrangement: over.arrangement }),
      ...(over.active === undefined ? {} : { active: over.active }),
    }
    return <WorkerDesk {...merged} {...deskFacts(merged.draw, merged.sessions)} {...arranged} />
  }
  const { view, advance } = renderOnIO(mount({}))
  return { view, props, advance, rerender: (next: Over) => view.rerender(mount(next)) }
}

const shareSelection = (view: ReturnType<typeof render>) => {
  const bubble = view.container.querySelector("[data-file-editor-bubble]") as HTMLElement
  if (bubble === null) throw new Error("no selection bubble")
  fireEvent.click(within(bubble).getByText(/^lines? /))
}

const revealCue = (view: ReturnType<typeof render>) =>
  fireEvent.click(view.getByRole("button", { name: /^Reveal the agent's lines/ }))

async function openFocus(view: ReturnType<typeof render>): Promise<EditorView> {
  fireEvent.click(await view.findByRole("button", { name: "apps" }))
  fireEvent.click(await view.findByRole("button", { name: "dashboard" }))
  fireEvent.click(await view.findByRole("button", { name: "focus.tsx" }))
  await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
  await waitFor(() => expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true"))
  return editorOf(view.container)
}



describe("the desk", () => {
  test("stands its regions at once — labelled, never a tab — hands the session to the shell's two slots, and the board arrives by its door", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.queryByRole("tab")).toBeNull()
    expect(view.container.querySelector("[data-boards]")!.getAttribute("data-boards")).toBe(JSON.stringify({ session: pi.id }))
    expect(view.container.querySelector("[data-conversation]")!.getAttribute("data-conversation")).toBe(pi.id)
    expect(view.getByText("Extract")).toBeDefined()
    expect(view.getByText("settled")).toBeDefined()
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("Monorepo")
    expect(view.container.querySelector("[data-desk-root]")!.className).toContain("uppercase")
    await waitFor(() => expect(daemon.of("filesList")).toHaveLength(1))
    expect(daemon.of("filesList")[0]!.input).toEqual({ sessionId: pi.id, root: "monorepo", path: "" })
  })

  test("the lead's desk opens on its board, so the picture it draws of every worker is in view the first time it opens", () => {
    const lead = { ...pi, refs: [{ kind: "workers-lead", id: "lead" }] }
    const { view } = mountDesk({ daemon: fakeDaemon(), sessions: [lead, shell], desk: null })
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.container.querySelector("[data-boards]")!.getAttribute("data-boards")).toBe(JSON.stringify({ session: pi.id }))
    cleanup()
    const { view: worker } = mountDesk({ daemon: fakeDaemon(), desk: null })
    expect(worker.queryByRole("region", { name: "Board" })).toBeNull()
  })

  test("the regions stand in a row with dividers, at the shares the desk opens on, and a double-click evens them out", () => {
    const daemon = fakeDaemon()
    const settled: DeskArrangement[] = []
    const { view } = mountDesk({ daemon, onArrangement: (next) => settled.push(next) })
    expect(view.queryByRole("radiogroup", { name: "Layout" })).toBeNull()
    expect(view.container.querySelectorAll("[data-region-divider]")).toHaveLength(1)
    const share = (name: string) => (view.getByRole("region", { name }) as HTMLElement).style.flexGrow
    expect([share("Files"), share("Conversation")]).toEqual(["6", "3"])

    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect([share("Files"), share("Board"), share("Conversation")]).toEqual(["6", "4", "3"])

    fireEvent.doubleClick(view.container.querySelector("[data-region-divider='files']") as HTMLElement)
    expect([share("Files"), share("Board"), share("Conversation")]).toEqual(["1", "1", "1"])
    expect(settled.at(-1)?.layout).toEqual({ sizes: { files: 1, board: 1, chat: 1 }, tucked: [] })
  })

  test("a tucked region is a named stub on the rail — held, not unmounted, so the file it had is still open when it comes back", async () => {
    const daemon = fakeDaemon()
    const settled: DeskArrangement[] = []
    const even: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
    }
    const { view, rerender } = mountDesk({ daemon, arrangement: even, onArrangement: (next) => settled.push(next) })
    await openFocus(view)
    expect(daemon.of("filesRead")).toHaveLength(1)

    rerender({ arrangement: tuckedIn(even, "files") })
    const stub = view.container.querySelector("[data-region-stub='files']") as HTMLElement
    expect(stub.getAttribute("aria-label")).toBe("Bring Files back")
    expect(within(stub).getByText("⌘P")).toBeDefined()
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    expect(view.container.querySelector("[data-region-held='files'] [data-desk-path-bar]")).not.toBeNull()

    fireEvent.click(stub)
    expect(settled.at(-1)?.layout).toEqual({ sizes: { files: 6, board: 4, chat: 3 }, tucked: [] })

    rerender({ arrangement: even })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(daemon.of("filesRead")).toHaveLength(1)
  })

  test("the conversation is a peer: it tucks whole, composer and all, and ⌘J asks for it back — focused in its composer", async () => {
    const daemon = fakeDaemon()
    const settled: DeskArrangement[] = []
    const even: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
    }
    const { view, rerender } = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settled.push(next) })
    expect(view.queryByRole("region", { name: "Conversation" })).toBeNull()
    expect(view.container.querySelector("[data-region-stub='chat']")).not.toBeNull()
    expect(view.container.querySelector("[data-region-held='chat'] [data-conversation]")).not.toBeNull()
    const composer = () => view.container.querySelector("[data-desk-chat] [data-composer] textarea") as HTMLTextAreaElement
    expect(document.activeElement).not.toBe(composer())

    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "j", metaKey: true })
    expect(settled.at(-1)?.layout.tucked).toEqual([])
    rerender({ arrangement: settled.at(-1) })
    expect(document.activeElement).toBe(composer())
  })

  test("⌘J is the WINDOW's too: pressed with the focus nowhere near the desk — the sidebar, or no focus at all — it still brings the conversation back", async () => {
    const daemon = fakeDaemon()
    const settled: DeskArrangement[] = []
    const even: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
    }
    const { view, rerender } = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settled.push(next) })
    const elsewhere = document.createElement("input")
    document.body.appendChild(elsewhere)
    try {
      elsewhere.focus()
      fireEvent.keyDown(elsewhere, { key: "j", metaKey: true })
      expect(settled.at(-1)?.layout.tucked).toEqual([])
      rerender({ arrangement: settled.at(-1) })
      const composer = view.container.querySelector("[data-desk-chat] [data-composer] textarea") as HTMLTextAreaElement
      expect(document.activeElement).toBe(composer)
    } finally {
      elsewhere.remove()
    }
  })

  test("two desks in split tiles: one press restores ONE conversation — the desk that last held the focus, and the first mounted until any has", () => {
    const daemon = fakeDaemon()
    const even: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
    }
    const settledA: DeskArrangement[] = []
    const settledB: DeskArrangement[] = []
    const a = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settledA.push(next) })
    const b = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settledB.push(next) })
    fireEvent.keyDown(document.body, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(1)
    expect(settledB).toHaveLength(0)
    ;(b.view.container.querySelector("[data-worker-desk] button") as HTMLButtonElement).focus()
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document.body, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(1)
    expect(settledB).toHaveLength(1)
    fireEvent.keyDown(a.view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(2)
    expect(settledB).toHaveLength(1)
  })

  test("a desk behind another tab of its pane — mounted, hidden, and told so — never answers the window's ⌘J: the desk on screen does, whichever was mounted or worked in first", () => {
    const daemon = fakeDaemon()
    const even: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
    }
    const settledA: DeskArrangement[] = []
    const settledB: DeskArrangement[] = []
    const a = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settledA.push(next), active: true })
    const b = mountDesk({ daemon, arrangement: tuckedIn(even, "chat"), onArrangement: (next) => settledB.push(next), active: false })
    act(() => {
      ;(a.view.container.querySelector("[data-worker-desk] button") as HTMLButtonElement).focus()
      ;(document.activeElement as HTMLElement).blur()
    })
    a.rerender({ active: false, arrangement: tuckedIn(even, "chat") })
    b.rerender({ active: true, arrangement: tuckedIn(even, "chat") })
    fireEvent.keyDown(document.body, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(0)
    expect(settledB).toHaveLength(1)
    a.rerender({ active: true, arrangement: tuckedIn(even, "chat") })
    b.rerender({ active: false, arrangement: tuckedIn(even, "chat") })
    fireEvent.keyDown(document.body, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(1)
    expect(settledB).toHaveLength(1)
    a.rerender({ active: false, arrangement: tuckedIn(even, "chat") })
    fireEvent.keyDown(document.body, { key: "j", metaKey: true })
    expect(settledA).toHaveLength(1)
    expect(settledB).toHaveLength(1)
  })

  test("a desk with no board is complete, not degraded: the board's door says the shell lent none, and nothing conjures one", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, boards: null })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(view.container.querySelector("[data-boards]")).toBeNull()

    const door = view.getByRole("button", { name: "No whiteboard here: the shell lent this desk none" })
    expect(door.hasAttribute("disabled")).toBe(true)
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "b" })
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
  })

  test("the board's glyph carries its state — absent, open, on the rail — and pressing it is a door in both directions", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const door = () => view.getAllByRole("button").find((button) => (button.getAttribute("aria-label") ?? "").includes("board")) as HTMLElement
    expect(door().getAttribute("aria-label")).toBe("Open the board · B")
    fireEvent.click(door())
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()

    expect(door().getAttribute("aria-label")).toBe("Tuck the board · B")
    fireEvent.click(door())
    expect(view.container.querySelector("[data-desk-board-tucked]")).not.toBeNull()

    expect(door().getAttribute("aria-label")).toBe("Bring the board back · B")
    fireEvent.click(door())
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.container.querySelector("[data-desk-board-tucked]")).toBeNull()
  })

  test("`+` opens the region menu with the implemented File and Board doors", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.click(view.getByRole("button", { name: "Open a region" }))
    const doors = view.container.querySelector("[data-desk-doors]") as HTMLElement
    expect([...doors.querySelectorAll("[role=menuitem]")].map((row) => row.textContent)).toEqual([
      "File…⌘P",
      "BoardB",
    ])
    const rowFor = (label: string) => [...doors.querySelectorAll("[role=menuitem]")].find((row) => (row.textContent ?? "").startsWith(label)) as HTMLElement
    expect(rowFor("Board").getAttribute("title")).toBe("Open the board · B")
    expect(view.queryByRole("menuitem", { name: /Web|Terminal/ })).toBeNull()
  })

  test("⌘P browses as well as finds: a path ending in / lists that folder, → walks in, ← walks up, the peek reads the highlighted file, and ↵ opens it", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    expect(door).not.toBeNull()

    await waitFor(() => expect(within(door).getByText("apps")).toBeDefined())
    await waitFor(() => expect(within(door).getByText("Monorepo · main")).toBeDefined())
    const field = within(door).getByRole("combobox") as HTMLInputElement

    fireEvent.keyDown(field, { key: "ArrowRight" })
    await waitFor(() => expect(within(door).getByText("Monorepo · main · apps")).toBeDefined())
    expect(daemon.of("filesList").at(-1)!.input).toEqual({ sessionId: pi.id, root: "monorepo", path: "apps" })

    const asked = daemon.of("filesList").length
    fireEvent.keyDown(field, { key: "ArrowLeft" })
    await waitFor(() => expect(within(door).getByText("Monorepo · main")).toBeDefined())
    expect(daemon.of("filesList")).toHaveLength(asked)

    fireEvent.input(field, { target: { value: "apps/dashboard/" } })
    await waitFor(() => expect(within(door).getByText("Monorepo · main · apps/dashboard")).toBeDefined())

    await waitFor(() => expect(view.container.querySelector("[data-desk-door-peek='apps/dashboard/focus.tsx']")).not.toBeNull())
    expect(within(door).getByText(/const scope = 1/)).toBeDefined()
    fireEvent.keyDown(field, { key: "ArrowDown" })
    await waitFor(() => expect(view.container.querySelector("[data-desk-door-peek='apps/dashboard/prefetch.ts']")).not.toBeNull())

    fireEvent.keyDown(field, { key: "Enter" })
    expect(view.container.querySelector("[data-desk-file-door]")).toBeNull()
    await waitFor(() => expect(view.container.querySelector("[data-desk-path]")?.textContent).toBe("apps/dashboard/prefetch.ts"))
  })

  test("⌘P finds a file anywhere in the tree from a few of its letters, folder never opened or not, names its folder beside it, and says what git changed before anything is typed", async () => {
    const daemon = fakeDaemon()
    daemon.setStatus({ kind: "git", branch: "main", head: "0123456789abcdef0123456789abcdef01234567", changes: [{ path: "apps/dashboard/prefetch.ts", kind: "modified", staged: false }], truncated: false, fingerprint: "one-change" })
    const { view } = mountDesk({ daemon })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    const field = within(door).getByRole("combobox") as HTMLInputElement
    await waitFor(() => expect(within(door).getByText("Changed")).toBeDefined())
    expect(within(door).getByRole("option", { name: /prefetch\.ts/ }).getAttribute("aria-selected")).toBe("true")
    expect(within(door).getByText("modified · apps/dashboard")).toBeDefined()
    expect(within(door).getByText("apps")).toBeDefined()
    await waitFor(() => expect(daemon.of("filesIndex")).toHaveLength(1))

    fireEvent.input(field, { target: { value: "dfoc" } })
    await waitFor(() => expect(within(door).getByText("Files")).toBeDefined())
    const found = within(door).getByRole("option", { name: /focus\.tsx/ })
    expect(found.getAttribute("aria-selected")).toBe("true")
    expect(within(door).getByText("apps/dashboard")).toBeDefined()
    expect(within(door).queryByText("apps", { selector: "[role=option] *" })).toBeNull()
    expect(daemon.of("filesList").some((call) => call.input.path === "apps/dashboard")).toBe(false)
    await waitFor(() => expect(view.container.querySelector("[data-desk-door-peek='apps/dashboard/focus.tsx']")).not.toBeNull())

    fireEvent.input(field, { target: { value: "zzz" } })
    expect(within(door).getByText("No file or folder is named like “zzz”")).toBeDefined()

    fireEvent.input(field, { target: { value: "dashboard" } })
    const dashboard = await waitFor(() => within(door).getAllByRole("option").find((row) => row.textContent?.includes("dashboard") && row.textContent.includes("folder")))
    expect(dashboard).toBeDefined()
    fireEvent.click(dashboard!)
    await waitFor(() => expect(field.value).toBe("apps/dashboard/"))

    fireEvent.input(field, { target: { value: "readme" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(view.container.querySelector("[data-desk-file-door]")).toBeNull()
    await waitFor(() => expect(view.container.querySelector("[data-desk-path]")?.textContent).toBe("README.md"))
  })

  test("a partial index with no query match labels the empty results as incomplete", async () => {
    const daemon = fakeDaemon()
    daemon.partialIndex()
    const { view } = mountDesk({ daemon })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    const field = within(door).getByRole("combobox") as HTMLInputElement
    await waitFor(() => expect(daemon.of("filesIndex")).toHaveLength(1))
    fireEvent.input(field, { target: { value: "no-match" } })
    await waitFor(() => expect(within(door).getByText(/No match for “no-match” in the indexed results; partial: row-limit\./)).toBeDefined())
    expect(within(door).queryByText("No file or folder is named like “no-match”")).toBeNull()
  })

  test("⌘P lists the symbols the language server knows and the lines holding the words under the files, # and > ask for one alone, and choosing one opens the file at that place", async () => {
    const daemon = fakeDaemon()
    const { view, advance } = mountDesk({ daemon })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    const field = within(door).getByRole("combobox") as HTMLInputElement

    fireEvent.input(field, { target: { value: "scope" } })
    await advance(150)
    await waitFor(() => expect(within(door).getByText("Symbols")).toBeDefined())
    await waitFor(() => expect(within(door).getByText("Content")).toBeDefined())
    await waitFor(() => expect(within(door).getByText("constant · apps/dashboard/focus.tsx:1")).toBeDefined())
    await waitFor(() => expect(within(door).getByText("focus.tsx:1")).toBeDefined())
    expect(within(door).getByText("const scope = 1")).toBeDefined()
    expect(within(door).getByText("Files")).toBeDefined()
    expect(daemon.of("filesGrep").map((call) => call.input.query)).toEqual(["scope"])
    expect(daemon.of("filesSymbols").map((call) => [call.input.query, call.input.anchorPath])).toEqual([["scope", undefined]])

    fireEvent.input(field, { target: { value: "#pref" } })
    await advance(150)
    await waitFor(() => expect(within(door).getByText("constant · apps/dashboard/prefetch.ts:1")).toBeDefined())
    expect(within(door).queryByText("Files")).toBeNull()
    expect(within(door).queryByText("Content")).toBeNull()
    fireEvent.input(field, { target: { value: ">readme" } })
    await advance(150)
    await waitFor(() => expect(within(door).getByText("README.md:1")).toBeDefined())
    expect(within(door).queryByText("Files")).toBeNull()
    expect(within(door).queryByText("Symbols")).toBeNull()
    fireEvent.input(field, { target: { value: ">nowhere" } })
    await advance(150)
    await waitFor(() => expect(within(door).getByText("No line holds “nowhere”")).toBeDefined())

    fireEvent.input(field, { target: { value: ">scope" } })
    await advance(150)
    await waitFor(() => expect(within(door).getByText("focus.tsx:1")).toBeDefined())
    fireEvent.keyDown(field, { key: "Enter" })
    expect(view.container.querySelector("[data-desk-file-door]")).toBeNull()
    await waitFor(() => expect(view.container.querySelector("[data-desk-path]")?.textContent).toBe("apps/dashboard/focus.tsx"))
    const editor = editorOf(view.container)
    await waitFor(() => expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([6, 11]))
    expect(editor.state.sliceDoc(6, 11)).toBe("scope")

    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const again = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    fireEvent.input(within(again).getByRole("combobox"), { target: { value: "#scope" } })
    await advance(150)
    await waitFor(() => expect(daemon.of("filesSymbols").at(-1)!.input.anchorPath).toBe("apps/dashboard/focus.tsx"))
  })

  test("⌘P says symbols are off, in the language server's words, where completion is", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ lsp: { kind: "off", reason: "No tsserver in this clone." } }) })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    fireEvent.input(within(door).getByRole("combobox"), { target: { value: "#scope" } })
    expect(within(door).getByText("Symbols are off: No tsserver in this clone.")).toBeDefined()
    await new Promise((resolve) => setTimeout(resolve, SEARCH_WAIT))
    expect(daemon.of("filesSymbols")).toHaveLength(0)
  })

  test("Escape closes the doors, and so does a press outside them", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.click(view.getByRole("button", { name: "Open a region" }))
    expect(view.container.querySelector("[data-desk-doors]")).not.toBeNull()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })
    await waitFor(() => expect(view.container.querySelector("[data-desk-doors]") === null).toBe(true))

    fireEvent.click(view.getByRole("button", { name: "Open a region" }))
    expect(view.container.querySelector("[data-desk-doors]")).not.toBeNull()
    fireEvent.pointerDown(view.container.querySelector("[data-desk-path-bar], [data-worker-desk]") as HTMLElement)
    await waitFor(() => expect(view.container.querySelector("[data-desk-doors]") === null).toBe(true))
  })

  test("↵ runs the row the door is showing: it retries a refused folder, and it refuses a link the list refuses", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    const field = within(door).getByRole("combobox") as HTMLInputElement

    fireEvent.input(field, { target: { value: "apps/locked/" } })
    await waitFor(() => expect(within(door).getByText(/permission denied/)).toBeDefined())
    const asked = daemon.of("filesList").filter((call) => call.input.path === "apps/locked").length
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() =>
      expect(daemon.of("filesList").filter((call) => call.input.path === "apps/locked").length).toBe(asked + 1),
    )
    expect(view.container.querySelector("[data-desk-file-door]")).not.toBeNull()

    fireEvent.input(field, { target: { value: "" } })
    await waitFor(() => expect(within(door).getByText("README.md")).toBeDefined())
    expect(within(door).getByRole("option", { name: /link/ }).getAttribute("aria-disabled")).toBe("true")
    fireEvent.keyDown(field, { key: "ArrowDown" })
    fireEvent.keyDown(field, { key: "ArrowDown" })
    expect(within(door).getByRole("option", { name: /link/ }).getAttribute("aria-selected")).toBe("true")
    fireEvent.keyDown(field, { key: "Enter" })
    expect(view.container.querySelector("[data-desk-file-door]")).not.toBeNull()
    expect(daemon.of("filesRead").some((call) => call.input.path === "link")).toBe(false)
  })

  test("wears one kit header, whatever the width: the phone rule is the header's own prop and a class, never a second tree", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const headers = view.container.querySelectorAll("[data-page-header]")
    expect(headers).toHaveLength(1)
    const header = headers[0] as HTMLElement
    expect(header.className).toContain("h-[50px]")
    const title = header.firstElementChild as HTMLElement
    expect(title.textContent).toBe("ExtractPairing · dev-example·called-sess-a1")
    expect(title.className).toContain("phone:hidden")
    expect(within(header).getByText("settled")).toBeDefined()
    expect(within(header).queryByRole("radiogroup", { name: "Layout" })).toBeNull()
    expect(within(header).getByRole("button", { name: "Close desk" })).toBeDefined()
    expect(view.container.querySelector("[data-desk-lsp]")).toBeNull()
    expect(within(header).queryByText(/^LSP/)).toBeNull()
  })

  test("double-clicking the Worker desk title renames its session without leaving the composer", async () => {
    const renamed: Array<[string, string]> = []
    const { view } = mountDesk({ daemon: fakeDaemon(), renameSession: async (id, name) => { renamed.push([id, name]) } })
    const title = within(view.container.querySelector("[data-page-title]") as HTMLElement).getByRole("button", { name: "Extract" })

    fireEvent.doubleClick(title)
    const field = view.getByRole("textbox", { name: "Session name" }) as HTMLInputElement
    expect(field.value).toBe("Extract")
    fireEvent.change(field, { target: { value: "New worker title" } })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(renamed).toEqual([])
    expect(view.queryByRole("textbox", { name: "Session name" })).toBeNull()

    fireEvent.doubleClick(within(view.container.querySelector("[data-page-title]") as HTMLElement).getByRole("button", { name: "Extract" }))
    const again = view.getByRole("textbox", { name: "Session name" }) as HTMLInputElement
    fireEvent.change(again, { target: { value: "New worker title" } })
    fireEvent.keyDown(again, { key: "Enter" })
    await waitFor(() => expect(renamed).toEqual([[pi.id, "New worker title"]]))
    expect(view.queryByRole("textbox", { name: "Session name" })).toBeNull()
    expect(view.container.querySelector("[data-conversation='sess-a1']")).not.toBeNull()
  })

  test("says the row's word, by the row's rule (WK-02): an idle conversation is settled, a running one working, an exited one resting — never 'running' for a process that merely lives", () => {
    const daemon = fakeDaemon()
    const said = (view: ReturnType<typeof render>) => {
      const header = view.container.querySelector("[data-page-header]") as HTMLElement
      const dot = header.querySelector("[data-state]") as HTMLElement
      return { word: dot.parentElement!.textContent, dot: dot.getAttribute("data-state") }
    }
    const idle = pi
    const working = { ...pi, conversation: { ...pi.conversation, status: "running" as const } }
    const exited = { ...pi, conversation: { ...pi.conversation, status: "exited" as const } }
    const { view, rerender } = mountDesk({ daemon, sessions: [idle, shell] })
    expect(said(view)).toEqual({ word: "settled", dot: "settled" })
    expect(view.queryByText("running")).toBeNull()
    rerender({ sessions: [working, shell] })
    expect(said(view)).toEqual({ word: "working", dot: "working" })
    rerender({ sessions: [exited, shell] })
    expect(said(view)).toEqual({ word: "resting", dot: "resting" })
    rerender({ sessions: [{ ...working, alive: false }, shell] })
    expect(said(view)).toEqual({ word: "resting", dot: "resting" })
  })

  test("a staged session that left the board is said plainly, with the fold", () => {
    const daemon = fakeDaemon()
    const opened: Array<{ key: string; how: string | undefined }> = []
    const { view } = mountDesk({ daemon, staged: "sess-gone", opened })
    expect(view.getByText("This session is no longer on the board")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Close desk" }))
    expect(opened).toEqual([{ key: "(closed)", how: undefined }])
    expect(daemon.calls).toHaveLength(0)
  })

  test("the frame is one banner row over the surfaces", () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon })
    rerender({ frame: { kind: "loop-failing", detail: "poll: gh timeout" } })
    expect(view.getByRole("alert").textContent).toContain("loop-failing · poll: gh timeout")
  })
})


describe("the file tree", () => {
  test("lists folders as they open, folds them, keeps links inert, prints a listing failure with Retry, and says when a folder was cut short", async () => {
    const daemon = fakeDaemon()
    daemon.truncate()
    const { view } = mountDesk({ daemon })
    const apps = await view.findByRole("button", { name: "apps" })
    expect(apps.getAttribute("aria-expanded")).toBe("false")
    expect(view.getByTitle("A link — not followed").textContent).toContain("link")
    expect(view.queryByRole("button", { name: "link" })).toBeNull()

    fireEvent.click(apps)
    await waitFor(() => expect(daemon.of("filesList").map((call) => call.input.path)).toEqual(["", "apps"]))
    expect(apps.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(await view.findByRole("button", { name: "dashboard" }))
    await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" })).toBeDefined())
    expect(view.getByText("Showing the first 500 entries; the folder holds more.")).toBeDefined()

    fireEvent.click(view.getByRole("button", { name: "locked" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("Cannot list apps/locked: permission denied"))
    fireEvent.click(within(view.getByRole("alert")).getByRole("button", { name: "Retry" }))
    await waitFor(() => expect(daemon.of("filesList").filter((call) => call.input.path === "apps/locked")).toHaveLength(2))

    fireEvent.click(apps)
    expect(view.queryByRole("button", { name: "dashboard" })).toBeNull()
    fireEvent.click(apps)
    expect(view.getByRole("button", { name: "prefetch.ts" })).toBeDefined()
    expect(daemon.of("filesList").filter((call) => call.input.path === "apps")).toHaveLength(1)
  })

  test("the filter searches the whole tree once it is indexed — a folder never opened included — and the listed folders until then", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await waitFor(() => expect(view.getByRole("button", { name: "apps" })).toBeDefined())
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "PREF" } })
    await waitFor(() => expect(view.getByText("2 files and folders match across the tree")).toBeDefined())
    expect(daemon.of("filesIndex").map((call) => call.input)).toEqual([{ sessionId: pi.id, root: "monorepo" }])
    expect(view.getByRole("button", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
    expect(view.queryByRole("button", { name: "focus.tsx" })).toBeNull()
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "dfoc" } })
    expect(view.getByRole("button", { name: "apps/dashboard/focus.tsx" })).toBeDefined()
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "PREF" } })
    fireEvent.click(view.getByRole("button", { name: "apps/dashboard/prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("button", { name: "apps/dashboard/prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "apps/dashboard" } })
    const folder = await view.findByRole("button", { name: "apps/dashboard" })
    fireEvent.click(folder)
    await waitFor(() => expect(daemon.of("filesList").some((call) => call.input.path === "apps/dashboard")).toBe(true))
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "apps/dashboard/nested/deep" } })
    fireEvent.click(await view.findByRole("button", { name: "apps/dashboard/nested/deep" }))
    for (const path of ["apps", "apps/dashboard", "apps/dashboard/nested", "apps/dashboard/nested/deep"]) {
      await waitFor(() => expect(daemon.of("filesList").some((call) => call.input.path === path)).toBe(true))
    }
    expect(await view.findByRole("button", { name: "proof.ts" })).toBeDefined()
    fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "" } })
    expect(await view.findByRole("button", { name: "focus.tsx" })).toBeDefined()
    expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true")
  })

  test("a Markdown file has a glyph in the path bar that reads it as prose and back; a TypeScript file has none", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.click(await view.findByRole("button", { name: "README.md" }))
    await waitFor(() => expect(view.container.querySelector("[data-desk-path]")?.textContent).toBe("README.md"))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Read as prose" }))
    await waitFor(() => expect(view.container.querySelector("[data-markdown-preview]")).not.toBeNull())
    expect(within(view.container.querySelector("[data-markdown-preview]") as HTMLElement).getByRole("heading", { level: 1 }).textContent).toBe("readme")
    fireEvent.click(view.getByRole("button", { name: "Edit the source" }))
    expect(view.container.querySelector("[data-markdown-preview]")).toBeNull()
    await openFocus(view)
    expect(view.queryByRole("button", { name: /prose|source/ })).toBeNull()
  })

  test("the tree folds away and comes back; the editor stays", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Hide the file tree" }))
    expect(view.queryByRole("group", { name: "Files in Monorepo" })).toBeNull()
    expect(view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Show the file tree" }))
    expect(view.getByRole("group", { name: "Files in Monorepo" })).toBeDefined()
  })
})


describe("the editor over the actions", () => {
  test("opening a file reads it with the whole identity — session, machine, root, path — and a file that cannot be read says why", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    expect(daemon.of("filesRead")).toEqual([{ action: "filesRead", input: { sessionId: pi.id, machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx" } }])
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
    expect(completionWord(view, "LSP on")).toBeDefined()

    fireEvent.click(view.getByRole("button", { name: "ghost.ts" }))
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: No such file: apps/dashboard/ghost.ts"))
    await waitFor(() => expect(view.getByRole("button", { name: "ghost.ts" }).getAttribute("aria-current")).toBe("true"))
    expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBeNull()
  })

  test("a save goes through filesSave with the expected revision; a conflict keeps the buffer and only Reload saved takes the newer copy", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    type(editor, "mine\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(daemon.saves).toHaveLength(1))
    expect(daemon.saves[0]!.input).toEqual({ sessionId: pi.id, machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx", expectedRevision: "abcdef1234", text: "const scope = 1\n// 😀 wide\nmine\n" })
    daemon.saves[0]!.answer.resolve({ kind: "conflict", saved: { revision: "aaaaaaa111", text: "theirs\n" } })
    await waitFor(() => expect(view.getByText("Conflict")).toBeDefined())
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nmine\n")
    fireEvent.click(view.getByRole("button", { name: "Reload saved" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    expect(editorOf(view.container).state.doc.toString()).toBe("theirs\n")

    type(editorOf(view.container), "again\n")
    await waitFor(() => expect(view.getByText("Unsaved · v4")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(daemon.saves).toHaveLength(2))
    daemon.saves[1]!.answer.resolve({ ok: true })
    await waitFor(() => expect(view.getByText("Save failed")).toBeDefined())
    expect(editorStatus(view)).toBe("Save failed: The filesSave answer is neither saved nor conflict. The buffer is unchanged.")
    expect(editorOf(view.container).state.doc.toString()).toBe("theirs\nagain\n")
  })

  test("with the draw's LSP on, a completion names the editor, the buffer version and the caret, and the echoed version is believed; with it off, nothing is asked", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    type(editor, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    await waitFor(() => expect(daemon.completions).toHaveLength(1))
    const asked = daemon.completions[0]!.input
    expect(String(asked.editorId).startsWith(`pair:${pi.id}:`)).toBe(true)
    expect(asked).toMatchObject({ sessionId: pi.id, machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx", version: 1, text: "const scope = 1\n// 😀 wide\nsc", line: 3, column: 2 })
    daemon.completions[0]!.answer.resolve({ version: 1, items: [{ label: "scope", text: "scope", start: { line: 3, column: 0 }, end: { line: 3, column: 2 }, detail: "const" }] })
    await waitFor(() => expect(currentCompletions(editor.state).map((item) => item.label)).toEqual(["scope"]))
    cleanup()
    window.localStorage.clear()

    const quiet = fakeDaemon()
    const off = mountDesk({ daemon: quiet, region: draw({ lsp: { kind: "off", reason: "No language server is configured on dev-example." } }) })
    const second = await openFocus(off.view)
    expect(off.view.getAllByText("LSP off")).toHaveLength(1)
    expect(pathBar(off.view)!.contains(completionWord(off.view, "LSP off"))).toBe(true)
    expect(off.view.container.querySelector("[data-file-editor-header]")).toBeNull()
    expect(off.view.container.querySelector("[data-desk-lsp]")).toBeNull()
    startCompletion(second)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(quiet.completions).toHaveLength(0)
  })

})


type CompletionRequest = ReturnType<typeof fakeDaemon>["completions"][number]

const scopeItems = (version: number, end: number, label = "scope") => ({ version, items: [{ label, text: "scope", start: { line: 3, column: 0 }, end: { line: 3, column: end }, detail: "const" }] })
const labelsOf = (editor: EditorView) => currentCompletions(editor.state).map((item) => item.label)
const FOCUS_SAVED = "const scope = 1\n// 😀 wide\nsc"

function completionsOf(daemon: ReturnType<typeof fakeDaemon>, view: ReturnType<typeof render>) {
  const answered = new Set<CompletionRequest>()
  const answer = (request: CompletionRequest, value: object) => {
    answered.add(request)
    request.answer.resolve(value)
  }
  const newest = async (known?: CompletionRequest): Promise<CompletionRequest> => {
    await waitFor(() => {
      const unavailable = noCompletionWord(view, "LSP unavailable")
      expect(unavailable === null ? null : unavailable.getAttribute("title")).toBeNull()
      const last = daemon.completions.at(-1)
      expect(last !== undefined && last !== known && !answered.has(last)).toBe(true)
    })
    return daemon.completions.at(-1)!
  }
  return { answer, newest }
}

async function editCompleteSaveAndReopen(daemon: ReturnType<typeof fakeDaemon>, view: ReturnType<typeof render>, completion: ReturnType<typeof completionsOf>) {
  const first = await openFocus(view)
  type(first, "sc")
  await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
  const before = await completion.newest()
  expect(before.input.text).toBe(FOCUS_SAVED)
  completion.answer(before, scopeItems(before.input.version as number, 2))
  await waitFor(() => expect(labelsOf(first)).toEqual(["scope"]))

  fireEvent.click(view.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(daemon.saves).toHaveLength(1))
  daemon.files.set("apps/dashboard/focus.tsx", { revision: "0123456789", text: FOCUS_SAVED })
  daemon.saves[0]!.answer.resolve({ kind: "saved", revision: "0123456789" })
  await waitFor(() => expect(view.getByText("Saved")).toBeDefined())

  fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
  await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
  fireEvent.click(view.getByRole("button", { name: "focus.tsx" }))
  await waitFor(() => expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true"))
  await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
  const again = editorOf(view.container)
  await waitFor(() => expect(again.state.doc.toString()).toBe(FOCUS_SAVED))
  return { again, before }
}

describe("completion across reopened buffers", () => {
  test("a clean reopened file, asked without typing, still gets a usable completion after an earlier one at a higher buffer version was saved", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const completion = completionsOf(daemon, view)
    const { again, before } = await editCompleteSaveAndReopen(daemon, view, completion)

    startCompletion(again)
    const clean = await completion.newest(before)
    expect(clean.input.editorId).toBe(before.input.editorId)
    expect(clean.input.text).toBe(FOCUS_SAVED)
    completion.answer(clean, scopeItems(clean.input.version as number, 2))
    await waitFor(() => expect(labelsOf(again)).toEqual(["scope"]))
    await waitFor(() => expect(acceptCompletion(again)).toBe(true))
    expect(again.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nscope")
    expect(completionWord(view, "LSP on")).toBeDefined()
    expect(noCompletionWord(view, "LSP unavailable")).toBeNull()
  })

  test("a reply that arrives after newer typing is never shown: the fresh request's answer is", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const completion = completionsOf(daemon, view)
    const editor = await openFocus(view)
    type(editor, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    const stale = await completion.newest()
    type(editor, "o")
    await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())
    const fresh = await completion.newest(stale)
    expect(fresh.input.text).toBe("const scope = 1\n// 😀 wide\nsco")
    completion.answer(stale, scopeItems(stale.input.version as number, 2, "stale"))
    completion.answer(fresh, scopeItems(fresh.input.version as number, 3))
    await waitFor(() => expect(labelsOf(editor)).toEqual(["scope"]))
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nsco")
    expect(completionWord(view, "LSP on")).toBeDefined()
  })

  test("a reply delayed across switching away and reopening cannot reach the reopened buffer: only the reopened buffer's own request is shown", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const completion = completionsOf(daemon, view)
    const first = await openFocus(view)
    startCompletion(first)
    const old = await completion.newest()

    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
    fireEvent.click(view.getByRole("button", { name: "focus.tsx" }))
    await waitFor(() => expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true"))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const again = editorOf(view.container)
    startCompletion(again)
    const fresh = await completion.newest(old)

    completion.answer(old, scopeItems(old.input.version as number, 0, "old"))
    completion.answer(fresh, scopeItems(fresh.input.version as number, 0))
    await waitFor(() => expect(labelsOf(again)).toEqual(["scope"]))
    expect(again.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
    expect(completionWord(view, "LSP on")).toBeDefined()
  })

  test("turning the draw's LSP off and on again recreates the transport under the same editor identity: completion is usable again, a mismatched version is still refused, and typing still outruns a late reply", async () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon })
    const completion = completionsOf(daemon, view)
    const first = await openFocus(view)
    startCompletion(first)
    const earlier = await completion.newest()
    completion.answer(earlier, scopeItems(earlier.input.version as number, 0))
    await waitFor(() => expect(labelsOf(first)).toEqual(["scope"]))
    startCompletion(first)
    const second = await completion.newest(earlier)
    expect(second.input.version).toBeGreaterThan(earlier.input.version as number)
    completion.answer(second, scopeItems(second.input.version as number, 0, "scope-again"))
    await waitFor(() => expect(labelsOf(first)).toEqual(["scope-again"]))

    rerender({ draw: draw({ lsp: { kind: "off", reason: "The language server is being restarted." } }) })
    await waitFor(() => expect(completionWord(view, "LSP off")).toBeDefined())
    rerender({ draw: draw() })
    await waitFor(() => expect(completionWord(view, "LSP on")).toBeDefined())
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    const again = editorOf(view.container)
    await waitFor(() => expect(again.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n"))

    startCompletion(again)
    const afterToggle = await completion.newest(second)
    expect(afterToggle.input.editorId).toBe(earlier.input.editorId)
    completion.answer(afterToggle, scopeItems(afterToggle.input.version as number, 0))
    await waitFor(() => expect(labelsOf(again)).toEqual(["scope"]))

    startCompletion(again)
    const mismatched = await completion.newest(afterToggle)
    completion.answer(mismatched, scopeItems(99, 0))
    await waitFor(() => expect(completionWord(view, "LSP unavailable")).toBeDefined())
    expect(completionWord(view, "LSP unavailable").getAttribute("title")).toBe(`The filesComplete answer names version 99, not ${String(mismatched.input.version)}`)
    expect(again.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")

    type(again, "sc")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    const stale = await completion.newest(mismatched)
    type(again, "o")
    await waitFor(() => expect(view.getByText("Unsaved · v3")).toBeDefined())
    const fresh = await completion.newest(stale)
    completion.answer(stale, scopeItems(stale.input.version as number, 2, "stale"))
    completion.answer(fresh, scopeItems(fresh.input.version as number, 3))
    await waitFor(() => expect(labelsOf(again)).toEqual(["scope"]))
    expect(again.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nsco")
  })
})


describe("the draw's LSP under a live buffer", () => {
  test("LSP going off keeps the very buffer the store refused, its view and its selection; completion asks nothing while off and serves that buffer once back on; nothing is read again; the refused switch still stands", async () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon, drafts: refusingStore() })
    const editor = await openFocus(view)
    paste(editor, "// only here\n")
    await waitFor(() => expect(editorStatus(view)).toContain("Draft not stored: Quota exceeded. It lives only in this editor."))
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())

    rerender({ draw: draw({ lsp: { kind: "off", reason: "The language server is being restarted." } }) })
    await waitFor(() => expect(completionWord(view, "LSP off")).toBeDefined())
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n// only here\n")
    expect(selection(editor)).toEqual([6, 21])
    expect(view.getByText("Unsaved · v2")).toBeDefined()
    expect(editorStatus(view)).toContain("Draft not stored: Quota exceeded")
    expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true")
    expect(daemon.of("filesRead")).toHaveLength(1)
    startCompletion(editor)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(daemon.completions).toHaveLength(0)

    rerender({ draw: draw() })
    await waitFor(() => expect(completionWord(view, "LSP on")).toBeDefined())
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n// only here\n")
    startCompletion(editor)
    await waitFor(() => expect(daemon.completions).toHaveLength(1))
    expect(daemon.completions[0]!.input).toMatchObject({ path: "apps/dashboard/focus.tsx", version: 1, text: "const scope = 1\n// 😀 wide\n// only here\n" })
    expect(daemon.of("filesRead")).toHaveLength(1)

    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(filesStatus(view)).toBe("Could not open prefetch.ts: Unsaved changes to apps/dashboard/focus.tsx are not stored: save or discard them first"))
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n// only here\n")
    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
    expect(daemon.of("filesRead").map((call) => call.input.path)).toEqual(["apps/dashboard/focus.tsx", "apps/dashboard/prefetch.ts"])
  })
})


function transientDaemon(failure = "Temporary unavailable") {
  const daemon = fakeDaemon()
  const state = { available: false, reads: 0 }
  const inner = daemon.dispatch
  const dispatch: typeof inner = async (action, input) => {
    if (action === "filesRead") {
      state.reads += 1
      if (!state.available) throw new Error(failure)
    }
    return inner(action, input)
  }
  return { daemon: { ...daemon, dispatch }, state }
}
const NOT_ON_DISK = "ENOENT: no such file or directory, openat 'apps/dashboard/prefetch.ts'"

describe("a file the daemon could not read", () => {
  test("is asked for again by the same tree press — each press a read — and opens once a read lands; a press on a file that is open, clean or dirty, reads nothing again", async () => {
    const { daemon, state } = transientDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.click(await view.findByRole("button", { name: "README.md" }))
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: Temporary unavailable"))
    expect(state.reads).toBe(1)
    await waitFor(() => expect(view.getByRole("button", { name: "README.md" }).getAttribute("aria-current")).toBe("true"))

    fireEvent.click(view.getByRole("button", { name: "README.md" }))
    await waitFor(() => expect(state.reads).toBe(2))
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: Temporary unavailable"))
    expect(editorOf(view.container).state.doc.toString()).toBe("")

    state.available = true
    fireEvent.click(view.getByRole("button", { name: "README.md" }))
    await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toBe("# readme\n"))
    expect(state.reads).toBe(3)
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    expect(editorStatus(view)).toBe("")
    expect(view.getByRole("button", { name: "README.md" }).getAttribute("aria-current")).toBe("true")

    const editor = editorOf(view.container)
    fireEvent.click(view.getByRole("button", { name: "README.md" }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(state.reads).toBe(3)
    expect(editorOf(view.container)).toBe(editor)

    type(editor, "typed\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "README.md" }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(state.reads).toBe(3)
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("# readme\ntyped\n")
    expect(view.getByText("Unsaved · v2")).toBeDefined()
  })

  test("Reveal after a failed read asks for the file again: a ranged cue selects its lines once the read lands; a cue without lines says it opened only when it did", async () => {
    const { daemon, state } = transientDaemon()
    const ranged = { root: "monorepo", path: "README.md", range: { start: { line: 1, column: 2 }, end: { line: 1, column: 8 } }, at: "t1", by: "agent" as const }
    const { view, rerender } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: ranged } }) })
    const press = () => revealCue(view)

    press()
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: Temporary unavailable"))
    expect(state.reads).toBe(1)
    expect(filesStatus(view)).toBe("")

    state.available = true
    press()
    await waitFor(() => expect(filesStatus(view)).toBe("Revealed line 1 of README.md."))
    expect(state.reads).toBe(2)
    const editor = editorOf(view.container)
    expect(editor.state.doc.toString()).toBe("# readme\n")
    expect(editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)).toBe("readme")

    state.available = false
    rerender({ draw: draw({ reveal: { [pi.id]: { root: "monorepo", path: "apps/dashboard/prefetch.ts", at: "t2", by: "agent" as const } } }) })
    press()
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: Temporary unavailable"))
    expect(state.reads).toBe(3)
    expect(filesStatus(view)).toBe("")
    state.available = true
    press()
    await waitFor(() => expect(filesStatus(view)).toBe("Opened prefetch.ts from the cue."))
    expect(state.reads).toBe(4)
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
    expect(editorOf(view.container).state.doc.toString()).toBe("export const prefetch = true\n")
  })
})


describe("Ask and Edit", () => {
  test("the bubble attaches the exact selection with its provenance, and the getter is pure — a refused send and a repeated read leave the attachment identical and never claim delivery", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    expect(attached(view)).toBeNull()
    select(editor, 6, 21)
    await waitFor(() => expect(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByText(/lines 1–2/)).toBeDefined())
    shareSelection(view)
    const chat = view.getByRole("region", { name: "Conversation" })
    const says = within(chat).getByText("rides with your next message")
    expect(chat.querySelector("[data-composer-lead]")!.contains(says)).toBe(true)
    expect(chat.querySelector("[data-transcript]")!.compareDocumentPosition(says) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(says.compareDocumentPosition(within(chat).getByRole("button", { name: "Send" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(says.className).not.toContain("truncate")
    const card = view.container.querySelector("[data-desk-attached]") as HTMLElement
    expect(card.className).toContain("flex-col")
    expect(card.lastElementChild).toBe(says)
    expect(card.firstElementChild!.querySelector(".truncate")!.textContent).toBe("focus.tsx · lines 1–2 · saved abcdef1")
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · saved abcdef1 · rides with your next message")
    expect(view.queryByRole("radiogroup", { name: "Intent" })).toBeNull()

    const block = [
      TEND_FILE_HEADER,
      `session: ${pi.id} · machine: dev-example · root: monorepo · path: apps/dashboard/focus.tsx`,
      "lines 1–2 · saved abcdef1",
      "reference only — nothing has been written to this file",
      "```tsx",
      "scope = 1\n// 😀",
      "```",
    ].join("\n")

    fireEvent.click(view.getByRole("button", { name: "Send refused" }))
    expect(sent(view)).toEqual([`refused:${block}`])
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · saved abcdef1 · rides with your next message")
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent(view)).toEqual([`refused:${block}`, block, block])
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · saved abcdef1 · rides with your next message")
    expect(view.queryByText(/rode|sent|delivered/i)).toBeNull()
    expect(daemon.saves).toHaveLength(0)
    expect(daemon.of("filesSave")).toHaveLength(0)
  })

  test("an unsaved selection says so; Remove drops it; the editor opening another file drops it too, so a stale selection never accompanies a message", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    type(editor, "more\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    await waitFor(() => expect(editorStatus(view)).toBe("Draft stored."))
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    shareSelection(view)
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · unsaved v2 over abcdef1 · draft stored · rides with your next message")
    fireEvent.click(view.getByRole("button", { name: "Remove attachment" }))
    expect(attached(view)).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent(view)).toEqual(["(nothing)"])

    select(editor, 6, 21)
    shareSelection(view)
    expect(attached(view)).toContain("focus.tsx · lines 1–2")
    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
    expect(attached(view)).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent(view)).toEqual(["(nothing)", "(nothing)"])
  })

  test("a refused switch — a dirty buffer the store would not keep — leaves the file, its selection, the focus, the tree's mark and the attachment exactly as they were; once the draft is dropped the switch goes through", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, drafts: refusingStore() })
    const editor = await openFocus(view)
    type(editor, "fragile\n")
    await waitFor(() => expect(editorStatus(view)).toContain("Draft not stored: Quota exceeded. It lives only in this editor."))
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    shareSelection(view)
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · unsaved v2 over abcdef1 · draft in memory only · rides with your next message")
    const before = fileBlockOf(pi.id, { share: { owner: pi.id, resource: { machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx" }, range: { start: { line: 1, column: 6 }, end: { line: 2, column: 5 } }, text: "scope = 1\n// 😀", provenance: { kind: "unsaved", version: 2, baseRevision: "abcdef1234", stored: false } } })
    const field = view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })
    field.focus()
    expect(document.activeElement).toBe(field)

    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(filesStatus(view)).toBe("Could not open prefetch.ts: Unsaved changes to apps/dashboard/focus.tsx are not stored: save or discard them first"))
    expect(view.container.querySelector("[data-desk-files-status]")!.className).toContain("text-amber")
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nfragile\n")
    expect(selection(editor)).toEqual([6, 21])
    expect(document.activeElement).toBe(field)
    expect(view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })).toBe(field)
    expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true")
    expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBeNull()
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · unsaved v2 over abcdef1 · draft in memory only · rides with your next message")
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    expect(sent(view)).toEqual([before])
    expect(daemon.of("filesRead").map((call) => call.input.path)).toEqual(["apps/dashboard/focus.tsx"])

    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
    expect(attached(view)).toBeNull()
    expect(filesStatus(view)).toBe("")
  })

  test("another staged session starts clean: the attachment and the open file belong to the session they came from", async () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon })
    const editor = await openFocus(view)
    select(editor, 6, 21)
    await waitFor(() => expect(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByText(/lines 1–2/)).toBeDefined())
    shareSelection(view)
    expect(attached(view)).toBe("focus.tsx · lines 1–2 · saved abcdef1 · rides with your next message")
    rerender({ staged: shell.id, stage: stageOf([], shell.id) })
    expect(view.getByText("Shell")).toBeDefined()
    expect(attached(view)).toBeNull()
    expect(view.getByText("Pick a file to read or write it here")).toBeDefined()
    expect(view.container.querySelector("[data-conversation]")!.getAttribute("data-conversation")).toBe(shell.id)
    await waitFor(() => expect(daemon.of("filesList").at(-1)!.input.sessionId).toBe(shell.id))
  })
})


describe("the agent's reveal cue", () => {
  const cue = { root: "monorepo", path: "apps/dashboard/prefetch.ts", range: { start: { line: 1, column: 7 }, end: { line: 1, column: 12 } }, note: "the gate", revision: "fedcba9876", at: "2026-09-06T10:00:00Z", by: "agent" as const }

  test("is a mark in the file, not chrome: no row above the desk, the cue alone moves nothing, and the file it names is a glyph away — where it lands as a wash, a lens line and a ruler tick", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: cue } }) })
    const editor = await openFocus(view)
    expect(view.queryByRole("group", { name: "Agent reveal cue" })).toBeNull()
    expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull()
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
    expect(daemon.of("filesRead").map((call) => call.input.path)).toEqual(["apps/dashboard/focus.tsx"])

    const reveal = view.getByRole("button", { name: /^Reveal the agent's lines/ })
    reveal.focus()
    fireEvent.click(reveal)
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
    await waitFor(() => expect(filesStatus(view)).toBe("Revealed line 1 of prefetch.ts."))
    const opened = editorOf(view.container)
    expect(opened.state.sliceDoc(opened.state.selection.main.from, opened.state.selection.main.to)).toBe("const")
    expect(document.activeElement).toBe(reveal)

    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())
    const lens = view.container.querySelector("[data-file-editor-lens]") as HTMLElement
    expect(lens.textContent).toContain("The agent points at line 1")
    expect(lens.textContent).toContain("the gate")
    expect(view.container.querySelectorAll(".cm-tend-cue").length).toBeGreaterThan(0)
    expect(view.container.querySelector("[data-file-editor-ruler]")).not.toBeNull()
    expect(attached(view)).toBeNull()

    fireEvent.click(view.container.querySelector("[data-file-editor-lens-dismiss]") as HTMLElement)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull())
    expect(view.container.querySelector(".cm-tend-cue")).toBeNull()
    expect(view.queryByRole("button", { name: /^Reveal the agent's lines/ })).toBeNull()
  })

  test("a cue whose lines the file no longer has is said in amber rather than marked on the wrong lines — and folds, because there is nothing to point at; a new cue is new", async () => {
    const daemon = fakeDaemon()
    const stale = { ...cue, path: "apps/dashboard/focus.tsx", range: { start: { line: 9, column: 0 }, end: { line: 9, column: 4 } } }
    const { view, rerender } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: stale } }) })
    await openFocus(view)
    expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull()
    expect(view.container.querySelector(".cm-tend-cue")).toBeNull()
    await waitFor(() => expect(filesStatus(view)).toBe("focus.tsx no longer has line 9 as it stands now — the file changed since the cue."))
    expect(view.container.querySelector("[data-desk-files-status]")!.className).toContain("text-amber")

    expect(view.queryByRole("button", { name: /^Reveal the agent's lines/ })).toBeNull()

    rerender({ draw: draw({ reveal: { [pi.id]: { ...stale, range: { start: { line: 1, column: 0 }, end: { line: 1, column: 5 } }, at: "2026-09-06T10:05:00Z" } } }) })
    expect(view.getByRole("button", { name: /^Reveal the agent's lines/ })).toBeDefined()
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-lens]")).not.toBeNull())
  })

  test("every ranged Reveal is applied: a ranged cue, then one without lines, then ranged cues again — across a file switch and within one file — each select their lines, report once, and never take the hand's focus", async () => {
    const daemon = fakeDaemon()
    const ranged = (path: string, start: [number, number], end: [number, number], at: string) => ({
      root: "monorepo",
      path,
      range: { start: { line: start[0], column: start[1] }, end: { line: end[0], column: end[1] } },
      at,
      by: "agent" as const,
    })
    const { view, rerender } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: ranged("apps/dashboard/prefetch.ts", [1, 7], [1, 12], "t1") } }) })
    await openFocus(view)
    const selected = () => {
      const editor = editorOf(view.container)
      return editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)
    }
    const press = () => {
      const reveal = view.getByRole("button", { name: /^Reveal the agent's lines/ })
      reveal.focus()
      fireEvent.click(reveal)
      return reveal
    }

    const one = press()
    await waitFor(() => expect(filesStatus(view)).toBe("Revealed line 1 of prefetch.ts."))
    expect(selected()).toBe("const")
    expect(document.activeElement).toBe(one)

    rerender({ draw: draw({ reveal: { [pi.id]: { root: "monorepo", path: "README.md", at: "t2", by: "agent" as const } } }) })
    const two = press()
    await waitFor(() => expect(filesStatus(view)).toBe("Opened README.md from the cue."))
    expect(view.getByRole("textbox", { name: "README.md" })).toBeDefined()
    expect(document.activeElement).toBe(two)

    rerender({ draw: draw({ reveal: { [pi.id]: ranged("apps/dashboard/focus.tsx", [1, 0], [1, 5], "t3") } }) })
    const three = press()
    await waitFor(() => expect(filesStatus(view)).toBe("Revealed line 1 of focus.tsx."))
    expect(view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })).toBeDefined()
    expect(selected()).toBe("const")
    expect(document.activeElement).toBe(three)

    rerender({ draw: draw({ reveal: { [pi.id]: ranged("apps/dashboard/focus.tsx", [2, 3], [2, 5], "t4") } }) })
    const four = press()
    await waitFor(() => expect(filesStatus(view)).toBe("Revealed line 2 of focus.tsx."))
    expect(selected()).toBe("😀")
    expect(document.activeElement).toBe(four)
    expect(document.activeElement).not.toBe(editorOf(view.container).contentDOM)

    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(filesStatus(view)).toBe("Revealed line 2 of focus.tsx.")
    expect(daemon.of("filesRead").map((call) => call.input.path)).toEqual(["apps/dashboard/focus.tsx", "apps/dashboard/prefetch.ts", "README.md", "apps/dashboard/focus.tsx"])
  })

  test("a cue without lines opens the file and says so; a cue for another session is not this desk's", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: { root: "monorepo", path: "README.md", at: "2026-09-06T10:00:00Z", by: "station" as const }, [shell.id]: cue } }) })
    const glyph = await view.findByRole("button", { name: /^Reveal the agent's lines/ })
    expect(glyph.getAttribute("aria-label")).toContain("README.md")
    expect(glyph.getAttribute("aria-label")).not.toContain("prefetch")
    fireEvent.click(glyph)
    await waitFor(() => expect(view.getByRole("textbox", { name: "README.md" })).toBeDefined())
    await waitFor(() => expect(filesStatus(view)).toBe("Opened README.md from the cue."))
  })
})


describe("the files status after a refused cue Reveal", () => {
  const rangelessCue = { root: "monorepo", path: "README.md", at: "2026-09-07T10:00:00Z", by: "agent" as const }
  const readPaths = (daemon: ReturnType<typeof fakeDaemon>) => daemon.of("filesRead").map((call) => call.input.path)
  const pressReveal = (view: ReturnType<typeof render>) =>
    revealCue(view)

  async function openFromTree(view: ReturnType<typeof render>, name: string) {
    fireEvent.click(view.getByRole("button", { name }))
    await waitFor(() => expect(view.getByRole("button", { name }).getAttribute("aria-current")).toBe("true"))
  }

  test("a plain tree open says nothing while a cue stands; the cue's own Reveal says opened from the cue; the next plain opens say nothing again", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: rangelessCue } }) })
    await openFocus(view)
    expect(view.queryByRole("group", { name: "Agent reveal cue" })).toBeNull()
    expect(view.getByRole("button", { name: "Reveal the agent's lines · README.md" })).toBeDefined()
    expect(filesStatus(view)).toBe("")

    pressReveal(view)
    await waitFor(() => expect(filesStatus(view)).toBe("Opened README.md from the cue."))
    expect(view.getByRole("textbox", { name: "README.md" })).toBeDefined()

    await openFromTree(view, "prefetch.ts")
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
    expect(filesStatus(view)).toBe("")

    await openFromTree(view, "README.md")
    await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toBe("# readme\n"))
    expect(filesStatus(view)).toBe("")
    expect(readPaths(daemon)).toEqual(["apps/dashboard/focus.tsx", "README.md", "apps/dashboard/prefetch.ts", "README.md"])
  })

  test("a range-less cue Reveal the editor refused does not make a later plain tree open of that file claim the cue", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: rangelessCue } }), drafts: refusingStore() })
    const editor = await openFocus(view)
    type(editor, "fragile\n")
    await waitFor(() => expect(editorStatus(view)).toContain("Draft not stored: Quota exceeded. It lives only in this editor."))

    pressReveal(view)
    await waitFor(() => expect(filesStatus(view)).toBe("Could not open README.md: Unsaved changes to apps/dashboard/focus.tsx are not stored: save or discard them first"))
    expect(view.container.querySelector("[data-desk-files-status]")!.className).toContain("text-amber")
    expect(editorOf(view.container)).toBe(editor)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\nfragile\n")
    expect(view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })).toBeDefined()
    expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true")
    expect(readPaths(daemon)).toEqual(["apps/dashboard/focus.tsx"])

    fireEvent.click(view.getByRole("button", { name: "Discard" }))
    await waitFor(() => expect(view.getByText("Saved")).toBeDefined())
    await openFromTree(view, "README.md")

    expect(view.getByRole("textbox", { name: "README.md" })).toBeDefined()
    await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toBe("# readme\n"))
    expect(readPaths(daemon)).toEqual(["apps/dashboard/focus.tsx", "README.md"])
    expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBeNull()

    expect(filesStatus(view)).toBe("")
  })
})


describe("carrying a card to the board (DK-04)", () => {
  const dragData = (element: HTMLElement) => {
    const written: Record<string, string> = {}
    const transfer = { setData: (type: string, value: string) => { written[type] = value }, effectAllowed: "none" }
    fireEvent.dragStart(element, { dataTransfer: transfer })
    return written
  }
  const pathBar = (view: ReturnType<typeof render>) => view.container.querySelector("[data-desk-path]") as HTMLElement

  test("the path bar carries the OPEN FILE, and the bubble carries the SELECTED LINES — each written the way the board reads it", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))

    const carriedFile = dragData(pathBar(view))
    expect(JSON.parse(carriedFile[BOARD_CARD_DRAG_TYPE]!)).toEqual({
      source: { machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx" },
    })
    expect(Object.keys(carriedFile)).toContain(cardKindType("file"))

    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    const carriedLines = JSON.parse(dragData(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement)[BOARD_CARD_DRAG_TYPE]!)
    expect(carriedLines.source).toEqual({ machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx" })
    expect(carriedLines.range).toEqual({ from: 1, to: 2 })
    expect(carriedLines.revision).toBe("abcdef1234")
  })

  test("neither is offered where the desk has no board: nothing conjures one, and a drag with nowhere to land is not drawn", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(pathBar(view).getAttribute("draggable")).toBe("false")
    expect(view.queryByRole("button", { name: /^More for focus/ })).toBeNull()

    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    expect(view.container.querySelector("[data-file-editor-bubble]")!.getAttribute("draggable")).toBe("false")
  })

  test("Escape closes the file's ⋯, and so does a press outside it", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    fireEvent.click(view.getByRole("button", { name: "More for focus.tsx" }))
    expect(view.container.querySelector("[data-desk-file-menu]")).not.toBeNull()
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" })
    await waitFor(() => expect(view.container.querySelector("[data-desk-file-menu]")).toBeNull())

    fireEvent.click(view.getByRole("button", { name: "More for focus.tsx" }))
    expect(view.container.querySelector("[data-desk-file-menu]")).not.toBeNull()
    fireEvent.pointerDown(view.container.querySelector("[data-worker-desk]") as HTMLElement)
    await waitFor(() => expect(view.container.querySelector("[data-desk-file-menu]")).toBeNull())
    fireEvent.click(view.getByRole("button", { name: "More for focus.tsx" }))
    fireEvent.pointerDown(view.getByRole("button", { name: "More for focus.tsx" }))
    expect(view.container.querySelector("[data-desk-file-menu]")).not.toBeNull()
  })

  test("a hand that cannot drag asks instead: the file's ⋯ and the selection's ⋯ each hand the board the same card", async () => {
    boardPlaced.length = 0
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))

    fireEvent.click(view.getByRole("button", { name: "More for focus.tsx" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Add this file to the board" }))
    await waitFor(() => expect(boardPlaced).toHaveLength(1))
    expect(boardPlaced[0]).toEqual({ source: { machine: "dev-example", root: "monorepo", path: "apps/dashboard/focus.tsx" } })

    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    fireEvent.click(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByRole("button", { name: "More for this selection" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Add these lines to the board" }))
    await waitFor(() => expect(boardPlaced).toHaveLength(2))
    expect((boardPlaced[1] as { range?: unknown }).range).toEqual({ from: 1, to: 2 })
  })

  test("a selection carried from an UNSAVED buffer claims no revision: the saved hash is not what those lines say", async () => {
    boardPlaced.length = 0
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))

    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    fireEvent.click(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByRole("button", { name: "More for this selection" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Add these lines to the board" }))
    await waitFor(() => expect(boardPlaced).toHaveLength(1))
    expect((boardPlaced[0] as { revision?: string }).revision).toBe("abcdef1234")

    type(editor, "DRAFT\n")
    await waitFor(() => expect(view.getByText("Unsaved · v2")).toBeDefined())
    select(editor, 6, 21)
    await waitFor(() => expect(view.container.querySelector("[data-file-editor-bubble]")).not.toBeNull())
    fireEvent.click(within(view.container.querySelector("[data-file-editor-bubble]") as HTMLElement).getByRole("button", { name: "More for this selection" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Add these lines to the board" }))
    await waitFor(() => expect(boardPlaced).toHaveLength(2))
    const drafted = boardPlaced[1] as { revision?: string; range?: unknown }
    expect(drafted.revision).toBeUndefined()
    expect(drafted.range).toEqual({ from: 1, to: 2 })
  })

  test("pressing a card on the board opens what it names, at its lines", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))

    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
  })

  const until = (what: string, ready: () => boolean) =>
    waitFor(() => {
      if (!ready()) throw new Error(what)
    })

  test("a card opens the file region when it is not standing: the card is a door", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, desk: null })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the board never stood", () => view.container.querySelector("[data-desk-board]") !== null)
    expect(view.container.querySelector("[data-region='files']")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await until(
      "the card named a file and no file region opened to hold it",
      () => view.container.querySelector('[data-region="files"]') !== null,
    )
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
  })

  test("a card naming another machine explains itself, and no read is asked for", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, desk: null })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the board never stood", () => view.container.querySelector("[data-desk-board]") !== null)
    const readsBefore = daemon.of("filesRead").length

    fireEvent.click(view.getByRole("button", { name: "press the card on another machine" }))
    await until("the file region never opened", () => view.container.querySelector('[data-region="files"]') !== null)
    await waitFor(() => expect(view.getByText(/is on far-box; this Worker is on/)).toBeDefined())
    expect(daemon.of("filesRead").length).toBe(readsBefore)
  })

  test("a read that failed for any other reason — a byte limit, a machine briefly unreachable — leaves the card openable: it is not known to be off the disk", async () => {
    const { daemon } = transientDaemon("File reply byte limit exceeded")
    const { view } = mountDesk({ daemon })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the board never stood", () => view.container.querySelector("[data-desk-board]") !== null)
    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: File reply byte limit exceeded"))
    expect(view.container.querySelector("[data-card-reach-here]")?.getAttribute("data-card-reach-here")).toBe("here")
  })

  test("an agent saying it moved the tree gives a card that would not open its chance back, and lists the folders again", async () => {
    const { daemon, state } = transientDaemon(NOT_ON_DISK)
    const moved = (at: string) => draw({ treeMoved: { [pi.id]: at } })
    const { view, rerender } = mountDesk({ daemon, region: moved("t1") })
    await until("the files region never stood", () => view.container.querySelector('[data-region="files"]') !== null)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the board never stood", () => view.container.querySelector("[data-desk-board]") !== null)

    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await until(
      "the card was never written off",
      () => view.container.querySelector("[data-card-reach-here]")?.getAttribute("data-card-reach-here") === "gone",
    )
    const listsBefore = daemon.of("filesList").length

    state.available = true
    rerender({ draw: moved("t2") })
    await until(
      "the card never got its chance back",
      () => view.container.querySelector("[data-card-reach-here]")?.getAttribute("data-card-reach-here") === "here",
    )
    await waitFor(() => expect(daemon.of("filesList").length).toBeGreaterThan(listsBefore))
  })

  test("the tree moving also asks again for the file the region holds but could not read — the card's file, once it arrives (DK-12)", async () => {
    const { daemon, state } = transientDaemon(NOT_ON_DISK)
    const moved = (at: string) => draw({ treeMoved: { [pi.id]: at } })
    const { view, rerender } = mountDesk({ daemon, region: moved("t1") })
    await until("the files region never stood", () => view.container.querySelector('[data-region="files"]') !== null)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the board never stood", () => view.container.querySelector("[data-desk-board]") !== null)
    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await waitFor(() => expect(editorStatus(view)).toBe(`Could not open the file: ${NOT_ON_DISK}`))
    const readsBefore = state.reads
    state.available = true
    rerender({ draw: moved("t2") })
    await waitFor(() => expect(state.reads).toBe(readsBefore + 1))
    await waitFor(() => expect(editorStatus(view)).not.toContain("Could not open"))
    rerender({ draw: moved("t3") })
    await waitFor(() => expect(state.reads).toBe(readsBefore + 2))
  })

  test("the tree says which branch git is on now, marks the rows git changed, and dots the folders above them", async () => {
    const daemon = fakeDaemon()
    daemon.setStatus({
      kind: "git",
      branch: "feat/desk",
      head: "abcdef0123456789abcdef0123456789abcdef01",
      changes: [
        { path: "apps/dashboard/focus.tsx", kind: "modified", staged: false },
        { path: "README.md", kind: "untracked", staged: false },
        { path: "apps/gone.ts", kind: "deleted", staged: true },
      ],
      truncated: false,
      fingerprint: "dirty-1",
    })
    const { view } = mountDesk({ daemon, region: draw({ roots: [{ name: "monorepo", label: "monorepo · main" }] }) })
    await waitFor(() => expect(view.container.querySelector("[data-desk-branch]")?.textContent).toBe("feat/desk"))
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("monorepo")
    expect(view.container.querySelector("[data-desk-changed]")!.textContent).toBe("3")
    expect(daemon.of("filesStatus").map((call) => [call.input.sessionId, call.input.root])).toEqual([[pi.id, "monorepo"]])
    const readme = view.getByRole("button", { name: /README\.md/ })
    expect(readme.querySelector("[data-desk-change]")?.getAttribute("data-desk-change")).toBe("untracked")
    expect(view.getByRole("button", { name: "apps" }).querySelector("[data-desk-changed-under]")).not.toBeNull()
    await openFocus(view)
    expect(view.getByRole("button", { name: /focus\.tsx/ }).querySelector("[data-desk-change]")?.getAttribute("data-desk-change")).toBe("modified")
    expect(view.getByRole("button", { name: /prefetch\.ts/ }).querySelector("[data-desk-change]")).toBeNull()
  })

  test("git saying the tree moved — a checkout in a terminal — lists the folders again and reads a clean file again; the same tree again does neither", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    expect(editor.state.doc.toString()).toBe("const scope = 1\n// 😀 wide\n")
    const listsBefore = daemon.of("filesList").length
    const readsBefore = daemon.of("filesRead").length
    await waitFor(() => expect(daemon.of("filesStatus").length).toBeGreaterThan(0))

    fireEvent.focus(window)
    await waitFor(() => expect(daemon.of("filesStatus").length).toBeGreaterThan(1))
    expect(daemon.of("filesList").length).toBe(listsBefore)
    expect(daemon.of("filesRead").length).toBe(readsBefore)

    daemon.files.set("apps/dashboard/focus.tsx", { revision: "checkedout1", text: "const scope = 2\n" })
    daemon.setStatus({ kind: "git", branch: "other", head: "1111111111111111111111111111111111111111", changes: [], truncated: false, fingerprint: "after-checkout" })
    fireEvent.focus(window)
    await waitFor(() => expect(view.container.querySelector("[data-desk-branch]")?.textContent).toBe("other"))
    await waitFor(() => expect(daemon.of("filesList").length).toBeGreaterThan(listsBefore))
    await waitFor(() => expect(editor.state.doc.toString()).toBe("const scope = 2\n"))
  })

  test("a root that is no repository keeps the roster's label, and a daemon without the action is asked a bounded number of times, then left alone", async () => {
    const daemon = fakeDaemon()
    daemon.setStatus({ kind: "none", reason: "Not a git repository." })
    const { view } = mountDesk({ daemon, region: draw({ roots: [{ name: "monorepo", label: "monorepo · shared" }] }) })
    await waitFor(() => expect(daemon.of("filesStatus").length).toBe(1))
    expect(view.container.querySelector("[data-desk-branch]")).toBeNull()
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("monorepo · shared")
  })

  test("a card brings the file region back off the rail — the iPad case, where opening the board always tucks it", async () => {
    setScreenWidth(1024, 768)
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await openFocus(view)
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await until("the file never went to the rail", () => view.container.querySelector("[data-region-stub='files']") !== null)

    fireEvent.click(view.getByRole("button", { name: "press the card" }))
    await until(
      "the card left the file region on the rail",
      () => view.container.querySelector("[data-region-stub='files']") === null,
    )
    expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined()
  })
})


describe("the files path bar", () => {
  test("names the open file and what happened to it, and carries the cue's reveal for a file that is not the one open", async () => {
    const cue = { root: "monorepo", path: "apps/dashboard/prefetch.ts", note: "the gate", at: "2026-09-06T10:00:00Z", by: "agent" as const }
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: cue } }) })
    const bar = view.container.querySelector("[data-desk-path-bar]") as HTMLElement
    expect(within(bar).getByText("No file open")).toBeDefined()
    expect(bar.querySelector("[data-desk-file-word]")).toBeNull()

    await openFocus(view)
    expect(within(bar).getByText("apps/dashboard/focus.tsx")).toBeDefined()
    expect(bar.querySelector("[data-desk-file-word]")).toBeNull()
    await waitFor(() => expect(within(bar).getByText("Saved")).toBeDefined())
    expect(within(bar).getByRole("button", { name: "Save" })).toBeDefined()
    expect(view.container.querySelector("[data-file-editor-header]")).toBeNull()

    expect(view.container.querySelector("[data-file-editor-lens]")).toBeNull()
    fireEvent.click(within(bar).getByRole("button", { name: "Reveal the agent's lines · prefetch.ts" }))
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
    await waitFor(() => expect(within(bar).getByText("apps/dashboard/prefetch.ts")).toBeDefined())

    fireEvent.click(view.getByRole("button", { name: "ghost.ts" }))
    await waitFor(() => expect(bar.querySelector("[data-desk-file-word]")!.textContent).toBe("unread"))
  })

  test("keeps the file name when the path does not fit: the folders are what the ellipsis eats, at every width", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    await openFocus(view)
    const path = view.container.querySelector("[data-desk-path]") as HTMLElement
    expect(path.getAttribute("dir")).toBe("rtl")
    expect(path.className).toContain("truncate")
    expect(path.className).toContain("text-left")
    expect(path.querySelector("bdi")!.textContent).toBe("apps/dashboard/focus.tsx")
  })
})


describe("the tree", () => {
  test("unfolds the folders the open file lives in, wherever the open came from, and lists each of them once", async () => {
    const cue = { root: "monorepo", path: "apps/dashboard/prefetch.ts", at: "2026-09-06T10:00:00Z", by: "agent" as const }
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: cue } }) })
    await waitFor(() => expect(view.getByRole("button", { name: "apps" })).toBeDefined())
    expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("false")

    revealCue(view)
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
    await waitFor(() => expect(view.getByRole("button", { name: "prefetch.ts" }).getAttribute("aria-current")).toBe("true"))
    expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("true")
    expect(view.getByRole("button", { name: "dashboard" }).getAttribute("aria-expanded")).toBe("true")
    expect(daemon.of("filesList").map((call) => call.input.path)).toEqual(["", "apps", "apps/dashboard"])
  })

  test("a fold the human closed stays closed: following the open file happens once per file, and no later listing reopens it", async () => {
    const cue = { root: "monorepo", path: "apps/dashboard/prefetch.ts", at: "2026-09-06T10:00:00Z", by: "agent" as const }
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, region: draw({ reveal: { [pi.id]: cue } }) })
    await waitFor(() => expect(view.getByRole("button", { name: "apps" })).toBeDefined())
    await openFocus(view)
    expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("true")

    fireEvent.click(view.getByRole("button", { name: "apps" }))
    expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("false")

    fireEvent.click(view.getByRole("button", { name: "List the folders again" }))
    await waitFor(() => expect(daemon.of("filesList").filter((call) => call.input.path === "").length).toBeGreaterThan(1))
    expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("false")

    revealCue(view)
    await waitFor(() => expect(view.getByRole("textbox", { name: "apps/dashboard/prefetch.ts" })).toBeDefined())
    await waitFor(() => expect(view.getByRole("button", { name: "apps" }).getAttribute("aria-expanded")).toBe("true"))
  })
})


describe("find in file", () => {
  test("selects the next match as the query is typed or Next is pressed, counts the matches, and says when there are none", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    expect((view.getByRole("button", { name: "Find in file" }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.queryByRole("searchbox", { name: "Find in file" })).toBeNull()
    const editor = await openFocus(view)
    const field = openFind(view)
    const count = () => view.container.querySelector("[data-desk-find-count]")!.textContent
    fireEvent.input(field, { target: { value: "SCOPE" } })
    await waitFor(() => expect(count()).toBe("1 of 1"))
    expect(editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)).toBe("scope")
    fireEvent.input(field, { target: { value: "e" } })
    await waitFor(() => expect(count()).toBe("1 of 2"))
    fireEvent.click(view.getByRole("button", { name: "Next match" }))
    await waitFor(() => expect(count()).toBe("2 of 2"))
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(count()).toBe("1 of 2"))
    fireEvent.input(field, { target: { value: "nowhere" } })
    await waitFor(() => expect(count()).toBe("No matches"))
    fireEvent.keyDown(field, { key: "Escape" })
    expect(view.queryByRole("searchbox", { name: "Find in file" })).toBeNull()
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Find in file" }))
    expect(view.getByRole("textbox", { name: "apps/dashboard/focus.tsx" })).toBeDefined()

    const again = openFind(view)
    expect(document.activeElement).toBe(again)
    fireEvent.click(within(view.container.querySelector("[data-desk-find]") as HTMLElement).getByRole("button", { name: "Close find" }))
    expect(view.queryByRole("searchbox", { name: "Find in file" })).toBeNull()
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Find in file" }))
  })

  test("⌘F and Ctrl+F from the editor open find, and a second press selects the query standing in it", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    const editor = await openFocus(view)
    fireEvent.keyDown(editor.contentDOM, { key: "f", metaKey: true })
    const field = view.getByRole("searchbox", { name: "Find in file" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "scope" } })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(view.queryByRole("searchbox", { name: "Find in file" })).toBeNull()

    fireEvent.keyDown(editor.contentDOM, { key: "F", ctrlKey: true })
    const again = view.getByRole("searchbox", { name: "Find in file" }) as HTMLInputElement
    fireEvent.input(again, { target: { value: "scope" } })
    editor.focus()
    fireEvent.keyDown(editor.contentDOM, { key: "f", metaKey: true })
    expect(document.activeElement).toBe(again)
    expect([again.selectionStart, again.selectionEnd]).toEqual([0, "scope".length])
  })
})


describe("at 390px", () => {
  test("kit presses take the phone's 36px, the desk's own rows wear the stylesheet's phone rule, and the three surfaces still stand", async () => {
    setScreenWidth(390)
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.container.querySelector("[data-region-row]")!.getAttribute("data-region-row")).toBe("stacked")
    expect(view.container.querySelector("[data-region-divider]")).toBeNull()
    expect(view.container.querySelector("[data-desk-path-bar]")!.className).toContain("touch:h-11")
    const column = view.container.querySelector("[data-desk-editor-column]")!
    expect(column.className).toContain("min-h-[20rem]")
    expect(column.className).toContain("@min-[1000px]/desk:min-h-0")
    expect(column.className).toContain("contain-size")
    expect(view.container.querySelector("[data-desk-files]")!.className).not.toContain("min-h-[260px]")
    expect(view.queryByRole("group", { name: "Files in Monorepo" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Show the file tree" }))
    expect(view.getByRole("group", { name: "Files in Monorepo" }).parentElement!.parentElement!.className).toContain("@max-[1000px]/desk:max-h-[30dvh]")
    expect((await view.findByRole("button", { name: "apps" })).className).toContain("touch:min-h-11")
    expect((view.getByRole("button", { name: "Close desk" }) as HTMLElement).style.width).toBe("44px")
    await openFocus(view)
    expect(openFind(view).className).toContain("touch:h-9")
  })
})


describe("the desk over an owner's per-session facts", () => {
  test("a session without a files entry has no Files — said in the Files region, the board and the chat still standing — and nothing is listed for it", async () => {
    expect(NO_FILES).toBe("This Worker has no Files to pair on.")
    const daemon = fakeDaemon()
    const view = render(
      <WorkerDesk
        draw={null}
        sessions={[left(pi, FILE_AND_CHAT), shell]}
        frame={null}
        dispatch={daemon.dispatch}
        stage={stageOf([], pi.id)}
        staged={pi.id}
        Conversation={FakeConversation}
        Boards={FakeBoards}
        files={{ [shell.id]: { root: "other", label: "Other", lsp: { kind: "on" } } }}
        reveal={{}}
      />,
    )
    expect(within(view.getByRole("region", { name: "Files" })).getByText(NO_FILES)).toBeDefined()
    expect(view.container.querySelector("[data-desk-no-files]")).not.toBeNull()
    expect(view.container.querySelector("[data-desk-path-bar]")).toBeNull()
    expect(view.getByRole("region", { name: "Conversation" }).querySelector(`[data-conversation="${pi.id}"]`)).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" }).querySelector("[data-boards]")!.getAttribute("data-boards")).toBe(JSON.stringify({ session: pi.id }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(daemon.calls).toEqual([])
  })

  test("the session's own root is the tree's eyebrow and every call names it; the owner's crumb stands under the name; the LSP word is the entry's", async () => {
    const daemon = fakeDaemon()
    const view = render(
      <WorkerDesk
        draw={null}
        sessions={[left(pi, FILE_AND_CHAT), shell]}
        frame={null}
        dispatch={daemon.dispatch}
        stage={stageOf([], pi.id)}
        staged={pi.id}
        Conversation={FakeConversation}
        Boards={FakeBoards}
        files={{ [pi.id]: { root: "worker:s-1", label: "monorepo · main", lsp: { kind: "off", reason: "No tsserver in this clone." } } }}
        reveal={{}}
        crumb={(session) => `Worker · ${session.machine} · monorepo · main`}
      />,
    )
    expect(view.getByText("Worker · dev-example · monorepo · main")).toBeDefined()
    expect(view.container.querySelector("[data-desk-root]")!.textContent).toBe("monorepo")
    await waitFor(() => expect(daemon.of("filesList").map((call) => call.input.root)).toEqual(["worker:s-1"]))
    await openFocus(view)
    expect(daemon.of("filesRead").map((call) => [call.input.sessionId, call.input.machine, call.input.root, call.input.path])).toEqual([[pi.id, "dev-example", "worker:s-1", "apps/dashboard/focus.tsx"]])
    const editor = editorOf(view.container)
    type(editor, "sc")
    startCompletion(editor)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(daemon.of("filesComplete")).toEqual([])
    expect(within(pathBar(view)!).getByText("LSP off")).toBeDefined()
  })
})


describe("a Worker nobody has opened anything in", () => {
  test("opens as one region — the conversation, filling the desk — with no file region, no board, no rail and nothing asked of the daemon", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon, desk: null })
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(view.container.querySelectorAll("[data-region-stub]")).toHaveLength(0)
    expect(view.container.querySelector("[data-region-divider]")).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(daemon.calls).toEqual([])
    expect(view.container.querySelector("[data-boards]")).toBeNull()
    expect(view.container.querySelector("[data-desk-board-door]")!.getAttribute("data-desk-board-door")).toBe("absent")
  })

  test("a drawing waiting behind a door nobody has pressed lights the glyph — a dot on the door, never a region conjured (DK-08)", async () => {
    const daemon = fakeDaemon()
    const drawn = { ...pi, conversation: { ...pi.conversation, drawing: true } }
    const { view } = mountDesk({ daemon, desk: null, sessions: [drawn, shell] })
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(view.container.querySelector("[data-boards]")).toBeNull()
    expect(daemon.calls).toEqual([])
    const door = view.container.querySelector("[data-desk-board-door]")!
    expect(door.getAttribute("data-desk-board-door")).toBe("waiting")
    expect(view.container.querySelector("[data-desk-board-waiting]")).not.toBeNull()
    expect(view.getByRole("button", { name: "Open the board · B — a drawing is waiting" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open the board · B — a drawing is waiting" }))
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(door.getAttribute("data-desk-board-door")).toBe("open")
    expect(view.container.querySelector("[data-desk-board-waiting]")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Tuck the board · B" }))
    expect(view.container.querySelector("[data-desk-board-tucked]")).not.toBeNull()
    expect(view.container.querySelector("[data-desk-board-waiting]")).toBeNull()
  })

  test("a session with no drawing keeps the plain door, and a desk lent no whiteboard cannot light one however much is drawn (DK-08)", () => {
    const daemon = fakeDaemon()
    const undrawn = { ...pi, conversation: { ...pi.conversation, drawing: false } }
    const plain = mountDesk({ daemon, desk: null, sessions: [undrawn, shell] })
    expect(plain.view.container.querySelector("[data-desk-board-door]")!.getAttribute("data-desk-board-door")).toBe("absent")
    expect(plain.view.container.querySelector("[data-desk-board-waiting]")).toBeNull()
    cleanup()
    const drawn = { ...pi, conversation: { ...pi.conversation, drawing: true } }
    const none = mountDesk({ daemon, desk: null, sessions: [drawn, shell], boards: null })
    expect(none.view.container.querySelector("[data-desk-board-door]")!.getAttribute("data-desk-board-door")).toBe("unavailable")
    expect(none.view.container.querySelector("[data-desk-board-waiting]")).toBeNull()
  })

  test("the shell's `⋯ → Open board` lands here as a request: the board region opens — from closed or from the rail — once per request, by its id (DK-09)", () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon, desk: null })
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    rerender({ boardRequest: { id: 1 } })
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Tuck the board · B" }))
    expect(view.container.querySelector("[data-desk-board-tucked]")).not.toBeNull()
    rerender({ boardRequest: { id: 1 } })
    expect(view.container.querySelector("[data-desk-board-tucked]")).not.toBeNull()
    rerender({ boardRequest: { id: 2 } })
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(view.container.querySelector("[data-desk-board-tucked]")).toBeNull()
  })

  test("a desk lent no whiteboard opens nothing for the shell's Open board (DK-09)", () => {
    const daemon = fakeDaemon()
    const { view, rerender } = mountDesk({ daemon, desk: null, boards: null })
    rerender({ boardRequest: { id: 7 } })
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(view.container.querySelector("[data-desk-board-door]")!.getAttribute("data-desk-board-door")).toBe("unavailable")
  })

  test("opening a region puts it on the desk and in what is remembered — one blob, holding both lists", async () => {
    const daemon = fakeDaemon()
    const remembered: Array<string | null> = []
    const addressed: string[] = []
    const { view } = mountDesk({ daemon, desk: null, rememberDesk: (session, next) => { addressed.push(session); remembered.push(next) } })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(remembered).toHaveLength(1)
    expect(addressed).toEqual([pi.id])
    expect(JSON.parse(remembered.at(-1)!)).toEqual({ v: 2, opened: ["board", "chat"], sizes: { chat: 3, board: 4 }, tucked: [] })

    expect(daemon.of("filesList")).toHaveLength(0)
    fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
    const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
    const field = within(door).getByRole("combobox") as HTMLInputElement
    fireEvent.input(field, { target: { value: "apps/dashboard/" } })
    await waitFor(() => expect(within(door).getByText("Monorepo · apps/dashboard")).toBeDefined())
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("region", { name: "Files" })).toBeDefined())
    await waitFor(() =>
      expect(JSON.parse(remembered.at(-1)!)).toEqual({
        v: 2,
        opened: ["files", "board", "chat"],
        sizes: { chat: 3, board: 4, files: 6 },
        tucked: [],
        file: "apps/dashboard/focus.tsx",
      }),
    )
  })

  test("the agent's Reveal is a door too: it opens the file region on a desk that has none, and that is remembered", async () => {
    const daemon = fakeDaemon()
    const remembered: Array<string | null> = []
    const { view } = mountDesk({
      daemon,
      desk: null,
      region: draw({ reveal: { [pi.id]: { root: "monorepo", path: "apps/dashboard/focus.tsx", at: "2026-09-06T10:00:00Z", by: "agent" as const } } }),
      rememberDesk: (_session, next) => remembered.push(next),
    })
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Reveal" }))
    await waitFor(() => expect(view.getByRole("region", { name: "Files" })).toBeDefined())
    await waitFor(() =>
      expect(JSON.parse(remembered.at(-1)!)).toEqual({
        v: 2,
        opened: ["files", "chat"],
        sizes: { chat: 3, files: 6 },
        tucked: [],
        file: "apps/dashboard/focus.tsx",
      }),
    )
  })

  test("a desk nobody rearranges writes nothing: the memory is what you changed, not what you looked at", async () => {
    const daemon = fakeDaemon()
    const remembered: Array<string | null> = []
    mountDesk({ daemon, desk: FILE_AND_CHAT, rememberDesk: (_session, next) => remembered.push(next) })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(remembered).toEqual([])
  })
})

describe("coming back to a Worker you arranged", () => {
  test("the regions, their order, their shares, what is on the rail and the file all come back", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({
      daemon,
      desk: {
        opened: ["board", "files", "chat"],
        layout: { sizes: { chat: 2, files: 7, board: 4 }, tucked: [] },
        file: "apps/dashboard/focus.tsx",
      },
    })
    const row = view.container.querySelector("[data-region-row]") as HTMLElement
    expect([...row.querySelectorAll("[data-region]")].map((region) => region.getAttribute("data-region"))).toEqual(["files", "board", "chat"])
    const share = (name: string) => (view.getByRole("region", { name }) as HTMLElement).style.flexGrow
    expect([share("Files"), share("Board"), share("Conversation")]).toEqual(["7", "4", "2"])
    await waitFor(() => expect(daemon.of("filesRead")).toHaveLength(1))
    expect(daemon.of("filesRead")[0]!.input.path).toBe("apps/dashboard/focus.tsx")
    await waitFor(() => expect(view.getByRole("button", { name: "focus.tsx" }).getAttribute("aria-current")).toBe("true"))
    expect(view.container.querySelector("[data-desk-dropped]")).toBeNull()
  })

  test("a region left on the rail comes back on the rail, not standing", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({
      daemon,
      desk: {
        opened: ["files", "board", "chat"],
        layout: { sizes: { files: 7, board: 4, chat: 2 }, tucked: ["board"] },
        file: "apps/dashboard/focus.tsx",
      },
    })
    expect(standing(view)).toEqual(["files", "chat"])
    expect(onRail(view)).toEqual(["board"])
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Bring the board back · B" }))
    await waitFor(() => expect(standing(view)).toEqual(["files", "board", "chat"]))
    expect((view.getByRole("region", { name: "Board" }) as HTMLElement).style.flexGrow).toBe("4")
  })

  test("the memory is per Worker: staging another one opens ITS desk, not this one's", async () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({
      daemon,
      sessions: [left(pi, FILE_AND_CHAT), shell],
      desk: null,
      staged: shell.id,
    })
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(daemon.calls).toEqual([])
  })
})

describe("a remembered desk that cannot be stood up again", () => {
  test("no whiteboard lent: the board is dropped, the desk opens on the rest, and it says what it dropped", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({
      daemon,
      boards: null,
      desk: {
        opened: ["files", "board", "chat"],
        layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
      },
    })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    const note = view.container.querySelector("[data-desk-dropped]") as HTMLElement
    expect(note.textContent).toContain("The board could not be opened — the shell lent this desk no whiteboard.")
    fireEvent.click(within(note).getByRole("button", { name: "Dismiss" }))
    expect(view.container.querySelector("[data-desk-dropped]")).toBeNull()
  })

  test("the workspace is gone: the file region opens and says so, the file is dropped by name, and nothing is listed", async () => {
    const daemon = fakeDaemon()
    const view = render(
      <WorkerDesk
        draw={null}
        sessions={[left(pi, { ...FILE_AND_CHAT, file: "apps/dashboard/focus.tsx" }), shell]}
        frame={null}
        dispatch={daemon.dispatch}
        stage={stageOf([], pi.id)}
        staged={pi.id}
        Conversation={FakeConversation}
        Boards={FakeBoards}
        files={{}}
        reveal={{}}
      />,
    )
    expect(within(view.getByRole("region", { name: "Files" })).getByText(NO_FILES)).toBeDefined()
    expect(view.container.querySelector("[data-desk-dropped]")!.textContent).toContain(
      `The file you left open could not be reopened — ${NO_FILES}`,
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(daemon.calls).toEqual([])
  })

  test("the file is gone or the machine unreachable: the desk opens on it anyway and the read's failure is what says so", async () => {
    const { daemon, state } = transientDaemon()
    const { view } = mountDesk({ daemon, desk: { ...FILE_AND_CHAT, file: "README.md" } })
    expect(view.getByRole("region", { name: "Files" })).toBeDefined()
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    await waitFor(() => expect(editorStatus(view)).toBe("Could not open the file: Temporary unavailable"))
    expect(state.reads).toBe(1)

    state.available = true
    fireEvent.click(view.getByRole("button", { name: "README.md" }))
    await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toBe("# readme\n"))
  })

  test("bytes that are not a desk at all open the first desk and say so", () => {
    const daemon = fakeDaemon()
    const { view } = mountDesk({
      daemon,
      desk: null,
      sessions: [{ ...pi, desk: "⟨not a desk⟩" }, shell],
    })
    expect(view.getByRole("region", { name: "Conversation" })).toBeDefined()
    expect(view.queryByRole("region", { name: "Files" })).toBeNull()
    expect(view.container.querySelector("[data-desk-dropped]")!.textContent).toContain(
      "The desk you left could not be read, so this one opened fresh.",
    )
  })
})


describe("decoding the answers", () => {
  test("a listing must name the folder it was asked for; a save is saved or conflict; a completion carries positions", () => {
    expect(() => decodeListAnswer({ root: "monorepo", path: "apps", entries: [] }, "monorepo", "")).toThrow("The filesList answer names monorepo/apps, not monorepo/")
    expect(() => decodeListAnswer({ root: "monorepo", path: "", entries: [{ name: "a/b", kind: "file" }] }, "monorepo", "")).toThrow("plain name")
    expect(decodeListAnswer({ root: "monorepo", path: "", entries: [{ name: "x", kind: "weird" }], truncated: "yes" }, "monorepo", "")).toEqual({ root: "monorepo", path: "", entries: [{ name: "x", kind: "other" }], truncated: false, limit: 1 })
    expect(() => decodeSaveAnswer({ kind: "saved" })).toThrow("neither saved nor conflict")
    expect(() => decodeSaveAnswer({ kind: "conflict", saved: { text: "x" } })).toThrow("The filesSave answer has no revision and text")
    expect(() => decodeCompleteAnswer({ version: 1, items: [{ label: "a", text: "a" }] })).toThrow("positions")
    expect(decodeCompleteAnswer({ version: 1, items: [{ label: "a", text: "a", start: { line: 1, column: 0 }, end: { line: 1, column: 1 }, detail: 3 }] })).toEqual({ version: 1, items: [{ label: "a", text: "a", start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }] })
  })

  test("the block fences around text that holds a fence, and names an unsaved draft kept only in memory", () => {
    const block = fileBlockOf("sess-a1", {
      share: {
        owner: "sess-a1",
        resource: { machine: "dev-example", root: "monorepo", path: "notes.md" },
        range: { start: { line: 2, column: 0 }, end: { line: 4, column: 3 } },
        text: "```ts\nx\n```",
        provenance: { kind: "unsaved", version: 4, baseRevision: "0123456789", stored: false },
      },
    })
    expect(block.split("\n")).toEqual([TEND_FILE_HEADER, "session: sess-a1 · machine: dev-example · root: monorepo · path: notes.md", "lines 2–4 · unsaved v4 over 0123456 · draft in memory only", "reference only — nothing has been written to this file", "````md", "```ts", "x", "```", "````"])
  })
})


const rowKind = (view: ReturnType<typeof render>) => view.container.querySelector("[data-region-row]")!.getAttribute("data-region-row")
const standing = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll("[data-region]")].map((element) => element.getAttribute("data-region"))
const onRail = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll("[data-region-stub]")].map((element) => element.getAttribute("data-region-stub"))

describe("at 1024×768 (the iPad's landscape)", () => {
  test("two regions and an edge rail: the board and the file are alternates, and the one asked for keeps the screen", async () => {
    setScreenWidth(1024, 768)
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    expect(rowKind(view)).toBe("across")
    expect(standing(view)).toEqual(["files", "chat"])

    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await waitFor(() => expect(standing(view)).toEqual(["board", "chat"]))
    expect(onRail(view)).toEqual(["files"])

    fireEvent.click(view.container.querySelector("[data-region-stub='files']") as HTMLElement)
    await waitFor(() => expect(standing(view)).toEqual(["files", "chat"]))
    expect(onRail(view)).toEqual(["board"])
  })

  test("the rail, the dividers and the desk's own boxes are all a finger's size", async () => {
    setScreenWidth(1024, 768)
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await waitFor(() => expect(view.container.querySelector("[data-region-rail]")).not.toBeNull())
    expect((view.container.querySelector("[data-region-rail]") as HTMLElement).className).toContain("w-11")
    const divider = view.container.querySelector("[data-region-divider]") as HTMLElement
    expect(divider.className).toContain("w-3")
    expect(divider.className).toContain("after:-left-4")
    expect((view.getByRole("button", { name: "Open a region" }) as HTMLElement).style.width).toBe("44px")
  })

  test("a desk that ARRIVES with three regions is read down to two, and is not edited: turning back stands all three", async () => {
    setScreenWidth(1440)
    const daemon = fakeDaemon()
    const layouts: DeskArrangement[] = []
    const { view, rerender } = mountDesk({ daemon, onArrangement: (next) => layouts.push(next) })
    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await waitFor(() => expect(standing(view)).toEqual(["files", "board", "chat"]))
    const written = layouts.length

    setScreenWidth(1024, 768)
    rerender({})
    await waitFor(() => expect(standing(view)).toEqual(["files", "chat"]))
    expect(onRail(view)).toEqual(["board"])
    expect(layouts).toHaveLength(written)

    setScreenWidth(1440)
    rerender({})
    await waitFor(() => expect(standing(view)).toEqual(["files", "board", "chat"]))
    expect(layouts).toHaveLength(written)
  })
})

describe("at 834×1194 (the iPad's portrait)", () => {
  test("one region above the conversation, sized by a horizontal divider, with the rest on a rail at the foot", async () => {
    setScreenWidth(834, 1194)
    const daemon = fakeDaemon()
    const { view } = mountDesk({ daemon })
    expect(rowKind(view)).toBe("down")
    expect(standing(view)).toEqual(["files", "chat"])
    const divider = view.container.querySelector("[data-region-divider]") as HTMLElement
    expect(divider.getAttribute("aria-orientation")).toBe("horizontal")
    expect(divider.className).toContain("cursor-row-resize")
    expect(divider.className).toContain("h-3")

    fireEvent.click(view.getByRole("button", { name: "Open the board · B" }))
    await waitFor(() => expect(standing(view)).toEqual(["board", "chat"]))
    const rail = view.container.querySelector("[data-region-rail]") as HTMLElement
    expect(rail.className).toContain("border-t")
    expect(rail.className).toContain("h-11")
    expect(onRail(view)).toEqual(["files"])
  })
})

const cueRevision = "a".repeat(64)
const historicalCue = { kind: "file-cue", version: 1, sessionId: pi.id, at: "2026-09-14T08:00:00.000Z", target: { machine: "dev-example", root: "monorepo", rootPath: "/work", path: "apps/dashboard/prefetch.ts", range: { start: { line: 1, column: 0 }, end: { line: 1, column: 6 } } }, observedRevision: cueRevision }
const GenericBody = () => <span>Generic body</span>
const CueConversation: Mounted["Conversation"] = ({ sessionId, presentation }) => {
  const Body = presentation?.ToolBody
  return Body ? <Body tool={{ sessionId, epoch: 1, entryKey: "receipt", toolCallId: "cue", toolName: "tend", call: null, result: { content: [], details: historicalCue, isError: false, completeness: "complete" }, partialText: null, phase: "completed" }} fallback={<GenericBody />} Diff={() => null} /> : <GenericBody />
}

test("historical cue arrival opens nothing; explicit return uses the guarded editor read", async () => {
  const daemon = fakeDaemon()
  daemon.files.set(historicalCue.target.path, { revision: cueRevision, text: "export const prefetch = true\n" })
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation })
  expect(daemon.of("filesRead")).toHaveLength(0)
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toContain("prefetch"))
  expect(daemon.of("filesRead")[0]?.input).toMatchObject({ expectedRootPath: "/work", expectedRevision: cueRevision, path: historicalCue.target.path })
})

test("a changed historical target refuses without presenting a successful reveal", async () => {
  const daemon = fakeDaemon()
  const dispatch = daemon.dispatch
  daemon.dispatch = async (action, input) => {
    if (action === "filesRead" && "expectedRevision" in input) throw new Error("The historical file revision changed")
    return dispatch(action, input)
  }
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await view.findByText(/historical file revision changed/)
  expect(view.container.textContent).not.toContain("Revealed lines")
})

test("historical return to an open dirty buffer refuses and preserves all edits", async () => {
  const daemon = fakeDaemon()
  daemon.files.set(historicalCue.target.path, { revision: cueRevision, text: "export const prefetch = true\n" })
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toContain("prefetch"))
  type(editorOf(view.container), "// local unsaved words")
  await view.findByText(/Unsaved · v/)
  const words = editorOf(view.container).state.doc.toString()
  const reads = daemon.of("filesRead").length
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await view.findByText(/open buffer does not match this historical cue/)
  expect(editorOf(view.container).state.doc.toString()).toBe(words)
  expect(daemon.of("filesRead")).toHaveLength(reads)
})

test("return to an already open clean file revalidates root and revision without replacing the editor", async () => {
  const daemon = fakeDaemon()
  daemon.files.set(historicalCue.target.path, { revision: cueRevision, text: "export const prefetch = true\n" })
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await waitFor(() => expect(editorOf(view.container).state.doc.toString()).toContain("prefetch"))
  const editor = editorOf(view.container)
  await view.findByText("Saved")
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await waitFor(() => expect(daemon.of("filesRead")).toHaveLength(2))
  expect(daemon.of("filesRead")[1]?.input).toMatchObject({ expectedRootPath: "/work", expectedRevision: cueRevision })
  expect(editorOf(view.container)).toBe(editor)
})

test("a late same-file verification cannot select into a newly edited buffer", async () => {
  const daemon = fakeDaemon()
  const file = { revision: cueRevision, text: "export const prefetch = true\n" }
  daemon.files.set(historicalCue.target.path, file)
  const answer = deferred<object>()
  const dispatch = daemon.dispatch
  let reads = 0
  daemon.dispatch = async (action, input) => {
    if (action === "filesRead" && ++reads === 2) return answer.promise
    return dispatch(action, input)
  }
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await view.findByText("Revealed line 1 of prefetch.ts.")
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await waitFor(() => expect(reads).toBe(2))
  const editor = editorOf(view.container)
  type(editor, "// changed")
  await view.findByText(/Unsaved · v/)
  const selected = selection(editor)
  answer.resolve(file)
  await view.findByText(/open buffer changed while checking/)
  expect(editor.state.doc.toString()).toContain("// changed")
  expect(selection(editor)).toEqual(selected)
})

test("historical return waits for restored drafts and refuses selecting into them", async () => {
  const daemon = fakeDaemon()
  daemon.files.set(historicalCue.target.path, { revision: cueRevision, text: "export const prefetch = true\n" })
  const drafts = memoryDraftStore()
  const first = mountDesk({ daemon, drafts, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(first.view.getByRole("button", { name: "Reveal file" }))
  await first.view.findByText("Saved")
  act(() => type(editorOf(first.view.container), "// remembered draft"))
  await waitFor(() => expect(editorStatus(first.view)).toContain("memory"))
  const words = editorOf(first.view.container).state.doc.toString()
  first.view.unmount()
  const second = mountDesk({ daemon, drafts, toolBody: GenericBody, Conversation: CueConversation })
  fireEvent.click(second.view.getByRole("button", { name: "Reveal file" }))
  await second.view.findByText(/open buffer does not match this historical cue/)
  expect(editorOf(second.view.container).state.doc.toString()).toBe(words)
  expect(second.view.container.textContent).not.toContain("Revealed line")
  expect(editorOf(second.view.container).state.selection.main.empty).toBe(true)
})

for (const matches of [true, false]) test(`conflict Reload saved ${matches ? "admits its matching" : "refuses the old"} historical receipt`, async () => {
  const daemon = fakeDaemon()
  const older = matches ? "b".repeat(64) : cueRevision
  const newer = matches ? cueRevision : "b".repeat(64)
  daemon.files.set(historicalCue.target.path, { revision: older, text: "old saved text\n" })
  const { view } = mountDesk({ daemon, toolBody: GenericBody, Conversation: CueConversation, desk: { ...FILE_AND_CHAT, file: historicalCue.target.path } })
  await view.findByText("Saved")
  const editor = editorOf(view.container)
  act(() => type(editor, "my draft"))
  await view.findByText(/Unsaved · v/)
  fireEvent.click(view.getByRole("button", { name: /^Save$/ }))
  await waitFor(() => expect(daemon.saves).toHaveLength(1))
  const saved = { revision: newer, text: "new saved text\n" }
  daemon.files.set(historicalCue.target.path, saved)
  daemon.saves[0]!.answer.resolve({ kind: "conflict", saved })
  await view.findByText("Conflict")
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  await view.findByText(/open buffer does not match this historical cue/)
  expect(editor.state.doc.toString()).toContain("my draft")
  expect(daemon.of("filesRead")).toHaveLength(1)
  fireEvent.click(view.getByRole("button", { name: "Reload saved" }))
  await view.findByText("Saved")
  expect(editor.state.doc.toString()).toBe(saved.text)
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  if (matches) {
    await view.findByText("Revealed line 1 of prefetch.ts.")
    expect(daemon.of("filesRead")).toHaveLength(2)
    expect(daemon.of("filesRead")[1]!.input).toMatchObject({ expectedRootPath: "/work", expectedRevision: newer })
  } else {
    await view.findByText(/open buffer does not match this historical cue/)
    expect(daemon.of("filesRead")).toHaveLength(1)
    expect(view.container.textContent).not.toContain("Revealed line")
  }
})

test("Find opens Source from prose and advancing a match restores Source", async () => {
  const { view } = mountDesk({ daemon: fakeDaemon() })
  fireEvent.click(await view.findByRole("button", { name: "README.md" }))
  await view.findByText("Saved")
  fireEvent.click(view.getByRole("button", { name: "Read as prose" }))
  expect((view.container.querySelector("[data-file-editor-host]") as HTMLElement).hidden).toBe(true)
  const field = openFind(view)
  expect((view.container.querySelector("[data-file-editor-host]") as HTMLElement).hidden).toBe(false)
  fireEvent.input(field, { target: { value: "readme" } })
  await waitFor(() => expect(view.container.querySelector("[data-desk-find-count]")?.textContent).toBe("1 of 1"))
  fireEvent.click(view.getByRole("button", { name: "Read as prose" }))
  fireEvent.click(view.getByRole("button", { name: "Next match" }))
  expect((view.container.querySelector("[data-file-editor-host]") as HTMLElement).hidden).toBe(false)
  const editor = editorOf(view.container)
  expect(editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to)).toBe("readme")
})

test("a partial tree filter offers browsing without claiming all files were searched", async () => {
  const daemon = fakeDaemon()
  daemon.partialIndex()
  const { view } = mountDesk({ daemon })
  fireEvent.input(view.getByRole("searchbox", { name: "Filter files" }), { target: { value: "missing-file" } })
  await waitFor(() => expect(view.container.querySelector("[data-desk-filter-note]")?.textContent).toContain("indexed subset"))
  expect(view.container.querySelector("[data-desk-filter-note]")?.textContent).toContain("Other files may be missing")
  const browse = view.getByRole("button", { name: "Browse folders" })
  browse.focus()
  fireEvent.click(browse, { detail: 0 })
  expect(document.activeElement).toBe(view.getByRole("searchbox", { name: "Filter files" }))
  expect((view.getByRole("searchbox", { name: "Filter files" }) as HTMLInputElement).value).toBe("")
  expect(await view.findByRole("button", { name: "README.md" })).toBeDefined()
})

test("desk menu exposes implemented resources and closes through its supplied stage", async () => {
  const opened: Array<{ key: string; how: string | undefined }> = []
  const { view } = mountDesk({ daemon: fakeDaemon(), opened })
  fireEvent.click(view.getByRole("button", { name: "Open a region" }))
  expect(view.queryByRole("menuitem", { name: /Web/ })).toBeNull()
  expect(view.queryByRole("menuitem", { name: /Terminal/ })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Close desk" }))
  expect(opened.at(-1)).toEqual({ key: "(closed)", how: undefined })
})

test("failed file recovery retries the requested identity without silently changing roots", async () => {
  const { daemon, state } = transientDaemon()
  const { view } = mountDesk({ daemon, desk: { ...FILE_AND_CHAT, file: "README.md" } })
  await waitFor(() => expect(view.container.querySelector("[data-desk-file-recovery]")?.textContent).toContain("dev-example · monorepo/README.md"))
  expect(view.queryByText("Saved")).toBeNull()
  state.available = true
  fireEvent.click(view.getByRole("button", { name: "Retry file" }))
  await view.findByText("Saved")
  expect(state.reads).toBe(2)
  expect(editorOf(view.container).state.doc.toString()).toBe("# readme\n")
})

test("a partial picker index offers clearing the search to browse", async () => {
  const daemon = fakeDaemon()
  daemon.partialIndex()
  const { view } = mountDesk({ daemon })
  fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
  const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
  const field = within(door).getByRole("combobox")
  fireEvent.input(field, { target: { value: "no-match" } })
  const browse = await within(door).findByRole("button", { name: "Browse folders" })
  fireEvent.click(browse)
  expect((field as HTMLInputElement).value).toBe("")
  expect(await within(door).findByText("README.md")).toBeDefined()
})


test("repository identity stays stable in tree, header and file picker until branch status arrives", async () => {
  const daemon = fakeDaemon()
  const dispatch = daemon.dispatch
  const pending = deferred<object>()
  daemon.dispatch = (action, input) => action === "filesStatus" ? pending.promise : dispatch(action, input)
  const { view } = mountDesk({ daemon, region: draw({ roots: [{ name: "monorepo", label: "monorepo · stale-branch" }] }), crumb: (_session, label) => `Workspace ${label}` })
  expect(view.container.querySelector("[data-desk-root]")?.textContent).toBe("monorepo")
  expect(view.container.querySelector("[data-desk-branch]")).toBeNull()
  expect(view.getByText("Workspace monorepo")).toBeDefined()
  expect(view.getByRole("group", { name: "Files in monorepo" })).toBeDefined()
  fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
  const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
  expect(await within(door).findByText("monorepo")).toBeDefined()
  expect(view.container.textContent).not.toContain("stale-branch")
  await act(async () => { pending.resolve({ kind: "git", branch: "actual-branch", head: "0123456789abcdef0123456789abcdef01234567", changes: [], truncated: false, fingerprint: "current" }); await pending.promise })
  await waitFor(() => expect(view.getByText("Workspace monorepo · actual-branch")).toBeDefined())
  expect(within(door).getByText("monorepo · actual-branch")).toBeDefined()
})

test("failed file A does not label file B failed while B is still opening", async () => {
  const daemon = fakeDaemon()
  const dispatch = daemon.dispatch
  const pending = deferred<object>()
  daemon.dispatch = (action, input) => {
    const path = (input as { path?: string }).path
    if (action === "filesRead" && path === "README.md") return Promise.reject(new Error("Read A failed"))
    if (action === "filesRead" && path === "apps/dashboard/focus.tsx") return pending.promise
    return dispatch(action, input)
  }
  const { view } = mountDesk({ daemon, desk: { ...FILE_AND_CHAT, file: "README.md" } })
  await waitFor(() => expect(view.container.querySelector("[data-desk-file-recovery]")?.textContent).toContain("monorepo/README.md"))
  fireEvent.click(await view.findByRole("button", { name: "apps" }))
  fireEvent.click(await view.findByRole("button", { name: "dashboard" }))
  fireEvent.click(await view.findByRole("button", { name: "focus.tsx" }))
  await waitFor(() => expect(view.getByText("Opening…")).toBeDefined())
  expect(view.getByText("Opening dev-example · monorepo/apps/dashboard/focus.tsx")).toBeDefined()
  expect(view.queryByText("Saved")).toBeNull()
  expect((view.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
  expect(view.container.querySelector("[data-desk-file-recovery]")).toBeNull()
  expect(view.container.textContent).not.toContain("Could not open dev-example · monorepo/apps/dashboard/focus.tsx")
  await act(async () => { pending.resolve({ revision: "abcdef1234", text: "const scope = 1\n" }); await pending.promise })
  await view.findByText("Saved")
  expect(view.queryByText("Opening dev-example · monorepo/apps/dashboard/focus.tsx")).toBeNull()
  expect(view.container.querySelector("[data-desk-file-recovery]")).toBeNull()
})

test("partial picker recovery is a focusable button even when file matches exist", async () => {
  const daemon = fakeDaemon()
  daemon.partialIndex()
  const { view } = mountDesk({ daemon })
  fireEvent.keyDown(view.container.querySelector("[data-worker-desk]") as HTMLElement, { key: "p", metaKey: true })
  const door = view.container.querySelector("[data-desk-file-door]") as HTMLElement
  const field = within(door).getByRole("combobox") as HTMLInputElement
  fireEvent.input(field, { target: { value: "README" } })
  expect(await within(door).findByRole("option", { name: /README.md/ })).toBeDefined()
  const browse = await within(door).findByRole("button", { name: "Browse folders" })
  expect(browse.tabIndex).toBe(0)
  browse.focus()
  expect(document.activeElement).toBe(browse)
  fireEvent.click(browse, { detail: 0 })
  expect(field.value).toBe("")
  expect(document.activeElement).toBe(field)
  expect(await within(door).findByText("README.md")).toBeDefined()
  expect(view.container.querySelector("[data-desk-path]")?.textContent).toBe("No file open")
})
