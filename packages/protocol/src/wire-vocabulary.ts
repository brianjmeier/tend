

export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

export const normalizePairingCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^A-Z0-9]/g, "")

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const isIsoStamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value))

/**
 * The icons a station may wear (ledger 177): the lucide glyphs the Stage 2
 * kit ships, by name. A `tend.station.ts` declares `icon: "users"`; the kit
 * pins its `ICONS` record to this list in both directions, so a name here is
 * always drawable and a glyph there is always declarable.
 */
export const ICON_NAMES = Object.freeze([
  "search",
  "settings",
  "archive",
  "inbox",
  "plus",
  "x",
  "dots",
  "chevron_r",
  "chevron_d",
  "chevron_l",
  "split",
  "panel_left",
  "pencil",
  "play",
  "square",
  "send",
  "paperclip",
  "brain",
  "terminal",
  "file",
  "folder",
  "wrench",
  "package",
  "pointer",
  "hand",
  "sparkles",
  "arrow_ur",
  "back",
  "forward",
  "type",
  "external",
  "check",
  "command",
  "home",
  "refresh",
  "users",
  "git",
  "list",
  "map",
  "leaf",
  "bolt",
  "clock",
  "shapes",
  "kbd",
  "eye",
  "merge",
  "bell_off",
  "trash",
  "cable",
  "moon",
  "sun",
  "sunset",
  "key",
] as const)

export type IconName = (typeof ICON_NAMES)[number]

export const STATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

export const TEND_STATION_ID = "tend"

export const isStationId = (value: unknown): value is string =>
  typeof value === "string" && STATION_ID.test(value)

export const isIconName = (value: unknown): value is IconName =>
  typeof value === "string" && (ICON_NAMES as readonly string[]).includes(value)

export const CONVERSATION_DRAFT_MAX_BYTES = 16 * 1024

export const STOP_GRACE_MS = 5_000

export const CONVERSATION_SENT_MAX = 100

export const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

export const isVersionFingerprint = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(value)


/** What a frame says about a station. `word` names it in a few words;
 *  `failure` says what failed — the station's own code (a change to it is
 *  the fix), its settings (Configure is), or nothing of the station's;
 *  `thrown` marks a frame its code threw, so its stack is known; `busy`
 *  marks Tend still at work, with nothing to press; `recovery` is the one
 *  press that answers it, or null when none does. */
export type FrameTrait = {
  readonly word: string
  readonly failure: "code" | "settings" | null
  readonly thrown: boolean
  readonly busy: boolean
  readonly recovery: FrameRecoveryVerb | null
}

/** What a frame's recovery press does: reload the station's code, restart
 *  it, retry the connection, redial its machine, sign the machine in, open
 *  its settings, or send the sessions left in it home. */
export type FrameRecoveryVerb = "reload" | "restart" | "retry" | "redial" | "sign-in" | "configure" | "send-home"

/** Every frame kind a station wears on the wire and its traits, in the
 *  order a station shows them: when it wears several, the earliest stands. */
export const FRAME_TRAITS = Object.freeze({
  "station-unavailable": { word: "Unreachable", failure: null, thrown: false, busy: false, recovery: "retry" },
  "owner-gone": { word: "Owner gone", failure: null, thrown: false, busy: false, recovery: "send-home" },
  "duplicate-id": { word: "Duplicate", failure: null, thrown: false, busy: false, recovery: "retry" },
  provisioning: { word: "Provisioning", failure: null, thrown: false, busy: true, recovery: null },
  building: { word: "Building", failure: null, thrown: false, busy: true, recovery: null },
  reconnecting: { word: "Reconnecting", failure: null, thrown: false, busy: true, recovery: null },
  "reload-failing": { word: "Build failed", failure: "code", thrown: false, busy: false, recovery: "reload" },
  "settings-refused": { word: "Needs settings", failure: "settings", thrown: false, busy: false, recovery: "configure" },
  "ladder-crosses-fence": { word: "Ladder refused", failure: "settings", thrown: false, busy: false, recovery: null },
  "unpinned-activation": { word: "Not pinned", failure: null, thrown: false, busy: false, recovery: "retry" },
  "program-missing": { word: "Missing program", failure: null, thrown: false, busy: false, recovery: "retry" },
  "adapter-failing": { word: "Adapter failing", failure: null, thrown: false, busy: false, recovery: "retry" },
  "arrival-failing": { word: "Arrival failing", failure: "code", thrown: false, busy: false, recovery: "retry" },
  "loop-failing": { word: "Failing", failure: "code", thrown: true, busy: false, recovery: "retry" },
  "restarted-after-failure": { word: "Restarted", failure: "code", thrown: true, busy: false, recovery: null },
  "stopped-after-failure": { word: "Stopped", failure: "code", thrown: true, busy: false, recovery: "restart" },
  "carry-refused": { word: "Not carried", failure: null, thrown: false, busy: false, recovery: null },
  "carry-skipped": { word: "Symlinks skipped", failure: null, thrown: false, busy: false, recovery: null },
  "carry-declared": { word: "Carry changed", failure: null, thrown: false, busy: false, recovery: null },
  "carry-conflict": { word: "Changed on the machine", failure: null, thrown: false, busy: false, recovery: null },
  "carry-run-failed": { word: "Carry step failed", failure: null, thrown: false, busy: false, recovery: null },
  "carry-failed": { word: "Carry failed", failure: null, thrown: false, busy: false, recovery: null },
  "ladder-names-missing-account": { word: "Account missing", failure: null, thrown: false, busy: false, recovery: null },
} as const satisfies Readonly<Record<string, FrameTrait>>)

export type FrameKind = keyof typeof FRAME_TRAITS

/** The frames a client derives from how a station's machine answers; they
 *  never travel on the wire. */
export const MACHINE_FRAME_TRAITS = Object.freeze({
  "machine-unreachable": { word: "Unreachable", failure: null, thrown: false, busy: false, recovery: "redial" },
  "machine-sign-in": { word: "Signed out", failure: null, thrown: false, busy: false, recovery: "sign-in" },
} as const satisfies Readonly<Record<string, FrameTrait>>)

export type MachineFrameKind = keyof typeof MACHINE_FRAME_TRAITS

/** The frame kinds a change to the station's own code fixes. */
export type CodeFailureFrameKind = { [K in FrameKind]: (typeof FRAME_TRAITS)[K]["failure"] extends "code" ? K : never }[FrameKind]

export const FRAME_KINDS: readonly FrameKind[] = Object.freeze(Object.keys(FRAME_TRAITS) as FrameKind[])

/** The traits of a frame kind, or null for a kind this build does not know
 *  (a newer machine may send one). */
export const frameTraitOf = (kind: string): FrameTrait | null => {
  if (Object.hasOwn(FRAME_TRAITS, kind)) return FRAME_TRAITS[kind as FrameKind]
  if (Object.hasOwn(MACHINE_FRAME_TRAITS, kind)) return MACHINE_FRAME_TRAITS[kind as MachineFrameKind]
  return null
}

export const CARRY_FRAME_KINDS = Object.freeze(["carry-refused", "carry-skipped", "carry-declared"] as const satisfies readonly FrameKind[])
export type CarryFrameKind = (typeof CARRY_FRAME_KINDS)[number]

export const CARRY_APPLY_FRAME_KINDS = Object.freeze(["carry-conflict", "carry-run-failed", "carry-failed"] as const satisfies readonly FrameKind[])
export type CarryApplyFrameKind = (typeof CARRY_APPLY_FRAME_KINDS)[number]

export const isFrameKind = (value: unknown): value is FrameKind =>
  typeof value === "string" && (FRAME_KINDS as readonly string[]).includes(value)


export const WIRE_PROTOCOL_VERSION = 1

export const TEND_BUILD_VERSION = "0.0.1-alpha.267"

export const TEND_CUTOVER_FLOOR = "0.0.1-alpha.111"

declare const TEND_BUILD_METADATA: string | undefined

export const SOURCE_DIGEST_LENGTH = 12

export const isSourceDigest = (value: unknown): value is string =>
  typeof value === "string" && new RegExp(`^[0-9a-f]{${SOURCE_DIGEST_LENGTH}}$`).test(value)

export const buildIdOf = (version: string, digest: string | undefined): string =>
  digest === undefined ? version : `${version}+${digest}`

export const versionOfBuild = (buildId: string): string => buildId.split("+")[0]!

export const isDigestedBuildOf = (version: string, buildId: string): boolean =>
  buildId.startsWith(`${version}+`) && isSourceDigest(buildId.slice(version.length + 1))

export const BUILD_IDENTITY_MAX = 64

export const withBuildMetadata = (buildId: string, identifier: string): string =>
  `${buildId}${buildId.includes("+") ? "." : "+"}${identifier}`

export const TEND_BUILD_ID = /* @__PURE__ */ buildIdOf(
  TEND_BUILD_VERSION,
  typeof TEND_BUILD_METADATA === "string" ? TEND_BUILD_METADATA : undefined,
)

export const isBuildIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= BUILD_IDENTITY_MAX &&
  /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value)


declare const artifactGenerationBrand: unique symbol

export type ArtifactGeneration = string & {
  readonly [artifactGenerationBrand]: true
}

export const decodeArtifactGeneration = (
  value: unknown,
): ArtifactGeneration | undefined =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
    ? (value as ArtifactGeneration)
    : undefined


export const CONVERSATION_STATUSES = Object.freeze([
  "idle",
  "failed",
  "running",
  "compacting",
  "waiting",
  "stopping",
  "exited",
] as const)

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number]

export const isConversationStatus = (
  value: unknown,
): value is ConversationStatus =>
  typeof value === "string" &&
  (CONVERSATION_STATUSES as readonly string[]).includes(value)

export const isSummaryStatusConsistent = (status: ConversationStatus, pendingRequests: number): boolean =>
  status === "waiting" ? pendingRequests > 0 : pendingRequests === 0 || status === "stopping"

export const CONVERSATION_SUMMARY_REQUIRED_KEYS = Object.freeze([
  "status",
  "revision",
  "epoch",
  "pendingRequests",
] as const)

export const CONVERSATION_SUMMARY_OPTIONAL_KEYS = Object.freeze([
  "model",
  "thinkingLevel",
  "contextPercent",
  "backgroundTasks",
  "statusLine",
  "question",
  "ask",
  "waitingForAgent",
  "waitingForMemory",
  "movedFor",
  "turnEnd",
] as const)

export type AgentWait = { readonly until: string | null; readonly waitsFor?: "sign-in" }

/** A conversation a usage limit moved off its program: the program it left,
 *  and when that program's limit resets and the conversation goes back. */
export type MovedFor = { readonly from: string; readonly until: string }

const utcClockOf = (at: string): string => {
  const time = new Date(at)
  return `${String(time.getUTCHours()).padStart(2, "0")}:${String(time.getUTCMinutes()).padStart(2, "0")}`
}

export const movedUntilOf = (moved: MovedFor): string => utcClockOf(moved.until)

/** How a moved conversation reads at a glance, `on` naming the program it runs on now. */
export const movedLineOf = (moved: MovedFor, on: string): string =>
  `on ${on} until ${movedUntilOf(moved)}, then back to ${moved.from}`

/** How a conversation a provider refusal moved reads at a glance. */
export const refusedLineOf = (moved: MovedFor, on: string): string =>
  `on ${on} after ${moved.from} refused (content filter)`

/** Who stopped a turn while it ran: the person, or Tend on anyone else's
 *  behalf (a station, a watchdog, a checker, an idle rest). */
export const TURN_STOPPERS = ["person", "tend"] as const
export type TurnStopper = typeof TURN_STOPPERS[number]

/** How a conversation's last turn ended: by itself, stopped while it ran and
 *  by whom, or with its program's exit and the exit code. */
export type TurnEnd =
  | { readonly kind: "ended" }
  | { readonly kind: "interrupted"; readonly by: TurnStopper }
  | { readonly kind: "exited"; readonly code: number | null }

/** A conversation whose program waits to start until its machine has the
 *  memory, or, for an automatic start, until its CPU is no longer saturated:
 *  since when it has waited, and for which (absent from an older daemon,
 *  which holds starts only for memory). */
export type MemoryHold = { readonly since: string; readonly for?: "memory" | "cpu" }

export type ConversationInterruption = {
  readonly kind: "shutdown" | "lost-host"
  readonly epoch: number
  readonly observedAt: string
}

/** On the station that judges this machine's gated calls: since when the
 *  person has had checks off, or null while every gated call is checked. */
export interface WireChecker {
  readonly offSince: string | null
}

export interface WireRequestCounts {
  readonly waiting: number
  readonly asked: number
}

export interface WireSessionRef {
  readonly kind: string
  readonly id: string
  readonly url?: string
  readonly target?: { readonly station: string; readonly desk: string }
}

export const SESSION_REF_REQUIRED_KEYS = Object.freeze(["kind", "id"] as const)
export const SESSION_REF_OPTIONAL_KEYS = Object.freeze(["url", "target"] as const)
export const SESSION_REF_TARGET_KEYS = Object.freeze(["station", "desk"] as const)

/** Where a candidate program stands on the machine that would launch it
 *  (C8), as `sessions.programs` answers it: `ready` — its status command
 *  says signed in; `installed` — present, with no status command or one
 *  whose answer could not be read; `signed-out`; `missing` — not on the
 *  launch PATH; `unavailable` — its launch could not be derived. */
export const CONVERSATION_PROGRAM_STATES = Object.freeze(["ready", "installed", "signed-out", "missing", "unavailable"] as const)

export type ConversationProgramState = (typeof CONVERSATION_PROGRAM_STATES)[number]

export const ASK_KINDS = Object.freeze(["select", "permission", "text", "secret", "questions"] as const)

export type AskKind = (typeof ASK_KINDS)[number]

/** One question inside a `questions` ask. A question has no permission and
 *  no nested groups: one kind, its options, and whether a select takes
 *  several values or the person's own words. */
export const QUESTION_KINDS = Object.freeze(["select", "text", "secret"] as const)

export type QuestionKind = (typeof QUESTION_KINDS)[number]

/** One option on the glance's ask. `value` is the program's exact token —
 *  what an answer names through `sessions.respond`, never clipped or
 *  inferred; `label` and its optional `description` are the program's
 *  words, clipped like the question. */
export interface ConversationAskOption {
  readonly value: string
  readonly label: string
  readonly description?: string
}

/** One question of a `questions` ask, on the request and on the glance
 *  alike: `id` is the program's own within the request and is what an
 *  answer names; `options` carries each exact value beside its label. */
export interface ConversationQuestion {
  readonly id: string
  readonly kind: QuestionKind
  readonly title?: string
  readonly message?: string
  readonly placeholder?: string
  readonly options?: readonly ConversationAskOption[]
  readonly allowFreeform?: boolean
  readonly multiple?: boolean
  readonly open?: string
}

/** One leaf answer: a choice names an option's exact value, `choices` names
 *  several for a select that takes them, `text` is the person's own words
 *  where the ask takes them. Never nested and never a cancel. */
export type ConversationQuestionAnswer =
  | { readonly kind: "choice"; readonly value: string }
  | { readonly kind: "choices"; readonly values: readonly string[] }
  | { readonly kind: "text"; readonly text: string }

/** What a desk sends back for an ask. Closed, because the renderer builds
 *  it and must not know any program's answer shape: a permission verdict is
 *  a `choice` drawn from the ask's own options, "the user typed their own"
 *  is `text`, a select that takes several takes `choices`, and a `questions`
 *  ask takes one leaf per question — `answers`, each naming its question's
 *  own id, in the program's order. `cancelled` is the whole ask's cancel;
 *  a leaf is never `cancelled` alone. The adapter, not the renderer, knows
 *  how its program spells each. */
export type ConversationAnswer =
  | ConversationQuestionAnswer
  | { readonly kind: "cancelled" }
  | { readonly kind: "answers"; readonly answers: readonly { readonly questionId: string; readonly answer: ConversationQuestionAnswer }[] }

/** The ask on the glance: the request the answer names (`sessions.respond`
 *  takes this id), its kind, and — for a select or a permission — its
 *  options, each carrying the program's exact value beside its clipped
 *  label (an answer names the value); for a select that also takes the
 *  person's own words, `allowFreeform`; for a select that takes several, a
 *  `multiple`; for a secret, the address the answering device opens on the
 *  way (a sign-in page whose code is the answer); for a `questions` ask,
 *  every question whole, in the program's order. Optional on the wire the
 *  way `question` is: an older daemon's glance carries neither. */
export interface ConversationAsk {
  readonly requestId: string
  readonly kind: AskKind
  readonly options?: readonly ConversationAskOption[]
  readonly allowFreeform?: boolean
  readonly multiple?: boolean
  readonly open?: string
  readonly questions?: readonly ConversationQuestion[]
}

/** A secret ask is pi's `input` dialog wearing Tend's envelope as its
 *  placeholder — the one field an extension controls that pi's RPC hands
 *  through untouched. The extension writes it (`secretAskPlaceholder`), the
 *  daemon reads it (`secretAskOf`) and folds the dialog into the `secret`
 *  kind: the answer is drawn masked, never rides a composer or a draft,
 *  and the address opens once on the device that is answering. A
 *  placeholder that is not the envelope is an ordinary text ask. */
export interface SecretAsk {
  readonly open?: string
}

export const secretAskPlaceholder = (secret: SecretAsk = {}): string =>
  JSON.stringify({ tend: { kind: "secret", ...(secret.open === undefined ? {} : { open: secret.open }) } })

export const isWebAddress = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\/\S+$/.test(value)

export const secretAskOf = (placeholder: unknown): SecretAsk | undefined => {
  if (typeof placeholder !== "string" || !placeholder.startsWith("{")) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(placeholder)
  } catch {
    return undefined
  }
  if (!isRecord(parsed) || !isRecord(parsed.tend) || parsed.tend.kind !== "secret") return undefined
  const open = parsed.tend.open
  if (open !== undefined && !isWebAddress(open)) return undefined
  return open === undefined ? {} : { open }
}

export const GLANCE_LINE_MAX = 140

export const PROGRAM_LABEL_MAX = 80

export const isProgramLabel = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= PROGRAM_LABEL_MAX &&
  value === value.trim() &&
  !/[\r\n]/.test(value)

export const PROGRAM_ICON_MAX = 4096

export const isProgramIcon = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= PROGRAM_ICON_MAX &&
  /^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE+\-.,\s]*$/.test(value)

export const CONVERSATION_PROGRAM_FACE_KEYS = Object.freeze([
  "programLabel",
  "programIcon",
] as const)

export const STATION_AGENT_FACE_KEYS = Object.freeze([
  "agentLabel",
  "agentIcon",
] as const)


export const DAEMON_STATUS_ISSUE_WIRE_MESSAGES = {
  "contexts-unavailable": "The contexts directory is unavailable.",
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
} as const

export type DaemonStatusIssueCode =
  keyof typeof DAEMON_STATUS_ISSUE_WIRE_MESSAGES
