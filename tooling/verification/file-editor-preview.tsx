
import { StrictMode } from "react"
import { browserRendererIO, createRendererRoot } from "../../packages/renderer/src/platform/renderer-io"

import "../../packages/kit/src/design-system.css"
import { BoardTabs, Presence, ZoomPill } from "../../packages/kit/src/index"
import { FileEditor } from "../../packages/kit/src/file-editor"
import { memoryDraftStore, webStorageDraftStore, type CompletionItem, type FileEditorTransport, type SavedFile } from "../../packages/kit/src/file-editor-model"
import { installScreenMark } from "../../packages/kit/src/screen"

installScreenMark()

const params = new URLSearchParams(window.location.search)
if (params.get("appearance") === "dark") document.documentElement.dataset.appearance = "dark"

const SOURCE = `export function isThreadScopedNotificationFocusReady(
  surface: NotificationFocusSurface,
  intent: NotificationIntent,
): boolean {
  const scope = resolveWorkspaceRouteId(intent.href)
  if (scope === null) return false
  const index = surface.threadIndex(scope)
  if (index === undefined) return false

  // A cached index that is fresh-but-stale still defeats the
  // deep link: the card the notification points at may not be
  // in it yet. Wait for status freshness before selecting. 😀
  if (surface.isFetching(scope)) return false

  const thread = index.byId.get(intent.threadId)
  if (thread === undefined) return false
  return surface.isMounted(thread.cardId)
}

export const Card = ({ title }: { title: string }) => <article className="card">{title}</article>
`

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const revisionOf = (text: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, "0") + "preview"
}

const WORDS = ["surface", "scope", "intent", "index", "thread", "resolveWorkspaceRouteId", "NotificationFocusSurface", "NotificationIntent"]

const SOURCE_TEXT = params.get("eol") === "crlf" ? SOURCE.replace(/\n/g, "\r\n") : SOURCE
const savedTexts: string[] = []
Object.assign(window, { previewSavedTexts: savedTexts })

function previewTransport(): FileEditorTransport {
  let saved: SavedFile = { revision: revisionOf(SOURCE_TEXT), text: SOURCE_TEXT }
  const lsp = params.get("lsp") ?? "on"
  return {
    load: async (_resource, signal) => {
      await sleep(250)
      if (signal.aborted) throw new Error("Aborted")
      return saved
    },
    save: async ({ expectedRevision, text }, signal) => {
      await sleep(600)
      if (signal.aborted) throw new Error("Aborted")
      const mode = params.get("save") ?? "ok"
      if (mode === "fail") throw new Error('The machine "dev-brian" is unreachable.')
      if (mode === "conflict" || expectedRevision !== saved.revision) {
        saved = { revision: revisionOf(saved.text + "\n// changed by pi"), text: saved.text + "\n// changed by pi" }
        return { kind: "conflict", saved }
      }
      saved = { revision: revisionOf(text), text }
      savedTexts.push(text)
      return { kind: "saved", revision: saved.revision }
    },
    ...(lsp === "off"
      ? {}
      : {
          complete: async (request, signal) => {
            await sleep(300)
            if (signal.aborted) throw new Error("Aborted")
            if (lsp === "fail") throw new Error("TypeScript server exited")
            const lines = request.text.split("\n")
            const line = lines[request.position.line - 1] ?? ""
            const before = line.slice(0, request.position.column)
            const prefix = /[\w$]*$/.exec(before)?.[0] ?? ""
            const start = { line: request.position.line, column: request.position.column - prefix.length }
            const items: CompletionItem[] = WORDS.filter((word) => word.startsWith(prefix)).map((word) => ({ label: word, text: word, start, end: request.position, detail: "preview" }))
            return { version: request.version, items }
          },
        }),
  }
}

const storeOf = () => {
  const store = params.get("store") ?? "memory"
  if (store === "web") return webStorageDraftStore(window.localStorage)
  if (store === "refuse") {
    const inner = memoryDraftStore()
    return { ...inner, write: async () => { throw new Error("Quota exceeded") } }
  }
  return memoryDraftStore()
}

function BoardStandIn() {
  return (
    <div
      className="relative min-h-0 flex-1 bg-surface"
      style={{ backgroundImage: "radial-gradient(circle, var(--color-line-strong) 0.8px, transparent 0.9px)", backgroundSize: "22px 22px" }}
    >
      <BoardTabs boards={[{ name: "diagram-proof", active: true }, { name: "scratch" }]} />
      <ZoomPill zoom={0.91} />
      <div className="absolute left-[24px] top-[64px] w-[180px] rounded-card border border-line bg-card p-3 text-meta text-ink shadow-card">
        <div className="font-medium">the gate</div>
        <div className="mt-1 font-mono text-fact text-muted">focus.ts · 127–130</div>
      </div>
      <Presence className="absolute bottom-[14px] left-[24px]">pi · reading focus.ts</Presence>
    </div>
  )
}

const transport = previewTransport()
const store = storeOf()
const shares: unknown[] = []
Object.assign(window, { previewShares: shares })

function Preview() {
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-paper text-ink">
      <FileEditor
        owner="s:w-extract"
        resource={{ machine: "dev-brian", root: "monorepo", path: "apps/dashboard/lib/notification-center/focus.tsx" }}
        transport={transport}
        store={store}
        onShare={(share) => {
          shares.push(share)
          console.log("share", share)
        }}
        companion={params.get("companion") === "off" ? undefined : <BoardStandIn />}
      />
    </div>
  )
}

createRendererRoot(document.querySelector("#root")!, browserRendererIO()).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
)
