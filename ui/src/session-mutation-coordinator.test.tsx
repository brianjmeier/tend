import "./test-dom"

import {
  act,
  cleanup,
  renderHook,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"

import {
  TendMutationError,
  type TendCanvasSnapshot,
  type TendSessionView,
} from "./client"
import { useSessionMutationCoordinator } from "./session-mutation-coordinator"

afterEach(cleanup)

const sessionView = (
  sessionId: string,
  contextId: string,
  archived: boolean,
): TendSessionView => ({
  id: sessionId,
  attachmentId: `attachment-${sessionId}`,
  contextId,
  archived,
})

const snapshotWithSession = (
  revision: number,
  contextId: string | undefined,
): TendCanvasSnapshot => ({
  revision,
  contexts: ["workers", "reviewers", "other"].map((id) => ({
    id,
    title: id,
    availability: "active" as const,
    sessions:
      id === contextId
        ? [
            {
              id: "fix-login",
              attachmentId: "attachment-fix-login",
              lifecycle: "alive" as const,
            },
          ]
        : [],
  })),
})

describe("session mutation coordinator", () => {
  test("locks synchronously, ignores duplicate intents, and waits for archive confirmation", async () => {
    const requests: string[] = []
    let finishArchive: (() => void) | undefined
    const archiveGate = new Promise<void>((resolve) => {
      finishArchive = resolve
    })
    const client = {
      archiveSession: async (sessionId: string) => {
        requests.push(`archive:${sessionId}`)
        await archiveGate
        return sessionView(sessionId, "workers", true)
      },
      transferSession: async (sessionId: string, toContextId: string) => {
        requests.push(`transfer:${sessionId}:${toContextId}`)
        return sessionView(sessionId, toContextId, false)
      },
    }
    const view = renderHook(
      ({ snapshot }) => useSessionMutationCoordinator(client, snapshot),
      { initialProps: { snapshot: snapshotWithSession(1, "workers") } },
    )

    act(() => {
      view.result.current.archive({
        sessionId: "fix-login",
      })
      view.result.current.archive({
        sessionId: "fix-login",
      })
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
      })
    })

    expect(requests).toEqual(["archive:fix-login"])
    expect(view.result.current.isLocked("fix-login")).toBe(true)
    expect(view.result.current.mutations["fix-login"]).toStrictEqual({
      kind: "archive",
      phase: "pending",
    })

    await act(async () => {
      finishArchive?.()
      await archiveGate
    })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]?.phase).toBe(
        "awaiting-snapshot",
      ),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(true)

    view.rerender({ snapshot: snapshotWithSession(2, "workers") })
    expect(view.result.current.mutations["fix-login"]?.phase).toBe(
      "awaiting-snapshot",
    )

    view.rerender({ snapshot: snapshotWithSession(3, undefined) })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toBeUndefined(),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })

  test("confirms a transfer only when the exact destination owns the session", async () => {
    const client = {
      archiveSession: async (sessionId: string) =>
        sessionView(sessionId, "workers", true),
      transferSession: async (sessionId: string, toContextId: string) =>
        sessionView(sessionId, toContextId, false),
    }
    const view = renderHook(
      ({ snapshot }) => useSessionMutationCoordinator(client, snapshot),
      { initialProps: { snapshot: snapshotWithSession(1, "workers") } },
    )

    act(() => {
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
      })
    })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]?.phase).toBe(
        "awaiting-snapshot",
      ),
    )

    view.rerender({ snapshot: snapshotWithSession(2, "other") })
    expect(view.result.current.mutations["fix-login"]?.phase).toBe(
      "awaiting-snapshot",
    )
    expect(view.result.current.isLocked("fix-login")).toBe(true)

    view.rerender({ snapshot: snapshotWithSession(3, "reviewers") })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toBeUndefined(),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })

  test("a snapshot that confirms before the RPC replies still releases the card", async () => {
    // Every other test here resolves the request first and then delivers the
    // confirming snapshot. The daemon does not owe us that order: it applies
    // the move, publishes, and replies, and the publish can win. When it does,
    // the confirmation arrives while the mutation is still "pending" — a phase
    // the watcher skips — and the phase it is waiting for is set afterwards by
    // the reply, which is not a snapshot change and so wakes nothing.
    let finishTransfer: (() => void) | undefined
    const client = {
      archiveSession: async (sessionId: string) =>
        sessionView(sessionId, "workers", true),
      transferSession: (sessionId: string, toContextId: string) =>
        new Promise<TendSessionView>((resolve) => {
          finishTransfer = () =>
            resolve(sessionView(sessionId, toContextId, false))
        }),
    }
    const view = renderHook(
      ({ snapshot }) => useSessionMutationCoordinator(client, snapshot),
      { initialProps: { snapshot: snapshotWithSession(1, "workers") } },
    )

    act(() => {
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
      })
    })
    expect(view.result.current.isLocked("fix-login")).toBe(true)

    // The move has already happened and been published; the reply is still in
    // flight.
    view.rerender({ snapshot: snapshotWithSession(2, "reviewers") })
    await act(async () => {
      finishTransfer?.()
      await Promise.resolve()
    })

    // The session is where the user dropped it and the snapshot proves it, so
    // the card is done waiting — no further publish required.
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toBeUndefined(),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })

  test("a later publish also releases a card the racing reply left waiting", async () => {
    // Companion to the test above, and the reason this bug reads as a sticky
    // card rather than a dead one: the watcher runs on every snapshot, so the
    // next publish for any reason at all clears the lock. On a busy canvas
    // that is moments; on a quiet one the card stays frozen until something
    // unrelated happens to move. This passes before and after the fix — it is
    // the escape hatch, not the fix.
    let finishTransfer: (() => void) | undefined
    const client = {
      archiveSession: async (sessionId: string) =>
        sessionView(sessionId, "workers", true),
      transferSession: (sessionId: string, toContextId: string) =>
        new Promise<TendSessionView>((resolve) => {
          finishTransfer = () =>
            resolve(sessionView(sessionId, toContextId, false))
        }),
    }
    const view = renderHook(
      ({ snapshot }) => useSessionMutationCoordinator(client, snapshot),
      { initialProps: { snapshot: snapshotWithSession(1, "workers") } },
    )

    act(() => {
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
      })
    })
    view.rerender({ snapshot: snapshotWithSession(2, "reviewers") })
    await act(async () => {
      finishTransfer?.()
      await Promise.resolve()
    })

    view.rerender({ snapshot: snapshotWithSession(3, "reviewers") })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toBeUndefined(),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })

  test("a refused arrival keeps the answers the user typed for the retry", async () => {
    const attempts: Array<{
      sessionId: string
      toContextId: string
      data?: Readonly<Record<string, unknown>>
    }> = []
    const client = {
      archiveSession: async (sessionId: string) =>
        sessionView(sessionId, "workers", true),
      transferSession: async (
        sessionId: string,
        toContextId: string,
        data?: Readonly<Record<string, unknown>>,
      ) => {
        attempts.push({ sessionId, toContextId, ...(data === undefined ? {} : { data }) })
        throw new TendMutationError(
          "session-arrival-refused",
          "That context did not accept this session. Retry, or check what the context is doing.",
        )
      },
    }
    const view = renderHook(() =>
      useSessionMutationCoordinator(client, snapshotWithSession(1, "workers")),
    )

    act(() => {
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
        data: { pr: "#479" },
      })
    })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toStrictEqual({
        kind: "transfer",
        phase: "failed",
        toContextId: "reviewers",
        data: { pr: "#479" },
        message:
          "That context did not accept this session. Retry, or check what the context is doing.",
      }),
    )

    act(() => {
      view.result.current.retry("fix-login")
    })
    // The retry re-runs the destination's arrival handler with the same
    // answers: a refused move never costs the user what they typed.
    await waitFor(() => expect(attempts.length).toBe(2))
    expect(attempts).toEqual([
      { sessionId: "fix-login", toContextId: "reviewers", data: { pr: "#479" } },
      { sessionId: "fix-login", toContextId: "reviewers", data: { pr: "#479" } },
    ])
  })

  test("keeps typed failure copy and retries the exact transfer intent once", async () => {
    const attempts: Array<{ sessionId: string; toContextId: string }> = []
    let failRetry: ((error: Error) => void) | undefined
    const client = {
      archiveSession: async (sessionId: string) =>
        sessionView(sessionId, "workers", true),
      transferSession: async (sessionId: string, toContextId: string) => {
        attempts.push({ sessionId, toContextId })
        if (attempts.length === 1) {
          throw new TendMutationError(
            "context-unavailable",
            "That context is unavailable. Retry after it recovers.",
          )
        }
        return await new Promise<TendSessionView>((_resolve, reject) => {
          failRetry = reject
        })
      },
    }
    const view = renderHook(() =>
      useSessionMutationCoordinator(client, snapshotWithSession(1, "workers")),
    )

    act(() => {
      view.result.current.transfer({
        sessionId: "fix-login",
        toContextId: "reviewers",
      })
    })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toStrictEqual({
        kind: "transfer",
        phase: "failed",
        toContextId: "reviewers",
        message: "That context is unavailable. Retry after it recovers.",
      }),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)

    act(() => {
      view.result.current.retry("fix-login")
      view.result.current.retry("fix-login")
    })
    expect(attempts).toEqual([
      { sessionId: "fix-login", toContextId: "reviewers" },
      { sessionId: "fix-login", toContextId: "reviewers" },
    ])
    expect(view.result.current.isLocked("fix-login")).toBe(true)

    await act(async () => {
      failRetry?.(new Error("private native detail"))
    })
    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toEqual({
        kind: "transfer",
        phase: "failed",
        toContextId: "reviewers",
        message: "Tend could not move this session. Retry to try again.",
      }),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })

  test("uses fixed archive copy for an untyped failure", async () => {
    const client = {
      archiveSession: async (_sessionId: string): Promise<TendSessionView> => {
        throw new Error("private native detail")
      },
      transferSession: async (sessionId: string, toContextId: string) =>
        sessionView(sessionId, toContextId, false),
    }
    const view = renderHook(() =>
      useSessionMutationCoordinator(client, snapshotWithSession(1, "workers")),
    )

    act(() => {
      view.result.current.archive({
        sessionId: "fix-login",
      })
    })

    await waitFor(() =>
      expect(view.result.current.mutations["fix-login"]).toEqual({
        kind: "archive",
        phase: "failed",
        message: "Tend could not archive this session. Retry to try again.",
      }),
    )
    expect(view.result.current.isLocked("fix-login")).toBe(false)
  })
})
