import type { ChildProcess } from "./child"

import type { Dirent } from "node:fs"
import { cp, lstat, mkdir, readdir, readFile, readlink, rename, rm, symlink } from "node:fs/promises"
import { isAbsolute, join } from "node:path"

import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import { SIGNED_OUT_WINDOW } from "../../../../packages/tend/src/handle"
import { STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  ACCOUNT_PROGRAMS,
  accountKindOf,
  isHomeProgram,
  OWN_ACCOUNT,
  PROGRAM_ACCOUNTS,
  type AccountProgramId,
  type CredentialAvailability,
  type HomeAccounts,
  type MergedFromPrimary,
  type ProgramAccounts,
} from "../../../../packages/tend/src/program-accounts"
import type { DaemonScope, StopReason } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { stopByLadder } from "../runtime/disposable-subprocess"
import { admitOperation } from "../runtime/owned-operation"
import { reportFailure, reporterOf, type Report } from "../runtime/report"
import type { Clock, Timers } from "../runtime/timers"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import { SIGN_IN_CHECK_INTERVAL_MS, watchSignIn, type DirectoryWatch, type EntryFingerprint } from "../machines/sign-in-watch"
import { SCHEDULED_AT } from "./agent-availability"
import type { ProgramStatusRun } from "./program-availability"

export { OWN_ACCOUNT }
export class SignInStillChecking extends Error {
  constructor() { super("This sign-in is still checking its first code; press Start over for a new link.") }
}
export const SIGN_IN_DEADLINE_MS = 10 * 60 * 1000
export const CHECKING_START_OVER_MS = 20 * 1000

/** A spent window on a credential; a `model` keeps out only that model on it. */
export type Exhaustion = { readonly window: string; readonly until: string | null; readonly kind?: string; readonly reason?: string; readonly model?: string }

const limitWordsOf = (marked: Pick<Exhaustion, "kind" | "reason">): Pick<Exhaustion, "kind" | "reason"> => ({
  ...(marked.kind === undefined ? {} : { kind: marked.kind }),
  ...(marked.reason === undefined ? {} : { reason: marked.reason }),
})

const markWordsOf = (marked: Pick<Exhaustion, "kind" | "reason" | "model">): Pick<Exhaustion, "kind" | "reason" | "model"> => ({
  ...limitWordsOf(marked),
  ...(marked.model === undefined ? {} : { model: marked.model }),
})

const isModelMark = (entry: Pick<Exhaustion, "model">): boolean => entry.model !== undefined

export type AccountRecord = {
  readonly program: AccountProgramId
  readonly name: string
  readonly addedAt: string
  readonly availability: readonly CredentialAvailability[]
  readonly adopted: boolean
}

export type ExhaustionEntry = Exhaustion & { readonly program: string; readonly account: string }

export type AccountState = "own" | "tag" | "signed-in" | "signed-out" | "unknown"

export type AccountRow = {
  readonly program: AccountProgramId
  readonly name: string
  readonly state: AccountState
  readonly availability: readonly CredentialAvailability[]
  readonly exhausted?: Exhaustion
  readonly nextTry?: string
}

export type AccountOverlay = Readonly<Record<string, string>>

export type SignInStarted = { readonly key: string; readonly url: string; readonly userCode?: string }

export type SignInStatus =
  | { readonly state: "pending" }
  | { readonly state: "checking"; readonly startOver: boolean }
  | { readonly state: "signed-in" }
  | { readonly state: "failed"; readonly detail: string }

export type AgentAccounts = {
  list(): Promise<readonly AccountRow[]>
  add(program: string, name: string): Promise<AccountRow>
  remove(program: string, name: string): Promise<void>
  has(program: string, account: string | undefined): boolean
  revision(): number
  schedule(program: string, name: string, availability: readonly CredentialAvailability[]): Promise<AccountRow>
  availabilityOf(program: string, account: string | undefined): readonly CredentialAvailability[]
  overlayOf(program: string, account?: string): Promise<AccountOverlay>
  wornAccountOf(program: string, account: string | undefined): string | undefined
  sharesThreads(program: string): boolean
  markExhausted(program: string, account: string | undefined, exhaustion: Exhaustion): Promise<void>
  clearExhausted(program: string, account: string | undefined): Promise<void>
  isExhausted(program: string, account: string | undefined): boolean
  exhaustedAt(at: Date): readonly ExhaustionEntry[]
  beginSignIn(program: string, name: string): Promise<SignInStarted>
  pendingSignIn(program: string, name: string): Promise<SignInStarted | null>
  completeSignIn(key: string, code: string): Promise<SignInStatus>
  signInStatus(key: string): SignInStatus
  signInSettled(key: string): Promise<SignInStatus>
  onSignedIn(listener: (program: string, account: string) => void): () => void
  onSignedOut(listener: (program: string, account: string) => void): () => void
  onSignedOutCleared(listener: (program: string, account: string) => void): () => void
  onRemoved(listener: (program: string, account: string) => void): () => void
}

type RegistryFile = {
  readonly accounts: readonly AccountRecord[]
  readonly exhaustion: readonly ExhaustionEntry[]
}

const EMPTY_OVERLAY: AccountOverlay = Object.freeze({})
const EMPTY_REGISTRY: RegistryFile = { accounts: [], exhaustion: [] }
const OUTPUT_LIMIT = 64 * 1024
const CODE_AT_MOST = 4096
const ADDRESS = /https:\/\/[^\s"'<>]+/
const USER_CODE = /\b[A-Z0-9]{4,}-[A-Z0-9]{4,}\b/
const TERMINAL_CONTROL = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[A-Za-z]/g
const REJECTION = /\b(?:invalid|expired|error|failed|denied|rejected|not accepted|unauthori[sz]ed)\b/i
const CLOSED_MESSAGE = "The account registry is closed; no sign-in can start."

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT"

const ACCOUNT_PROGRAM_LABELS = [...new Set(PROGRAM_ACCOUNTS.map((each) => each.label))].join(", ")

const accountsOf = (program: string, name: string | undefined): ProgramAccounts =>
  accountKindOf(program, name) ??
  speakably(`${JSON.stringify(program)} has no accounts; only ${ACCOUNT_PROGRAM_LABELS} do.`)

const homeAccountsOf = (program: string, name: string): HomeAccounts => {
  const kind = accountsOf(program, name)
  return kind.kind === "home" ? kind : speakably(`A ${kind.label} key tag needs no sign-in: ${kind.label} reads the key it names when it starts.`)
}

const primaryHomeOf = (kind: HomeAccounts, environment: Readonly<Record<string, string | undefined>>): string => {
  const explicit = environment[kind.homeVariable]
  if (explicit !== undefined && isAbsolute(explicit)) return explicit
  const home = environment.HOME
  if (home !== undefined && isAbsolute(home)) return join(home, kind.primaryHomeUnder)
  return speakably(`${kind.label}'s primary home is not set: the environment carries neither an absolute ${kind.homeVariable} nor HOME.`)
}

const credentialWordsOf = (kind: ProgramAccounts): string => kind.kind === "tag" ? "key tag" : "account"

const isOwnChoice = (account: string | undefined): boolean => account === undefined || account === OWN_ACCOUNT

const noAccountWords = (kind: HomeAccounts): string =>
  `No ${kind.label} account is signed in on this machine, and Tend never runs ${kind.label} on the machine's own sign-in: add a ${kind.label} account in Settings › Accounts.`

type StatusAnswer = "signed-in" | "signed-out" | "unknown"

type StatusResult = { readonly exitCode: number; readonly stdout: string; readonly stderr: string }

const UNREAD_STATUS: StatusResult = { exitCode: -1, stdout: "", stderr: "" }

const statusAnswerOf = (kind: HomeAccounts, result: StatusResult): StatusAnswer => {
  if (kind.statusSignedOut.test(result.stdout) || kind.statusSignedOut.test(result.stderr)) return "signed-out"
  return result.exitCode === 0 ? "signed-in" : "unknown"
}

const expectNewName = (name: string): string => {
  if (name === OWN_ACCOUNT) speakably(`"${OWN_ACCOUNT}" is your own home; it is always there and cannot be added.`)
  return STATION_ID.test(name)
    ? name
    : speakably(`The account name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores.`)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isZone = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const availabilityRefusal = (value: unknown): string | undefined => {
  if (!isRecord(value) || value.kind !== "scheduled") return "A declared reset must be { kind: \"scheduled\", window, at, zone }."
  if (typeof value.window !== "string" || !STATION_ID.test(value.window)) return `The window ${JSON.stringify(value.window)} must be letters, digits, hyphens or underscores.`
  if (typeof value.at !== "string" || !SCHEDULED_AT.test(value.at)) return `The reset time ${JSON.stringify(value.at)} must be HH:MM, 00:00 to 23:59.`
  if (typeof value.zone !== "string" || !isZone(value.zone)) return `${JSON.stringify(value.zone)} is not a time zone.`
  return undefined
}

const ADOPTED_NAME = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/
const DEFAULT_HOME_NAME = "default"
const EMAIL_IN_STATUS = /"email"\s*:\s*"([^"]+)"/

const isAccountName = (name: unknown, adopted: unknown): boolean =>
  typeof name === "string" && (STATION_ID.test(name) || adopted === true && ADOPTED_NAME.test(name))

const adoptedNameOf = (stdout: string): string => {
  const email = EMAIL_IN_STATUS.exec(stdout)?.[1]
  return email !== undefined && ADOPTED_NAME.test(email) ? email : DEFAULT_HOME_NAME
}

const isAccountRecord = (value: unknown): value is AccountRecord =>
  isRecord(value) &&
  PROGRAM_ACCOUNTS.some((each) => each.program === value.program) &&
  isAccountName(value.name, value.adopted) &&
  (value.adopted === undefined || typeof value.adopted === "boolean") &&
  typeof value.addedAt === "string" &&
  (value.availability === undefined || Array.isArray(value.availability) && value.availability.every((rule) => availabilityRefusal(rule) === undefined))

const recordOf = (record: AccountRecord): AccountRecord => ({ ...record, availability: record.availability ?? [], adopted: record.adopted ?? false })

type WrittenMark = { readonly program: string; readonly credential: string; readonly window: string; readonly until: string | null; readonly kind?: string; readonly reason?: string; readonly model?: string }

const isWordOrAbsent = (value: unknown): boolean => value === undefined || typeof value === "string"

const isMarkBody = (value: Record<string, unknown>): boolean =>
  typeof value.program === "string" &&
  typeof value.window === "string" &&
  (value.until === null || typeof value.until === "string" && !Number.isNaN(Date.parse(value.until))) &&
  isWordOrAbsent(value.kind) && isWordOrAbsent(value.reason) && isWordOrAbsent(value.model)

const isWrittenMark = (value: unknown): value is WrittenMark =>
  isRecord(value) && isMarkBody(value) && typeof value.credential === "string"

const isOldMark = (value: unknown): value is ExhaustionEntry =>
  isRecord(value) && isMarkBody(value) && typeof value.account === "string"

const isProviderMark = (mark: ExhaustionEntry): boolean => mark.program === "pi" && mark.account !== OWN_ACCOUNT

const entryOf = (mark: WrittenMark | ExhaustionEntry): ExhaustionEntry =>
  "credential" in mark
    ? { program: mark.program, account: mark.credential, window: mark.window, until: mark.until, ...markWordsOf(mark) }
    : mark

const writtenOf = (entry: ExhaustionEntry): WrittenMark =>
  ({ program: entry.program, credential: entry.account, window: entry.window, until: entry.until, ...markWordsOf(entry) })

const decodeRegistry = (text: string, path: string): RegistryFile => {
  const parsed: unknown = JSON.parse(text)
  const isRegistry = isRecord(parsed) &&
    Array.isArray(parsed.accounts) && parsed.accounts.every(isAccountRecord) &&
    Array.isArray(parsed.exhaustion) && parsed.exhaustion.every((mark) => isWrittenMark(mark) || isOldMark(mark))
  if (!isRegistry) return speakably(`The account registry at ${path} is not in the expected shape.`)
  const marks = (parsed.exhaustion as (WrittenMark | ExhaustionEntry)[])
    .filter((mark) => "credential" in mark || !isProviderMark(mark))
    .map(entryOf)
  return { accounts: (parsed.accounts as AccountRecord[]).map(recordOf), exhaustion: marks }
}

const readRegistry = async (path: string): Promise<RegistryFile> => {
  try {
    return decodeRegistry(await readFile(path, "utf8"), path)
  } catch (error) {
    if (isMissing(error)) return EMPTY_REGISTRY
    throw error
  }
}

/** The account each home program wears on this machine when a choice names
 *  none, read from the registry before the account registry opens. */
export const homeAccountsIn = async (stateDirectory: string, at: Date): Promise<Readonly<Partial<Record<string, readonly string[]>>>> => {
  const registry = await readRegistry(join(stateDirectory, "accounts-v1.json"))
  const isSignedOut = (record: AccountRecord): boolean => registry.exhaustion.some((entry) =>
    entry.program === record.program && entry.account === record.name && entry.window === SIGNED_OUT_WINDOW &&
    (entry.until === null || Date.parse(entry.until) > at.getTime()))
  const signedIn: Record<string, readonly string[]> = {}
  for (const program of ACCOUNT_PROGRAMS) {
    const names = isHomeProgram(program) ? registry.accounts.filter((record) => record.program === program && !isSignedOut(record)).map((record) => record.name) : []
    if (names.length > 0) signedIn[program] = names
  }
  return signedIn
}

const entriesIn = async (path: string, isWanted: (entry: Dirent) => boolean): Promise<readonly string[]> => {
  try {
    return (await readdir(path, { withFileTypes: true })).filter(isWanted).map((entry) => entry.name)
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

const namesIn = (path: string): Promise<readonly string[]> => entriesIn(path, (entry) => entry.isDirectory())

const isNamedBy = (entry: string, names: readonly string[]): boolean =>
  names.some((name) => name.endsWith("*") ? entry.startsWith(name.slice(0, -1)) : entry === name)

const sharedEntriesOf = async (kind: HomeAccounts, primary: string): Promise<readonly string[]> => {
  const shared = kind.sharedWithPrimary
  if ("entries" in shared) return shared.entries
  return (await entriesIn(primary, () => true)).filter((entry) => !isNamedBy(entry, [...shared.allExcept, ...kind.threads]))
}

const primaryStateFileOf = (kind: HomeAccounts, file: string, environment: Readonly<Record<string, string | undefined>>): string => {
  const explicit = environment[kind.homeVariable]
  if (explicit !== undefined && isAbsolute(explicit)) return join(explicit, file)
  const home = environment.HOME
  if (home !== undefined && isAbsolute(home)) return join(home, file)
  return speakably(`${kind.label}'s primary ${file} is not set: the environment carries neither an absolute ${kind.homeVariable} nor HOME.`)
}

const readJsonObject = async (path: string): Promise<Record<string, unknown> | undefined> => {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"))
    return isRecord(parsed) ? parsed : speakably(`${path} does not hold a JSON object.`)
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

const linkTargetOf = async (path: string): Promise<string | undefined> => {
  try {
    return await readlink(path)
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === "EINVAL") return undefined
    throw error
  }
}

const exists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}

const isHeldElsewhere = async (home: string, program: HomeAccounts): Promise<boolean> => {
  if (program.heldElsewhere === undefined) return false
  try {
    const parsed: unknown = JSON.parse(await readFile(join(home, program.heldElsewhere.file), "utf8"))
    return isRecord(parsed) && isRecord(parsed[program.heldElsewhere.key])
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}

const signInStateOf = async (home: string, program: HomeAccounts): Promise<AccountState> => {
  if (await exists(join(home, program.credentialFile))) return "signed-in"
  if (await isHeldElsewhere(home, program)) return "unknown"
  return "signed-out"
}

const linesOf = (output: string): readonly string[] =>
  output.replace(TERMINAL_CONTROL, "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "")

const lastLineOf = (output: string): string => linesOf(output).at(-1) ?? "no output"

const rejectionIn = (output: string): string | undefined =>
  output.endsWith("\n") ? linesOf(output).find((line) => REJECTION.test(line)) : undefined

const REDACTION = "•••"
const ANY_ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s)\]'"<>]+/gi
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g

export const redactedSignInOutput = (text: string, code: string): string => {
  const withoutCode = code === "" ? text : text.split(code).join(REDACTION)
  return withoutCode.replace(ANY_ADDRESS, REDACTION).replace(JWT, REDACTION)
}

type SignInRun = {
  readonly key: string
  readonly kind: HomeAccounts
  readonly name: string
  status: SignInStatus
  readonly settled: Promise<SignInStatus>
  answer(code: string): Promise<SignInStatus>
  stop(detail: string): Promise<SignInStatus>
}

type Offer = { readonly url: string; readonly userCode?: string }

const offerIn = (output: string, kind: HomeAccounts): Offer | undefined => {
  const plain = output.replace(TERMINAL_CONTROL, "")
  const address = ADDRESS.exec(plain)
  if (address === null) return undefined
  if (!kind.isDeviceFlow) return { url: address[0] }
  const userCode = USER_CODE.exec(plain.replace(ADDRESS, ""))
  return userCode === null ? undefined : { url: address[0], userCode: userCode[0] }
}

export type SignInSpawn = (
  argv: string[],
  options: { env: Record<string, string | undefined>; stdin: "pipe"; stdout: "pipe"; stderr: "pipe" },
) => ChildProcess

export const openAgentAccounts = async (options: {
  readonly spawn: SignInSpawn
  readonly signInPrograms: Readonly<Record<string, string>>
  readonly statusRun: ProgramStatusRun
  readonly watch: DirectoryWatch
  readonly fingerprint: EntryFingerprint
  readonly writeRegistry: (path: string, contents: string) => Promise<void>
  readonly stateDirectory: string
  readonly scope: DaemonScope
  readonly launchEnvironment: LaunchEnvironment
  readonly randomId: () => string
  readonly timers: Timers
  readonly clock: Pick<Clock, "now">
  readonly report?: Report
}): Promise<AgentAccounts> => {
  const registryPath = join(options.stateDirectory, "accounts-v1.json")
  const accountsDirectory = join(options.stateDirectory, "accounts")
  const environment = options.launchEnvironment.variables
  const timers = options.timers
  const now = (): Date => new Date(options.clock.now())
  const report = reporterOf(options.report)
  const loaded = await readRegistry(registryPath)
  let accounts: readonly AccountRecord[] = loaded.accounts
  let exhaustion: readonly ExhaustionEntry[] = loaded.exhaustion
  let revision = 0
  let queue: Promise<void> = Promise.resolve()
  const signedInListeners: ((program: string, account: string) => void)[] = []
  const clearedListeners: ((program: string, account: string) => void)[] = []
  const removedListeners: ((program: string, account: string) => void)[] = []
  const signedOutListeners: ((program: string, account: string) => void)[] = []
  const checks = new Map<string, (reason: StopReason) => void>()
  const runs = new Map<string, SignInRun>()
  const pendingKeys = new Map<string, string>()
  const offers = new Map<string, Promise<SignInStarted>>()

  const isAdopted = (kind: ProgramAccounts, name: string): boolean =>
    accounts.some((record) => record.program === kind.program && record.name === name && record.adopted)
  const homeOf = (kind: HomeAccounts, name: string): string =>
    isAdopted(kind, name) ? primaryHomeOf(kind, environment()) : join(accountsDirectory, kind.program, name)
  const homeEnvOf = (kind: HomeAccounts, name: string): AccountOverlay =>
    isAdopted(kind, name) ? EMPTY_OVERLAY : { [kind.homeVariable]: homeOf(kind, name) }
  const accountKeyOf = (kind: ProgramAccounts, name: string): string => `${kind.program}/${name}`

  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work, work)
    queue = result.then(() => undefined, () => undefined)
    return result
  }

  const isActive = (entry: ExhaustionEntry, at: Date): boolean => entry.until === null || Date.parse(entry.until) > at.getTime()

  const commit = async (next: { readonly accounts?: readonly AccountRecord[]; readonly exhaustion?: readonly ExhaustionEntry[] }): Promise<void> => {
    const at = now()
    const nextAccounts = next.accounts ?? accounts
    const nextExhaustion = (next.exhaustion ?? exhaustion).filter((entry) => isActive(entry, at))
    await options.writeRegistry(registryPath, JSON.stringify({ accounts: nextAccounts, exhaustion: nextExhaustion.map(writtenOf) }, null, 2))
    accounts = nextAccounts
    exhaustion = nextExhaustion
  }

  const isAccount = (record: AccountRecord, kind: ProgramAccounts, name: string): boolean =>
    record.program === kind.program && record.name === name

  const expectRecord = (kind: ProgramAccounts, name: string): AccountRecord =>
    accounts.find((record) => isAccount(record, kind, name)) ??
    speakably(`No ${kind.label} ${credentialWordsOf(kind)} is named ${JSON.stringify(name)} on this machine.`)

  const freedAt = (entry: ExhaustionEntry): number => entry.until === null ? Number.POSITIVE_INFINITY : Date.parse(entry.until)

  const exhaustedEntry = (program: string, account: string | undefined, at: Date): ExhaustionEntry | undefined => {
    const name = account ?? OWN_ACCOUNT
    return exhaustion
      .filter((entry) => entry.program === program && entry.account === name && !isModelMark(entry) && isActive(entry, at))
      .reduce<ExhaustionEntry | undefined>((latest, entry) => latest === undefined || freedAt(entry) > freedAt(latest) ? entry : latest, undefined)
  }

  const stateOf = async (kind: ProgramAccounts, name: string): Promise<AccountState> => {
    if (name === OWN_ACCOUNT) return "own"
    if (kind.kind === "tag") return "tag"
    try {
      return await signInStateOf(homeOf(kind, name), kind)
    } catch {
      return "unknown"
    }
  }

  const availabilityOf = (program: string, account: string | undefined): readonly CredentialAvailability[] =>
    accounts.find((record) => record.program === program && record.name === account)?.availability ?? []

  const rowOf = async (kind: ProgramAccounts, name: string, at: Date): Promise<AccountRow> => {
    const row = { program: kind.program, name, state: await stateOf(kind, name), availability: availabilityOf(kind.program, name) }
    const entry = exhaustedEntry(kind.program, name, at)
    return entry === undefined ? row : { ...row, exhausted: { window: entry.window, until: entry.until, ...limitWordsOf(entry) } }
  }

  const linkShared = async (home: string, target: string, entry: string): Promise<void> => {
    const path = join(home, entry)
    const linked = await linkTargetOf(path)
    if (linked === target) return
    if (linked !== undefined) await rm(path)
    else if (await exists(path)) await rename(path, join(home, `${entry}.set-aside-${options.clock.now()}`))
    await symlink(target, path)
  }

  const linkThreads = async (home: string, target: string, entry: string): Promise<void> => {
    const path = join(home, entry)
    await mkdir(target, { recursive: true, mode: 0o700 })
    if (await linkTargetOf(path) === undefined && await exists(path)) await cp(path, target, { recursive: true, force: false, errorOnExist: false })
    await linkShared(home, target, entry)
  }

  const mergeFromPrimary = async (kind: HomeAccounts, home: string, merged: MergedFromPrimary): Promise<void> => {
    const primary = await readJsonObject(primaryStateFileOf(kind, merged.file, environment()))
    const values = primary?.[merged.key]
    if (!isRecord(values)) return
    const path = join(home, merged.file)
    const own = await readJsonObject(path) ?? {}
    const ownValues = isRecord(own[merged.key]) ? own[merged.key] as Record<string, unknown> : {}
    await options.writeRegistry(path, JSON.stringify({ ...own, [merged.key]: { ...ownValues, ...values } }, null, 2))
  }

  const homeQueues = new Map<string, Promise<void>>()
  const reconcileHome = (kind: HomeAccounts, home: string): Promise<void> => {
    const work = async (): Promise<void> => {
      const primary = primaryHomeOf(kind, environment())
      for (const entry of kind.threads) await linkThreads(home, join(primary, entry), entry)
      for (const entry of await sharedEntriesOf(kind, primary)) await linkShared(home, join(primary, entry), entry)
      if (kind.mergedFromPrimary !== null) await mergeFromPrimary(kind, home, kind.mergedFromPrimary)
    }
    const result = (homeQueues.get(home) ?? Promise.resolve()).then(work, work)
    homeQueues.set(home, result.then(() => undefined, () => undefined))
    return result
  }

  const list = async (): Promise<readonly AccountRow[]> => {
    await adoptDefaultHomes()
    const at = now()
    const rows: AccountRow[] = []
    for (const program of ACCOUNT_PROGRAMS) {
      const general = accountsOf(program, undefined)
      if (general.kind === "tag") rows.push(await rowOf(general, OWN_ACCOUNT, at))
      for (const record of accounts.filter((candidate) => candidate.program === program)) {
        rows.push(await rowOf(accountsOf(program, record.name), record.name, at))
      }
    }
    return rows
  }

  const add = (program: string, requested: string): Promise<AccountRow> => serially(async () => {
    const name = expectNewName(requested)
    const kind = accountsOf(program, name)
    if (accounts.some((record) => isAccount(record, kind, name))) speakably(`A ${kind.label} ${credentialWordsOf(kind)} named ${JSON.stringify(name)} already exists.`)
    let home: string | undefined
    if (kind.kind === "home") {
      home = homeOf(kind, name)
      await rm(home, { recursive: true, force: true })
      await mkdir(home, { recursive: true, mode: 0o700 })
      await reconcileHome(kind, home)
    }
    try {
      await commit({ accounts: [...accounts, { program: kind.program, name, addedAt: now().toISOString(), availability: [], adopted: false }] })
    } catch (error) {
      if (home !== undefined) await rm(home, { recursive: true, force: true }).catch(reportFailure(`[tend] the folder of the unsaved account ${kind.program}/${name} could not be removed:`, report))
      throw error
    }
    revision += 1
    if (kind.kind === "home") startChecking(kind, name)
    return rowOf(kind, name, now())
  })

  const remove = async (program: string, name: string): Promise<void> => {
    const kind = accountsOf(program, name)
    if (name === OWN_ACCOUNT) speakably(`"${OWN_ACCOUNT}" is your own home; it cannot be removed.`)
    expectRecord(kind, name)
    await stopPending(kind, name, "The account was removed.")
    await serially(async () => {
      expectRecord(kind, name)
      const keepsHome = kind.kind === "tag" || isAdopted(kind, name)
      await commit({
        accounts: accounts.filter((record) => !isAccount(record, kind, name)),
        exhaustion: exhaustion.filter((entry) => !(entry.program === kind.program && entry.account === name)),
      })
      revision += 1
      stopChecking(kind, name)
      if (!keepsHome) await rm(join(accountsDirectory, kind.program, name), { recursive: true, force: true })
      for (const listener of removedListeners) listener(kind.program, name)
    })
  }

  const schedule = (program: string, name: string, availability: readonly CredentialAvailability[]): Promise<AccountRow> => serially(async () => {
    const kind = accountsOf(program, name)
    if (name === OWN_ACCOUNT) speakably(`"${OWN_ACCOUNT}" is the program's own sign-in; only a ${credentialWordsOf(kind)} Tend added declares when it resets.`)
    expectRecord(kind, name)
    if (!Array.isArray(availability)) speakably("A credential's declared resets must be a list.")
    for (const rule of availability) {
      const refusal = availabilityRefusal(rule)
      if (refusal !== undefined) speakably(refusal)
    }
    const rules = availability.map(({ kind: ruleKind, window, at, zone }) => ({ kind: ruleKind, window, at, zone }))
    await commit({ accounts: accounts.map((record) => isAccount(record, kind, name) ? { ...record, availability: rules } : record) })
    return rowOf(kind, name, now())
  })

  const isSignedOut = (program: string, name: string, at: Date): boolean =>
    exhaustion.some((entry) => entry.program === program && entry.account === name && entry.window === SIGNED_OUT_WINDOW && isActive(entry, at))

  const wornAccountOf = (program: string, account: string | undefined): string | undefined => {
    const kind = accountsOf(program, account)
    if (kind.kind === "tag" || !isOwnChoice(account)) return account
    const at = now()
    return accounts.find((record) => record.program === kind.program && !isSignedOut(kind.program, record.name, at))?.name
  }

  const overlayOf = async (program: string, account?: string): Promise<AccountOverlay> => {
    const kind = accountsOf(program, account)
    if (kind.kind === "tag") {
      if (isOwnChoice(account)) return EMPTY_OVERLAY
      expectRecord(kind, account!)
      return { [kind.tagVariable]: account! }
    }
    const worn = wornAccountOf(program, account) ?? speakably(noAccountWords(kind))
    expectRecord(kind, worn)
    if (!isAdopted(kind, worn)) await reconcileHome(kind, homeOf(kind, worn))
    return homeEnvOf(kind, worn)
  }

  const sharesThreads = (program: string): boolean =>
    PROGRAM_ACCOUNTS.some((kind) => kind.program === program && kind.kind === "home" && kind.threads.length > 0)

  const markExhausted = (program: string, account: string | undefined, marked: Exhaustion): Promise<void> =>
    serially(async () => {
      if (marked.until !== null && Number.isNaN(Date.parse(marked.until))) speakably(`${JSON.stringify(marked.until)} is not a time.`)
      const name = account ?? OWN_ACCOUNT
      const others = exhaustion.filter((entry) => !(entry.program === program && entry.account === name && entry.window === marked.window && entry.model === marked.model))
      exhaustion = [...others, { program, account: name, window: marked.window, until: marked.until, ...markWordsOf(marked) }]
      await commit({})
    })

  const clearExhausted = (program: string, account: string | undefined): Promise<void> =>
    serially(async () => {
      const name = account ?? OWN_ACCOUNT
      const wasSignedOut = exhaustion.some((entry) => entry.program === program && entry.account === name && entry.window === SIGNED_OUT_WINDOW)
      exhaustion = exhaustion.filter((entry) => !(entry.program === program && entry.account === name && !isModelMark(entry)))
      await commit({})
      if (wasSignedOut) for (const listener of clearedListeners) listener(program, name)
    })

  const has = (program: string, account: string | undefined): boolean => {
    if (isHomeProgram(program) && isOwnChoice(account)) return wornAccountOf(program, account) !== undefined
    return isOwnChoice(account) || accounts.some((record) => record.program === program && record.name === account)
  }

  const isExhausted = (program: string, account: string | undefined): boolean =>
    exhaustedEntry(program, account, now()) !== undefined

  const exhaustedAt = (at: Date): readonly ExhaustionEntry[] =>
    exhaustion.filter((entry) => isActive(entry, at))

  const stopPending = async (kind: ProgramAccounts, name: string, detail: string): Promise<void> => {
    const run = runs.get(pendingKeys.get(accountKeyOf(kind, name)) ?? "")
    if (run === undefined) return
    await run.stop(detail)
  }

  const startSignIn = (kind: HomeAccounts, name: string, executable: string): { run: SignInRun; offered: Promise<Offer> } => {
    const work = options.scope.child()
    const child = options.spawn([executable, ...kind.signIn.slice(1)], {
      env: { ...environment(), ...homeEnvOf(kind, name) },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    })
    const sleep = (milliseconds: number): Promise<void> =>
      new Promise((resolve) => { timers.setTimeout(resolve, milliseconds) })
    const kill = async (): Promise<void> => {
      const didExit = await stopByLadder((signal) => child.kill(signal), child.exited, { sleep })
      if (!didExit) throw new Error(`The ${kind.label} sign-in could not be stopped.`)
    }
    let stoppedDetail: string | undefined
    work.own(() => {
      stoppedDetail ??= "The daemon stopped before the sign-in finished."
      return kill()
    })
    let output = ""
    let answered = ""
    let afterCode: number | undefined
    let rejected: string | undefined
    const offer = Promise.withResolvers<Offer>()
    const startOver = Promise.withResolvers<SignInStatus>()
    const heardAfterCode = (): void => {
      if (afterCode === undefined || rejected !== undefined) return
      rejected = rejectionIn(output.slice(afterCode))
      if (rejected !== undefined) void kill().catch(reportFailure(`[tend] the ${kind.label} sign-in for "${name}" could not be stopped after its code was refused:`, report))
    }
    const read = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
      const decoder = new TextDecoder()
      const reader = stream.getReader()
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        if (output.length < OUTPUT_LIMIT) output += decoder.decode(read.value, { stream: true })
        const offered = offerIn(output, kind)
        if (offered !== undefined) offer.resolve(offered)
        heardAfterCode()
      }
    }
    const drained = Promise.all([read(child.stdout), read(child.stderr)])
    const exited = child.exited.then(async (code) => { await drained; return code })
    const expire = async (): Promise<number> => {
      stoppedDetail = `The ${kind.label} sign-in was not finished within ${SIGN_IN_DEADLINE_MS / 60_000} minutes.`
      await kill()
      return exited
    }
    const verdictOf = (code: number): SignInStatus => {
      if (code === 0) return { state: "signed-in" }
      if (rejected !== undefined) return { state: "failed", detail: redactedSignInOutput(rejected, answered) }
      if (stoppedDetail !== undefined) return { state: "failed", detail: stoppedDetail }
      return { state: "failed", detail: redactedSignInOutput(lastLineOf(output), answered) }
    }
    const lifetime = admitOperation(
      work,
      () => withDeadline(exited, { ms: SIGN_IN_DEADLINE_MS, timers, expired: expire }),
      CLOSED_MESSAGE,
    )
    const ended = lifetime.then(
      verdictOf,
      (error: unknown): SignInStatus => ({ state: "failed", detail: redactedSignInOutput(messageOf(error), answered) }),
    )
    const settled = ended.then(async (status) => {
      if (status.state === "signed-in") await heardSignedIn(kind, name)
      return status
    })
    const run: SignInRun = {
      key: options.randomId(),
      kind,
      name,
      status: { state: "pending" },
      settled,
      answer: async (code) => {
        if (answered !== "") throw new SignInStillChecking()
        answered = code
        afterCode = output.length
        run.status = { state: "checking", startOver: false }
        timers.setTimeout(() => {
          if (run.status.state !== "checking") return
          run.status = { state: "checking", startOver: true }
          startOver.resolve(run.status)
        }, CHECKING_START_OVER_MS)
        child.stdin.write(`${code}\n`)
        await child.stdin.end()
        return Promise.race([settled, startOver.promise])
      },
      stop: async (detail) => {
        stoppedDetail = detail
        await kill()
        return settled
      },
    }
    void settled.then((status) => {
      run.status = status
      if (pendingKeys.get(accountKeyOf(kind, name)) === run.key) pendingKeys.delete(accountKeyOf(kind, name))
      offers.delete(run.key)
      return work.close()
    }).catch(reportFailure(`[tend] the ${kind.label} sign-in for "${name}" did not close cleanly:`, report))
    return { run, offered: offer.promise }
  }

  const beginSignIn = async (program: string, name: string): Promise<SignInStarted> => {
    const kind = homeAccountsOf(program, name)
    const [command] = kind.signIn
    if (name === OWN_ACCOUNT) speakably(`Tend signs in only the accounts it added, never your own home: add a ${kind.label} account in Settings › Accounts.`)
    expectRecord(kind, name)
    if (!options.scope.accepting) speakably(CLOSED_MESSAGE)
    const executable = options.signInPrograms[command] ?? Bun.which(command, { PATH: environment().PATH ?? "" }) ??
      speakably(`${kind.label} is not installed on this machine.`)
    await stopPending(kind, name, "A newer sign-in replaced this one.")
    const { run, offered } = startSignIn(kind, name, executable)
    runs.set(run.key, run)
    pendingKeys.set(accountKeyOf(kind, name), run.key)
    const offer = Promise.race([offered, run.settled]).then((started): SignInStarted => {
      if ("url" in started) return { key: run.key, ...started }
      runs.delete(run.key)
      offers.delete(run.key)
      const detail = "detail" in started ? started.detail : "it ended before offering one"
      return speakably(`${kind.label} did not offer a sign-in address: ${detail}`)
    })
    offers.set(run.key, offer)
    return offer
  }

  const pendingSignIn = async (program: string, name: string): Promise<SignInStarted | null> => {
    const kind = accountsOf(program, name)
    const key = pendingKeys.get(accountKeyOf(kind, name))
    const offer = key === undefined ? undefined : offers.get(key)
    if (offer === undefined) return null
    return offer.then((started) => (runs.get(started.key)?.status.state === "pending" ? started : null), () => null)
  }

  const runOf = (key: string): SignInRun =>
    runs.get(key) ?? speakably("No sign-in is known under that key.")

  const completeSignIn = async (key: string, code: string): Promise<SignInStatus> => {
    const run = runOf(key)
    if (run.kind.isDeviceFlow) speakably(`${run.kind.label} completes its device sign-in on its own; ask for its status.`)
    if (run.status.state === "signed-in" || run.status.state === "failed") speakably("That sign-in has already ended.")
    const trimmed = typeof code === "string" ? code.trim() : ""
    if (trimmed === "" || trimmed.length > CODE_AT_MOST) speakably(`A sign-in code must be a non-empty string of at most ${CODE_AT_MOST} characters.`)
    return run.answer(trimmed)
  }

  const signInStatus = (key: string): SignInStatus => runOf(key).status

  const signInSettled = (key: string): Promise<SignInStatus> => runOf(key).settled

  const heardSignedIn = async (kind: HomeAccounts, name: string): Promise<void> => {
    try {
      await clearExhausted(kind.program, name)
      for (const listener of signedInListeners) listener(kind.program, name)
    } catch (error) {
      report(`[tend] the ${kind.label} sign-in for "${name}" could not release its held conversations:`, messageOf(error))
    }
  }

  const heardSignedOut = async (kind: HomeAccounts, name: string): Promise<void> => {
    if (isSignedOut(kind.program, name, now())) return
    await markExhausted(kind.program, name, { window: SIGNED_OUT_WINDOW, until: null })
    for (const listener of signedOutListeners) listener(kind.program, name)
  }

  const statusOf = async (kind: HomeAccounts, name: string): Promise<StatusAnswer> => {
    const [command, ...args] = kind.status
    const executable = Bun.which(command, { PATH: environment().PATH ?? "" })
    if (executable === null) return "unknown"
    return statusAnswerOf(kind, await statusRunIn(kind, executable, args, homeEnvOf(kind, name)))
  }

  const statusRunIn = async (kind: HomeAccounts, executable: string, args: readonly string[], home: AccountOverlay): Promise<StatusResult> => {
    const env = Object.fromEntries(Object.entries({ ...environment(), ...home }).filter((entry): entry is [string, string] => entry[1] !== undefined))
    return options.statusRun([executable, ...args], { env, cwd: options.stateDirectory }).catch(() => UNREAD_STATUS)
  }

  const adoptionTried = new Map<string, number>()

  const adoptDefaultHome = async (kind: HomeAccounts): Promise<void> => {
    if (accounts.some((record) => record.program === kind.program)) return
    const tried = adoptionTried.get(kind.program)
    if (tried !== undefined && now().getTime() - tried < SIGN_IN_CHECK_INTERVAL_MS) return
    adoptionTried.set(kind.program, now().getTime())
    const [command, ...args] = kind.status
    const executable = Bun.which(command, { PATH: environment().PATH ?? "" })
    if (executable === null) return
    const result = await statusRunIn(kind, executable, args, EMPTY_OVERLAY)
    if (statusAnswerOf(kind, result) !== "signed-in") return
    const name = adoptedNameOf(result.stdout)
    await serially(async () => {
      if (accounts.some((record) => record.program === kind.program)) return
      const moved = exhaustion.map((entry) => entry.program === kind.program && entry.account === OWN_ACCOUNT ? { ...entry, account: name } : entry)
      await commit({ accounts: [...accounts, { program: kind.program, name, addedAt: now().toISOString(), availability: [], adopted: true }], exhaustion: moved })
      revision += 1
      startChecking(kind, name)
    })
  }

  const adoptDefaultHomes = async (): Promise<void> => {
    for (const kind of PROGRAM_ACCOUNTS) if (kind.kind === "home" && kind.subscription === null) await adoptDefaultHome(kind)
  }

  const checkSignIn = async (kind: HomeAccounts, name: string): Promise<void> => {
    if (!accounts.some((record) => isAccount(record, kind, name)) || pendingKeys.has(accountKeyOf(kind, name))) return
    const answer = await statusOf(kind, name)
    if (!checks.has(accountKeyOf(kind, name))) return
    if (answer === "signed-out") await heardSignedOut(kind, name)
    if (answer === "signed-in" && isSignedOut(kind.program, name, now())) await heardSignedIn(kind, name)
  }

  const startChecking = (kind: HomeAccounts, name: string): void => {
    const key = accountKeyOf(kind, name)
    if (checks.has(key)) return
    const failed = reportFailure(`[tend] the ${kind.label} sign-in of "${name}" could not be checked:`, report)
    const check = (): void => { void checkSignIn(kind, name).catch(failed) }
    let next: unknown = null
    const tick = (): void => {
      check()
      next = timers.setTimeout(tick, SIGN_IN_CHECK_INTERVAL_MS)
    }
    const stopWatch = watchSignIn({
      directory: homeOf(kind, name),
      entries: new Set([kind.credentialFile]),
      watch: options.watch,
      timers,
      fingerprint: options.fingerprint,
      onSignIn: check,
      report,
    })
    checks.set(key, (reason) => {
      timers.clearTimeout(next)
      stopWatch(reason)
    })
    tick()
  }

  const stopChecking = (kind: ProgramAccounts, name: string): void => {
    const key = accountKeyOf(kind, name)
    checks.get(key)?.("ordinary")
    checks.delete(key)
  }

  for (const program of ACCOUNT_PROGRAMS) {
    for (const name of await namesIn(join(accountsDirectory, program))) {
      if (!accounts.some((record) => record.program === program && record.name === name)) report(`[tend] account folder without a record: ${program}/${name}; re-add it`)
    }
    for (const record of accounts.filter((candidate) => candidate.program === program)) {
      const kind = accountsOf(program, record.name)
      if (kind.kind === "home") startChecking(kind, record.name)
    }
  }
  await adoptDefaultHomes()
  options.scope.own((reason) => {
    for (const stop of checks.values()) stop(reason)
    checks.clear()
  })

  return {
    list,
    add,
    remove,
    has,
    revision: () => revision,
    schedule,
    availabilityOf,
    overlayOf,
    wornAccountOf,
    sharesThreads,
    markExhausted,
    clearExhausted,
    isExhausted,
    exhaustedAt,
    beginSignIn,
    pendingSignIn,
    completeSignIn,
    signInStatus,
    signInSettled,
    onRemoved: (listener) => {
      removedListeners.push(listener)
      return () => { removedListeners.splice(removedListeners.indexOf(listener), 1) }
    },
    onSignedOutCleared: (listener) => {
      clearedListeners.push(listener)
      return () => { clearedListeners.splice(clearedListeners.indexOf(listener), 1) }
    },
    onSignedOut: (listener) => {
      signedOutListeners.push(listener)
      return () => { signedOutListeners.splice(signedOutListeners.indexOf(listener), 1) }
    },
    onSignedIn: (listener) => {
      signedInListeners.push(listener)
      return () => { signedInListeners.splice(signedInListeners.indexOf(listener), 1) }
    },
  }
}
