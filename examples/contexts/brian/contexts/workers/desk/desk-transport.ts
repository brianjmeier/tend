/**
 * The editor's three calls, as plain dispatches — the kit's FileEditor
 * talks to a transport, and the desk's is the context's actions with the
 * answers decoded — plus the identity of a file on the wire and where the
 * unsaved buffers are kept.
 */

import { memoryDraftStore, webStorageDraftStore, type DraftStore, type FileEditorResource, type FileEditorTransport } from "tend/kit"

import { decodeCompleteAnswer, decodeReadAnswer, decodeSaveAnswer } from "../lib/desk-answers"
import type { FileCueReceipt } from "../lib/desk-types"

type Dispatch = (action: string, input: object) => Promise<object>

/* The kit keeps its own `sameResource` inside file-editor-model, off the
   served catalogue; the three-field compare is restated here once. */
export const sameResource = (a: FileEditorResource, b: FileEditorResource): boolean => a.machine === b.machine && a.root === b.root && a.path === b.path
/* One string for one file, for the set of what would not read (DK-12). NUL
   cannot appear in any of the three, so no two files share a key. */
export const resourceKey = (of: { readonly machine: string; readonly root: string; readonly path: string }): string =>
  `${of.machine}\u0000${of.root}\u0000${of.path}`

const cancelled = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error("Cancelled")
}

/** The historical cue's guards: the receipt whose open is under way, and
 *  the revision each file was last read or saved at. */
export type HistoricalReads = {
  pending: FileCueReceipt | null
  readonly revisions: Map<string, string>
}
export const cueResource = (receipt: FileCueReceipt): FileEditorResource => ({ machine: receipt.target.machine, root: receipt.target.root, path: receipt.target.path })

/** No signal crosses the wire: a request the editor cancelled is refused
 *  when its answer lands, and the controller drops it by generation too.
 *
 *  `wire` is the completion version sequence of this editor identity. It
 *  only grows — across reopened buffers, whose own versions restart at 1,
 *  and across a recreated transport — so the backend's per-editor stale
 *  rule never refuses a fresh request. The answer must name exactly the
 *  number sent; it is then handed back as the buffer version the
 *  controller asked with, whose own stale checks (version and text
 *  unchanged since the request, same open) stand untouched. */
export function transportFor(sessionId: string, editorId: string, lsp: boolean, dispatchRef: { readonly current: Dispatch }, wire: { current: number }, history: HistoricalReads): FileEditorTransport {
  const identity = (resource: FileEditorResource) => ({ sessionId, machine: resource.machine, root: resource.root, path: resource.path })
  const call = async (action: string, input: object, signal: AbortSignal): Promise<unknown> => {
    cancelled(signal)
    const answer = await dispatchRef.current(action, input)
    cancelled(signal)
    return answer
  }
  return {
    load: async (resource, signal) => {
      const receipt = history.pending
      const guards = receipt !== null && sameResource(cueResource(receipt), resource)
        ? { expectedRootPath: receipt.target.rootPath, expectedRevision: receipt.observedRevision } : {}
      const loaded = decodeReadAnswer(await call("filesRead", { ...identity(resource), ...guards }, signal))
      history.revisions.set(resourceKey(resource), loaded.revision)
      return loaded
    },
    save: async ({ resource, expectedRevision, text }, signal) => {
      const result = decodeSaveAnswer(await call("filesSave", { ...identity(resource), expectedRevision, text }, signal))
      // A conflict supplies the saved copy that Reload saved will adopt.
      // Until adoption, dirty/conflict status still refuses historical return.
      history.revisions.set(resourceKey(resource), result.kind === "saved" ? result.revision : result.saved.revision)
      return result
    },
    ...(lsp
      ? {
          complete: async (request, signal) => {
            const sent = ++wire.current
            const answer = decodeCompleteAnswer(
              await call(
                "filesComplete",
                { ...identity(request.resource), editorId, version: sent, text: request.text, line: request.position.line, column: request.position.column },
                signal,
              ),
            )
            if (answer.version !== sent) throw new Error(`The filesComplete answer names version ${answer.version}, not ${sent}`)
            return { version: request.version, items: answer.items }
          },
        }
      : {}),
  }
}

/** Drafts outlive a reload when the webview lends storage; otherwise they
 *  live for this desk's life and the editor prints that truth. */
export function draftStoreFor(): DraftStore {
  try {
    const storage = window.localStorage
    storage.getItem("tend.desk.draft-probe")
    return webStorageDraftStore(storage)
  } catch {
    return memoryDraftStore()
  }
}

export const randomId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(36).slice(2)
