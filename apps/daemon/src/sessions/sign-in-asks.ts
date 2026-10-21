import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import {
  ASK_NO_PAGE,
  ASK_SIGNED_IN_WORDS,
  isSignInOf,
  type SessionAsk,
  type SignInPurpose,
} from "../../../../packages/protocol/src/session-ask"
import type { AgentAccounts } from "../conversations/agent-accounts"
import type { SignedOutNotice } from "../conversations/conversation-host"
import type { Report } from "../runtime/report"
import type { SessionRecord } from "../state/state-document"
import type { AskAnswerHandler, SessionAsks } from "./session-asks"

export type SignInAccounts = Pick<AgentAccounts, "beginSignIn" | "completeSignIn" | "signInStatus">

export type SignInAsks = {
  raise(notice: SignedOutNotice): Promise<void>
  open(sessionId: string, askId: string): Promise<{ readonly url: string }>
  accountSignedIn(program: string, account: string): Promise<void>
  handler: AskAnswerHandler
}

type Run = { readonly key: string; readonly url: string }
type Slot = Omit<SignInPurpose, "kind">

export const SIGN_IN_ENDED = "That sign-in ended; open the sign-in page again."

const refusedCode = (detail: string): string =>
  `Claude Code did not accept that code: ${detail}. Open the sign-in page again and paste the new code.`

export const createSignInAsks = (options: {
  readonly machine: string
  readonly accounts: () => SignInAccounts
  readonly asks: Pick<SessionAsks, "raise" | "close">
  readonly read: (sessionId: string) => SessionRecord
  readonly sessions: () => readonly SessionRecord[]
  readonly report: Report
}): SignInAsks => {
  const runs = new Map<string, Run>()
  const starting = new Map<string, Promise<Run>>()
  const machineWords = options.machine === "local" ? "this machine" : options.machine
  const slotOf = (slot: Slot): string => `${slot.machine}/${slot.program}/${slot.account}`

  const pending = (slot: Slot): Run | undefined => {
    const run = runs.get(slotOf(slot))
    if (run === undefined) return undefined
    try {
      return options.accounts().signInStatus(run.key).state === "pending" ? run : undefined
    } catch {
      return undefined
    }
  }

  const begin = (slot: Slot): Promise<Run> => {
    const named = slotOf(slot)
    const under = starting.get(named)
    if (under !== undefined) return under
    const started = options.accounts().beginSignIn(slot.program, slot.account).then((offered) => {
      const run = { key: offered.key, url: offered.url }
      runs.set(named, run)
      return run
    })
    const guarded = started.finally(() => { starting.delete(named) })
    starting.set(named, guarded)
    return guarded
  }

  const current = async (slot: Slot): Promise<Run> => pending(slot) ?? begin(slot)

  const purposeOf = (ask: SessionAsk): Slot =>
    ask.raisedBy.kind === "tend" ? ask.raisedBy.purpose : speakably(ASK_NO_PAGE)

  const raise = async (notice: SignedOutNotice): Promise<void> => {
    const slot: Slot = { machine: options.machine, program: notice.program, account: notice.account }
    const refusal = await current(slot).then(() => "", (error: unknown) => ` ${messageOf(error)}`)
    if (options.read(notice.sessionId).asks.some((ask) => ask.answer === null && isSignInOf(ask, slot))) return
    await options.asks.raise(notice.sessionId, { kind: "tend", purpose: { kind: "sign-in", ...slot } }, {
      context: `Claude Code (${notice.accountWords}) is signed out on ${machineWords}.${refusal}`,
      questions: [{
        question: `Sign in to Claude Code (${notice.accountWords}): open the sign-in page, sign in there, and paste the code it shows.`,
        options: [],
        answer: { kind: "secret" },
      }],
      wait: notice.wait,
    })
  }

  const open = async (sessionId: string, askId: string): Promise<{ readonly url: string }> => {
    const ask = options.read(sessionId).asks.find((candidate) => candidate.id === askId)
    if (ask === undefined || ask.answer !== null || ask.raisedBy.kind !== "tend") return speakably(ASK_NO_PAGE)
    return { url: (await current(purposeOf(ask))).url }
  }

  const refusedAfterRestart = async (slot: Slot, message: string): Promise<never> => {
    const refusal = await begin(slot).then(() => "", (error: unknown) => ` ${messageOf(error)}`)
    return speakably(`${message}${refusal}`)
  }

  const deliver: AskAnswerHandler["deliver"] = async ({ ask, values }) => {
    const slot = purposeOf(ask)
    const run = pending(slot)
    if (run === undefined) return refusedAfterRestart(slot, SIGN_IN_ENDED)
    const status = await options.accounts().completeSignIn(run.key, values[0]!)
    if (status.state === "signed-in") return
    return refusedAfterRestart(slot, refusedCode(status.state === "failed" ? status.detail : "it did not finish"))
  }

  const accountSignedIn = async (program: string, account: string): Promise<void> => {
    const slot: Slot = { machine: options.machine, program, account }
    runs.delete(slotOf(slot))
    const open = options.sessions().flatMap((session) =>
      session.asks.filter((ask) => ask.answer === null && isSignInOf(ask, slot)).map((ask) => ({ session: session.id, ask: ask.id })))
    for (const settled of open) {
      await options.asks.close(settled.session, settled.ask, [ASK_SIGNED_IN_WORDS]).catch((error: unknown) =>
        options.report(`[tend] the sign-in question "${settled.ask}" of "${settled.session}" could not be closed:`, error))
    }
  }

  return { raise, open, accountSignedIn, handler: { accepts: () => undefined, deliver } }
}
