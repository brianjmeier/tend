/**
 * What a pane tab stands for, and how it rides the tree as one string.
 *
 * The pane tree (`workspace-layout.ts`) addresses tabs by id and never
 * looks inside one. Slice 1 extends the tab kinds (h2: session · desk ·
 * terminal · page) by giving each kind a prefix; a bare id — no prefix —
 * is a context page, which is exactly what every tree persisted before
 * this slice held, so an old document reads as pages without migration.
 * Context ids are `[A-Za-z0-9][A-Za-z0-9_-]*` (no colon), so a prefix
 * can never collide with one.
 */

import { sessionKey, sessionOfKey } from "../../../kit/src/session-key"

export type TabRef =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "terminal"; readonly sessionId: string }
  | { readonly kind: "page"; readonly contextId: string }
  | { readonly kind: "desk"; readonly contextId: string; readonly key: string }
  | { readonly kind: "inbox" }
  /** Home: the palette as a page (rulings 4, G19-C). */
  | { readonly kind: "home" }
  | { readonly kind: "archive" }
  /** Settings; on the phone a section is a tab of its own so ‹ returns to
   *  the index (G16, ledger 252). */
  | { readonly kind: "settings"; readonly section?: string }
  /** A pane just split, holding nothing yet: its + opens ⌘K 'open here'. */
  | { readonly kind: "empty"; readonly nonce: string }

export const INBOX_TAB = "p:inbox"
export const HOME_TAB = "p:home"
export const ARCHIVE_TAB = "p:archive"
export const SETTINGS_TAB = "p:settings"

export const sessionTab = (sessionId: string): string => `s:${sessionId}`
export const terminalTab = (sessionId: string): string => `t:${sessionId}`
export const pageTab = (contextId: string): string => contextId
export const deskTab = (contextId: string, key: string): string =>
  `d:${contextId}/${key}`
export const emptyTab = (nonce: string): string => `e:${nonce}`
/**
 * Where a session's place is (DK-09): its own context's desk, keyed by the
 * session. One verb — take me to this session — and one tab for it, whether
 * it was asked for from a row, the sidebar or ⌘K. `sessionTab` below stays
 * for the trees that were saved before this and for the detached window's
 * own port; nothing makes a new one.
 */
export const sessionDeskTab = (contextId: string, sessionId: string): string =>
  deskTab(contextId, sessionKey(sessionId))
export const settingsTab = (section: string): string => `${SETTINGS_TAB}/${section}`

export const encodeTab = (ref: TabRef): string => {
  switch (ref.kind) {
    case "session":
      return sessionTab(ref.sessionId)
    case "terminal":
      return terminalTab(ref.sessionId)
    case "page":
      return pageTab(ref.contextId)
    case "desk":
      return deskTab(ref.contextId, ref.key)
    case "inbox":
      return INBOX_TAB
    case "home":
      return HOME_TAB
    case "archive":
      return ARCHIVE_TAB
    case "settings":
      return ref.section === undefined ? SETTINGS_TAB : settingsTab(ref.section)
    case "empty":
      return emptyTab(ref.nonce)
  }
}

export const decodeTab = (id: string): TabRef => {
  const colon = id.indexOf(":")
  if (colon !== 1) return { kind: "page", contextId: id }
  const rest = id.slice(2)
  switch (id[0]) {
    case "s":
      return { kind: "session", sessionId: rest }
    case "t":
      return { kind: "terminal", sessionId: rest }
    case "d": {
      const slash = rest.indexOf("/")
      return slash <= 0
        ? { kind: "page", contextId: rest }
        : { kind: "desk", contextId: rest.slice(0, slash), key: rest.slice(slash + 1) }
    }
    case "e":
      return { kind: "empty", nonce: rest }
    case "p":
      if (rest === "inbox") return { kind: "inbox" }
      if (rest === "home") return { kind: "home" }
      if (rest === "archive") return { kind: "archive" }
      if (rest === "settings") return { kind: "settings" }
      if (rest.startsWith("settings/") && rest.length > "settings/".length) return { kind: "settings", section: rest.slice("settings/".length) }
      return { kind: "page", contextId: id }
    default:
      return { kind: "page", contextId: id }
  }
}

/**
 * The session a tab stands for, when it stands for one: a session or
 * terminal tab a saved tree still holds, or a desk keyed by a session —
 * which is where every way into a session now lands (DK-09).
 */
export const sessionOfTab = (id: string): string | null => {
  const ref = decodeTab(id)
  if (ref.kind === "session" || ref.kind === "terminal") return ref.sessionId
  return ref.kind === "desk" ? sessionOfKey(ref.key) : null
}

/** The context a tab belongs to, when it belongs to one. */
export const tabContextId = (ref: TabRef): string | null =>
  ref.kind === "page" || ref.kind === "desk" ? ref.contextId : null

/**
 * Whether a tab still names something on the board: a session or context
 * the snapshot holds, a fixed page, an empty pane. Desks follow their
 * context — the key's own life is the view's to judge.
 */
export const tabIsLive = (
  id: string,
  live: {
    readonly contextIds: ReadonlySet<string>
    readonly sessionIds: ReadonlySet<string>
  },
): boolean => {
  const ref = decodeTab(id)
  switch (ref.kind) {
    case "session":
    case "terminal":
      return live.sessionIds.has(ref.sessionId)
    case "page":
    case "desk":
      return live.contextIds.has(ref.contextId)
    default:
      return true
  }
}
