import { at, flag, json, list, nullable, struct, text, union, words, type At, type Json } from "./decode"
import { ProgramName, SettingId } from "./ids"

export type HomeState = "signedIn" | "signedOut" | "unknown"

export type AccountSpent = { readonly window: string; readonly until: At | null; readonly reason: string | null }

export type DailyReset = { readonly at: string; readonly zone: string }

export type AccountRow =
  | { readonly kind: "own"; readonly spent: AccountSpent | null }
  | { readonly kind: "home"; readonly name: string; readonly home: string; readonly state: HomeState; readonly signIn: SignInSaid | null; readonly spent: AccountSpent | null }
  | { readonly kind: "tag"; readonly name: string; readonly reset: DailyReset | null; readonly spent: AccountSpent | null }

export type AccountsTaken = "home" | "tag" | "none"

export type ProgramAccounts = { readonly program: ProgramName; readonly shown: string; readonly adapter: string; readonly takes: AccountsTaken; readonly signsIn: boolean; readonly accounts: readonly AccountRow[] }

export type AccountsOn = { readonly machine: string }

export type AccountOn = { readonly machine: string; readonly program: ProgramName; readonly name: string }

export type AccountSchedule = { readonly machine: string; readonly program: ProgramName; readonly name: string; readonly reset: DailyReset | null }

export type SignInAccount = { readonly kind: "own" } | { readonly kind: "home"; readonly name: string }

export type SignInOn = { readonly machine: string; readonly program: ProgramName; readonly account: SignInAccount }

export type SignInCode = { readonly kind: "shown"; readonly code: string } | { readonly kind: "asked" }

export type SignInStarted = { readonly key: string; readonly url: string; readonly code: SignInCode }

export type SignInKeyOn = { readonly machine: string; readonly key: string }

export type SignInCodeOn = { readonly machine: string; readonly key: string; readonly code: string }

export type SignInStatus =
  | { readonly kind: "waiting" }
  | { readonly kind: "checking"; readonly startOver: boolean }
  | { readonly kind: "signedIn" }
  | { readonly kind: "failed"; readonly why: string }

export type SettingOn = { readonly machine: string; readonly id: SettingId; readonly path: readonly string[]; readonly value: Json }

const accountSpent = struct<AccountSpent>({ window: text, until: nullable(at), reason: nullable(text) })

export const dailyReset = struct<DailyReset>({ at: text, zone: text })

export type SignInSaid = { readonly command: string; readonly then: string }

export const accountRow = union<AccountRow>({
  own: { spent: nullable(accountSpent) },
  home: { name: text, home: text, state: words<HomeState>(["signedIn", "signedOut", "unknown"]), signIn: nullable(struct<SignInSaid>({ command: text, then: text })), spent: nullable(accountSpent) },
  tag: { name: text, reset: nullable(dailyReset), spent: nullable(accountSpent) },
})

export const programAccounts = struct<ProgramAccounts>({ program: ProgramName, shown: text, adapter: text, takes: words<AccountsTaken>(["home", "tag", "none"]), signsIn: flag, accounts: list(accountRow) })

export const accountsOn = struct<AccountsOn>({ machine: text })

export const accountOn = struct<AccountOn>({ machine: text, program: ProgramName, name: text })

export const accountSchedule = struct<AccountSchedule>({ machine: text, program: ProgramName, name: text, reset: nullable(dailyReset) })

export const signInOn = struct<SignInOn>({ machine: text, program: ProgramName, account: union<SignInAccount>({ own: {}, home: { name: text } }) })

export const signInStarted = struct<SignInStarted>({ key: text, url: text, code: union<SignInCode>({ shown: { code: text }, asked: {} }) })

export const signInKeyOn = struct<SignInKeyOn>({ machine: text, key: text })

export const signInCodeOn = struct<SignInCodeOn>({ machine: text, key: text, code: text })

export const signInStatus = union<SignInStatus>({ waiting: {}, checking: { startOver: flag }, signedIn: {}, failed: { why: text } })

export const settingOn = struct<SettingOn>({ machine: text, id: SettingId, path: list(text), value: json })

export const RESET_WINDOW = "budget"
