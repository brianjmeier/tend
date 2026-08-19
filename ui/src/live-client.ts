/**
 * The live browser harness's client: the real daemon over the dev server's
 * unix-socket proxy, in an ordinary browser tab.
 *
 * This is a development door, not a shipped surface. It reuses the wire
 * decoder the app trusts, speaks the same `/v1` routes the shell speaks,
 * and fabricates only what a browser has no shell to ask: the settings.
 * Terminal attachments need the shell's PTY bridge, so here they answer
 * `attachment-unavailable` instead of pretending.
 */

import { createBoardStreamConsumer } from "./board-stream"
import type {
  TendClientPort,
  TendClientState,
  TendMailboxPage,
  TendReloadReceipt,
  TendSettings,
} from "./client"

const rpc = async (name: string, body: object): Promise<unknown> => {
  const response = await fetch(`/v1/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) {
    let message = `${name} refused (${response.status})`
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } }
      if (typeof parsed.error?.message === "string") message = parsed.error.message
    } catch {
      // The status line above already speaks.
    }
    throw new Error(message)
  }
  return text === "" ? {} : (JSON.parse(text) as unknown)
}

export const createLiveTendClient = (): TendClientPort => {
  let settings: TendSettings = {
    appearance: window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark",
    contextsDirectory: "~/.config/tend/contexts",
  }
  let state: TendClientState = { status: "connecting", settings }
  const listeners = new Set<() => void>()
  const setState = (next: TendClientState): void => {
    state = next
    for (const listener of listeners) listener()
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined

  const open = async (): Promise<void> => {
    const consumer = createBoardStreamConsumer({
      onSnapshot: (snapshot) => setState({ status: "ready", snapshot, settings }),
      onProtocolFailure: (detail) =>
        setState({
          status: "unavailable",
          issue: { code: "protocol-unavailable", message: detail },
          settings,
        }),
      onBuildSkew: (buildId) =>
        setState({
          status: "unavailable",
          issue: {
            code: "daemon-build-skew",
            message: `the daemon was built from ${buildId}`,
          },
          settings,
        }),
      onClosed: () =>
        setState({
          status: "unavailable",
          issue: { code: "daemon-unavailable", message: "the stream closed" },
          settings,
        }),
    })
    try {
      const response = await fetch("/v1/board/stream")
      if (!response.ok || response.body === null) {
        throw new Error(`the stream answered ${response.status}`)
      }
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffered = ""
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffered += decoder.decode(value, { stream: true })
        let newline = buffered.indexOf("\n")
        while (newline !== -1) {
          const line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          if (line.trim() !== "") consumer.receive(JSON.parse(line) as unknown)
          newline = buffered.indexOf("\n")
        }
      }
      consumer.closed()
    } catch (error) {
      setState({
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: error instanceof Error ? error.message : String(error),
        },
        settings,
      })
    }
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start: async () => {
      void open()
    },
    retry: async () => {
      await reader?.cancel().catch(() => {})
      setState({ status: "connecting", settings })
      void open()
    },
    updateSettings: async (next) => {
      settings = next
      if (state.status === "ready") setState({ ...state, settings })
    },
    reloadContext: async (contextId, expectedFingerprint) =>
      (await rpc("host.reload", {
        contextId,
        expectedFingerprint,
      })) as TendReloadReceipt,
    releaseContext: async (contextId) => {
      await rpc("host.release", { contextId })
    },
    sessions: {
      kill: async (id) => {
        await rpc("sessions.kill", { sessionId: id })
      },
      revive: async (id) => {
        await rpc("sessions.revive", { sessionId: id })
      },
      move: async (id, contextId) => {
        await rpc("sessions.move", { sessionId: id, contextId })
      },
      archive: async (id) => {
        await rpc("sessions.archive", { sessionId: id })
      },
      restore: async (id) => {
        await rpc("sessions.restore", { sessionId: id })
      },
      rename: async (id, displayName) => {
        await rpc("sessions.rename", { sessionId: id, displayName })
      },
      send: async (id, body) => {
        await rpc("sessions.send", { sessionId: id, body })
      },
      messages: async (id, afterRevision) =>
        (await rpc("sessions.messages", {
          sessionId: id,
          afterRevision,
        })) as TendMailboxPage,
      archived: async () =>
        (await rpc("sessions.archived", {})) as never,
    },
    attachment: {
      attach: async ({ onEvent }) => {
        onEvent({
          kind: "failed",
          issue: {
            code: "attachment-unavailable",
            message: "a browser tab has no PTY bridge; open the app for terminals",
          },
        })
      },
      write: async () => {},
      resize: async () => {},
      detach: async () => {},
    },
    fetchViewBundle: async (href) => {
      const response = await fetch(href)
      if (!response.ok) throw new Error(`the view bundle answered ${response.status}`)
      return response.text()
    },
    dispatchAction: async (contextId, action, input) =>
      (await rpc(`actions.${contextId}.${action}`, input)) as object,
  }
}
