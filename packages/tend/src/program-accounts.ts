/**
 * What an account is to each program that has them, in the program's own
 * words, so the daemon's account registry speaks none of them: the variable
 * that names the account's home, the sign-in command, the file that proves a
 * sign-in, and what a shadow home shares with the primary one.
 */

import { isAbsolute, join } from "node:path"

export type AccountProgramId = "claude-code" | "codex"

/** The program's own sign-in, in the home it would use without Tend: the
 *  account a choice names by naming none. */
export const OWN_ACCOUNT = "own"

export type HeldElsewhereMarker = { readonly file: string; readonly key: string }

export type ProgramAccounts = {
  readonly program: AccountProgramId
  readonly label: string
  readonly homeVariable: string
  readonly signIn: readonly [string, ...string[]]
  readonly isDeviceFlow: boolean
  readonly credentialFile: string
  readonly heldElsewhere?: HeldElsewhereMarker
  readonly sharedWithPrimary: readonly string[]
  readonly sharesThreads: boolean
  primaryHome(environment: Readonly<Record<string, string | undefined>>): string
}

const refuse = (message: string): never => {
  throw new Error(message)
}

const homeUnder = (
  environment: Readonly<Record<string, string | undefined>>,
  variable: string,
  fallback: string,
  label: string,
): string => {
  const explicit = environment[variable]
  if (explicit !== undefined && isAbsolute(explicit)) return explicit
  const home = environment.HOME
  if (home !== undefined && isAbsolute(home)) return join(home, fallback)
  return refuse(`${label}'s primary home is not set: the environment carries neither an absolute ${variable} nor HOME.`)
}

export const CLAUDE_CODE_ACCOUNTS: ProgramAccounts = {
  program: "claude-code",
  label: "Claude Code",
  homeVariable: "CLAUDE_CONFIG_DIR",
  signIn: ["claude", "auth", "login"],
  isDeviceFlow: false,
  credentialFile: ".credentials.json",
  heldElsewhere: { file: ".claude.json", key: "oauthAccount" },
  sharedWithPrimary: [],
  sharesThreads: false,
  primaryHome: (environment) => homeUnder(environment, "CLAUDE_CONFIG_DIR", ".claude", "Claude Code"),
}

export const CODEX_ACCOUNTS: ProgramAccounts = {
  program: "codex",
  label: "Codex",
  homeVariable: "CODEX_HOME",
  signIn: ["codex", "login", "--device-auth"],
  isDeviceFlow: true,
  credentialFile: "auth.json",
  sharedWithPrimary: ["sessions", "archived_sessions", "config.toml", "skills"],
  /* UNPROVEN (T3Code prior art). Before relaunch relies on it, prove on
     dev-brian that `codex app-server` resumes a thread from a shadow
     CODEX_HOME through the symlinked `sessions`, and that `codex login`
     writes only `auth.json` there; until then a Codex account switch is a
     handoff like Claude's. */
  sharesThreads: true,
  primaryHome: (environment) => homeUnder(environment, "CODEX_HOME", ".codex", "Codex"),
}

export const PROGRAM_ACCOUNTS: readonly ProgramAccounts[] = [CLAUDE_CODE_ACCOUNTS, CODEX_ACCOUNTS]
