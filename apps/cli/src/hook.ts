import { openTendApi, refusalOf, sessionSpeaker, type UnixFetch } from "./tend-api"

export type HookIo = {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly socketPath: string
  readonly fetch: UnixFetch
  readonly stdin: () => Promise<string>
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  readonly now: () => number
}

export const HOOK_PATIENCE_MS = 140_000
const HOOK_ALLOW = 0
const HOOK_BLOCK = 2
const DOORS: readonly string[] = ["claude-code"]

type Judgment = { readonly verdict: "allowed" | "refused" | "unavailable" | "pending"; readonly reason: string; readonly text: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const judgmentOf = (answer: unknown): Judgment => {
  if (!isRecord(answer) || typeof answer.reason !== "string" || typeof answer.text !== "string" ||
    (answer.verdict !== "allowed" && answer.verdict !== "refused" && answer.verdict !== "unavailable" && answer.verdict !== "pending")) {
    throw new Error("The gate's answer was unreadable.")
  }
  return { verdict: answer.verdict, reason: answer.reason, text: answer.text }
}

const callOf = (stdin: string): { tool: string; input: unknown; cwd: string | null } => {
  const hook = JSON.parse(stdin) as unknown
  if (!isRecord(hook) || typeof hook.tool_name !== "string") throw new Error("The hook input names no tool.")
  return { tool: hook.tool_name, input: hook.tool_input ?? {}, cwd: typeof hook.cwd === "string" ? hook.cwd : null }
}

const block = (io: HookIo, words: string): number => {
  io.stderr(`Tend could not judge this call, so it was blocked: ${words}\n`)
  return HOOK_BLOCK
}

/** A program's PreToolUse hook: the gate's answer, or a block on anything
 *  that keeps the gate from answering — a hook that fails must never let
 *  the call through. */
export const runTendHook = async (argv: readonly string[], io: HookIo): Promise<number> => {
  const door = argv[0]
  if (argv.length !== 1 || door === undefined || !DOORS.includes(door)) return block(io, `tend hook takes one program: ${DOORS.join(", ")}.`)
  const token = io.env.TEND_SESSION_TOKEN
  if (token === undefined || token === "") return block(io, "no session credential (TEND_SESSION_TOKEN); the hook speaks only for a Tend session.")
  let judgment: Judgment
  try {
    const call = callOf(await io.stdin())
    const api = openTendApi({ socketPath: io.socketPath, speaker: sessionSpeaker(token), now: io.now, startTimer: io.startTimer, fetch: io.fetch, report: (message) => io.stderr(`tend hook: ${message}\n`) })
    let stop = (): void => {}
    const late = new Promise<never>((_, reject) => {
      stop = io.startTimer(HOOK_PATIENCE_MS, () => reject(new Error(`the gate did not answer within ${String(HOOK_PATIENCE_MS / 1000)} seconds.`)))
    })
    try {
      judgment = judgmentOf(await Promise.race([api.read("permissions.judge", { door, ...call }, HOOK_PATIENCE_MS), late]))
    } finally {
      stop()
    }
  } catch (error) {
    return block(io, refusalOf(error, io.socketPath).sentence)
  }
  if (judgment.verdict === "allowed") return HOOK_ALLOW
  io.stdout(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: judgment.text } }))
  return HOOK_ALLOW
}
