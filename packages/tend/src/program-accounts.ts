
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

/** The one account a subscription home serves, the model provider it runs
 *  only, and its words beside the account's name. */
export type Subscription = { readonly account: string; readonly provider: string; readonly label: string }

/** What an account home links from the program's primary home: the named
 *  entries, or every entry but the named ones; a name ending in `*` names
 *  every entry it begins. */
export type SharedWithPrimary = { readonly entries: readonly string[] } | { readonly allExcept: readonly string[] }

/** A key of the program's primary state file merged into the account's own
 *  on every launch, the primary's values winning. The primary's file lives
 *  in the primary home when the home variable names it, and in HOME
 *  otherwise. */
export type MergedFromPrimary = { readonly file: string; readonly key: string }

export type HomeAccounts = {
  readonly kind: "home"
  readonly program: AccountProgramId
  readonly label: string
  readonly subscription: Subscription | null
  readonly homeVariable: string
  readonly signIn: readonly [string, ...string[]]
  readonly isDeviceFlow: boolean
  readonly credentialFile: string
  readonly heldElsewhere?: HeldElsewhereMarker
  readonly sharedWithPrimary: SharedWithPrimary
  readonly mergedFromPrimary: MergedFromPrimary | null
  /** The folders holding the program's conversations: every account home
   *  links them from the primary home, which keeps the one copy, so a
   *  conversation resumes on whichever account runs it. An account's own
   *  folder is merged into the primary's before it is linked. */
  readonly threads: readonly string[]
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
  subscription: null,
  homeVariable: "CLAUDE_CONFIG_DIR",
  signIn: ["claude", "auth", "login"],
  isDeviceFlow: false,
  credentialFile: ".credentials.json",
  heldElsewhere: { file: ".claude.json", key: "oauthAccount" },
  sharedWithPrimary: {
    allExcept: [
      ".credentials.json", ".claude.json", ".oauth_refresh*", "sessions", "shell-snapshots",
      "statsig", "todos", "policy-limits*", "remote-settings*", "telemetry", "backups", ".last-cleanup", "cache",
      "stats-cache.json", "mcp-needs-auth-cache.json", "daemon*",
    ],
  },
  mergedFromPrimary: { file: ".claude.json", key: "mcpServers" },
  threads: ["projects", "session-env"],
  primaryHomeUnder: ".claude",
  status: ["claude", "auth", "status"],
  statusSignedOut: /"loggedIn"\s*:\s*false/,
}

export const CODEX_ACCOUNTS: HomeAccounts = {
  kind: "home",
  program: "codex",
  label: "Codex",
  subscription: null,
  homeVariable: "CODEX_HOME",
  signIn: ["codex", "login", "--device-auth"],
  isDeviceFlow: true,
  credentialFile: "auth.json",
  sharedWithPrimary: { entries: ["config.toml", "skills"] },
  mergedFromPrimary: null,
  threads: ["sessions", "archived_sessions"],
  primaryHomeUnder: ".codex",
  status: ["codex", "login", "status"],
  statusSignedOut: /^Not logged in/m,
}

/** The command Tend materializes to drive pi's own `/login` for a
 *  provider: it prints the browser address and reads the code back. */
export const PI_SIGN_IN = "tend-pi-sign-in"

export const PI_CHATGPT_ACCOUNTS: HomeAccounts = {
  kind: "home",
  program: "pi",
  label: "Pi",
  subscription: { account: "chatgpt", provider: "openai-codex", label: "ChatGPT subscription" },
  homeVariable: "PI_CODING_AGENT_DIR",
  signIn: [PI_SIGN_IN, "openai-codex"],
  isDeviceFlow: false,
  credentialFile: "auth.json",
  sharedWithPrimary: { allExcept: ["auth.json", "sessions"] },
  mergedFromPrimary: null,
  threads: [],
  primaryHomeUnder: ".pi/agent",
  status: ["pi", "auth", "print-bearer-token", "--provider", "openai-codex"],
  statusSignedOut: /is not configured with an OAuth bearer token/,
}

export const PI_ACCOUNTS: TagAccounts = {
  kind: "tag",
  program: "pi",
  label: "Pi",
  tagVariable: "LITELLM_KEY_TAG",
}

export const PROGRAM_ACCOUNTS: readonly ProgramAccounts[] = [CLAUDE_CODE_ACCOUNTS, CODEX_ACCOUNTS, PI_CHATGPT_ACCOUNTS, PI_ACCOUNTS]

export const ACCOUNT_PROGRAMS: readonly AccountProgramId[] = [...new Set(PROGRAM_ACCOUNTS.map((each) => each.program))]

const serves = (kind: ProgramAccounts, account: string | undefined): boolean =>
  kind.kind === "tag" || kind.subscription === null || kind.subscription.account === account

/** The kind of credential an account of a program is: a subscription home
 *  serves only its own account name, and the program's general kind every
 *  other one. */
export const accountKindOf = (program: string, account: string | undefined): ProgramAccounts | undefined =>
  PROGRAM_ACCOUNTS.find((each) => each.program === program && serves(each, account))

export const credentialKindOf = (program: string, account: string | undefined): CredentialKind | undefined =>
  accountKindOf(program, account)?.kind

export const isHomeProgram = (program: string): boolean => credentialKindOf(program, undefined) === "home"

/** The subscription an account runs on, when it is one. */
export const subscriptionOf = (program: string, account: string | undefined): Subscription | undefined => {
  const kind = accountKindOf(program, account)
  return kind?.kind === "home" ? kind.subscription ?? undefined : undefined
}

/** The model providers a subscription home runs: their models cost no
 *  per-token spend. */
export const SUBSCRIPTION_PROVIDERS: readonly string[] =
  PROGRAM_ACCOUNTS.flatMap((each) => each.kind === "home" && each.subscription !== null ? [each.subscription.provider] : [])

/** A home program never runs on its own sign-in: a route naming none runs
 *  on an account home Tend added. */
export const routeCredentialKindOf = (program: string, account: string | undefined): RouteCredentialKind | undefined => {
  if (account !== undefined && account !== OWN_ACCOUNT) return credentialKindOf(program, account)
  return isHomeProgram(program) ? "home" : OWN_ACCOUNT
}
