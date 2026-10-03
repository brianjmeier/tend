
import { memoryDraftStore, webStorageDraftStore, type DraftStore, type FileEditorResource, type FileEditorTransport } from "tend/kit"

import { decodeCompleteAnswer, decodeReadAnswer, decodeSaveAnswer } from "./desk-answers"
import type { FileCueReceipt } from "../lib/desk-types"

type Dispatch = (action: string, input: object) => Promise<object>

export const sameResource = (a: FileEditorResource, b: FileEditorResource): boolean => a.machine === b.machine && a.root === b.root && a.path === b.path
export const resourceKey = (of: { readonly machine: string; readonly root: string; readonly path: string }): string =>
  `${of.machine}\u0000${of.root}\u0000${of.path}`

const cancelled = (signal: AbortSignal) => {
  if (signal.aborted) throw new Error("Cancelled")
}

export type HistoricalReads = {
  pending: FileCueReceipt | null
  readonly revisions: Map<string, string>
}
export const cueResource = (receipt: FileCueReceipt): FileEditorResource => ({ machine: receipt.target.machine, root: receipt.target.root, path: receipt.target.path })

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
