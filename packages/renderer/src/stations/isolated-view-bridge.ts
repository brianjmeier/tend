import type { TendClientPort } from "../../../protocol/src/client"
import type { SessionOpening } from "../../../kit/src/view"
import { sessionOfKey } from "../../../kit/src/session-key"
import { isStationId } from "../../../protocol/src/wire-vocabulary"

export const MAX_VIEW_SOURCE_BYTES = 4 * 1024 * 1024
const MAX_ACTION_BYTES = 16 * 1024
export const MAX_PENDING_ACTIONS = 8
export const MAX_ACTIONS_PER_FRAME = 256
const encoder = new TextEncoder()

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const bytes = (value: unknown): number => {
  try { return encoder.encode(JSON.stringify(value)).byteLength }
  catch { return Infinity }
}

export type ViewAction = { readonly id: number; readonly name: string; readonly stationId?: string; readonly input: Record<string, unknown> }

export const decodeViewAction = (value: unknown): ViewAction | null => {
  if (!record(value)) return null
  const keys = Object.keys(value).sort().join(",")
  if (keys !== "id,input,kind,name" && keys !== "id,input,kind,name,stationId") return null
  if (value.kind !== "action" ||
      !Number.isSafeInteger(value.id) || (value.id as number) < 1 || (value.id as number) > 2_147_483_647 ||
      typeof value.name !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(value.name) ||
      !record(value.input) || bytes(value.input) > MAX_ACTION_BYTES) return null
  if ("stationId" in value) {
    const stationId = value.stationId
    if (!isStationId(stationId)) return null
    return { id: value.id as number, name: value.name, stationId, input: value.input }
  }
  return { id: value.id as number, name: value.name, input: value.input }
}

export type StageMove =
  | { readonly kind: "open"; readonly key: string; readonly how: SessionOpening | null }
  | { readonly kind: "open-session"; readonly sessionId: string; readonly how: SessionOpening }
  | { readonly kind: "close" }

const OPENINGS: readonly unknown[] = ["replace", "beside", "tab"] satisfies readonly SessionOpening[]
const MAX_STAGE_KEY_LENGTH = 1024
export const MAX_STAGE_MOVES_PER_WINDOW = 4
export const STAGE_MOVE_WINDOW_MS = 1_000

const stageKey = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_STAGE_KEY_LENGTH

const opening = (value: unknown): value is SessionOpening => OPENINGS.includes(value)

export const decodeStageMove = (value: unknown): StageMove | null => {
  if (!record(value)) return null
  const keys = Object.keys(value).sort().join(",")
  if (keys === "kind" && value.kind === "close") return { kind: "close" }
  if (keys === "how,key,kind" && value.kind === "open" && stageKey(value.key) && sessionOfKey(value.key) !== "" &&
      (value.how === null || opening(value.how)))
    return { kind: "open", key: value.key, how: value.how }
  if (keys === "how,kind,sessionId" && value.kind === "open-session" && stageKey(value.sessionId) && opening(value.how))
    return { kind: "open-session", sessionId: value.sessionId, how: value.how }
  return null
}

const sessionOfMove = (move: StageMove): string | null => {
  if (move.kind === "open-session") return move.sessionId
  if (move.kind === "open") return sessionOfKey(move.key)
  return null
}

export type IsolatedStage = {
  readonly sessionOwner: (sessionId: string) => string | null
  readonly move: (move: StageMove) => void
  readonly now: () => number
}

export const viewSourceBytes = (source: string): number => encoder.encode(source).byteLength

type IsolatedFramePost = NonNullable<TendClientPort["isolatedViews"]>["postFrame"]
type IsolatedSharesMachine = NonNullable<TendClientPort["isolatedViews"]>["sharesMachine"]

export const postIsolatedViewPort: IsolatedFramePost = (frame, port) => {
  const receiver = frame.contentWindow
  if (receiver === null) throw new Error("The authored view frame has no receiving window.")
  receiver.postMessage({ kind: "tend-isolated-view-port" }, "*", [port])
}

export const openIsolatedViewChannel = (
  frame: HTMLIFrameElement,
  stationId: string,
  dispatch: (stationId: string, action: string, input: object) => Promise<object>,
  sharesMachine: IsolatedSharesMachine,
  postFrame: IsolatedFramePost,
  stage: IsolatedStage,
  onStatus?: (status: { readonly kind: "rendered" } | { readonly kind: "error"; readonly message: string }) => void,
): { readonly port: MessagePort; readonly close: () => void } => {
  if (frame.sandbox.value !== "allow-scripts") throw new Error("The authored view frame must have an opaque origin.")
  const channel = new MessageChannel()
  const pending = new Set<number>()
  const seen = new Set<number>()
  let moved: readonly number[] = []
  const admitsMove = (move: StageMove): boolean => {
    const sessionId = sessionOfMove(move)
    const owner = sessionId === null ? null : stage.sessionOwner(sessionId)
    if (sessionId !== null && (owner === null || !sharesMachine(stationId, owner))) return false
    const at = stage.now()
    moved = moved.filter(time => at - time < STAGE_MOVE_WINDOW_MS)
    if (moved.length >= MAX_STAGE_MOVES_PER_WINDOW) return false
    moved = [...moved, at]
    return true
  }
  channel.port1.onmessage = (event: MessageEvent<unknown>) => {
    if (record(event.data) && Object.keys(event.data).join(",") === "kind" && event.data.kind === "rendered") {
      onStatus?.({ kind: "rendered" }); return
    }
    if (record(event.data) && event.data.kind === "error" && typeof event.data.message === "string") {
      onStatus?.({ kind: "error", message: event.data.message.slice(0, 1000) }); return
    }
    if (record(event.data) && Object.keys(event.data).sort().join(",") === "id,kind" && event.data.kind === "action-abandoned" &&
        typeof event.data.id === "number") {
      pending.delete(event.data.id); return
    }
    const staged = decodeStageMove(event.data)
    if (staged !== null) {
      if (admitsMove(staged)) stage.move(staged)
      return
    }
    const action = decodeViewAction(event.data)
    if (action === null || pending.size >= MAX_PENDING_ACTIONS || seen.size >= MAX_ACTIONS_PER_FRAME || seen.has(action.id)) return
    seen.add(action.id)
    const target = action.stationId ?? stationId
    if (!sharesMachine(stationId, target)) {
      channel.port1.postMessage({ kind: "action-error", id: action.id, message: `The station "${target}" is not on this view's machine.` })
      return
    }
    pending.add(action.id)
    void dispatch(target, action.name, action.input).then(
      (result) => {
        if (bytes(result) <= MAX_ACTION_BYTES) channel.port1.postMessage({ kind: "action-result", id: action.id, result })
        else channel.port1.postMessage({ kind: "action-error", id: action.id, message: "The action result is too large for the isolated view." })
      },
      (error: unknown) => channel.port1.postMessage({ kind: "action-error", id: action.id, message: error instanceof Error ? error.message.slice(0, 1000) : "The action failed." }),
    ).finally(() => { pending.delete(action.id) })
  }
  try {
    postFrame(frame, channel.port2)
  } catch (error) {
    channel.port1.close()
    channel.port2.close()
    throw error
  }
  return { port: channel.port1, close: () => { channel.port1.close(); channel.port2.close() } }
}
