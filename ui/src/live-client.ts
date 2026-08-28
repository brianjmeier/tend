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
import { createChatStreamConsumer } from "./chat/chat-stream"
import type {
  TendChatPort,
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

/** The conversation surface over the same `/v1` proxy the board rides —
 *  which is exactly the mobile-readiness proof: a browser tab speaks the
 *  whole chat with zero new transport. */
const liveChatPort: TendChatPort = {
  subscribe: (sessionId, handlers) => {
    let cancelled = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const consumer = createChatStreamConsumer({
      onLine: (line) => {
        if (!cancelled) handlers.onLine(line)
      },
      onProtocolFailure: () => {
        if (!cancelled) handlers.onClosed()
      },
      onClosed: () => {
        if (!cancelled) handlers.onClosed()
      },
    })
    void (async () => {
      try {
        const response = await fetch(
          `/v1/sessions/${sessionId}/conversation/stream`,
        )
        if (!response.ok || response.body === null) {
          throw new Error(`the stream answered ${response.status}`)
        }
        reader = response.body.getReader()
        if (cancelled) {
          /* The unsubscribe raced the fetch: close what just opened. */
          await reader.cancel().catch(() => {})
          return
        }
        for (;;) {
          const { done, value } = await reader.read()
          if (done || cancelled) break
          consumer.receive(value)
        }
      } catch {
        /* fall through to closed */
      }
      if (!cancelled) consumer.closed()
    })()
    return () => {
      cancelled = true
      void reader?.cancel().catch(() => {})
    }
  },
  transcript: (sessionId) => rpc("sessions.transcript", { id: sessionId }),
  prompt: async (sessionId, input) => {
    await rpc("sessions.prompt", { id: sessionId, ...input })
  },
  abort: async (sessionId) => {
    await rpc("sessions.abort", { id: sessionId })
  },
  respond: async (sessionId, requestId, response) => {
    await rpc("sessions.respond", { id: sessionId, requestId, response })
  },
  configure: async (sessionId, change) => {
    await rpc("sessions.configure", { id: sessionId, ...change })
  },
  agentInfo: (sessionId) => rpc("sessions.agentInfo", { id: sessionId }),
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
    configureContext: async (contextId, change) => {
      await rpc("contexts.configure", { contextId, model: change.model })
    },
    patchBoard: async (input) => {
      await rpc("board.patch", input)
    },
    sessions: {
      kill: async (id) => {
        await rpc("sessions.kill", { id })
      },
      revive: async (id) => {
        await rpc("sessions.revive", { id })
      },
      move: async (id, contextId) => {
        await rpc("sessions.move", { id, contextId })
      },
      archive: async (id) => {
        await rpc("sessions.archive", { id })
      },
      restore: async (id) => {
        await rpc("sessions.restore", { id })
      },
      rename: async (id, displayName) => {
        await rpc("sessions.rename", { id, displayName })
      },
      send: async (id, body) => {
        await rpc("sessions.send", { id, body })
      },
      messages: async (id, afterRevision) =>
        (await rpc("sessions.messages", {
          id,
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
    chat: liveChatPort,
    fetchViewBundle: async (href) => {
      const response = await fetch(href)
      if (!response.ok) throw new Error(`the view bundle answered ${response.status}`)
      return response.text()
    },
    dispatchAction: async (contextId, action, input) =>
      (await rpc(`actions.${contextId}.${action}`, input)) as object,
  }
}
