import type {
  ContextIssueCode,
  DaemonStatusIssueCode,
  SessionIssueCode,
} from "../../src/wire-vocabulary"

/**
 * What a person reads when something goes wrong, in Tend's voice.
 *
 * This is not the wire text and must never be confused for it. A wire message
 * names a fault so a decoder can insist on it — "Zellij state is unavailable."
 * A safe message tells whoever is looking at the canvas what happened and what
 * they can do next. Same code, two audiences, and the renderer owns the second
 * one: the daemon has no business writing sentences for a person.
 *
 * The decoders here translate rather than pass through. A wire message never
 * reaches the screen, so a daemon that leaks a path, a host, or a stack trace
 * into one cannot put it in front of anybody.
 *
 * Failed mutations keep their own copy in `daemon-rpc.ts`, and that is not an
 * oversight: `registry-unavailable` reads "could not update its saved session
 * state" when a write failed and "could not read its saved session state" when
 * the canvas stream fell over. The situation, not just the code, decides the
 * sentence.
 */

export const CONTEXT_ISSUE_SAFE_MESSAGES: Record<ContextIssueCode, string> = {
  "duplicate-context-id":
    "More than one context uses this identity. Give each context a unique identity, then retry.",
  "context-discovery-failed":
    "Tend could not read this context source. Check Settings or open its source, then retry.",
  "context-reload-failed":
    "The latest context update could not be loaded. The last working version is still active.",
  "context-runtime-failed":
    "This context could not start. Its known sessions remain visible.",
}

export const SESSION_ISSUE_SAFE_MESSAGES: Record<SessionIssueCode, string> = {
  "zellij-unavailable":
    "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
  "companion-unavailable":
    "A companion agent for this session could not answer. The next consult will try again.",
}

export const DAEMON_STATUS_ISSUE_SAFE_MESSAGES: Record<
  DaemonStatusIssueCode,
  string
> = {
  "daemon-unavailable":
    "Tend’s local service could not be reached. Retry to reconnect.",
  "registry-unavailable":
    "Tend could not read its saved session state. Retry to try again.",
  "contexts-unavailable":
    "Tend could not read the contexts folder. Check Settings, then retry.",
}
