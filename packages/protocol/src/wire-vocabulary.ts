/**
 * The words both sides of Tend's wire have to agree on, written down once.
 *
 * The daemon writes the wire and the renderer refuses anything it did not
 * expect. That refusal is the boundary's whole value, and it is only ever as
 * good as the table it checks against — so when those tables were hand-copied
 * across the boundary, they drifted, and the drift was invisible until a code
 * arrived that one side spelled differently from the other. This module is the
 * one place the codes, the exact bytes that travel with them, and the bounds a
 * field is allowed to occupy live. The daemon writes the wire from these
 * constants; `ui/src` keys its hand-rolled exact-match decoders off the same
 * ones. Neither side gets to restate them.
 *
 * Two rules keep this module worth having:
 *
 * 1. **It imports nothing.** Not `effect`, not `node:*`, not a UI module. The
 *    renderer bundle must not learn about Effect and the daemon must not learn
 *    about the DOM, and a shared module is only safe to import from both worlds
 *    while it drags neither of them along. `wire-vocabulary.test.ts` holds that
 *    line as a ratchet.
 * 2. **It holds vocabulary, not behavior.** Names, exact literals, and bounds —
 *    what a value is allowed to be. No decoding, no dispatch, no decisions. A
 *    shared module that grows logic becomes a shallow layer both worlds depend
 *    on, which is worse than the duplication it replaced.
 *
 * The safe sentences a person reads on screen are deliberately *not* here. Wire
 * text names a fault for a decoder; UI copy tells someone what to do about it.
 * They are different concerns with different audiences, and the renderer owns
 * the second one.
 */

// ---------------------------------------------------------------------------
// Shape guards
//
// The bounds every hand-rolled decoder opens with. Predicates, not decoders:
// they answer "is this value shaped like the wire promised", never "what should
// happen next".
// ---------------------------------------------------------------------------

/** The phone-pairing code alphabet: no 0/O, 1/I/L — a code is read off a
 *  screen and typed on a phone. Shared by the desk that mints and the
 *  field that takes it. */
export const PAIRING_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

/** What a typed code means: case folded, the dash and spaces dropped. */
export const normalizePairingCode = (typed: string): string =>
  typed.toUpperCase().replace(/[^A-Z0-9]/g, "")

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** An instant as the wire carries it: a string `Date.parse` accepts. */
export const isIsoStamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value))

/**
 * The icons a context may wear (ledger 177): the lucide glyphs the Stage 2
 * kit ships, by name. A `tend.context.ts` declares `icon: "users"`; the kit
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
  "wrench",
  "package",
  "pointer",
  "hand",
  "sparkles",
  "arrow_ur",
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
] as const)

export type IconName = (typeof ICON_NAMES)[number]

/** A context id — and an action name beside it on the `actions.<id>.<name>`
 *  route: one line, no dots, no spaces, at most 80 characters. Mechanical,
 *  not aesthetic: a dotted id cannot be parsed back off the wire. */
export const STATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

export const isStationId = (value: unknown): value is string =>
  typeof value === "string" && STATION_ID.test(value)

export const isIconName = (value: unknown): value is IconName =>
  typeof value === "string" && (ICON_NAMES as readonly string[]).includes(value)

/** The one `setStatus` key that is the agent's own hand (the sans line on
 *  rows and cards): every other key is an extension's fact and rides the
 *  print line's ⋯, never the hand (Brian, notes 3). */
export const HAND_STATUS_KEY = "hand"

/** A text draft stays comfortably beneath the ordinary 64 KiB RPC body
 * ceiling after JSON framing, including multi-byte UTF-8. */
export const CONVERSATION_DRAFT_MAX_BYTES = 16 * 1024

/**
 * Exact-key checking, the reason Tend's decoders are hostile rather than
 * merely careful: an object carrying a field the wire never promised is a
 * protocol violation, not a value to shrug at and keep.
 */
export const hasExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

/** One definition of what a version fingerprint is, wherever one crosses a
 *  trust boundary — the wire, a transfer manifest, a pinned activation. */
export const isVersionFingerprint = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(value)

// ---------------------------------------------------------------------------
// The frame
//
// A region's single slot for Tend's own line about its machinery — the one
// voice that is Tend's. The kinds are a closed list, and the *order* of the
// list is load-bearing: hosting re-derives the frame from the conditions still
// active, and when several are, the earliest kind here stands.
// ---------------------------------------------------------------------------

export const FRAME_KINDS = Object.freeze([
  "context-unavailable",
  "duplicate-id",
  "provisioning",
  "reconnecting",
  "reload-failing",
  "unpinned-activation",
  "adapter-failing",
  "arrival-failing",
  "loop-failing",
] as const)

export type FrameKind = (typeof FRAME_KINDS)[number]

export const isFrameKind = (value: unknown): value is FrameKind =>
  typeof value === "string" && (FRAME_KINDS as readonly string[]).includes(value)

// ---------------------------------------------------------------------------
// Build identity
//
// Which Tend a daemon is, as opposed to which protocol it speaks.
// ---------------------------------------------------------------------------

/** The wire envelope's shape version, on every stream line and health
 *  answer. It moves only when the shape breaks; `TEND_BUILD_ID` below says
 *  which Tend is speaking. */
export const WIRE_PROTOCOL_VERSION = 1

/**
 * The build this copy of Tend was made from. The daemon puts it on `hello` and
 * on `/v1/health`; the renderer accepts a board only from a daemon that
 * answers with the same one.
 *
 * `protocolVersion` cannot do this job. It says the *shape* of the wire is
 * understood, and it only moves when the shape breaks — so two Tends that
 * disagree about a route, a field's meaning, or a sentence's bytes both answer
 * `1` and look identical. That gap is not hypothetical now that a home
 * provisions itself: a daemon pushed to a box in March and a laptop rebuilt in
 * July agree on the protocol and on nothing else, and every symptom of it
 * arrives as a decode rejection — which is exactly what a corrupted stream
 * looks like. Skew was indistinguishable from corruption, so the shell retried
 * forever and the one fix that works (push the binary again) was the one
 * nothing suggested.
 *
 * The value is pinned to the application version in `native/tend-shell/tauri.conf.json`
 * by `wire-contracts.test.ts` so the two cannot drift. **What that buys and
 * what it does not:** two builds of the same version are indistinguishable
 * here, so this catches a home left behind across a version bump and not one
 * left behind across an afternoon. Stamping a commit into the constant at build
 * time is the strictly better source and needs a build step to write it into
 * the daemon binary and the renderer bundle from one place; until that exists,
 * bumping the version is what marks a build as a different one.
 */
export const TEND_BUILD_ID = "0.0.1-alpha.42"

/**
 * A build identity that is *shaped* like one, whoever's build it is. The
 * renderer needs this separately from equality: a value that fails here is a
 * daemon talking nonsense, and a well-formed value that simply is not ours is a
 * different Tend. Those are different problems with different fixes, and
 * collapsing them is the bug the fingerprint exists to close.
 */
export const isBuildIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value)

// ---------------------------------------------------------------------------
// Artifact generation
//
// The exact deployed Linux runtime-and-bundle pair, distinct from the product
// version above. Callers may compare the opaque value; only the deployment
// boundary may derive one from a validated active manifest.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Conversations
//
// A session whose program is an agent spoken to over RPC rather than a
// terminal. The board glances at one through a summary of facts; these are
// the words that summary is allowed to use. The statuses are a closed list:
// idle (child up, agent settled), running (a turn in flight), compacting
// (pi is rewriting context), waiting (a dialog needs the user), exited (no
// child — resting or dead).
// ---------------------------------------------------------------------------

export const CONVERSATION_STATUSES = Object.freeze([
  "idle",
  "running",
  "compacting",
  "waiting",
  "exited",
] as const)

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number]

export const isConversationStatus = (
  value: unknown,
): value is ConversationStatus =>
  typeof value === "string" &&
  (CONVERSATION_STATUSES as readonly string[]).includes(value)

/** The summary's field lists, written once: three hostile decoders (the
 *  document's, the daemon-to-daemon one, the renderer's) check against
 *  these, so a field added to the glance cannot drift out of one of them. */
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
  "statusLine",
  "question",
  "ask",
] as const)

/** What a session is on, as the wire carries it: a subject by kind and id,
 *  where it lives outside Tend (`url`) and the desk inside Tend that stands
 *  for it (`target`). The same three hostile decoders check a ref against
 *  these lists; the bounds on each field are the SDK's tool schema. */
export interface WireSessionRef {
  readonly kind: string
  readonly id: string
  readonly url?: string
  readonly target?: { readonly context: string; readonly desk: string }
}

export const SESSION_REF_REQUIRED_KEYS = Object.freeze(["kind", "id"] as const)
export const SESSION_REF_OPTIONAL_KEYS = Object.freeze(["url", "target"] as const)
export const SESSION_REF_TARGET_KEYS = Object.freeze(["context", "desk"] as const)

/** The shape of a pending ask, beside its words (R10): a row that cannot
 *  open the dialog can still answer it — a select by one of its options,
 *  a permission by yes or no, free text by a reply, a secret by words
 *  nobody but the asking tool reads. The kinds are Tend's four answer
 *  shapes, folded from pi's dialog methods (select · confirm · input /
 *  editor · an input wearing the secret envelope), so a renderer never
 *  learns pi's names. */
export const ASK_KINDS = Object.freeze(["select", "permission", "text", "secret"] as const)

export type AskKind = (typeof ASK_KINDS)[number]

/** The ask on the glance: the request the answer names (`sessions.respond`
 *  takes this id), its kind, and — for a select — its options, pi's own
 *  words, each clipped like the question; for a secret, the address the
 *  answering device opens on the way (a sign-in page whose code is the
 *  answer). Optional on the wire the way `question` is: an older daemon's
 *  glance carries neither. */
export interface ConversationAsk {
  readonly requestId: string
  readonly kind: AskKind
  readonly options?: readonly string[]
  readonly open?: string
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

/** The longest line the glance carries — the question, an option. */
export const GLANCE_LINE_MAX = 140

/** pi-ask-user's freeform option, verbatim: a select that carries it takes
 *  free text too — the sentinel is sent, then the follow-up `input` takes
 *  the words (ledger 269). Never drawn as a choice of its own. */
export const FREEFORM_SENTINEL = "\u270f\ufe0f Type custom response..."

export const isFreeformOption = (option: string): boolean =>
  option === FREEFORM_SENTINEL || /^\u270f\ufe0f?\s*type (a )?custom (response|answer)/i.test(option)

// ---------------------------------------------------------------------------
// The Inbox
//
// One feed of what needs you or came back (Stage 2, h6). A row's kind is a
// closed list; the icon and its colour hang off it on every renderer.
// ---------------------------------------------------------------------------

export const INBOX_KINDS = Object.freeze([
  "needs",
  "pr",
  "returned",
  "mail",
  "failed",
] as const)

export type InboxKind = (typeof INBOX_KINDS)[number]

export const isInboxKind = (value: unknown): value is InboxKind =>
  typeof value === "string" && (INBOX_KINDS as readonly string[]).includes(value)

// ---------------------------------------------------------------------------
// Retired health statuses, pinned for the shell
//
// The rebuilt daemon's health answers only "ready" (§7); these sentences are
// the OLD daemon's degraded statuses, and the Rust shell still hard-codes
// them (`native/tend-shell/src/desktop/daemon.rs` matches the exact (code, message) pairs;
// `wire_vocabulary.rs` refuses to compile without this table). They leave
// together with the shell's health re-cut — removing only the TypeScript
// side would break that compile-time pin, which is the point of it.
// ---------------------------------------------------------------------------

export const DAEMON_STATUS_ISSUE_WIRE_MESSAGES = {
  "contexts-unavailable": "The contexts directory is unavailable.",
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
} as const

export type DaemonStatusIssueCode =
  keyof typeof DAEMON_STATUS_ISSUE_WIRE_MESSAGES
