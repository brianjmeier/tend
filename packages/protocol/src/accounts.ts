import { at, json, list, nullable, struct, text, union, words, type At, type Json } from "./decode"
import { ProgramName, SettingId } from "./ids"

export type HomeState = "signedIn" | "signedOut" | "unknown"

export type AccountSpent = { readonly window: string; readonly until: At | null; readonly reason: string | null }

export type DailyReset = { readonly at: string; readonly zone: string }

export type AccountRow =
  | { readonly kind: "own"; readonly spent: AccountSpent | null }
  | { readonly kind: "home"; readonly name: string; readonly home: string; readonly state: HomeState; readonly signIn: SignInSaid | null; readonly spent: AccountSpent | null }
  | { readonly kind: "tag"; readonly name: string; readonly reset: DailyReset | null; readonly spent: AccountSpent | null }

export type AccountsTaken = "home" | "tag" | "none"

export type ProgramAccounts = { readonly program: ProgramName; readonly shown: string; readonly adapter: string; readonly takes: AccountsTaken; readonly accounts: readonly AccountRow[] }

export type AccountsOn = { readonly machine: string }

export type AccountOn = { readonly machine: string; readonly program: ProgramName; readonly name: string }

export type AccountSchedule = { readonly machine: string; readonly program: ProgramName; readonly name: string; readonly reset: DailyReset | null }

export type SettingOn = { readonly machine: string; readonly id: SettingId; readonly path: readonly string[]; readonly value: Json }

const accountSpent = struct<AccountSpent>({ window: text, until: nullable(at), reason: nullable(text) })

export const dailyReset = struct<DailyReset>({ at: text, zone: text })

export type SignInSaid = { readonly command: string; readonly then: string }

export const accountRow = union<AccountRow>({
  own: { spent: nullable(accountSpent) },
  home: { name: text, home: text, state: words<HomeState>(["signedIn", "signedOut", "unknown"]), signIn: nullable(struct<SignInSaid>({ command: text, then: text })), spent: nullable(accountSpent) },
  tag: { name: text, reset: nullable(dailyReset), spent: nullable(accountSpent) },
})

export const programAccounts = struct<ProgramAccounts>({ program: ProgramName, shown: text, adapter: text, takes: words<AccountsTaken>(["home", "tag", "none"]), accounts: list(accountRow) })

export const accountsOn = struct<AccountsOn>({ machine: text })

export const accountOn = struct<AccountOn>({ machine: text, program: ProgramName, name: text })

export const accountSchedule = struct<AccountSchedule>({ machine: text, program: ProgramName, name: text, reset: nullable(dailyReset) })

export const settingOn = struct<SettingOn>({ machine: text, id: SettingId, path: list(text), value: json })

export const RESET_WINDOW = "budget"
