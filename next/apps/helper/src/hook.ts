import { hookAnswer, hookBlocked, hookCall, type HookCall, type HookSaid } from "../../../packages/programs/src/claude-code/hook"
import * as pi from "../../../packages/programs/src/pi/hook"
import { decodeWith, PROCEDURES, type GateAnswer } from "../../../packages/protocol/src/index"
import { sleep, type Clock, type Http, type HttpAnswer, type HttpRequest } from "../../../packages/world/src/index"

export const JUDGE_URL = "http://tend/v1/rpc/gate.judge"

export const HOOK_PATIENCE_MS = 140_000

type Door = {
  readonly call: (stdin: string) => HookCall
  readonly answer: (answer: GateAnswer) => HookSaid
  readonly blocked: (why: string) => HookSaid
}

export const DOORS: Readonly<Record<string, Door>> = {
  "claude-code": { call: hookCall, answer: hookAnswer, blocked: hookBlocked },
  pi: { call: pi.hookCall, answer: pi.hookAnswer, blocked: pi.hookBlocked },
}

export type HookJob = {
  readonly http: Http
  readonly clock: Clock
  readonly socket: string
  readonly token: string | null
  readonly door: Door
  readonly stdin: string
}

type Heard = { readonly kind: "answered"; readonly answer: GateAnswer } | { readonly kind: "blocked"; readonly why: string }

const whyOf = (body: string): string | null => {
  try {
    const why = (JSON.parse(body) as { readonly error?: { readonly why?: unknown } }).error?.why
    return typeof why === "string" ? why : null
  } catch {
    return null
  }
}

const heardOf = (answer: HttpAnswer): Heard => {
  if (answer.kind === "unreachable") return { kind: "blocked", why: `Tend could not be reached: ${answer.why}` }
  if (answer.kind === "broken") return { kind: "blocked", why: `the connection to Tend dropped before the gate answered: ${answer.why}` }
  const body = new TextDecoder().decode(answer.body)
  if (answer.status !== 200) return { kind: "blocked", why: `Tend refused to judge it (${answer.status}): ${whyOf(body) ?? "no reason given"}` }
  const parsed = ((): unknown => {
    try {
      return JSON.parse(body)
    } catch {
      return undefined
    }
  })()
  const decoded = decodeWith(PROCEDURES["gate.judge"].answer, parsed)
  if (decoded.kind === "refused") return { kind: "blocked", why: `the gate's answer could not be read: ${decoded.why}` }
  return { kind: "answered", answer: decoded.value }
}

const asked = async (job: HookJob, body: Uint8Array, token: string): Promise<Heard> => {
  const stop = new AbortController()
  const late = sleep(job.clock, HOOK_PATIENCE_MS, stop.signal).then(
    (): Heard => ({ kind: "blocked", why: `the gate did not answer within ${HOOK_PATIENCE_MS / 1000} s` }),
    (): Heard => ({ kind: "blocked", why: "the wait for the gate was stopped" }),
  )
  const request: HttpRequest = { method: "POST", url: JUDGE_URL, socket: job.socket, headers: [["authorization", `Bearer ${token}`], ["content-type", "application/json"]], body }
  const sent = job.http.send(request, stop.signal).then(heardOf, (error: unknown): Heard => ({ kind: "blocked", why: `the request to Tend failed: ${String(error)}` }))
  try {
    return await Promise.race([sent, late])
  } finally {
    stop.abort()
  }
}

export const hook = async (job: HookJob): Promise<HookSaid> => {
  const { door } = job
  const read = door.call(job.stdin)
  if (read.kind === "unread") return door.blocked(read.why)
  if (job.token === null || job.token === "") return door.blocked("the hook has no Tendy credential (TEND_TENDY_TOKEN), so it speaks for no one")
  const heard = await asked(job, new TextEncoder().encode(JSON.stringify(read.call)), job.token)
  return heard.kind === "answered" ? door.answer(heard.answer) : door.blocked(heard.why)
}
