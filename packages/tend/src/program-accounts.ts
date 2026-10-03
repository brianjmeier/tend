
import { isAbsolute, join } from "node:path"
import { speakably } from "./refusals"

export type AccountProgramId = "claude-code" | "codex"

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
  return speakably(`${label}'s primary home is not set: the environment carries neither an absolute ${variable} nor HOME.`)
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
  sharesThreads: true,
  primaryHome: (environment) => homeUnder(environment, "CODEX_HOME", ".codex", "Codex"),
}

export const PROGRAM_ACCOUNTS: readonly ProgramAccounts[] = [CLAUDE_CODE_ACCOUNTS, CODEX_ACCOUNTS]
