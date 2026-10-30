
export type AccountProgramId = "claude-code" | "codex" | "pi"

export type CredentialKind = "home" | "tag"

export const OWN_ACCOUNT = "own"

/** How a route reaches its credential: a home, a key tag, or the program's
 *  own sign-in. */
export type RouteCredentialKind = CredentialKind | typeof OWN_ACCOUNT

export const ROUTE_CREDENTIAL_KINDS: readonly RouteCredentialKind[] = ["home", "tag", OWN_ACCOUNT]

/** When a credential's spent window frees again without the provider saying:
 *  a daily reset at `at` (HH:MM) in the IANA `zone`. */
export type CredentialAvailability = { readonly kind: "scheduled"; readonly window: string; readonly at: string; readonly zone: string }

export type HeldElsewhereMarker = { readonly file: string; readonly key: string }

export type HomeAccounts = {
  readonly kind: "home"
  readonly program: AccountProgramId
  readonly label: string
  readonly homeVariable: string
  readonly signIn: readonly [string, ...string[]]
  readonly isDeviceFlow: boolean
  readonly credentialFile: string
  readonly heldElsewhere?: HeldElsewhereMarker
  readonly sharedWithPrimary: readonly string[]
  readonly sharesThreads: boolean
  readonly primaryHomeUnder: string
  readonly status: readonly [string, ...string[]]
  readonly statusSignedOut: RegExp
}

export type TagAccounts = {
  readonly kind: "tag"
  readonly program: AccountProgramId
  readonly label: string
  readonly tagVariable: string
}

export type ProgramAccounts = HomeAccounts | TagAccounts

export const CLAUDE_CODE_ACCOUNTS: HomeAccounts = {
  kind: "home",
  program: "claude-code",
  label: "Claude Code",
  homeVariable: "CLAUDE_CONFIG_DIR",
  signIn: ["claude", "auth", "login"],
  isDeviceFlow: false,
  credentialFile: ".credentials.json",
  heldElsewhere: { file: ".claude.json", key: "oauthAccount" },
  sharedWithPrimary: [],
  sharesThreads: false,
  primaryHomeUnder: ".claude",
  status: ["claude", "auth", "status"],
  statusSignedOut: /"loggedIn"\s*:\s*false/,
}

export const CODEX_ACCOUNTS: HomeAccounts = {
  kind: "home",
  program: "codex",
  label: "Codex",
  homeVariable: "CODEX_HOME",
  signIn: ["codex", "login", "--device-auth"],
  isDeviceFlow: true,
  credentialFile: "auth.json",
  sharedWithPrimary: ["sessions", "archived_sessions", "config.toml", "skills"],
  sharesThreads: true,
  primaryHomeUnder: ".codex",
  status: ["codex", "login", "status"],
  statusSignedOut: /^Not logged in/m,
}

export const PI_ACCOUNTS: TagAccounts = {
  kind: "tag",
  program: "pi",
  label: "Pi",
  tagVariable: "LITELLM_KEY_TAG",
}

export const PROGRAM_ACCOUNTS: readonly ProgramAccounts[] = [CLAUDE_CODE_ACCOUNTS, CODEX_ACCOUNTS, PI_ACCOUNTS]

export const credentialKindOf = (program: string): CredentialKind | undefined =>
  PROGRAM_ACCOUNTS.find((each) => each.program === program)?.kind

export const isHomeProgram = (program: string): boolean => credentialKindOf(program) === "home"

/** A home program never runs on its own sign-in: a route naming none runs
 *  on an account home Tend added. */
export const routeCredentialKindOf = (program: string, account: string | undefined): RouteCredentialKind | undefined => {
  if (account !== undefined && account !== OWN_ACCOUNT) return credentialKindOf(program)
  return isHomeProgram(program) ? "home" : OWN_ACCOUNT
}
