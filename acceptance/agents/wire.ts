/**
 * What every acceptance "agent" is: a bun script that reads `TEND_SOCKET` and
 * `TEND_SESSION_TOKEN` out of the environment its launch was given, and speaks
 * the real wire with them. No model, no Pi — the choreography only.
 *
 * Every call is bounded. A hung acceptance script would hang a bun test file
 * and poison every file after it, so there is no unbounded wait anywhere here
 * and the whole script sits under one deadline.
 */

import { recordEvent } from "../terminal"

const home = process.env.TEND_A_HOME!
const socket = process.env.TEND_SOCKET!
const token = process.env.TEND_SESSION_TOKEN!

export const tag = process.env.TEND_A_TAG ?? "untagged"
export const launchArgs = JSON.parse(
  process.env.TEND_A_LAUNCH_ARGS ?? "[]",
) as string[]

const brief = launchArgs.join("\n")

/** The goal and supervisor a Worker's own brief carries (specialist-prompts). */
export const goal = brief.match(/^Goal: (.*)$/m)?.[1] ?? ""
export const supervisor = brief.match(
  /Your supervisor is Tend session ([0-9a-f-]{36})/,
)?.[1]

export const log = (step: string, detail: Record<string, unknown> = {}): void =>
  recordEvent(home, { kind: "agent", tag, step, ...detail })

export type Answer = { status: number; body: any }

export const call = async (
  name: string,
  input: Record<string, unknown> = {},
  timeoutMs = 10_000,
): Promise<Answer> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
    method: "POST",
    unix: socket,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  })
  return { status: response.status, body: await response.json() }
}

export const ok = async (
  name: string,
  input: Record<string, unknown> = {},
  timeoutMs = 10_000,
): Promise<any> => {
  const answer = await call(name, input, timeoutMs)
  if (answer.status !== 200) {
    log("refused", { name, status: answer.status, body: answer.body })
    throw new Error(`${name} refused: ${JSON.stringify(answer.body)}`)
  }
  return answer.body
}

export type Mail = {
  messages: Array<{ revision: number; from: unknown; body: string }>
  nextRevision: number
}

export const inbox = (afterRevision = 0): Promise<Mail> =>
  ok("sessions.messages", { afterRevision })

/** One bounded park. `timeoutMs` is the wire's own bound; the abort is later. */
export const park = (
  afterRevision: number,
  timeoutMs = 10_000,
): Promise<{ kind: string; revision?: number }> =>
  ok("sessions.await", { message: { afterRevision }, timeoutMs }, timeoutMs + 5_000)

/** A JSON instruction the test embedded in this Worker's goal. */
export const instruction = <T>(name: string, fallback: T): T => {
  const found = brief.match(new RegExp(`\\[\\[${name}:(\\{.*?\\})\\]\\]`, "s"))
  return found === null ? fallback : (JSON.parse(found[1]!) as T)
}

/** Wait for mail past `after`, answering the whole inbox tail. */
export const awaitMail = async (
  after: number,
  timeoutMs = 15_000,
): Promise<Mail> => {
  const answer = await park(after, timeoutMs)
  if (answer.kind !== "message") return { messages: [], nextRevision: after }
  return inbox(after)
}

/** Stay visibly alive for the test, and never for longer than this. */
export const restAfter = async (milliseconds: number): Promise<void> => {
  const deadline = Date.now() + milliseconds
  let after = (await inbox()).nextRevision
  while (Date.now() < deadline) {
    const answer = await park(after, 2_000)
    if (answer.kind === "message") {
      const mail = await inbox(after)
      after = mail.nextRevision
      log("mail", { bodies: mail.messages.map((message) => message.body) })
      if (mail.messages.some((message) => message.body === "stop")) break
    }
  }
  log("rest")
}

/** The whole script's own deadline: nothing here may outlive it. */
export const guard = (milliseconds = 90_000): void => {
  const timer = setTimeout(() => {
    log("timed-out")
    process.exit(3)
  }, milliseconds)
  timer.unref?.()
}
