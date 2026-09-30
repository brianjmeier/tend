/**
 * What a pane tab stands for, and how it rides the tree as one string.
 *
 * The pane tree (`workspace-layout.ts`) addresses tabs by id and never
 * looks inside one. Slice 1 extends the tab kinds (h2: session · desk ·
 * terminal · page) by giving each kind a prefix; a bare id — no prefix —
 * is a station page, which is exactly what every tree persisted before
 * this slice held, so an old document reads as pages without migration.
 * Station ids are `[A-Za-z0-9][A-Za-z0-9_-]*` (no colon), so a prefix
 * can never collide with one.
 */

import { sessionKey, sessionOfKey } from "../../../kit/src/session-key"

export type TabRef =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "terminal"; readonly sessionId: string }
  | { readonly kind: "page"; readonly stationId: string }
  | { readonly kind: "desk"; readonly stationId: string; readonly key: string }
  /** Home: the palette as a page (rulings 4, G19-C). */
  | { readonly kind: "home" }
  | { readonly kind: "archive" }
  /** Settings; on the phone a section is a tab of its own so ‹ returns to
   *  the index (G16, ledger 252). */
  | { readonly kind: "settings"; readonly section?: string }
  /** A pane just split, holding nothing yet: its + opens ⌘K 'open here'. */
  | { readonly kind: "empty"; readonly nonce: string }

export const HOME_TAB = "p:home"
export const ARCHIVE_TAB = "p:archive"
export const SETTINGS_TAB = "p:settings"

export const sessionTab = (sessionId: string): string => `s:${sessionId}`
export const terminalTab = (sessionId: string): string => `t:${sessionId}`
export const pageTab = (stationId: string): string => stationId
export const deskTab = (stationId: string, key: string): string =>
  `d:${stationId}/${key}`
export const emptyTab = (nonce: string): string => `e:${nonce}`
/**
 * Where a session's place is (DK-09): its own station's desk, keyed by the
 * session. One verb — take me to this session — and one tab for it, whether
 * it was asked for from a row, the sidebar or ⌘K. `sessionTab` below stays
 * for the trees that were saved before this and for the detached window's
 * own port; nothing makes a new one.
 */
export const sessionDeskTab = (stationId: string, sessionId: string): string =>
  deskTab(stationId, sessionKey(sessionId))
export const settingsTab = (section: string): string => `${SETTINGS_TAB}/${section}`

export const encodeTab = (ref: TabRef): string => {
  switch (ref.kind) {
    case "session":
      return sessionTab(ref.sessionId)
    case "terminal":
      return terminalTab(ref.sessionId)
    case "page":
      return pageTab(ref.stationId)
    case "desk":
      return deskTab(ref.stationId, ref.key)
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
  if (colon !== 1) return { kind: "page", stationId: id }
  const rest = id.slice(2)
  switch (id[0]) {
    case "s":
      return { kind: "session", sessionId: rest }
    case "t":
      return { kind: "terminal", sessionId: rest }
    case "d": {
      const slash = rest.indexOf("/")
      return slash <= 0
        ? { kind: "page", stationId: rest }
        : { kind: "desk", stationId: rest.slice(0, slash), key: rest.slice(slash + 1) }
    }
    case "e":
      return { kind: "empty", nonce: rest }
    case "p":
      if (rest === "home") return { kind: "home" }
      if (rest === "archive") return { kind: "archive" }
      if (rest === "settings") return { kind: "settings" }
      if (rest.startsWith("settings/") && rest.length > "settings/".length) return { kind: "settings", section: rest.slice("settings/".length) }
      return { kind: "page", stationId: id }
    default:
      return { kind: "page", stationId: id }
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

/** The station a tab belongs to, when it belongs to one. */
export const tabStationId = (ref: TabRef): string | null =>
  ref.kind === "page" || ref.kind === "desk" ? ref.stationId : null

/**
 * Whether a tab still names something on the board: a session or station
 * the snapshot holds, a fixed page, an empty pane. A desk keyed by a
 * session is that session's own and leaves with it (DK-13); any other desk
 * follows its station — the key's own life is the view's to judge.
 */
export const tabIsLive = (
  id: string,
  live: {
    readonly stationIds: ReadonlySet<string>
    readonly sessionIds: ReadonlySet<string>
  },
): boolean => {
  const session = sessionOfTab(id)
  if (session !== null) return live.sessionIds.has(session)
  const stationId = tabStationId(decodeTab(id))
  return stationId === null || live.stationIds.has(stationId)
}
