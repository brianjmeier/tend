import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import { shortMachine } from "../../../../packages/protocol/src/machine-names"
import {
  ASK_NO_PAGE,
  ASK_ACCOUNT_REMOVED_WORDS,
  ASK_NOTHING_SIGNED_OUT_WORDS,
  ASK_SIGNED_IN_WORDS,
  isSignInOf,
  type SessionAsk,
  type SignInPurpose,
} from "../../../../packages/protocol/src/session-ask"
import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import { SignInStillChecking, type AgentAccounts } from "../conversations/agent-accounts"
import type { SignedOutNotice } from "../conversations/conversation-host"
import type { Report } from "../runtime/report"
import type { SessionRecord } from "../state/state-document"
import type { AskAnswerHandler, SessionAsks } from "./session-asks"

export type SignInAccounts = Pick<AgentAccounts, "beginSignIn" | "pendingSignIn" | "completeSignIn" | "signInSettled" | "exhaustedAt">

export type SignInAsks = {
  raise(notice: SignedOutNotice): Promise<void>
  accountSignedOut(program: string, account: string): Promise<void>
  open(sessionId: string, askId: string): Promise<{ readonly url: string }>
  accountSignedIn(program: string, account: string): Promise<void>
  accountRemoved(program: string, account: string): Promise<void>
  reconcile(): Promise<void>
  handler: AskAnswerHandler
}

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
  readonly now: () => Date
  readonly report: Report
}): SignInAsks => {
  const starting = new Map<string, Promise<{ readonly key: string; readonly url: string }>>()
  const raising = new Map<string, Promise<void>>()
  const handed = new Map<string, string>()
  const machineWords = options.machine === "local" ? "this machine" : shortMachine(options.machine)
  const slotOf = (slot: Slot): string => `${slot.machine}/${slot.program}/${slot.account}`

  const current = (slot: Slot): Promise<{ readonly key: string; readonly url: string }> => {
    const named = slotOf(slot)
    const under = starting.get(named)
    if (under !== undefined) return under
    const accounts = options.accounts()
    const started = accounts.pendingSignIn(slot.program, slot.account)
      .then((pending) => pending ?? accounts.beginSignIn(slot.program, slot.account))
      .finally(() => { starting.delete(named) })
    starting.set(named, started)
    return started
  }

  const purposeOf = (ask: SessionAsk): Slot =>
    ask.raisedBy.kind === "tend" && ask.raisedBy.purpose.kind === "sign-in" ? ask.raisedBy.purpose : speakably(ASK_NO_PAGE)

  const isAskedAnywhere = (slot: Slot): boolean =>
    options.sessions().some((session) => session.asks.some((ask) => ask.answer === null && isSignInOf(ask, slot)))

  const raiseOnce = async (notice: SignedOutNotice, slot: Slot): Promise<void> => {
    const refusal = await current(slot).then((run) => { handed.set(slotOf(slot), run.key); return "" }, (error: unknown) => ` ${messageOf(error)}`)
    if (isAskedAnywhere(slot)) return
    await options.asks.raise(notice.sessionId, { kind: "tend", purpose: { kind: "sign-in", ...slot } }, {
      context: `Claude Code (${notice.accountWords}) is signed out on ${machineWords}.${refusal}`,
      questions: [{
        question: `Sign in to Claude Code (${notice.accountWords}): open the sign-in page, sign in there, and paste the code it shows.`,
        options: [],
        answer: { kind: "secret" },
      }],
      wait: notice.wait,
      reliesOn: [],
      about: null,
    })
  }

  const raise = (notice: SignedOutNotice): Promise<void> => {
    const slot: Slot = { machine: options.machine, program: notice.program, account: notice.account }
    const named = slotOf(slot)
    const under = raising.get(named)
    if (under !== undefined) return under
    const raised = raiseOnce(notice, slot).finally(() => { raising.delete(named) })
    raising.set(named, raised)
    return raised
  }

  const accountSignedOut = async (program: string, account: string): Promise<void> => {
    const wearer = options.sessions().find((session) =>
      session.run?.kind === "conversation" && session.run.program === program && session.run.configured?.account === account)
    if (wearer === undefined) return
    await raise({ sessionId: wearer.id, program, account, accountWords: account, wait: { waits: true } })
  }

  const open = async (sessionId: string, askId: string): Promise<{ readonly url: string }> => {
    const ask = options.read(sessionId).asks.find((candidate) => candidate.id === askId)
    if (ask === undefined || ask.answer !== null || ask.raisedBy.kind !== "tend") return speakably(ASK_NO_PAGE)
    const slot = purposeOf(ask)
    const run = await current(slot)
    handed.set(slotOf(slot), run.key)
    return { url: run.url }
  }

  const refusedAfterRestart = async (slot: Slot, message: string): Promise<never> => {
    const refusal = await current(slot).then(() => "", (error: unknown) => ` ${messageOf(error)}`)
    return speakably(`${message}${refusal}`)
  }

  const deliver: AskAnswerHandler["deliver"] = async ({ ask, values }) => {
    const slot = purposeOf(ask)
    const accounts = options.accounts()
    const run = await accounts.pendingSignIn(slot.program, slot.account)
    if (run === null) return refusedAfterRestart(slot, SIGN_IN_ENDED)
    const shown = handed.get(slotOf(slot))
    if (shown !== undefined && shown !== run.key) return speakably(SIGN_IN_ENDED)
    const answered = await accounts.completeSignIn(run.key, values[0]!).catch((error: unknown) =>
      error instanceof SignInStillChecking ? accounts.signInSettled(run.key) : Promise.reject(error))
    const status = answered.state === "checking" ? await accounts.signInSettled(run.key) : answered
    if (status.state === "signed-in") return
    return refusedAfterRestart(slot, refusedCode(status.state === "failed" ? status.detail : "it did not finish"))
  }

  const closeOpen = async (matches: (slot: Slot) => boolean, words: string): Promise<void> => {
    const open = options.sessions().flatMap((session) =>
      session.asks.flatMap((ask) =>
        ask.answer === null && ask.raisedBy.kind === "tend" && ask.raisedBy.purpose.kind === "sign-in" && ask.raisedBy.purpose.machine === options.machine && matches(ask.raisedBy.purpose)
          ? [{ session: session.id, ask: ask.id }]
          : []))
    for (const settled of open) {
      await options.asks.close(settled.session, settled.ask, [words]).catch((error: unknown) =>
        options.report(`[tend] the sign-in question "${settled.ask}" of "${settled.session}" could not be closed:`, error))
    }
  }

  const accountSignedIn = (program: string, account: string): Promise<void> =>
    closeOpen((slot) => slot.program === program && slot.account === account, ASK_SIGNED_IN_WORDS)

  const accountRemoved = (program: string, account: string): Promise<void> =>
    closeOpen((slot) => slot.program === program && slot.account === account, ASK_ACCOUNT_REMOVED_WORDS)

  const reconcile = async (): Promise<void> => {
    const marked = options.accounts().exhaustedAt(options.now()).filter((entry) => entry.window === SIGNED_OUT_WINDOW)
    await closeOpen((slot) => !marked.some((entry) => entry.program === slot.program && entry.account === slot.account), ASK_NOTHING_SIGNED_OUT_WORDS)
  }

  return { raise, accountSignedOut, open, accountSignedIn, accountRemoved, reconcile, handler: { secretWords: ASK_SIGNED_IN_WORDS, open: (sessionId, ask) => open(sessionId, ask.id), accepts: () => undefined, deliver } }
}
