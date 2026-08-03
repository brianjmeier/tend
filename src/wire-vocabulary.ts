/**
 * The words both sides of Tend's wire have to agree on, written down once.
 *
 * The daemon writes the wire and the renderer refuses anything it did not
 * expect. That refusal is the boundary's whole value, and it is only ever as
 * good as the table it checks against — so when those tables were hand-copied
 * across the boundary, they drifted, and the drift was invisible until a code
 * arrived that one side spelled differently from the other. This module is the
 * one place the codes, the exact bytes that travel with them, and the bounds a
 * field is allowed to occupy live. `src/` builds its Effect schemas from these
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
 * the second one (`ui/src/issue-copy.ts`).
 */

// ---------------------------------------------------------------------------
// Shape guards
//
// The bounds every hand-rolled decoder opens with. Predicates, not decoders:
// they answer "is this value shaped like the wire promised", never "what should
// happen next".
// ---------------------------------------------------------------------------

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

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

/**
 * Anything that would let one line of text pretend to be two. Written as
 * escapes on purpose — a raw control byte in a source file is a byte nobody
 * reviewing that file can see.
 */
const lineBreakingCharacter = /[\u0000-\u001f\u007f\u0085\u2028\u2029]/

const agentStatusEncoder = new TextEncoder()

/** The name a person gave a session. Bounded, trimmed, one line. */
export const isSessionDisplayName = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 80 &&
  value.trim() === value &&
  !lineBreakingCharacter.test(value)

/**
 * The one sentence a context's own author gets onto the canvas.
 *
 * A context issue's `message` stays a coded literal the renderer supplies on
 * its own authority — the code drives the copy and the chrome, and that does
 * not change. This is additive: the detail says *which property and why*, in
 * words that came out of a context file, so a failing context is fixable
 * without reading the daemon's logs.
 *
 * Bounded like `agentStatus` and for the same reason: it is text from outside
 * the renderer, rendered on one line. 240 characters is the formatter's six
 * issues at a readable length; the byte cap stops a line of astral-plane
 * characters being short in code points and long in memory.
 *
 * The length is named rather than inlined because one caller needs it as a
 * number: a runtime failure's line is clamped *to* this rule, and a clamp that
 * starts its search at the wrong place either walks a whole stack trace one
 * character at a time or gives up above the limit.
 */
export const MAXIMUM_CONTEXT_ISSUE_DETAIL_LENGTH = 240

export const isContextIssueDetail = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAXIMUM_CONTEXT_ISSUE_DETAIL_LENGTH &&
  value.trim() === value &&
  agentStatusEncoder.encode(value).byteLength <= 768 &&
  !lineBreakingCharacter.test(value)

/** What an agent says it is doing, in one line on the session's card. */
export const isSessionAgentStatus = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 160 &&
  value.trim() === value &&
  agentStatusEncoder.encode(value).byteLength <= 512 &&
  !lineBreakingCharacter.test(value)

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

/**
 * The build this copy of Tend was made from. The daemon puts it on `hello` and
 * on `/v1/health`; the renderer accepts a canvas only from a daemon that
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
 * The value is pinned to the application version in `src-tauri/tauri.conf.json`
 * by `wire-contracts.test.ts` so the two cannot drift. **What that buys and
 * what it does not:** two builds of the same version are indistinguishable
 * here, so this catches a home left behind across a version bump and not one
 * left behind across an afternoon. Stamping a commit into the constant at build
 * time is the strictly better source and needs a build step to write it into
 * the daemon binary and the renderer bundle from one place; until that exists,
 * bumping the version is what marks a build as a different one.
 */
export const TEND_BUILD_ID = "0.1.7"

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
// Document caps
//
// A context authors components; the daemon's board compiler wraps them in one
// root stack before the document reaches the wire. So the daemon validates what
// was authored and the renderer counts what arrived, and the two numbers differ
// by exactly that wrapper. Both derive from the same cap here rather than being
// restated a component apart with a comment in between.
// ---------------------------------------------------------------------------

/**
 * The compiler's own root stack: every compiled document carries one component
 * more than its author wrote.
 */
export const COMPILED_ROOT_COMPONENTS = 1

export const MAXIMUM_PRESENTATION_COMPONENTS = 24
export const MAXIMUM_PRESENTATION_DOCUMENT_BYTES = 8 * 1024

/**
 * An intake is one question at a door, not a form wizard — and unlike a board
 * it rides the snapshot inline, because the drop gesture must not wait on a
 * round trip to a possibly-remote home. The cap is what makes that honest.
 */
export const MAXIMUM_INTAKE_COMPONENTS = 16
export const MAXIMUM_INTAKE_DOCUMENT_BYTES = 4 * 1024

// ---------------------------------------------------------------------------
// Issue vocabularies
//
// Three kinds of thing go wrong and say so on the wire: a context, a session,
// and the daemon itself. Each carries a code and the exact sentence that code
// travels with — the daemon encodes it as a literal, the renderer accepts
// nothing else.
// ---------------------------------------------------------------------------

/** What is wrong with a context, on its region. */
export const CONTEXT_ISSUE_WIRE_MESSAGES = {
  "duplicate-context-id": "Multiple contexts declare the same identity.",
  "context-discovery-failed": "The contexts directory could not be read.",
  "context-reload-failed": "The latest context version could not start.",
  "context-runtime-failed": "Context behavior stopped unexpectedly.",
} as const

export type ContextIssueCode = keyof typeof CONTEXT_ISSUE_WIRE_MESSAGES

/**
 * What is wrong with a session, in one line on its card. A companion is
 * invisible while it works; the only time it takes room on the canvas is when a
 * consult it was asked for did not come back.
 */
export const SESSION_ISSUE_WIRE_MESSAGES = {
  "zellij-unavailable": "Zellij state is unavailable.",
  "companion-unavailable": "A companion agent could not answer.",
} as const

export type SessionIssueCode = keyof typeof SESSION_ISSUE_WIRE_MESSAGES

/**
 * Why the daemon cannot serve a canvas at all.
 *
 * **These three sentences are also hard-coded in Rust, and Rust compares
 * against them.** `src-tauri/src/daemon.rs:172` (`has_valid_health_identity`)
 * runs a `matches!` over `(code, message)` *pairs* and accepts only these three
 * pairings; `daemon.rs:403` has a fixture named `mismatched_safe_message`
 * proving a valid code with the wrong sentence is rejected. Reword a row here
 * without editing `daemon.rs` and a daemon that is running and honestly
 * unavailable stops looking like a valid identity: `probe_tend_health` returns
 * `SocketProbe::Ambiguous` instead of `Connected`, so Tend can no longer tell a
 * live-but-degraded daemon from a stale socket.
 *
 * Nothing catches that. `bun test` goes red at this module's byte pin, `cargo`
 * stays green because no Rust build reads this table, and the red says nothing
 * about Rust. Collapsing the copies made rewording *easier* — it used to mean
 * touching three to five files, and that friction was the only thing likely to
 * surface the Rust one — so the warning has to live here, next to the bytes.
 *
 * The rest of the Rust shell genuinely is schema-free; `daemon.rs` is the
 * exception, along with `attachment.rs`, which owns
 * `"The Tend session attachment is unavailable."` in the other direction —
 * Rust writes it, `ui/src` compares it, and it is deliberately not in this
 * module because its source of truth is Rust.
 */
export const DAEMON_STATUS_ISSUE_WIRE_MESSAGES = {
  "contexts-unavailable": "The contexts directory is unavailable.",
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "registry-unavailable": "The session registry is unavailable.",
} as const

export type DaemonStatusIssueCode =
  keyof typeof DAEMON_STATUS_ISSUE_WIRE_MESSAGES

// ---------------------------------------------------------------------------
// Mutation failure vocabularies
//
// A failed RPC answers with a code and a message, and the renderer requires the
// message to be the exact one that code travels with. Each table below belongs
// to the daemon-side owner that raises it; the renderer's decoder takes their
// union, so a code the daemon can raise cannot go missing from the renderer's
// table without this file showing it.
// ---------------------------------------------------------------------------

/** Raised by the session service and carried out of every session route. */
export const SESSION_OPERATION_WIRE_MESSAGES = {
  "invalid-session-input": "The session request is invalid.",
  "identity-unavailable": "A unique session identity is unavailable.",
  "context-unavailable": "The destination context is unavailable.",
  "session-not-found": "The session does not exist.",
  "session-preparation-failed": "The session could not be prepared.",
  /**
   * Nothing to revive from. Either the session is archived, or it was created
   * before Tend kept the launch it was started with — a fact about the record,
   * not about whatever went wrong just now, which is why it is not
   * `session-preparation-failed`.
   */
  "session-revive-unavailable": "The session cannot be revived.",
  /**
   * The destination context's `onSessionArrive` failed, so nothing moved. A
   * context may refuse an arrival; the move fails visibly and the user's typed
   * answers survive on the retained retry.
   */
  "session-arrival-refused": "The destination context refused this session.",
  /**
   * There is no Context Builder program to start. The program a builder session
   * runs is trusted user code in the profiles directory, not something Tend
   * ships — so an installation without one has no builder, and says so rather
   * than falling back to whichever agent the daemon was built beside.
   */
  "context-builder-unavailable": "No Context Builder program is installed.",
  /**
   * There is a builder profile and it did not load — a build error, a throwing
   * top level, or a default export that is not an adapter. Distinct from
   * `context-builder-unavailable` because "you have not installed one" and
   * "yours is broken" are different jobs for whoever has to fix it.
   */
  "context-builder-load-failed":
    "The Context Builder program could not be loaded.",
  "program-input-failed": "The session program could not accept input.",
  "program-close-failed": "The session program could not close.",
  "session-cleanup-failed": "The session cleanup could not complete.",
  "registry-unavailable": "The session registry is unavailable.",
  "zellij-unavailable": "Zellij is unavailable.",
  "daemon-unavailable": "The Tend daemon is unavailable.",
  "protocol-unavailable": "The Tend protocol is unavailable.",
} as const

export type SessionOperationErrorCode =
  keyof typeof SESSION_OPERATION_WIRE_MESSAGES

/** Raised by the artifact store and carried out of every artifact route. */
export const ARTIFACT_ERROR_WIRE_MESSAGES = {
  "artifact-request-invalid": "The Tend artifact request is invalid.",
  "artifact-already-exists": "The Tend artifact already exists.",
  "artifact-not-found": "The Tend artifact is unavailable.",
  "artifact-revision-conflict": "The Tend artifact revision has changed.",
  "artifact-archived": "The Tend artifact is archived.",
  "artifact-store-unavailable": "The Tend artifact store is unavailable.",
} as const

export type ArtifactErrorCode = keyof typeof ARTIFACT_ERROR_WIRE_MESSAGES

/**
 * Written by the context routes themselves. A context's internal failure codes
 * are narrower than what it admits to over the wire — a context that is simply
 * gone and an action that no longer exists are the same answer to a caller —
 * so these are the route's words, not the runtime's.
 */
export const CONTEXT_ROUTE_ERROR_WIRE_MESSAGES = {
  "context-action-unavailable": "The requested context action is unavailable.",
  "context-action-invalid": "The context action request is invalid.",
  "context-action-failed": "The context action could not complete.",
  "context-board-unavailable": "The context board is unavailable.",
  "context-view-unavailable": "The context view is unavailable.",
} as const

export type ContextRouteErrorCode =
  keyof typeof CONTEXT_ROUTE_ERROR_WIRE_MESSAGES

/**
 * Every code that can reach the renderer on a failed RPC, with the exact bytes
 * it travels with. The union, not a fourth hand-written list: a code the daemon
 * gains is a code the renderer's decoder gains, and one it cannot name would
 * otherwise be reported to the person as "invalid response" instead of as what
 * actually went wrong.
 */
export const MUTATION_WIRE_MESSAGES = {
  ...SESSION_OPERATION_WIRE_MESSAGES,
  ...ARTIFACT_ERROR_WIRE_MESSAGES,
  ...CONTEXT_ROUTE_ERROR_WIRE_MESSAGES,
} as const

export type MutationErrorCode = keyof typeof MUTATION_WIRE_MESSAGES
