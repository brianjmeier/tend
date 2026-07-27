import { useEffect, useRef, useState } from "react"

import {
  TendMutationError,
  type TendArtifactJsonValue,
  type TendCanvasSnapshot,
  type TendClientPort,
} from "./client"

export type ArchiveSessionMutationInput = {
  readonly sessionId: string
}

export type TransferSessionMutationInput = ArchiveSessionMutationInput & {
  readonly toContextId: string
  /** The destination's intake answers, when it asked something at its door. */
  readonly data?: Readonly<Record<string, TendArtifactJsonValue>>
}

type SessionMutationIntent =
  | { readonly kind: "archive" }
  | {
      readonly kind: "transfer"
      readonly toContextId: string
      // Retained with the intent, so a retry re-runs the destination's arrival
      // handler with the same answers instead of losing what the user typed.
      readonly data?: Readonly<Record<string, TendArtifactJsonValue>>
    }

type SessionMutationState =
  | { readonly phase: "pending" | "awaiting-snapshot" }
  | { readonly phase: "failed"; readonly message: string }

export type SessionMutation = SessionMutationIntent & SessionMutationState

type MutationClient = Pick<
  TendClientPort,
  "archiveSession" | "transferSession"
>

export type SessionMutationCoordinator = {
  readonly mutations: Readonly<Record<string, SessionMutation>>
  readonly archive: (input: ArchiveSessionMutationInput) => void
  readonly transfer: (input: TransferSessionMutationInput) => void
  readonly retry: (sessionId: string) => void
  readonly isLocked: (sessionId: string) => boolean
}

export function useSessionMutationCoordinator(
  client: MutationClient,
  snapshot: TendCanvasSnapshot | undefined,
): SessionMutationCoordinator {
  const [mutations, setMutations] = useState<
    Readonly<Record<string, SessionMutation>>
  >({})
  const locks = useRef(new Set<string>())

  // Watches for the snapshot that proves a mutation landed. It has to depend on
  // `mutations` as well as `snapshot`, because the two facts it needs — "the
  // request has replied" and "the canvas agrees" — arrive from different places
  // in either order. A confirming publish that beats the reply finds the
  // mutation still `pending`, skips it, and would never be looked at again if
  // only the snapshot could wake this.
  //
  // Depending on state that this effect also sets is safe here precisely
  // because of the `changed ? next : current` return below: a pass that
  // confirms nothing hands back the identical object, React bails out of the
  // re-render, and the loop ends rather than feeding itself.
  useEffect(() => {
    if (snapshot === undefined) return
    setMutations((current) => {
      let changed = false
      const next = { ...current }
      for (const [sessionId, mutation] of Object.entries(current)) {
        if (mutation.phase !== "awaiting-snapshot") continue
        const currentContext = snapshot.contexts.find((context) =>
          context.sessions.some((session) => session.id === sessionId),
        )
        const confirmed =
          mutation.kind === "archive"
            ? currentContext === undefined
            : currentContext?.id === mutation.toContextId
        if (!confirmed) continue
        delete next[sessionId]
        locks.current.delete(sessionId)
        changed = true
      }
      return changed ? next : current
    })
  }, [snapshot, mutations])

  const run = (sessionId: string, intent: SessionMutationIntent) => {
    if (locks.current.has(sessionId)) return
    locks.current.add(sessionId)
    setMutations((current) => ({
      ...current,
      [sessionId]: { ...intent, phase: "pending" },
    }))
    const request =
      intent.kind === "archive"
        ? client.archiveSession(sessionId)
        : client.transferSession(
            sessionId,
            intent.toContextId,
            intent.data,
          )
    const fallbackMessage =
      intent.kind === "archive"
        ? "Tend could not archive this session. Retry to try again."
        : "Tend could not move this session. Retry to try again."
    void request.then(
      () =>
        setMutations((current) => ({
          ...current,
          [sessionId]: { ...intent, phase: "awaiting-snapshot" },
        })),
      (error) => {
        locks.current.delete(sessionId)
        setMutations((current) => ({
          ...current,
          [sessionId]: {
            ...intent,
            phase: "failed",
            message:
              error instanceof TendMutationError
                ? error.message
                : fallbackMessage,
          },
        }))
      },
    )
  }

  const archive = ({ sessionId }: ArchiveSessionMutationInput) => {
    run(sessionId, { kind: "archive" })
  }

  const transfer = ({
    sessionId,
    toContextId,
    data,
  }: TransferSessionMutationInput) => {
    run(sessionId, {
      kind: "transfer",
      toContextId,
      ...(data === undefined ? {} : { data }),
    })
  }

  const retry = (sessionId: string) => {
    const mutation = mutations[sessionId]
    if (mutation?.phase !== "failed") return
    if (mutation.kind === "archive") {
      archive({ sessionId })
      return
    }
    transfer({
      sessionId,
      toContextId: mutation.toContextId,
      ...(mutation.data === undefined ? {} : { data: mutation.data }),
    })
  }

  return {
    mutations,
    archive,
    transfer,
    retry,
    isLocked: (sessionId) => locks.current.has(sessionId),
  }
}
