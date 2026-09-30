/** The only parent authority an opaque-origin authored view receives is its
 * own station's action dispatcher. No credential, nonce, line or audience
 * method crosses this port. The iframe must have `sandbox="allow-scripts"`
 * without `allow-same-origin`; its opaque origin cannot open the phone vault. */

const MAX_SOURCE_BYTES = 4 * 1024 * 1024
const MAX_PROPS_BYTES = 1024 * 1024
const MAX_ACTION_BYTES = 16 * 1024
const MAX_PENDING_ACTIONS = 8
const MAX_ACTIONS_PER_FRAME = 256
const encoder = new TextEncoder()

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const bytes = (value: unknown): number => {
  try { return encoder.encode(JSON.stringify(value)).byteLength }
  catch { return Infinity }
}

export type ViewAction = { readonly id: number; readonly name: string; readonly input: Record<string, unknown> }

export const decodeViewAction = (value: unknown): ViewAction | null => {
  if (!record(value) || Object.keys(value).sort().join(",") !== "id,input,kind,name" || value.kind !== "action" ||
      !Number.isSafeInteger(value.id) || (value.id as number) < 1 || (value.id as number) > 2_147_483_647 ||
      typeof value.name !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(value.name) ||
      !record(value.input) || bytes(value.input) > MAX_ACTION_BYTES) return null
  return { id: value.id as number, name: value.name, input: value.input }
}

export const viewPayloadFits = (source: string, props: unknown): boolean =>
  encoder.encode(source).byteLength <= MAX_SOURCE_BYTES && bytes(props) <= MAX_PROPS_BYTES

/** The channel is lent only after the trusted frame loaded. A malicious view
 * may ask for its own action, but cannot invent a signing or routing verb. */
export const openIsolatedViewChannel = (
  frame: HTMLIFrameElement,
  stationId: string,
  dispatch: (stationId: string, action: string, input: object) => Promise<object>,
  onStatus?: (status: { readonly kind: "rendered" } | { readonly kind: "error"; readonly message: string }) => void,
): { readonly port: MessagePort; readonly close: () => void } => {
  if (frame.sandbox.value !== "allow-scripts") throw new Error("The authored view frame must have an opaque origin.")
  const channel = new MessageChannel()
  const pending = new Set<number>()
  const seen = new Set<number>()
  channel.port1.onmessage = (event: MessageEvent<unknown>) => {
    if (record(event.data) && Object.keys(event.data).join(",") === "kind" && event.data.kind === "rendered") {
      onStatus?.({ kind: "rendered" }); return
    }
    if (record(event.data) && event.data.kind === "error" && typeof event.data.message === "string") {
      onStatus?.({ kind: "error", message: event.data.message.slice(0, 1000) }); return
    }
    const action = decodeViewAction(event.data)
    if (action === null || pending.size >= MAX_PENDING_ACTIONS || seen.size >= MAX_ACTIONS_PER_FRAME || seen.has(action.id)) return
    seen.add(action.id)
    pending.add(action.id)
    void dispatch(stationId, action.name, action.input).then(
      (result) => {
        if (bytes(result) <= MAX_ACTION_BYTES) channel.port1.postMessage({ kind: "action-result", id: action.id, result })
        else channel.port1.postMessage({ kind: "action-error", id: action.id, message: "The action result is too large for the isolated view." })
      },
      (error: unknown) => channel.port1.postMessage({ kind: "action-error", id: action.id, message: error instanceof Error ? error.message.slice(0, 1000) : "The action failed." }),
    ).finally(() => { pending.delete(action.id) })
  }
  frame.contentWindow?.postMessage({ kind: "tend-isolated-view-port" }, "*", [channel.port2])
  return { port: channel.port1, close: () => { channel.port1.close(); channel.port2.close() } }
}
