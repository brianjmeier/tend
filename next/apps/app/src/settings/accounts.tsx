import { useCallback, useEffect, useState } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { limitKindWords, type AccountRow, type AccountSpent, type AccountsTaken, type Answer, type DailyReset, type ProgramAccounts, type ProgramName } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton, Press } from "../kit/primitives"
import { OWN_SIGN_IN_WORDS } from "../kit/route-picker"
import { noticeOf, outcomeOf } from "../outcome"
import { instantWords, type ViewerClock } from "../transcript/turn-time"
import { Note } from "./note"
import { MARK, ROW } from "./row"

export type AccountCalls = {
  readonly list: () => Promise<readonly ProgramAccounts[] | Refused | Waits>
  readonly add: (program: ProgramName, name: string) => Promise<Answer | Refused | Waits>
  readonly remove: (program: ProgramName, name: string) => Promise<Answer | Refused | Waits>
  readonly schedule: (program: ProgramName, name: string, reset: DailyReset | null) => Promise<Answer | Refused | Waits>
}

export const accountCalls = (client: Client, machine: string): AccountCalls => ({
  list: () => client.call("accounts.list", { machine }),
  add: (program, name) => client.call("accounts.add", { machine, program, name }),
  remove: (program, name) => client.call("accounts.remove", { machine, program, name }),
  schedule: (program, name, reset) => client.call("accounts.schedule", { machine, program, name, reset }),
})

const SIGNED_OUT = "signed_out"

const KIND_WORDS: Readonly<Record<Exclude<AccountsTaken, "none">, string>> = { home: "account", tag: "key tag" }

const STATE_WORDS = { signedIn: "signed in", signedOut: "signed out", unknown: "unknown" } as const

type Clock = { readonly now: number; readonly viewer: ViewerClock }

export const spentWords = (spent: AccountSpent, clock: Clock): string => {
  if (spent.window === SIGNED_OUT) return "Signed out · until you sign in"
  const frees = spent.until === null ? "checking until it answers" : `frees at ${instantWords(Date.parse(spent.until), clock.now, clock.viewer)}`
  return [limitKindWords(spent.window, spent.reason), frees, ...(spent.reason === null ? [] : [spent.reason])].join(" · ")
}

const resetWords = (reset: DailyReset | null): string => (reset === null ? "Set daily reset" : `Resets daily ${reset.at} ${reset.zone}`)

type Listing = { readonly kind: "reading" } | { readonly kind: "read"; readonly programs: readonly ProgramAccounts[] } | { readonly kind: "refused"; readonly why: string }

type Draft = { readonly at: string; readonly zone: string }

const INPUT = cx("h-6 min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none placeholder:text-faint", FOCUS_RING)

function Said({ words, className }: { readonly words: string; readonly className: string }) {
  return (
    <span data-said="" className={className}>
      {words}
    </span>
  )
}

function Schedule({ name, reset, onSave, onCancel }: { readonly name: string; readonly reset: DailyReset | null; readonly onSave: (reset: DailyReset | null) => void; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>({ at: reset?.at ?? "00:00", zone: reset?.zone ?? "UTC" })
  return (
    <div data-account-schedule="" className="flex flex-wrap items-center gap-2 py-1 pl-[22px]">
      <span className="text-meta text-muted">Budget resets daily at</span>
      <input type="text" aria-label={`${name} resets daily at`} placeholder="HH:MM" value={draft.at} className={cx(INPUT, "w-[64px]")} onChange={(event) => setDraft({ ...draft, at: event.currentTarget.value })} />
      <input type="text" aria-label={`${name} reset time zone`} placeholder="UTC" value={draft.zone} className={cx(INPUT, "w-[180px]")} onChange={(event) => setDraft({ ...draft, zone: event.currentTarget.value })} />
      <Press kind="quiet" icon="check" onClick={() => onSave({ at: draft.at.trim(), zone: draft.zone.trim() })}>
        Save
      </Press>
      {reset === null ? null : (
        <Press kind="ghost" icon="undo" onClick={() => onSave(null)}>
          No daily reset
        </Press>
      )}
      <IconButton name="x" label={`Cancel the daily reset of ${name}`} size={13} box={24} className="" onClick={onCancel} />
    </div>
  )
}

function AddRow({ program, kind, onAdd }: { readonly program: ProgramName; readonly kind: string; readonly onAdd: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState<string | null>(null)
  const [why, setWhy] = useState<string | null>(null)
  const close = (): void => {
    setName(null)
    setWhy(null)
  }
  const add = async (): Promise<void> => {
    const typed = (name ?? "").trim()
    if (typed === "") return
    const refused = await onAdd(typed)
    if (refused === null) return close()
    setWhy(refused)
  }
  if (name === null)
    return (
      <div className={cx(ROW, "border-b-0 pl-[22px]")}>
        <Press kind="quiet" icon="plus" onClick={() => setName("")}>
          {`Add ${kind}`}
        </Press>
      </div>
    )
  return (
    <div className="pl-[22px]">
      <div className={cx(ROW, "border-b-0")}>
        <input
          type="text"
          aria-label={`New ${program} ${kind} name`}
          placeholder={`${kind} name`}
          autoFocus
          value={name}
          className={cx(INPUT, "w-[180px]")}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) void add()
            if (event.key === "Escape") close()
          }}
        />
        <Press kind="quiet" icon="check" onClick={() => void add()}>
          Add
        </Press>
        <IconButton name="x" label={`Cancel the new ${program} ${kind}`} size={13} box={24} className="" onClick={close} />
      </div>
      <Note notice={why === null ? undefined : { words: why, tone: "error" }} />
    </div>
  )
}

function Account({ row, program, clock, calls, act }: { readonly row: AccountRow; readonly program: ProgramName; readonly clock: Clock; readonly calls: AccountCalls; readonly act: (call: () => Promise<Answer | Refused | Waits>) => Promise<string | null> }) {
  const [scheduling, setScheduling] = useState(false)
  const spent = row.spent === null ? null : <Said words={spentWords(row.spent, clock)} className="-mt-1 block truncate pb-1 text-meta text-amber" />
  if (row.kind === "own")
    return (
      <div data-account-row={`${program}/own`} className="border-b border-line pl-[22px]">
        <div className={cx(ROW, "border-b-0")}>
          <Said words={OWN_SIGN_IN_WORDS} className="min-w-0 flex-1 truncate" />
        </div>
        {spent}
      </div>
    )
  const scheduled = async (reset: DailyReset | null): Promise<void> => {
    if ((await act(() => calls.schedule(program, row.name, reset))) === null) setScheduling(false)
  }
  return (
    <div data-account-row={`${program}/${row.name}`} className="border-b border-line pl-[22px]">
      <div className={cx(ROW, "border-b-0")}>
        <Said words={row.name} className="min-w-[80px] flex-1 truncate font-mono" />
        {row.kind === "home" ? <Said words={row.home} className={cx(MARK, "min-w-0 max-w-[200px] truncate")} /> : null}
        <Said words={row.kind === "home" ? STATE_WORDS[row.state] : KIND_WORDS.tag} className={cx(MARK, "flex-none whitespace-nowrap")} />
        {row.kind === "tag" ? (
          <Press kind="ghost" icon="clock" onClick={() => setScheduling(!scheduling)}>
            <Said words={resetWords(row.reset)} className="" />
          </Press>
        ) : null}
        <IconButton name="trash" label={`Remove ${row.name}`} size={13} box={24} className="" onClick={() => void act(() => calls.remove(program, row.name))} />
      </div>
      {spent}
      {row.kind === "tag" && scheduling ? <Schedule name={row.name} reset={row.reset} onSave={(reset) => void scheduled(reset)} onCancel={() => setScheduling(false)} /> : null}
    </div>
  )
}

function Program({ accounts, clock, calls, reread }: { readonly accounts: ProgramAccounts; readonly clock: Clock; readonly calls: AccountCalls; readonly reread: () => Promise<void> }) {
  const [why, setWhy] = useState<string | null>(null)
  const act = async (call: () => Promise<Answer | Refused | Waits>): Promise<string | null> => {
    const refused = noticeOf(await call())
    setWhy(refused)
    await reread()
    return refused
  }
  const { program, adapter, takes } = accounts
  return (
    <section aria-label={`${program} accounts`} data-account-program={program}>
      <div className={ROW}>
        <span className="text-faint">
          <Icon name="users" size={13} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{program}</span>
        {adapter === program ? null : <span className={MARK}>{adapter}</span>}
      </div>
      {accounts.accounts.map((row) => (
        <Account key={row.kind === "own" ? "own" : row.name} row={row} program={program} clock={clock} calls={calls} act={act} />
      ))}
      {takes === "none" ? (
        <p className="m-0 py-1 pl-[22px] text-meta text-muted">{`${program} takes no accounts: it runs on the machine's own sign-in.`}</p>
      ) : (
        <AddRow
          program={program}
          kind={KIND_WORDS[takes]}
          onAdd={async (name) => {
            const refused = noticeOf(await calls.add(program, name))
            if (refused === null) await reread()
            return refused
          }}
        />
      )}
      <div className="pl-[22px]">
        <Note notice={why === null ? undefined : { words: why, tone: "error" }} />
      </div>
    </section>
  )
}

export function AccountsSection({ calls, machine, now, viewer }: { readonly calls: AccountCalls; readonly machine: string; readonly now: number; readonly viewer: ViewerClock }) {
  const [listing, setListing] = useState<Listing>({ kind: "reading" })
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await calls.list())
    setListing(outcome.kind === "answer" ? { kind: "read", programs: outcome.answer } : { kind: "refused", why: outcome.why })
  }, [calls])
  useEffect(() => void read(), [read])
  return (
    <section aria-label="Accounts" data-accounts={machine}>
      <h3 className="m-0 mt-2 flex h-7 items-center text-meta font-medium text-muted">Accounts</h3>
      {listing.kind === "reading" ? <p className="m-0 py-1 text-meta text-muted">Reading the accounts.</p> : null}
      {listing.kind === "refused" ? (
        <p role="alert" className="m-0 py-1 text-meta text-red">
          {listing.why}
        </p>
      ) : null}
      {listing.kind === "read" ? listing.programs.map((accounts) => <Program key={accounts.program} accounts={accounts} clock={{ now, viewer }} calls={calls} reread={read} />) : null}
    </section>
  )
}
