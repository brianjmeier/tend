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
const launchArgs = JSON.parse(
  process.env.TEND_A_LAUNCH_ARGS ?? "[]",
) as string[]

const brief = launchArgs.join("\n")

/** The goal and supervisor a Worker's own brief carries (specialist-prompts). */
export const goal = brief.split("\n\nSupervisor session:")[0] ?? ""
/* A Tend session id is `sess-<short>`, not a UUID — the brief's own wording
   is the only shape worth matching. */
export const supervisor = brief.match(
  /Supervisor session: (\S+?)\./,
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

/** The action admits a durable slot before provisioning starts. */
export const delegateWorker = async (
  input: Record<string, unknown>,
): Promise<{ sessionId: string; slot: string }> => {
  const accepted = await ok("actions.workers.delegate", input)
  if (accepted.status !== "accepted" || typeof accepted.slot !== "string") {
    throw new Error(`Worker was not admitted: ${JSON.stringify(accepted)}`)
  }
  const deadline = Date.now() + 20_000
  for (;;) {
    const inspected = await ok("actions.workers.inspect", {})
    const worker = inspected.workers.find((entry: any) => entry.slot === accepted.slot)
    if (worker?.failure !== undefined) throw new Error(worker.failure.message)
    if (typeof worker?.sessionId === "string") return { slot: accepted.slot, sessionId: worker.sessionId }
    if (Date.now() >= deadline) throw new Error(`Worker ${accepted.slot} never launched`)
    await Bun.sleep(25)
  }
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

/**
 * A JSON instruction the test embedded in this Worker's goal — the one
 * channel a delegated Worker really has: the brief its launch carried. It
 * travels base64-encoded so a plan that itself contains a plan (a lane that
 * delegates a lane) cannot close its parent's brackets.
 */
export const instruction = <T>(name: string, fallback: T): T => {
  const found = brief.match(new RegExp(`\\[\\[${name}:([A-Za-z0-9+/=]*)\\]\\]`))
  return found === null
    ? fallback
    : (JSON.parse(Buffer.from(found[1]!, "base64").toString("utf8")) as T)
}

/**
 * Park until `enough` is satisfied, re-parking when the wire's bound elapses.
 *
 * A Worker waiting for a report does not give up because one park expired;
 * the script's own `guard()` is the real deadline. Each turn is still a park —
 * the daemon wakes it, it never polls — and the answer it returns is the
 * daemon's own `{kind:"message"}`, so a wake can never be manufactured here.
 */
export const awaitUntil = async (
  from: number,
  enough: (messages: Mail["messages"]) => boolean,
  parkMs = 10_000,
): Promise<{ after: number; parks: number; messages: Mail["messages"] }> => {
  /* What is already in hand counts. The standing tail is read first and kept,
     so `enough` judges the whole conversation since `from` rather than only
     the batch this turn happened to wake on — waiting for a message this
     session is already holding is how a mail loop burns its bound for
     nothing. */
  let after = from
  let parks = 0
  const messages: Mail["messages"] = []
  for (;;) {
    const standing = await inbox(after)
    if (standing.messages.length > 0) {
      after = standing.nextRevision
      messages.push(...standing.messages)
      if (enough(messages)) return { after, parks, messages }
      continue
    }
    parks += 1
    await park(after, parkMs)
  }
}

/**
 * Park for one message past `after` and answer the daemon's own verdict.
 *
 * The wire's `timeoutMs` bounds a single park, not the wait, so an expired
 * park is re-parked under `guard()`. The answer handed back is always the
 * daemon's `{kind:"message"}` — a timeout is never dressed up as a wake.
 */
export const parkForMessage = async (
  after: number,
  parkMs = 10_000,
): Promise<{ answer: { kind: string; revision?: number }; parks: number }> => {
  let parks = 0
  for (;;) {
    parks += 1
    const answer = await park(after, parkMs)
    if (answer.kind === "message") return { answer, parks }
  }
}

/**
 * Stay visibly alive for the test, and never for longer than this.
 *
 * A daemon that stops and comes back is a restart, not a death: a session
 * whose wire call fails waits and asks again rather than exiting, which is
 * what makes the restart item observable at all.
 */
export const restAfter = async (milliseconds: number): Promise<void> => {
  const deadline = Date.now() + milliseconds
  let after = -1
  while (Date.now() < deadline) {
    try {
      if (after < 0) after = (await inbox()).nextRevision
      const answer = await park(after, 2_000)
      if (answer.kind !== "message") continue
      const mail = await inbox(after)
      after = mail.nextRevision
      log("mail", { bodies: mail.messages.map((message) => message.body) })
      if (mail.messages.some((message) => message.body === "stop")) break
    } catch {
      await Bun.sleep(200)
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
