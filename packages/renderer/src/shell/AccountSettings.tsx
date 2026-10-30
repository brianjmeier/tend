
import { useEffect, useRef, useState } from "react"

import { Banner, cx, Icon, IconButton, Link, Press, refusalOf, SecretField, StateDot, type DotState } from "../../../kit/src/index"
import { SIGNED_OUT_WINDOW } from "../../../tend/src/handle"
import { ACCOUNT_PROGRAMS, credentialKindOf, isHomeProgram, OWN_ACCOUNT, PROGRAM_ACCOUNTS, subscriptionOf, type Subscription } from "../../../tend/src/program-accounts"
import type { AgentAccountRow, AgentSignInStarted, AgentSignInStatus } from "../../../protocol/src/agents-wire"
import type { TendAgentsPort } from "../../../protocol/src/client"
import { openExternalHref } from "../platform/external-links"
import { useTimers } from "../../../kit/src/clock"
import { freesAtWordsOf, limitKindWordsOf } from "../../../kit/src/usage-limit"
import { useNow, useViewerZone } from "./clock"
import { freeAgainWords, triesAgainWords } from "./free-again"

const SIGN_IN_POLL_MS = 2_000

export const FIRST_ACCOUNT_WORDS = "First signed-in account"

const subscriptionWordsOf = (subscription: Subscription): string => `${subscription.account} · ${subscription.label}`

const subscriptionsOf = (program: string): readonly Subscription[] =>
  PROGRAM_ACCOUNTS.flatMap((kind) => kind.program === program && kind.kind === "home" && kind.subscription !== null ? [kind.subscription] : [])

export const accountWordsOf = (program: string, name: string): string => {
  const subscription = subscriptionOf(program, name)
  if (subscription !== undefined) return subscriptionWordsOf(subscription)
  if (name !== OWN_ACCOUNT) return name
  return isHomeProgram(program) ? FIRST_ACCOUNT_WORDS : "This machine's sign-in"
}

export const shownAccountsOf = (rows: readonly AgentAccountRow[]): readonly AgentAccountRow[] =>
  rows.filter((row) => !(row.name === OWN_ACCOUNT && isHomeProgram(row.program)))

const DOT_OF: Readonly<Record<AgentAccountRow["state"], DotState>> = {
  own: "settled",
  tag: "settled",
  "signed-in": "settled",
  "signed-out": "needs",
  unknown: "idle",
}

const WORD_OF: Readonly<Record<AgentAccountRow["state"], string | null>> = {
  own: null,
  tag: "key tag",
  "signed-in": "signed in",
  "signed-out": "signed out",
  unknown: "unknown",
}

const BUDGET_WINDOW = "budget"

type DailyReset = NonNullable<AgentAccountRow["availability"]>[number]

const dailyResetOf = (account: AgentAccountRow): DailyReset | undefined =>
  account.availability?.find((rule) => rule.window === BUDGET_WINDOW)

const exhaustedWordsOf = (exhausted: NonNullable<AgentAccountRow["exhausted"]>, nextTry: string | undefined, now: number, zone: string): string => {
  if (exhausted.window === SIGNED_OUT_WINDOW) return `Signed out · ${freeAgainWords({ until: null, waitsFor: "sign-in" }, now, zone)}`
  const tries = nextTry === undefined ? "" : triesAgainWords(nextTry, now, zone)
  const unknownReset = tries === "" ? "checking until it answers" : ""
  const frees = exhausted.until === null ? unknownReset : freesAtWordsOf(exhausted.until, now, zone)
  return [limitKindWordsOf(exhausted), frees, tries, exhausted.reason ?? ""].filter((words) => words !== "").join(" · ")
}

const credentialWordsOf = (program: string): string => (credentialKindOf(program, undefined) === "tag" ? "key tag" : "account")

const accountKeyOf = (row: Pick<AgentAccountRow, "program" | "name">): string => `${row.program}/${row.name}`

type Checking = { readonly startOver: boolean }

type SignIn = { readonly row: AgentAccountRow; readonly started: AgentSignInStarted; readonly checking: Checking | null }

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
  readonly agents: Pick<TendAgentsPort, "addAccount" | "removeAccount" | "scheduleAccount" | "probeAccount" | "beginSignIn" | "completeSignIn" | "signInStatus">
  readonly onChanged: () => void
  readonly phone?: boolean
  readonly pollMs?: number
}) {
  const timers = useTimers()
  const now = useNow()
  const zone = useViewerZone()
  const [scheduling, setScheduling] = useState<{ readonly account: string; readonly at: string; readonly zone: string } | null>(null)
  const [signIn, setSignIn] = useState<SignIn | null>(null)
  const currentKey = useRef<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [name, setName] = useState("")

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
    currentKey.current = null
    setSignIn(null)
    if (state !== "signed-in") setFailure(state.detail)
    onChanged()
  }

  const settleOn = (key: string, status: AgentSignInStatus) => {
    if (currentKey.current !== key) return
    if (status.state === "signed-in") settle("signed-in")
    if (status.state === "failed") settle({ detail: status.detail })
    if (status.state === "checking") setSignIn((current) => (current?.started.key === key ? { ...current, checking: { startOver: status.startOver } } : current))
  }

  const isWatched = signIn !== null && (signIn.started.userCode !== undefined || signIn.checking !== null)
  const waitingKey = isWatched ? signIn.started.key : null
  useEffect(() => {
    if (waitingKey === null) return
    let timer: unknown
    const poll = () => {
      timer = timers.setTimeout(() => {
        void agents.signInStatus(machine, waitingKey).then(
          (status) => settleOn(waitingKey, status),
          (error: unknown) => {
            if (currentKey.current === waitingKey) settle({ detail: refusalOf(error, "Tend could not read the sign-in.") })
          },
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
      currentKey.current = started.key
      setSignIn({ row, started, checking: null })
      openExternalHref(started.url)
    }, "Tend could not start the sign-in.")

  const complete = async (code: string): Promise<boolean> => {
    if (signIn === null) return false
    const { key } = signIn.started
    setSignIn({ ...signIn, checking: { startOver: false } })
    return run(`sign-in:${accountKeyOf(signIn.row)}`, async () => settleOn(key, await agents.completeSignIn(machine, key, code)), "Tend could not finish the sign-in.")
  }

  const remove = (row: AgentAccountRow) =>
    run(`remove:${accountKeyOf(row)}`, () => agents.removeAccount(machine, row.program, row.name), "Tend could not remove the account.").then((removed) => {
      if (removed) onChanged()
    })

  const probe = (row: AgentAccountRow) =>
    run(`probe:${accountKeyOf(row)}`, () => agents.probeAccount(machine, row.program, row.name), "Tend could not try the account.").then((answered) => {
      if (answered) onChanged()
    })

  const openScheduling = (account: AgentAccountRow) => {
    const rule = dailyResetOf(account)
    setScheduling({ account: accountKeyOf(account), at: rule?.at ?? "00:00", zone: rule?.zone ?? "UTC" })
  }

  const schedule = (account: AgentAccountRow, availability: readonly DailyReset[]) =>
    void run(`schedule:${accountKeyOf(account)}`, () => agents.scheduleAccount(machine, account.program, account.name, availability), "Tend could not save the daily reset.").then((saved) => {
      if (!saved) return
      setScheduling(null)
      onChanged()
    })

  const openAdding = (program: string) => {
    setName("")
    setAdding(program)
  }

  const addNamed = (program: string, named: string) => {
    void run(`add:${program}`, () => agents.addAccount(machine, program, named), "Tend could not add the account.").then((added) => {
      if (!added) return
      setAdding(null)
      onChanged()
    })
  }

  const add = (program: string) => {
    const typed = name.trim()
    if (typed !== "") addNamed(program, typed)
  }

  const row = cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")
  const inset = phone ? "pl-4" : "pl-[22px]"
  const pressSize = phone ? "touch" : "sm"
  const programs = ACCOUNT_PROGRAMS
  const shown = shownAccountsOf(accounts)

  const checkingPanel = (account: AgentAccountRow, checking: Checking) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-meta text-muted">Checking the code…</span>
      {checking.startOver ? <Press kind="quiet" size={pressSize} icon="external" onClick={() => void begin(account)}>Start over</Press> : null}
    </div>
  )

  const codeEntry = (started: AgentSignInStarted) =>
    started.userCode === undefined ? (
      <SecretField label="Sign-in code" busy={busy !== null} autoFocus onSend={complete} />
    ) : (
      <p className="m-0 text-meta text-muted">
        Enter the code <span className="font-mono text-ink">{started.userCode}</span> on that page; this row updates when the sign-in completes.
      </p>
    )

  const signInPanel = ({ row: account, started, checking }: SignIn) => (
    <div className={cx("grid gap-2 py-2", phone && "px-4")} data-account-sign-in="">
      <Link href={started.url} variant="accent" onOpen={openExternalHref}>Open the sign-in page</Link>
      {checking === null ? codeEntry(started) : checkingPanel(account, checking)}
    </div>
  )

  const schedulePanel = (account: AgentAccountRow, draft: NonNullable<typeof scheduling>) => (
    <div className={cx("flex flex-wrap items-center gap-2 py-1", phone && "px-4")} data-account-schedule="">
      <span className="text-meta text-muted">Budget resets daily at</span>
      <input
        type="text"
        aria-label={`${account.name} resets daily at`}
        placeholder="HH:MM"
        value={draft.at}
        onChange={(event) => setScheduling({ ...draft, at: event.target.value })}
        className="h-6 w-[64px] rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none"
      />
      <input
        type="text"
        aria-label={`${account.name} reset time zone`}
        placeholder="UTC"
        value={draft.zone}
        onChange={(event) => setScheduling({ ...draft, zone: event.target.value })}
        className="h-6 w-[200px] min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none"
      />
      <Press kind="quiet" size={pressSize} icon="check" busy={busy === `schedule:${accountKeyOf(account)}`} onClick={() => schedule(account, [{ kind: "scheduled", window: BUDGET_WINDOW, at: draft.at.trim(), zone: draft.zone.trim() }])}>
        Save
      </Press>
      {dailyResetOf(account) === undefined ? null : (
        <Press kind="ghost" size={pressSize} onClick={() => schedule(account, [])}>No daily reset</Press>
      )}
      <IconButton name="x" label={`Cancel the daily reset of ${account.name}`} size={13} box={24} tone="faint" onClick={() => setScheduling(null)} />
    </div>
  )

  const accountRow = (account: AgentAccountRow) => {
    const key = accountKeyOf(account)
    const isOwn = account.name === OWN_ACCOUNT
    const isSigningIn = signIn !== null && accountKeyOf(signIn.row) === key
    const canSignIn = account.state !== "tag" && !isOwn
    const dailyReset = dailyResetOf(account)
    const canProbe = account.exhausted !== undefined && account.exhausted.window !== SIGNED_OUT_WINDOW
    return (
      <div key={key} className={inset} data-account-row={key} data-account-state={account.state}>
        <div className={row}>
          <StateDot state={account.exhausted === undefined ? DOT_OF[account.state] : "broken"} size={6} />
          <span className={cx("min-w-0 flex-1 truncate", !isOwn && "font-mono")}>{accountWordsOf(account.program, account.name)}</span>
          {account.exhausted === undefined ? null : (
            <span className="truncate font-mono text-fact text-muted">
              {exhaustedWordsOf(account.exhausted, account.nextTry, now, zone)}
            </span>
          )}
          {canProbe ? (
            <Press kind="ghost" size={pressSize} busy={busy === `probe:${key}`} onClick={() => void probe(account)}>
              Try it now
            </Press>
          ) : null}
          {WORD_OF[account.state] === null ? null : <span className="font-mono text-fact text-muted">{WORD_OF[account.state]}</span>}
          {account.state === "tag" ? (
            <Press kind="ghost" size={pressSize} onClick={() => openScheduling(account)}>
              {dailyReset === undefined ? "Set daily reset" : `Resets daily ${dailyReset.at} ${dailyReset.zone}`}
            </Press>
          ) : null}
          {canSignIn ? (
            <Press kind="ghost" size={pressSize} icon="external" busy={busy === `sign-in:${key}`} onClick={() => void begin(account)}>
              Sign in
            </Press>
          ) : null}
          {isOwn ? null : (
            <IconButton name="trash" label={`Remove ${account.name}`} size={13} box={24} tone="faint" busy={busy === `remove:${key}`} onClick={() => void remove(account)} />
          )}
        </div>
        {isSigningIn && signIn !== null ? signInPanel(signIn) : null}
        {scheduling?.account === key ? schedulePanel(account, scheduling) : null}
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
          {shown.filter((account) => account.program === program).map(accountRow)}
          <div className={cx(row, inset, "border-b-0")}>
            {adding === program ? (
              <>
                <input
                  type="text"
                  aria-label={`New ${programLabel(program)} ${credentialWordsOf(program)} name`}
                  placeholder={`${credentialWordsOf(program)} name`}
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") add(program)
                    if (event.key === "Escape") setAdding(null)
                  }}
                  className="h-6 w-[180px] min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none placeholder:text-faint"
                />
                <Press kind="quiet" size={pressSize} icon="check" busy={busy === `add:${program}`} disabled={name.trim() === ""} onClick={() => add(program)}>
                  Add
                </Press>
                <IconButton name="x" label={`Cancel the new ${programLabel(program)} ${credentialWordsOf(program)}`} size={13} box={24} tone="faint" onClick={() => setAdding(null)} />
              </>
            ) : (
              <>
                <Press kind="quiet" size={pressSize} icon="plus" onClick={() => openAdding(program)}>
                  Add {credentialWordsOf(program)}
                </Press>
                {subscriptionsOf(program).filter((subscription) => !accounts.some((account) => account.program === program && account.name === subscription.account)).map((subscription) => (
                  <Press key={subscription.account} kind="quiet" size={pressSize} icon="plus" busy={busy === `add:${program}`} onClick={() => addNamed(program, subscription.account)}>
                    Add {subscriptionWordsOf(subscription)}
                  </Press>
                ))}
              </>
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
