import type { SignInStarted, SignInStatus } from "../../../../packages/protocol/src/index"
import type { Vars } from "../../../../packages/programs/src/environment"
import type { SignIn } from "../../../../packages/programs/src/index"
import type { Clock, Exit, Piped, Processes, SpawnFault } from "../../../../packages/world/src/index"
import type { DaemonScope } from "../scope/daemon-runtime"
import type { Report } from "../scope/task"

export const SIGN_IN_DEADLINE_MS = 10 * 60_000
export const START_OVER_MS = 20_000
export const OFFER_WITHIN_MS = 30_000

export const SIGN_IN_ENDED = "That sign-in has ended: press Sign in again."
export const STILL_CHECKING = "This sign-in is still checking its first code: press Start over for a new page."
export const REPLACED = "A newer sign-in replaced this one."

const OUTPUT_LIMIT = 64 * 1024
const CODE_AT_MOST = 4096
const MERGED = 'exec "$0" "$@" 2>&1'
const ADDRESS = /https:\/\/[^\s"'<>]+/
const USER_CODE = /\b[A-Z0-9]{4,}-[A-Z0-9]{4,}\b/
const TERMINAL_CONTROL = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[A-Za-z]/g
const REJECTION = /\b(?:invalid|expired|error|failed|denied|rejected|not accepted|unauthori[sz]ed)\b/i
const ANY_ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s)\]'"<>]+/gi
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g
const REDACTION = "•••"

export type Signing<A> = { readonly kind: "answered"; readonly value: A } | { readonly kind: "refused"; readonly why: string }

export type SignInPlan = {
  readonly program: string
  readonly executable: string
  readonly signIn: SignIn
  readonly env: Vars
  readonly slot: string
  readonly signedIn: () => Promise<void>
}

export type SignIns = {
  begin(plan: SignInPlan): Promise<Signing<SignInStarted>>
  complete(key: string, code: string): Promise<Signing<SignInStatus>>
  status(key: string): Signing<SignInStatus>
}

export type SignInsOptions = {
  readonly processes: Pick<Processes, "pipe">
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">
  readonly scope: DaemonScope
  readonly report: Report
  readonly key: () => string
}

type Offer = { readonly url: string; readonly code: SignInStarted["code"] }

type Run = {
  readonly program: string
  readonly device: boolean
  status: SignInStatus
  readonly offered: Promise<Offer | null>
  readonly settled: Promise<SignInStatus>
  answer(code: string): Promise<SignInStatus>
  stop(why: string): Promise<SignInStatus>
}

const answered = <A>(value: A): Signing<A> => ({ kind: "answered", value })

const refusedWith = <A>(why: string): Signing<A> => ({ kind: "refused", why })

const linesOf = (output: string): readonly string[] =>
  output.replace(TERMINAL_CONTROL, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "")

const rejectionIn = (output: string): string | null => (output.endsWith("\n") ? (linesOf(output).find((line) => REJECTION.test(line)) ?? null) : null)

export const redacted = (text: string, code: string): string => {
  const withoutCode = code === "" ? text : text.split(code).join(REDACTION)
  return withoutCode.replace(ANY_ADDRESS, REDACTION).replace(JWT, REDACTION)
}

const offerIn = (output: string, device: boolean): Offer | null => {
  const plain = output.replace(TERMINAL_CONTROL, "")
  const address = ADDRESS.exec(plain)
  if (address === null) return null
  if (!device) return { url: address[0], code: { kind: "asked" } }
  const shown = USER_CODE.exec(plain.replace(ADDRESS, ""))
  return shown === null ? null : { url: address[0], code: { kind: "shown", code: shown[0] } }
}

const faultWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found") return "it is not where this machine's list of programs says"
  if (fault.kind === "denied") return "this machine does not let it run"
  return "it could not be started"
}

export const signIns = (options: SignInsOptions): SignIns => {
  const { processes, clock, report } = options
  const runs = new Map<string, Run>()
  const pending = new Map<string, string>()

  const started = (plan: SignInPlan, piped: Piped, key: string): Run => {
    const work = options.scope.child(null)
    let output = ""
    let since = 0
    let afterCode: number | null = null
    let code = ""
    let rejected: string | null = null
    let stopped: string | null = null
    const offer = Promise.withResolvers<Offer | null>()
    const startOver = Promise.withResolvers<SignInStatus>()
    const kill = (): Promise<Exit> => piped.group.kill()
    const killed = (why: string): void => {
      void kill().catch((error: unknown) => report(`the ${plan.program} sign-in could not be stopped after ${why}`, error))
    }
    const heard = (): void => {
      const found = offerIn(output, plan.signIn.device)
      if (found !== null && since === 0) {
        since = output.length
        offer.resolve(found)
      }
      if (afterCode === null || rejected !== null) return
      rejected = rejectionIn(output.slice(afterCode))
      if (rejected !== null) killed("its code was refused")
    }
    const read = async (): Promise<void> => {
      const decoder = new TextDecoder()
      const reader = piped.output.getReader()
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        if (output.length < OUTPUT_LIMIT) output += decoder.decode(chunk.value, { stream: true })
        heard()
      }
    }
    const drained = read().catch((error: unknown) => report(`the ${plan.program} sign-in's output could not be read`, error))
    const deadline = clock.setTimeout(() => {
      stopped ??= `The sign-in was not finished within ${SIGN_IN_DEADLINE_MS / 60_000} minutes.`
      killed("its deadline")
    }, SIGN_IN_DEADLINE_MS)
    work.own(async () => {
      stopped ??= "Tend stopped before the sign-in finished."
      await kill()
    })
    const verdictOf = (exit: Exit): SignInStatus => {
      if (exit.kind === "code" && exit.code === 0) return { kind: "signedIn" }
      if (rejected !== null) return { kind: "failed", why: `${plan.program} did not accept that code: ${redacted(rejected, code)}` }
      if (stopped !== null) return { kind: "failed", why: stopped }
      const last = linesOf(output.slice(since)).at(-1) ?? null
      return { kind: "failed", why: last === null ? `${plan.program} stopped before the sign-in finished.` : `${plan.program} stopped: ${redacted(last, code)}` }
    }
    const settled = Promise.all([piped.group.wait(), drained]).then(async ([exit]) => {
      const verdict = verdictOf(exit)
      if (verdict.kind === "signedIn") await plan.signedIn()
      return verdict
    })
    const run: Run = {
      program: plan.program,
      device: plan.signIn.device,
      status: { kind: "waiting" },
      offered: Promise.race([offer.promise, settled.then(() => null)]),
      settled,
      answer: async (given) => {
        code = given
        afterCode = output.length
        since = output.length
        run.status = { kind: "checking", startOver: false }
        clock.setTimeout(() => {
          if (run.status.kind !== "checking") return
          run.status = { kind: "checking", startOver: true }
          startOver.resolve(run.status)
        }, START_OVER_MS)
        await piped.input
          .write(new TextEncoder().encode(`${given}\n`))
          .then(() => piped.input.close())
          .catch((error: unknown) => report(`the code could not be handed to the ${plan.program} sign-in`, error))
        return Promise.race([settled, startOver.promise])
      },
      stop: async (why) => {
        stopped ??= why
        await kill()
        return settled
      },
    }
    void settled
      .then((status) => {
        run.status = status
        clock.clearTimeout(deadline)
        if (pending.get(plan.slot) === key) pending.delete(plan.slot)
        return work.close()
      })
      .catch((error: unknown) => report(`the ${plan.program} sign-in did not close cleanly`, error))
    return run
  }

  const endedWords = (program: string, status: SignInStatus): string => (status.kind === "failed" ? status.why : `${program} ended without offering a sign-in page.`)

  const withinTime = (run: Run): Promise<Offer | null | "late"> => {
    const late = Promise.withResolvers<"late">()
    const timer = clock.setTimeout(() => late.resolve("late"), OFFER_WITHIN_MS)
    return Promise.race([run.offered, late.promise]).finally(() => clock.clearTimeout(timer))
  }

  const begin = async (plan: SignInPlan): Promise<Signing<SignInStarted>> => {
    if (!options.scope.accepting) return refusedWith("Tend is stopping, so no sign-in can start.")
    const before = runs.get(pending.get(plan.slot) ?? "")
    if (before !== undefined) await before.stop(REPLACED)
    const opened = await processes.pipe({ program: "/bin/sh", args: ["-c", MERGED, plan.executable, ...plan.signIn.login], cwd: "/", env: plan.env, stdin: new Uint8Array() })
    if (opened.kind !== "started") return refusedWith(`${plan.program} could not be started on this machine: ${faultWords(opened)}.`)
    const key = options.key()
    const run = started(plan, opened.piped, key)
    runs.set(key, run)
    pending.set(plan.slot, key)
    const offer = await withinTime(run)
    if (offer === "late") {
      await run.stop(`${plan.program} did not offer a sign-in page within ${OFFER_WITHIN_MS / 1000} seconds.`)
      return refusedWith(`${plan.program} did not offer a sign-in page within ${OFFER_WITHIN_MS / 1000} seconds.`)
    }
    if (offer === null) return refusedWith(endedWords(plan.program, await run.settled))
    return answered({ key, url: offer.url, code: offer.code })
  }

  const complete = async (key: string, code: string): Promise<Signing<SignInStatus>> => {
    const run = runs.get(key)
    if (run === undefined || run.status.kind === "signedIn" || run.status.kind === "failed") return refusedWith(SIGN_IN_ENDED)
    if (run.device) return refusedWith(`${run.program} finishes this sign-in on its own once the code is entered on its page.`)
    if (run.status.kind === "checking") return refusedWith(STILL_CHECKING)
    const trimmed = code.trim()
    if (trimmed === "" || trimmed.length > CODE_AT_MOST) return refusedWith("Paste the code the sign-in page shows.")
    return answered(await run.answer(trimmed))
  }

  const status = (key: string): Signing<SignInStatus> => {
    const run = runs.get(key)
    return run === undefined ? refusedWith(SIGN_IN_ENDED) : answered(run.status)
  }

  return { begin, complete, status }
}
