/*
 * Runs docs/devbox-test-plan.md's test checklist against a provisioned home,
 * over the forwarded socket, and prints one line per check.
 *
 * WHAT THIS IS NOT: the app. Every checklist line names something a human sees
 * on the canvas — a status dot, a context region, a board chip. This driver
 * asserts the DATA those pixels are a projection of, read from the remote
 * daemon through the same forwarded socket the app reads. That covers the whole
 * machine half and none of the rendering half, and docs/devbox-container.md
 * says exactly which is which. A line that passes here and a line ticked in the
 * app are different claims; conflating them would be the fake-that-skips-the-
 * codec mistake in reporting rather than in code.
 *
 * usage: bun scripts/devbox-checklist.ts <forwarded-socket-path>
 */

export {}

const socket = process.argv[2]
if (socket === undefined) {
  console.error("usage: bun scripts/devbox-checklist.ts <socket>")
  process.exit(64)
}

type Json = Record<string, unknown>

const call = async (
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<{ status: number; body: Json }> => {
  const response = await fetch(`http://localhost${path}`, {
    unix: socket,
    ...(init?.method === undefined ? {} : { method: init.method }),
    ...(init?.body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(init.body),
        }),
  })
  const text = await response.text()
  let body: Json = {}
  try {
    body = JSON.parse(text) as Json
  } catch {
    body = { raw: text }
  }
  return { status: response.status, body }
}

const results: { line: string; ok: boolean; detail: string }[] = []
const check = (line: string, ok: boolean, detail: string): boolean => {
  results.push({ line, ok, detail })
  console.log(`${ok ? "PASS" : "FAIL"}  ${line}\n      ${detail}`)
  return ok
}

/*
 * Every checklist line this driver knows how to run, in order.
 *
 * It exists so an ABORTED run cannot be read as a partial pass. Pointed at a
 * socket with no daemon behind it, the first version threw at the first fetch
 * and printed a stack trace: no verdict lines, no summary, exit 1. That is
 * honest enough when it dies on check one — but a throw on check seven would
 * have printed six PASSes, a stack, and no total, and a reader skimming the top
 * sees six passes. "Did not run" and "passed" have to be different words.
 */
const CHECKLIST = [
  "Home joins",
  "Context appears",
  "Board chip",
  "Start a session",
  "Session scope",
  "Board live refs",
  "Agent board rail",
  "Capability rail",
  "Ask archives sessions",
] as const

const summarise = (aborted?: unknown): never => {
  const failed = results.filter((result) => !result.ok)
  const unrun = CHECKLIST.length - results.length
  if (aborted !== undefined) {
    console.log(`\nABORTED  ${String(aborted).slice(0, 300)}`)
  }
  console.log(
    `\n${results.length - failed.length}/${CHECKLIST.length} checks passed` +
      (unrun > 0 ? `, ${unrun} never ran` : ""),
  )
  process.exit(failed.length === 0 && unrun === 0 ? 0 : 1)
}



const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/*
 * The canvas snapshot — contexts, their presentations, their sessions with
 * display names and agent status — comes off `/v1/canvas/stream`, which is
 * NDJSON with typed frames (`hello`, `status`, `snapshot`), not SSE and not a
 * plain GET. `/v1/sessions` is a flat inventory carrying none of it, which is
 * what made the first run of this driver report "0 region(s)" against a home
 * that had one.
 *
 * Read through curl rather than fetch: Bun's unix-socket fetch resets on this
 * streaming response (ECONNRESET before the first byte), while curl reads it
 * happily over the same socket. Not worth diagnosing here — the driver is not
 * the subject.
 */
const snapshot = async (): Promise<Json> => {
  const reader = Bun.spawn(
    [
      "curl",
      "--silent",
      "--no-buffer",
      "--max-time",
      "8",
      "--unix-socket",
      socket,
      "http://localhost/v1/canvas/stream",
    ],
    { stdout: "pipe", stderr: "ignore" },
  )
  const text = await new Response(reader.stdout).text()
  reader.kill()
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue
    try {
      const frame = JSON.parse(line) as Json
      if (frame.type === "snapshot") return frame.snapshot as Json
    } catch {
      // a partial trailing frame — the stream was cut mid-line
    }
  }
  return {}
}

// Plain daemon responses are enveloped as {protocolVersion, ok, result}; the
// canvas stream's frames are not. Accept either rather than guessing.
const unwrap = (body: Json): Json =>
  (body.result as Json | undefined) ?? body

const contexts = (state: Json): Json[] =>
  ((unwrap(state).contexts as Json[] | undefined) ?? []) as Json[]

const sessionsOf = (context: Json): Json[] =>
  ((context.sessions as Json[] | undefined) ?? []) as Json[]

// Wrapped so a throw becomes a verdict rather than a stack trace with some
// PASS lines above it. Top-level await is legal inside a try block.
try {
// ── 1. Home joins ────────────────────────────────────────────────────────────
const health = await call("/v1/health")
check(
  "Home joins — the daemon on the home answers through the forwarded socket",
  health.status === 200 && health.body.status === "ready",
  `GET /v1/health → ${health.status} ${JSON.stringify(health.body)}`,
)

// ── 2. Context appears ───────────────────────────────────────────────────────
const initial = await snapshot()
const smoke = contexts(initial).find((context) => context.id === "codex-smoke")
check(
  "Context appears — codex-smoke is a context region with its ready status",
  smoke !== undefined &&
    (smoke.presentation as Json | undefined) !== undefined &&
    JSON.stringify(smoke.presentation).includes("codex on the test clone"),
  smoke === undefined
    ? `no codex-smoke context in ${contexts(initial).length} region(s)`
    : `presentation=${JSON.stringify(smoke.presentation)}`,
)

// ── 4a. The context board exists before any session ──────────────────────────
const emptyBoard = await call("/v1/contexts/codex-smoke/board")
check(
  "Board chip — the context keeps a board before any session runs",
  emptyBoard.status === 200 &&
    JSON.stringify(emptyBoard.body).includes("no codex sessions yet"),
  `GET /v1/contexts/codex-smoke/board → ${emptyBoard.status}, ` +
    `${JSON.stringify(emptyBoard.body).slice(0, 120)}…`,
)

// ── 3. Start a session ───────────────────────────────────────────────────────
const started = await call("/v1/contexts/codex-smoke/actions/start-session", {
  method: "POST",
  body: {},
})
await sleep(3000)
const afterStart = await snapshot()
const smokeAfter = contexts(afterStart).find(
  (context) => context.id === "codex-smoke",
)
const live = sessionsOf(smokeAfter ?? {}).filter(
  (session) => session.archived !== true,
)
check(
  "Start a session — the context action creates a live session on the home",
  started.status < 400 && live.length >= 1,
  `POST start-session → ${started.status}; live sessions: ` +
    `${live.map((session) => `${String(session.id)} (${String(session.displayName)})`).join(", ") || "none"}`,
)

const sessionId = live[0]?.id as string | undefined

// ── 3b. It runs in the test clone, not anywhere else ─────────────────────────
check(
  "Session scope — the session's display name names the test clone",
  live.some((session) => String(session.displayName).includes("michiadas")),
  `displayName(s): ${live.map((session) => String(session.displayName)).join(", ")}`,
)

// ── 4b. The board now carries a live reference to it ──────────────────────────
const board = await call("/v1/contexts/codex-smoke/board")
const boardText = JSON.stringify(board.body)
check(
  "Board live refs — the context board holds a session-ref for the new session",
  sessionId !== undefined &&
    boardText.includes("session-ref") &&
    boardText.includes(sessionId),
  `board contains session-ref for ${sessionId ?? "?"}: ` +
    `${sessionId !== undefined && boardText.includes(sessionId)}`,
)

// ── 4c. The stub's own session board, written on the board_update rail ───────
let sessionBoard = { status: 0, body: {} as Json }
for (let attempt = 0; attempt < 20 && sessionBoard.status !== 200; attempt += 1) {
  await sleep(1000)
  sessionBoard = await call(`/v1/sessions/${sessionId}/artifacts`)
}
const artifactText = JSON.stringify(unwrap(sessionBoard.body))
check(
  "Agent board rail — the session program wrote artifact `board` over its capability",
  sessionBoard.status === 200 && artifactText.includes('"board"'),
  `GET /v1/sessions/${sessionId}/artifacts → ${sessionBoard.status}, ` +
    `${artifactText.slice(0, 160)}…`,
)

// ── the capability rail: the status the stub handwrote ───────────────────────
const withStatus = await snapshot()
const statusHolder = sessionsOf(
  contexts(withStatus).find((context) => context.id === "codex-smoke") ?? {},
).find((session) => session.id === sessionId)
check(
  "Capability rail — the session program set its own agent status",
  statusHolder?.agentStatus !== undefined &&
    String(statusHolder.agentStatus).length > 0,
  `agentStatus=${JSON.stringify(statusHolder?.agentStatus)}`,
)

// ── 5. Ask archives sessions ─────────────────────────────────────────────────
const wrapped = await call("/v1/contexts/codex-smoke/actions/wrap-up", {
  method: "POST",
  body: {},
})
await sleep(3000)
const afterWrap = await snapshot()
const stillLive = sessionsOf(
  contexts(afterWrap).find((context) => context.id === "codex-smoke") ?? {},
).filter((session) => session.archived !== true)
const wrappedBoard = await call("/v1/contexts/codex-smoke/board")
check(
  "Ask archives sessions — wrap-up archives them and the board empties",
  wrapped.status < 400 &&
    stillLive.length === 0 &&
    JSON.stringify(wrappedBoard.body).includes("no codex sessions yet"),
  `POST wrap-up → ${wrapped.status}; live after: ${stillLive.length}; ` +
    `board back to placeholder: ${JSON.stringify(wrappedBoard.body).includes("no codex sessions yet")}`,
)

} catch (error) {
  summarise(error)
}

summarise()
