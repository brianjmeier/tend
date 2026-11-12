import type { ConversationRead } from "../../protocol/src/conversation-pages"
import type { CallVia, ConversationTranscriptAnswer, SessionRef } from "./handle"

/** The door a call comes through: Tend's own calls, or one program's tools. */
export const TEND_DOOR = "tend"

/** Who judges agent calls on a daemon and which doors ask it. A gated call
 *  whose checker cannot answer is refused, never let through. */
export type AgentPermissions = {
  readonly checker: string
  readonly gated: readonly string[]
  readonly warnAfter: number
  readonly stopAfter: number
}

export const PERMISSION_LIMIT_MAX = 100

/** How long the gate waits on a checker before telling the agent its review
 *  is backed up. The agent stopped waiting sooner and heard its call is
 *  pending; a verdict that comes after this is still told to it. */
export const CHECK_PATIENCE_MS = 300_000

export type GatedCallKind = "shell" | "edit" | "read" | "mcp" | "tend" | "web" | "other"

export const GATED_CALL_KINDS: readonly GatedCallKind[] = ["shell", "edit", "read", "mcp", "tend", "web", "other"]

export type GatedCaller = {
  readonly stationId: string
  readonly displayName: string
  readonly refs: readonly SessionRef[]
}

/** One call an agent is about to make. `subject` is the string rules match:
 *  the command, the path, the operation. `policy` is what the station that
 *  offers the call says about who may make it. `via` names the station when
 *  it runs the call for the session rather than the agent making it. */
export type GatedCall = {
  readonly sessionId: string
  readonly caller: GatedCaller
  readonly door: string
  readonly kind: GatedCallKind
  readonly tool: string
  readonly subject: string
  readonly input: unknown
  readonly cwd: string | null
  readonly policy: string | null
  readonly via: CallVia | null
}

/** A session whose gated calls go to the daemon's checker. */
export type GatedSession = {
  readonly sessionId: string
  readonly callsign: string
  readonly station: string
  /** The session that delegated it, when it is a child. */
  readonly parentId?: string
}

/** The closures a checker section declares on this Tend: a station reads it
 *  to know whether the daemon calls `gated`. */
export const CHECKER_HOOKS = ["check", "gated"] as const

/** The answers a checker may give on this Tend: a station reads it to know
 *  whether the gate understands `{ unjudged: true, reason }`. */
export const CALL_VERDICT_SHAPES = ["allow", "unjudged"] as const

/** A checker's answer. `unjudged`: the checker couldn't judge this call
 *  (stopped, restarting, timed out); the gate treats it as unavailable, not
 *  as a denial, and tells the agent it may make the same call again. */
export type CallVerdict =
  | { readonly allow: true; readonly reason: string }
  | { readonly allow: false; readonly reason: string }
  | { readonly unjudged: true; readonly reason: string }

export type CheckRequest = {
  readonly call: GatedCall
  /** The judged session's conversation, read as its station would. */
  transcript(read: Exclude<ConversationRead, { read: "content" }>): Promise<ConversationTranscriptAnswer>
}

export type PermissionVerdict = "allowed" | "refused" | "unavailable"
export type PermissionDecider = "checker" | "repeat" | "once" | "ungated" | "off"

/** One call the gate judged: newest first in `permissions.checks`. */
export type PermissionCheck = {
  readonly id: string
  readonly at: string
  readonly sessionId: string
  readonly caller: { readonly stationId: string; readonly displayName: string }
  readonly door: string
  readonly kind: GatedCallKind
  readonly tool: string
  readonly subject: string
  readonly verdict: PermissionVerdict
  readonly reason: string
  readonly by: PermissionDecider
  readonly via: CallVia | null
}

export type PermissionChecksInput = { sessionId?: string; limit?: number }
export type PermissionChecksAnswer = { checks: PermissionCheck[] }
export type PermissionAllowOnceInput = { checkId: string }
/** The person's switch for the checks on the machine that holds `stationId`,
 *  its checker: "off" lets gated calls run unchecked until "on". */
export type ChecksSwitchInput = { stationId: string; checks: "on" | "off" }
export type ChecksSwitchAnswer = { offSince: string | null }
export type PermissionJudgeCommandInput = { sessionId: string; argv: string[]; cwd: string | null }
export type PermissionJudgment =
  | { verdict: "allowed"; reason: string; standing: boolean }
  | { verdict: Exclude<PermissionVerdict, "allowed"> | "pending"; reason: string }

/** What the gate answered for an admitted Tend action: its reason. */
export type CheckedCall = { readonly reason: string }
