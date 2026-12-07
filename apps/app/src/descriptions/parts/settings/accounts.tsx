import { Fragment, useState, type ReactNode } from "react"

import type { Call, Refused, Waits } from "../../../../../../packages/client/src/index"
import { CREDENTIAL_WORDS, limitKindWords, OWN_SIGN_IN_WORDS, type AccountRow, type AccountSpent, type Answer, type DailyReset, type ProgramAccounts, type ProgramName, type SignInAccount, type SignInStanding, type SignInStarted, type SignInUnderWay, type SignsIn } from "../../../../../../packages/protocol/src/index"
import { TimeOfDay } from "../../../kit/time-field"
import { cx } from "../../../kit/icons"
import { FOCUS_RING, IconButton, Press, TYPED } from "../../../kit/primitives"
import { ComboboxFace, type HeldPress } from "../combobox/combobox"
import { IN_THE_WINDOW, OverlaysIn } from "../../place"
import { noticeOf } from "../../../outcome"
import { instantWords, type ViewerClock } from "../../../transcript/turn-time"
import { Note } from "../../../settings/note"
import { MARK, ROW } from "../../../settings/row"
import { ProgramMark } from "../../../kit/program-mark"
import { RecordLine, Records, RemovePress } from "../../../kit/records"
import { useAccounts } from "./use-accounts"
import { SignInPanel, SignInPress, useSignIn, type SignInWhere } from "../../../settings/sign-in"
import type { AsksFirst } from "../../../settings/readers"

export type AccountCalls = {
  readonly list: () => Promise<readonly ProgramAccounts[] | Refused | Waits>
  readonly add: (program: ProgramName, name: string) => Promise<Answer | Refused | Waits>
  readonly remove: (program: ProgramName, name: string) => Promise<Answer | Refused | Waits>
  readonly schedule: (program: ProgramName, name: string, reset: DailyReset | null) => Promise<Answer | Refused | Waits>
  readonly signIn: (program: ProgramName, account: SignInAccount) => Promise<SignInStarted | Refused | Waits>
  readonly finishSignIn: (key: string, code: string) => Promise<SignInStanding | Refused | Waits>
  readonly signInStatus: (key: string) => Promise<SignInStanding | Refused | Waits>
  readonly cancelSignIn: (key: string) => Promise<SignInStanding | Refused | Waits>
}

export const accountCalls = (call: Call, machine: string): AccountCalls => ({
  list: () => call("accounts.list", { machine }),
  add: (program, name) => call("accounts.add", { machine, program, name }),
  remove: (program, name) => call("accounts.remove", { machine, program, name }),
  schedule: (program, name, reset) => call("accounts.schedule", { machine, program, name, reset }),
  signIn: (program, account) => call("accounts.signIn.begin", { machine, program, account }),
  finishSignIn: (key, code) => call("accounts.signIn.complete", { machine, key, code }),
  signInStatus: (key) => call("accounts.signIn.status", { machine, key }),
  cancelSignIn: (key) => call("accounts.signIn.cancel", { machine, key }),
})

const SIGNED_OUT = "signed_out"

const STATE_WORDS = { signedIn: "signed in", signedOut: "signed out", unknown: "unknown" } as const

type Clock = { readonly now: number; readonly viewer: ViewerClock }

export const spentWords = (spent: AccountSpent, clock: Clock): string => {
  if (spent.window === SIGNED_OUT) return "Signed out · until you sign in"
  const frees = spent.until === null ? "no end known" : `frees at ${instantWords(Date.parse(spent.until), clock.now, clock.viewer)}`
  return [limitKindWords(spent.window, spent.reason), frees, ...(spent.reason === null ? [] : [spent.reason])].join(" · ")
}

const resetWords = (reset: DailyReset | null): string => (reset === null ? "Set daily reset" : `Resets daily ${reset.at} ${reset.zone}`)

type Draft = { readonly at: string; readonly zone: string }

const INPUT = cx("h-6 min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink placeholder:text-faint", FOCUS_RING)

function Said({ words, className }: { readonly words: string; readonly className: string }) {
  return (
    <span data-said="" className={className}>
      {words}
    </span>
  )
}

function HomeFolder({ home }: { readonly home: string }) {
  return (
    <span data-said="" className={cx(MARK, "min-w-0")}>
      {home.split("/").map((part, at) => (
        <Fragment key={at}>
          {at === 0 ? null : <>/<wbr /></>}
          {part === "" ? null : (
            <span data-folder-part="" className="whitespace-nowrap">
              {part}
            </span>
          )}
        </Fragment>
      ))}
    </span>
  )
}

function ZonePick({ name, zone, onPick }: { readonly name: string; readonly zone: string; readonly onPick: (zone: string) => void }) {
  const [open, setOpen] = useState(false)
  const close = { word: "Close", sentence: `Keep ${zone} as the zone ${name} resets in.`, act: () => setOpen(false) }
  const pick = (one: string): HeldPress => ({ glyph: "clock", press: { word: one, sentence: `Reset ${name} daily in ${one}.`, act: () => { onPick(one); setOpen(false) } } })
  return (
    <>
      <span className="text-meta text-muted">in</span>
      <Press kind="quiet" icon="clock" onClick={() => setOpen(true)}>
        {zone}
      </Press>
      {open ? (
        <OverlaysIn place={IN_THE_WINDOW}>
          <ComboboxFace name={`The zone ${name} resets in`} close={close} presses={["UTC", ...Intl.supportedValuesOf("timeZone").filter((one) => one !== "UTC")].map(pick)} />
        </OverlaysIn>
      ) : null}
    </>
  )
}

function Schedule({ name, reset, onSave, onCancel }: { readonly name: string; readonly reset: DailyReset | null; readonly onSave: (reset: DailyReset | null) => void; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>({ at: reset?.at ?? "00:00", zone: reset?.zone ?? "UTC" })
  return (
    <div data-account-schedule="" className="flex flex-wrap items-center gap-2 py-1 pl-[22px]">
      <span className="text-meta text-muted">Budget resets daily at</span>
      <TimeOfDay label={`${name} resets daily at`} value={draft.at} onSet={(at) => setDraft({ ...draft, at })} />
      <ZonePick name={name} zone={draft.zone} onPick={(zone) => setDraft({ ...draft, zone })} />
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

function AddForm({ program, kind, onAdd, onClose }: { readonly program: string; readonly kind: string; readonly onAdd: (name: string) => Promise<string | null>; readonly onClose: () => void }) {
  const [name, setName] = useState("")
  const [why, setWhy] = useState<string | null>(null)
  const close = (): void => {
    setWhy(null)
    onClose()
  }
  const add = async (): Promise<void> => {
    const typed = name.trim()
    if (typed === "") return
    const refused = await onAdd(typed)
    if (refused === null) return close()
    setWhy(refused)
  }
  return (
    <div className="pl-[22px]">
      <div className={cx(ROW, "border-b-0")}>
        <input
          type="text"
          {...TYPED}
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
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
    </div>
  )
}


type Signable = Exclude<AccountRow, { readonly kind: "tag" }>

const signedOutBy = (spent: AccountSpent | null): boolean => spent !== null && spent.window === SIGNED_OUT

const offersSignIn = (row: Signable): boolean => (row.kind === "own" ? signedOutBy(row.spent) : row.state !== "signedIn" || signedOutBy(row.spent))

const signInAccountOf = (row: Signable): SignInAccount => (row.kind === "own" ? { kind: "own" } : { kind: "home", name: row.name })

const sameSignIn = (one: SignInAccount, other: SignInAccount): boolean => (one.kind === "own" ? other.kind === "own" : other.kind === "home" && other.name === one.name)


export type AccountsWhere = SignInWhere

const placeName = (where: AccountsWhere): string => (where.kind === "here" ? "This machine" : where.name)


type Act = (title: string, call: () => Promise<Answer | Refused | Waits>) => Promise<string | null>

type Asked = (title: string) => Promise<boolean>

const placeIn = (where: AccountsWhere): string => (where.kind === "here" ? "this machine" : where.name)

type Signs = { readonly shown: string; readonly signsIn: SignsIn; readonly underWay: readonly SignInUnderWay[]; readonly where: AccountsWhere; readonly asked: Asked }

function Account({ row, program, signs, clock, calls, act, reread }: { readonly row: AccountRow; readonly program: ProgramName; readonly signs: Signs; readonly clock: Clock; readonly calls: AccountCalls; readonly act: Act; readonly reread: () => Promise<void> }) {
  const spent = row.spent === null ? null : <Said words={spentWords(row.spent, clock)} className="-mt-1 block pb-1 text-meta text-amber [overflow-wrap:anywhere]" />
  if (row.kind === "tag") return <TagAccount row={row} program={program} signs={signs} spent={spent} calls={calls} act={act} />
  const underWay = signs.underWay.find((one) => sameSignIn(one.account, signInAccountOf(row))) ?? null
  return <SignableAccount row={row} program={program} signs={signs} underWay={underWay} spent={spent} calls={calls} act={act} reread={reread} />
}

function UpdateFirst({ where }: { readonly where: AccountsWhere }) {
  return <p className="m-0 py-1 text-meta text-muted">{`${placeName(where)} must be updated before this account can be signed in from here.`}</p>
}

function SignableAccount({ row, program, signs, underWay, spent, calls, act, reread }: { readonly row: Signable; readonly program: ProgramName; readonly signs: Signs; readonly underWay: SignInUnderWay | null; readonly spent: ReactNode; readonly calls: AccountCalls; readonly act: Act; readonly reread: () => Promise<void> }) {
  const account = signInAccountOf(row)
  const { signing, begin, finish, cancel } = useSignIn({ begin: () => calls.signIn(program, account), finish: calls.finishSignIn, status: calls.signInStatus, cancel: calls.cancelSignIn }, underWay, { kind: "own", signedIn: reread })
  const mayBeOut = offersSignIn(row)
  const resting = signing.kind === "idle" || signing.kind === "refused"
  const signIn = async (): Promise<void> => {
    if (await signs.asked(`Sign in to ${signs.shown} on ${placeIn(signs.where)}?`)) await begin()
  }
  const press = signs.signsIn === "here" && mayBeOut && resting ? <SignInPress onPress={() => void signIn()} /> : null
  const updateFirst = signs.signsIn === "afterUpdate" && mayBeOut ? <UpdateFirst where={signs.where} /> : null
  const panel = <SignInPanel shown={signs.shown} signing={signing} where={signs.where} onFinish={(started, code) => void finish(started, code)} onStartOver={() => void begin()} onCancel={() => void cancel()} />
  const under = spent === null && signing.kind === "idle" && updateFirst === null ? null : (
    <>
      {spent}
      {updateFirst}
      {panel}
    </>
  )
  if (row.kind === "own") return <RecordLine busy={false} marks={{ "data-account-row": `${program}/own` }} title={<Said words={OWN_SIGN_IN_WORDS} className="min-w-0" />} from={null} ends={press} under={under} />
  return (
    <RecordLine busy={false}
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={
        <>
          <Said words={row.name} className="font-mono" />
          <HomeFolder home={row.home} />
        </>
      }
      from={null}
      ends={
        <>
          {signedOutBy(row.spent) ? null : <Said words={STATE_WORDS[row.state]} className={cx(MARK, "min-w-0 [overflow-wrap:anywhere]")} />}
          {press}
          <RemovePress name={row.name} onRemove={() => void act(`Remove ${row.name} from ${signs.shown} on ${placeIn(signs.where)}?`, () => calls.remove(program, row.name))} />
        </>
      }
      under={under}
    />
  )
}

function TagAccount({ row, program, signs, spent, calls, act }: { readonly row: Extract<AccountRow, { readonly kind: "tag" }>; readonly program: ProgramName; readonly signs: Signs; readonly spent: ReactNode; readonly calls: AccountCalls; readonly act: Act }) {
  const [scheduling, setScheduling] = useState(false)
  const scheduled = async (reset: DailyReset | null): Promise<void> => {
    const named = `${row.name} of ${signs.shown} on ${placeIn(signs.where)}`
    const title = reset === null ? `Stop resetting ${named} daily?` : `Reset ${named} daily at ${reset.at} ${reset.zone}?`
    if ((await act(title, () => calls.schedule(program, row.name, reset))) === null) setScheduling(false)
  }
  return (
    <RecordLine busy={false}
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={<Said words={row.name} className="min-w-[80px] font-mono" />}
      from={null}
      ends={
        <>
          <Said words={CREDENTIAL_WORDS.tag} className={cx(MARK, "min-w-0 [overflow-wrap:anywhere]")} />
          <Press kind="ghost" icon="clock" onClick={() => setScheduling(!scheduling)}>
            <Said words={resetWords(row.reset)} className="" />
          </Press>
          <RemovePress name={row.name} onRemove={() => void act(`Remove ${row.name} from ${signs.shown} on ${placeIn(signs.where)}?`, () => calls.remove(program, row.name))} />
        </>
      }
      under={
        spent === null && !scheduling ? null : (
          <>
            {spent}
            {scheduling ? <Schedule name={row.name} reset={row.reset} onSave={(reset) => void scheduled(reset)} onCancel={() => setScheduling(false)} /> : null}
          </>
        )
      }
    />
  )
}

function Program({ accounts, where, clock, calls, reread, asks }: { readonly accounts: ProgramAccounts; readonly where: AccountsWhere; readonly clock: Clock; readonly calls: AccountCalls; readonly reread: () => Promise<void>; readonly asks: AsksFirst }) {
  const [why, setWhy] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const asked: Asked = (title) => asks(async () => ({ title, why: `every garden on ${placeIn(where)} may spend its accounts` }))
  const act = async (title: string, call: () => Promise<Answer | Refused | Waits>): Promise<string | null> => {
    if (!(await asked(title))) return null
    const refused = noticeOf(await call())
    setWhy(refused)
    await reread()
    return refused
  }
  const { program, shown, adapter, takes } = accounts
  return (
    <section aria-label={`${shown} accounts`} data-account-program={program}>
      <Records
        name={shown}
        mark={<ProgramMark kind={adapter} size={14} />}
        head={
          <>
            {takes === "none" || adding ? null : (
              <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
                {`Add ${CREDENTIAL_WORDS[takes]}`}
              </Press>
            )}
          </>
        }
        rows={accounts.accounts.map((row) => (
          <Account key={row.kind === "own" ? "own" : row.name} row={row} program={program} signs={{ shown, signsIn: accounts.signsIn, underWay: accounts.underWay, where, asked }} clock={clock} calls={calls} act={act} reread={reread} />
        ))}
        empty="No account is added yet."
      />
      {takes === "none" ? <p className="m-0 py-1 pl-3 text-meta text-muted">{`${shown} takes no accounts: it runs on the machine's own sign-in.`}</p> : null}
      {takes !== "none" && adding ? (
        <AddForm
          program={shown}
          kind={CREDENTIAL_WORDS[takes]}
          onAdd={async (name) => {
            if (!(await asked(`Add ${name} to ${shown} on ${placeIn(where)}?`))) return null
            const refused = noticeOf(await calls.add(program, name))
            if (refused === null) await reread()
            return refused
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
      <div className="pl-3">
        <Note notice={why === null ? null : { words: why, tone: "error" }} />
      </div>
    </section>
  )
}

export function AccountsSection({ calls, machine, where, now, viewer, asks }: { readonly calls: AccountCalls; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock; readonly asks: AsksFirst }) {
  const { listing, read } = useAccounts(calls)
  return (
    <section aria-label="Accounts" data-accounts={machine}>
      {listing.kind === "reading" ? <p className="m-0 py-1 text-meta text-muted">Reading the accounts.</p> : null}
      {listing.kind === "refused" ? (
        <p role="alert" className="m-0 py-1 text-meta text-red">
          {listing.why}
        </p>
      ) : null}
      {listing.kind === "read" && listing.programs.length === 0 ? <p className="m-0 py-3 text-meta text-muted">No program here takes an account yet. Add one that does, such as Claude Code, under Programs, and its accounts show here.</p> : null}
      {listing.kind === "read" ? listing.programs.map((accounts) => <Program key={accounts.program} accounts={accounts} where={where} clock={{ now, viewer }} calls={calls} reread={read} asks={asks} />) : null}
    </section>
  )
}
