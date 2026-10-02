/**
 * Settings › Agents › Accounts: one host's program accounts as the policy
 * view model names them — name · state dot · state word · exhausted until —
 * grouped by program, with the verbs on each: Sign in (the program's own
 * page opens; a pasted code goes through the masked field, or the device
 * code is shown and the sign-in is watched until it settles), Remove, and
 * Add account. This machine's sign-in is listed first and takes neither.
 */

import { useEffect, useState } from "react"

import { Banner, cx, Icon, IconButton, Link, Press, refusalOf, SecretField, StateDot, type DotState } from "../../../kit/src/index"
import type { AgentAccountRow, AgentSignInStarted, AgentSignInStatus } from "../../../protocol/src/agents-wire"
import type { TendAgentsPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"
import { useTimers } from "../../../kit/src/clock"
import { useNow } from "./clock"

const SIGN_IN_POLL_MS = 2_000

const OWN_STATE = "own"

/** The account a choice names by naming none: the program's own sign-in on
 *  that machine, said as such. Every other account is its name. */
export const accountWordsOf = (name: string): string => (name === OWN_STATE ? "This machine's sign-in" : name)

const DOT_OF: Readonly<Record<AgentAccountRow["state"], DotState>> = {
  own: "settled",
  "signed-in": "settled",
  "signed-out": "needs",
  unknown: "idle",
}

const WORD_OF: Readonly<Record<AgentAccountRow["state"], string | null>> = {
  own: null,
  "signed-in": "signed in",
  "signed-out": "signed out",
  unknown: "unknown",
}

/** When an exhausted account comes back: the clock time today, else the date too. */
const untilWords = (until: string, now: Date): string => {
  const at = new Date(until)
  const time = at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })
  return at.toDateString() === now.toDateString() ? time : `${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${time}`
}

const accountKeyOf = (row: Pick<AgentAccountRow, "program" | "name">): string => `${row.program}/${row.name}`

type SignIn = { readonly account: string; readonly started: AgentSignInStarted }

export function AccountSettings({
  machine,
  accounts,
  programLabel,
  agents,
  onChanged,
  phone,
  pollMs = SIGN_IN_POLL_MS,
}: {
  readonly machine: string
  readonly accounts: readonly AgentAccountRow[]
  readonly programLabel: (program: string) => string
  readonly agents: Pick<TendAgentsPort, "addAccount" | "removeAccount" | "beginSignIn" | "completeSignIn" | "signInStatus">
  /** The view model moved: read it again. */
  readonly onChanged: () => void
  readonly phone?: boolean
  readonly pollMs?: number
}) {
  const timers = useTimers()
  const now = useNow()
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [names, setNames] = useState<Readonly<Record<string, string>>>({})

  const run = async (key: string, verb: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setBusy(key)
    setFailure(null)
    try {
      await verb()
      return true
    } catch (error) {
      setFailure(refusalOf(error, fallback))
      return false
    } finally {
      setBusy(null)
    }
  }

  const settle = (state: "signed-in" | { readonly detail: string }) => {
    setSignIn(null)
    if (state !== "signed-in") setFailure(state.detail)
    onChanged()
  }

  const settleOn = (status: AgentSignInStatus) => {
    if (status.state === "signed-in") settle("signed-in")
    if (status.state === "failed") settle({ detail: status.detail })
  }

  const waitingKey = signIn?.started.userCode === undefined ? null : signIn.started.key
  useEffect(() => {
    if (waitingKey === null) return
    let timer: unknown
    const poll = () => {
      timer = timers.setTimeout(() => {
        void agents.signInStatus(machine, waitingKey).then(
          settleOn,
          (error: unknown) => settle({ detail: refusalOf(error, "Tend could not read the sign-in.") }),
        )
        poll()
      }, pollMs)
    }
    poll()
    return () => timers.clearTimeout(timer)
  }, [waitingKey, machine, pollMs, timers])

  const begin = (row: AgentAccountRow) =>
    run(`sign-in:${accountKeyOf(row)}`, async () => {
      const started = await agents.beginSignIn(machine, row.program, row.name)
      setSignIn({ account: accountKeyOf(row), started })
      openExternalHref(started.url)
    }, "Tend could not start the sign-in.")

  const complete = async (code: string): Promise<boolean> => {
    if (signIn === null) return false
    return run(`sign-in:${signIn.account}`, async () => settleOn(await agents.completeSignIn(machine, signIn.started.key, code)), "Tend could not finish the sign-in.")
  }

  const remove = (row: AgentAccountRow) =>
    run(`remove:${accountKeyOf(row)}`, () => agents.removeAccount(machine, row.program, row.name), "Tend could not remove the account.").then((removed) => {
      if (removed) onChanged()
    })

  const nameOf = (program: string): string => (names[program] ?? "").trim()

  const add = (program: string) => {
    const name = nameOf(program)
    if (name === "") return
    void run(`add:${program}`, () => agents.addAccount(machine, program, name), "Tend could not add the account.").then((added) => {
      if (!added) return
      setNames((held) => ({ ...held, [program]: "" }))
      onChanged()
    })
  }

  const row = cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")
  const inset = phone ? "pl-4" : "pl-[22px]"
  const pressSize = phone ? "touch" : "sm"
  const programs = [...new Set(accounts.map((account) => account.program))]

  const signInPanel = (started: AgentSignInStarted) => (
    <div className={cx("grid gap-2 py-2", phone && "px-4")} data-account-sign-in="">
      <Link href={started.url} variant="accent" onOpen={openExternalHref}>Open the sign-in page</Link>
      {started.userCode === undefined ? (
        <SecretField label="Sign-in code" busy={busy !== null} autoFocus onSend={complete} />
      ) : (
        <p className="m-0 text-meta text-muted">
          Enter the code <span className="font-mono text-ink">{started.userCode}</span> on that page; this row updates when the sign-in completes.
        </p>
      )}
    </div>
  )

  const accountRow = (account: AgentAccountRow) => {
    const key = accountKeyOf(account)
    const isOwn = account.state === OWN_STATE
    const isSigningIn = signIn?.account === key
    return (
      <div key={key} className={inset} data-account-row={key} data-account-state={account.state}>
        <div className={row}>
          <StateDot state={account.exhausted === undefined ? DOT_OF[account.state] : "broken"} size={6} />
          <span className={cx("min-w-0 flex-1 truncate", !isOwn && "font-mono")}>{accountWordsOf(account.name)}</span>
          {account.exhausted === undefined ? null : (
            <span className="truncate font-mono text-fact text-muted">
              {account.exhausted.window} exhausted until {untilWords(account.exhausted.until, new Date(now))}
            </span>
          )}
          {WORD_OF[account.state] === null ? null : <span className="font-mono text-fact text-muted">{WORD_OF[account.state]}</span>}
          {isOwn ? null : (
            <>
              <Press kind="ghost" size={pressSize} icon="external" busy={busy === `sign-in:${key}`} onClick={() => void begin(account)}>
                Sign in
              </Press>
              <IconButton name="trash" label={`Remove ${account.name}`} size={13} box={24} tone="faint" busy={busy === `remove:${key}`} onClick={() => void remove(account)} />
            </>
          )}
        </div>
        {isSigningIn && signIn !== null ? signInPanel(signIn.started) : null}
      </div>
    )
  }

  return (
    <div data-accounts={machine}>
      {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
      {programs.map((program) => (
        <section key={program} aria-label={`${programLabel(program)} accounts`} data-account-program={program}>
          <div className={cx(row, inset)}>
            <Icon name="users" size={13} className="text-faint" />
            <span className="min-w-0 flex-1 truncate font-medium">{programLabel(program)}</span>
          </div>
          {accounts.filter((account) => account.program === program).map(accountRow)}
          <div className={cx(row, inset, "border-b-0")}>
            <input
              type="text"
              aria-label={`New ${programLabel(program)} account name`}
              placeholder="account name"
              value={names[program] ?? ""}
              onChange={(event) => setNames((held) => ({ ...held, [program]: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key === "Enter") add(program)
              }}
              className="h-6 w-[180px] min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none placeholder:text-faint"
            />
            <Press kind="quiet" size={pressSize} icon="plus" busy={busy === `add:${program}`} disabled={nameOf(program) === ""} onClick={() => add(program)}>
              Add account
            </Press>
          </div>
        </section>
      ))}
    </div>
  )
}
