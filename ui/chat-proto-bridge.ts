/**
 * The chat prototype's bridge: one real `pi --mode rpc` child, re-served over
 * HTTP + NDJSON so the browser harness (chat-proto.html) can speak to it
 * same-origin through the Vite proxy.
 *
 * This is M0 of the chat-surface plan — a design-agreement prototype, not the
 * daemon. It deliberately proves the shapes the daemon will keep: the LF-only
 * JSONL splitter, snapshot-authoritative state with a monotonic revision,
 * progress events as transient paint, and the extension-UI relay.
 *
 * Run:  bun ui/chat-proto-bridge.ts
 * Env:  CHAT_PROTO_CWD   working directory for pi (default: where this runs)
 *       CHAT_PROTO_PORT  listen port (default 4519)
 *       CHAT_PROTO_ARGS  extra pi argv, space-split (e.g. "--model-profile sub")
 *       CHAT_PROTO_SESSION  pi session file (default: state dir, resumes on restart)
 */

type Json = Record<string, unknown>

const port = Number(process.env.CHAT_PROTO_PORT ?? 4519)
const cwd = process.env.CHAT_PROTO_CWD ?? process.cwd()
const extraArgs = (process.env.CHAT_PROTO_ARGS ?? "").split(" ").filter((a) => a !== "")
const sessionFile =
  process.env.CHAT_PROTO_SESSION ??
  `${process.env.HOME}/.local/state/tend-chat-proto/session.jsonl`

await Bun.$`mkdir -p ${sessionFile.slice(0, sessionFile.lastIndexOf("/"))}`.quiet()

/* ————— conversation state: the authoritative snapshot ————— */

type PendingRequest = Json & { id: string; method: string }

type ConversationState = {
  revision: number
  status: "starting" | "idle" | "running" | "exited"
  model: Json | null
  thinkingLevel: string | null
  messages: Json[]
  queue: { steering: unknown[]; followUp: unknown[] }
  pendingRequests: PendingRequest[]
  statusLines: Record<string, string>
  widgets: Record<string, { lines: string[]; placement: string }>
  stats: Json | null
  sessionFile: string
  exit: { code: number | null; stderrTail: string } | null
}

const state: ConversationState = {
  revision: 0,
  status: "starting",
  model: null,
  thinkingLevel: null,
  messages: [],
  queue: { steering: [], followUp: [] },
  pendingRequests: [],
  statusLines: {},
  widgets: {},
  stats: null,
  sessionFile,
  exit: null,
}

/* ————— subscribers: NDJSON out ————— */

type Subscriber = { write: (line: string) => boolean; close: () => void }
const subscribers = new Set<Subscriber>()

const broadcast = (payload: Json): void => {
  const line = `${JSON.stringify(payload)}\n`
  for (const sub of subscribers) {
    if (!sub.write(line)) {
      subscribers.delete(sub)
      sub.close()
    }
  }
}

const snapshotLine = (): Json => ({ type: "snapshot", state })

const bumpAndBroadcastSnapshot = (): void => {
  state.revision += 1
  broadcast(snapshotLine())
}

/* ————— the pi child ————— */

const stderrTail: string[] = []

const child = Bun.spawn(
  ["pi", "--mode", "rpc", "--session", sessionFile, ...extraArgs],
  {
    cwd,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    onExit(_proc, exitCode) {
      state.status = "exited"
      state.exit = { code: exitCode, stderrTail: stderrTail.join("").slice(-2000) }
      bumpAndBroadcastSnapshot()
      console.log(`pi exited (${exitCode})`)
    },
  },
)

const sendToPi = (command: Json): void => {
  child.stdin.write(`${JSON.stringify(command)}\n`)
  void child.stdin.flush()
}

/* Pending command correlation: POST /proto/command waits for pi's response. */
const waiters = new Map<string, (response: Json) => void>()
let commandCounter = 0

/* The LF-only splitter the daemon will keep: `\n` is the ONLY delimiter
   (Node readline also splits U+2028/U+2029, which are legal in JSON strings),
   with an optional trailing `\r` stripped. */
const splitLines = (
  stream: ReadableStream<Uint8Array>,
  onLine: (line: string) => void,
): Promise<void> =>
  (async () => {
    const decoder = new TextDecoder()
    const reader = stream.getReader()
    let buffered = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffered += decoder.decode(value, { stream: true })
      let newline = buffered.indexOf("\n")
      while (newline !== -1) {
        let line = buffered.slice(0, newline)
        buffered = buffered.slice(newline + 1)
        if (line.endsWith("\r")) line = line.slice(0, -1)
        if (line !== "") onLine(line)
        newline = buffered.indexOf("\n")
      }
    }
    buffered += decoder.decode()
    if (buffered !== "") onLine(buffered)
  })()

/* ————— reduce pi's output into the snapshot; relay everything as progress ————— */

const refreshMessages = (): void => {
  const id = `bridge-refresh-${(commandCounter += 1)}`
  waiters.set(id, (response) => {
    const data = response.data as { messages?: Json[] } | undefined
    if (Array.isArray(data?.messages)) {
      state.messages = data.messages
      bumpAndBroadcastSnapshot()
    }
  })
  sendToPi({ type: "get_messages", id })
}

const refreshStats = (): void => {
  const id = `bridge-stats-${(commandCounter += 1)}`
  waiters.set(id, (response) => {
    const data = response.data as Json | undefined
    if (data !== undefined) {
      state.stats = data
      bumpAndBroadcastSnapshot()
    }
  })
  sendToPi({ type: "get_session_stats", id })
}

const refreshState = (): void => {
  const id = `bridge-state-${(commandCounter += 1)}`
  waiters.set(id, (response) => {
    const data = response.data as
      | { model?: Json; thinkingLevel?: string; isStreaming?: boolean }
      | undefined
    if (data !== undefined) {
      state.model = data.model ?? state.model
      state.thinkingLevel = data.thinkingLevel ?? state.thinkingLevel
      if (state.status === "starting") {
        state.status = data.isStreaming === true ? "running" : "idle"
      }
      bumpAndBroadcastSnapshot()
    }
  })
  sendToPi({ type: "get_state", id })
}

const reduce = (event: Json): void => {
  switch (event.type) {
    case "response": {
      const id = typeof event.id === "string" ? event.id : undefined
      if (id !== undefined) {
        const waiter = waiters.get(id)
        if (waiter !== undefined) {
          waiters.delete(id)
          waiter(event)
          return // bridge-internal; not a conversation event
        }
      }
      break
    }
    case "agent_start":
      state.status = "running"
      bumpAndBroadcastSnapshot()
      break
    case "agent_settled":
      state.status = "idle"
      /* The reconcile: after every settle the authoritative message list is
         re-read whole. Progress events were only paint. */
      refreshMessages()
      refreshState()
      refreshStats()
      break
    case "message_end": {
      const message = event.message as Json | undefined
      if (message !== undefined) {
        state.messages = [...state.messages, message]
        state.revision += 1
      }
      break
    }
    case "queue_update": {
      state.queue = {
        steering: Array.isArray(event.steeringMessages) ? event.steeringMessages : [],
        followUp: Array.isArray(event.followUpMessages) ? event.followUpMessages : [],
      }
      state.revision += 1
      break
    }
    case "extension_ui_request": {
      const method = String(event.method ?? "")
      if (["select", "confirm", "input", "editor"].includes(method)) {
        state.pendingRequests = [...state.pendingRequests, event as PendingRequest]
        bumpAndBroadcastSnapshot()
      } else if (method === "setStatus") {
        const key = String(event.statusKey ?? "")
        const text = event.statusText
        if (typeof text === "string") state.statusLines[key] = text
        else delete state.statusLines[key]
        state.revision += 1
      } else if (method === "setWidget") {
        const key = String(event.widgetKey ?? "")
        const lines = event.widgetLines
        if (Array.isArray(lines)) {
          state.widgets[key] = {
            lines: lines.map(String),
            placement: String(event.widgetPlacement ?? "aboveEditor"),
          }
        } else {
          delete state.widgets[key]
        }
        state.revision += 1
      }
      break
    }
    default:
      break
  }
  broadcast({ type: "event", revision: state.revision, event })
}

void splitLines(child.stdout, (line) => {
  let event: Json
  try {
    event = JSON.parse(line) as Json
  } catch {
    console.log("unparseable pi line:", line.slice(0, 200))
    return
  }
  reduce(event)
})

void (async () => {
  const decoder = new TextDecoder()
  const reader = child.stderr.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const text = decoder.decode(value)
    stderrTail.push(text)
    if (stderrTail.length > 50) stderrTail.shift()
    console.error("pi stderr:", text.trimEnd())
  }
})()

refreshState()
refreshMessages()
refreshStats()

/* ————— HTTP ————— */

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(request) {
    const url = new URL(request.url)

    if (url.pathname === "/proto/stream") {
      let subscriber: Subscriber | undefined
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const encoder = new TextEncoder()
          subscriber = {
            write: (line) => {
              try {
                controller.enqueue(encoder.encode(line))
                return true
              } catch {
                return false
              }
            },
            close: () => {
              try {
                controller.close()
              } catch {
                /* already closed */
              }
            },
          }
          subscribers.add(subscriber)
          subscriber.write(`${JSON.stringify({ type: "hello", port })}\n`)
          subscriber.write(`${JSON.stringify(snapshotLine())}\n`)
        },
        cancel() {
          if (subscriber !== undefined) subscribers.delete(subscriber)
        },
      })
      return new Response(stream, {
        headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
      })
    }

    if (url.pathname === "/proto/command" && request.method === "POST") {
      const command = (await request.json()) as Json
      if (state.status === "exited") {
        return Response.json({ error: { message: "pi has exited; restart the bridge" } }, { status: 400 })
      }
      if (command.type === "extension_ui_response") {
        const id = String(command.id ?? "")
        state.pendingRequests = state.pendingRequests.filter((r) => r.id !== id)
        sendToPi(command)
        bumpAndBroadcastSnapshot()
        return Response.json({ ok: true })
      }
      const id =
        typeof command.id === "string" ? command.id : `cmd-${(commandCounter += 1)}`
      const response = await new Promise<Json>((resolve) => {
        const timer = setTimeout(() => {
          waiters.delete(id)
          resolve({ type: "response", id, success: false, error: "bridge timeout" })
        }, 120_000)
        waiters.set(id, (r) => {
          clearTimeout(timer)
          resolve(r)
        })
        sendToPi({ ...command, id })
      })
      if (
        typeof command.type === "string" &&
        ["set_model", "cycle_model", "set_thinking_level", "cycle_thinking_level", "compact"].includes(command.type)
      ) {
        refreshState()
        refreshStats()
      }
      return Response.json(response)
    }

    if (url.pathname === "/proto/state") return Response.json(snapshotLine())

    return new Response("chat-proto-bridge", { status: 404 })
  },
})

console.log(`chat-proto-bridge on http://127.0.0.1:${server.port}`)
console.log(`pi session: ${sessionFile}`)
console.log(`pi cwd: ${cwd}${extraArgs.length > 0 ? ` (args: ${extraArgs.join(" ")})` : ""}`)

const shutdown = (): void => {
  child.kill()
  process.exit(0)
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
