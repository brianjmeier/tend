import {
  TendMutationError,
  type TendMutationErrorCode,
} from "./client"
import {
  hasExactKeys,
  isRecord,
  MUTATION_WIRE_MESSAGES,
} from "../../src/wire-vocabulary"

const SAFE_MESSAGES: Record<TendMutationErrorCode, string> = {
  "invalid-session-input":
    "Tend could not use that session request. Retry or refresh the canvas.",
  "identity-unavailable":
    "Tend could not name a new session. Retry to try again.",
  "artifact-already-exists":
    "That artifact already exists. Refresh the canvas and try again.",
  "context-unavailable":
    "That context is not available. Choose another context and retry.",
  "session-not-found":
    "That session is no longer available. Retry to refresh the canvas.",
  "session-preparation-failed":
    "That context could not prepare the session. Retry or inspect the context’s workspace state.",
  "session-revive-unavailable":
    "This session cannot be revived. Start a new session instead.",
  "session-arrival-refused":
    "That context did not accept this session. Retry, or check what the context is doing.",
  "context-builder-unavailable":
    "No Context Builder program is installed. Copy one into profiles/context-builder, beside your contexts, then retry.",
  "context-builder-load-failed":
    "The Context Builder program could not be loaded. Fix profiles/context-builder, then retry.",
  "program-input-failed":
    "The session could not receive this action. Retry to try again.",
  "program-close-failed":
    "Tend could not close the session program. Retry to try again.",
  "session-cleanup-failed":
    "Tend could not finish cleaning up the session. Retry to try again.",
  "artifact-request-invalid":
    "That artifact action is invalid. Refresh the artifact and try again.",
  "artifact-not-found":
    "That artifact is no longer available. Refresh the canvas and try again.",
  "artifact-revision-conflict":
    "That artifact changed. Reopen it before sending the action.",
  "artifact-archived":
    "That artifact is archived and cannot accept actions.",
  "artifact-store-unavailable":
    "Tend could not read the artifact. Retry to try again.",
  "registry-unavailable":
    "Tend could not update its saved session state. Retry to try again.",
  "zellij-unavailable":
    "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
  "context-action-unavailable":
    "That context action is no longer available. Refresh the canvas, then try again.",
  "context-action-invalid":
    "The context could not accept this answer. Shorten it, then try again.",
  "context-action-failed":
    "Tend could not run this context action. Retry to try again.",
  "context-board-unavailable":
    "That context board is no longer available. Refresh the canvas, then try again.",
  "context-view-unavailable":
    "That context view is no longer available. Refresh the canvas, then try again.",
  "daemon-unavailable":
    "Tend’s local service could not be reached. Retry to reconnect.",
  "protocol-unavailable":
    "Tend received an invalid session response. Retry to reconnect.",
}

export type DaemonRpcErrorStatus = 400 | 409 | 503

export type DaemonRpcRequest =
  | {
      readonly method: "GET"
      readonly path: string
      readonly allowedErrorStatuses: readonly DaemonRpcErrorStatus[]
      /** Home affiliation (`"ssh:<host>"`). Absent routes to the local home. */
      readonly home?: string
    }
  | {
      readonly method: "POST"
      readonly path: string
      readonly body?: unknown
      readonly allowedErrorStatuses: readonly DaemonRpcErrorStatus[]
      readonly home?: string
    }

type NativeDaemonInvoke = (
  command: "native_daemon_request",
  args?: Record<string, unknown>,
) => Promise<unknown>

export type DaemonRpc = {
  readonly request: <Result>(
    spec: DaemonRpcRequest,
    decodeResult: (value: unknown) => Result,
  ) => Promise<Result>
}

const isByte = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 255

const isErrorCode = (value: unknown): value is TendMutationErrorCode =>
  typeof value === "string" && Object.hasOwn(MUTATION_WIRE_MESSAGES, value)

const mutationError = (code: TendMutationErrorCode) =>
  new TendMutationError(code, SAFE_MESSAGES[code])

const decodePayload = (
  value: unknown,
  allowedErrorStatuses: readonly DaemonRpcErrorStatus[],
): { readonly status: 200 | DaemonRpcErrorStatus; readonly payload: unknown } => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["status", "contentType", "body"]) ||
    (value.status !== 200 &&
      !allowedErrorStatuses.includes(value.status as DaemonRpcErrorStatus)) ||
    value.contentType !== "application/json; charset=utf-8" ||
    !Array.isArray(value.body) ||
    !value.body.every(isByte)
  ) {
    throw mutationError("protocol-unavailable")
  }
  try {
    return {
      status: value.status as 200 | DaemonRpcErrorStatus,
      payload: JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          Uint8Array.from(value.body),
        ),
      ),
    }
  } catch {
    throw mutationError("protocol-unavailable")
  }
}

export const createDaemonRpc = (invoke: NativeDaemonInvoke): DaemonRpc => ({
  request: async (spec, decodeResult) => {
    let response: unknown
    try {
      const nativeRequest =
        spec.method === "GET"
          ? { method: spec.method, path: spec.path }
          : {
              method: spec.method,
              path: spec.path,
              body: Object.hasOwn(spec, "body")
                ? Array.from(
                    new TextEncoder().encode(JSON.stringify(spec.body)),
                  )
                : [],
            }
      response = await invoke("native_daemon_request", {
        request: nativeRequest,
        ...(spec.home === undefined ? {} : { home: spec.home }),
      })
    } catch (error) {
      if (error instanceof TendMutationError) throw error
      throw mutationError("daemon-unavailable")
    }

    const { status, payload } = decodePayload(
      response,
      spec.allowedErrorStatuses,
    )
    if (status === 200) {
      if (
        !isRecord(payload) ||
        !hasExactKeys(payload, ["protocolVersion", "ok", "result"]) ||
        payload.protocolVersion !== 1 ||
        payload.ok !== true
      ) {
        throw mutationError("protocol-unavailable")
      }
      try {
        return decodeResult(payload.result)
      } catch {
        throw mutationError("protocol-unavailable")
      }
    }

    if (
      !isRecord(payload) ||
      !hasExactKeys(payload, ["protocolVersion", "ok", "error"]) ||
      payload.protocolVersion !== 1 ||
      payload.ok !== false ||
      !isRecord(payload.error) ||
      !hasExactKeys(payload.error, ["code", "message"]) ||
      !isErrorCode(payload.error.code) ||
      payload.error.message !== MUTATION_WIRE_MESSAGES[payload.error.code]
    ) {
      throw mutationError("protocol-unavailable")
    }
    throw mutationError(payload.error.code)
  },
})
