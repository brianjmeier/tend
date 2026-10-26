
import { sessionKey, sessionOfKey } from "../../../kit/src/session-key"
import type { StationRowTarget } from "../../../protocol/src/presentation"

export type TabRef =
  | { readonly kind: "session"; readonly sessionId: string }
  | { readonly kind: "terminal"; readonly sessionId: string }
  | { readonly kind: "page"; readonly stationId: string }
  | { readonly kind: "desk"; readonly stationId: string; readonly key: string }
  | { readonly kind: "home" }
  | { readonly kind: "archive" }
  | { readonly kind: "questions" }
  | { readonly kind: "settings"; readonly section?: string }
  | { readonly kind: "empty"; readonly nonce: string }

export const HOME_TAB = "p:home"
export const ARCHIVE_TAB = "p:archive"
export const QUESTIONS_TAB = "p:questions"
export const SETTINGS_TAB = "p:settings"

export const sessionTab = (sessionId: string): string => `s:${sessionId}`
export const terminalTab = (sessionId: string): string => `t:${sessionId}`
export const pageTab = (stationId: string): string => stationId
export const deskTab = (stationId: string, key: string): string =>
  `d:${stationId}/${key}`
export const emptyTab = (nonce: string): string => `e:${nonce}`
export const sessionDeskTab = (stationId: string, sessionId: string): string =>
  deskTab(stationId, sessionKey(sessionId))
/** The tab an authored row's target opens, from the station that drew it. */
export const rowTargetTab = (stationId: string, target: StationRowTarget): string => {
  if ("session" in target) return sessionDeskTab(stationId, target.session)
  return deskTab("station" in target ? target.station : stationId, target.desk)
}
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
    case "questions":
      return QUESTIONS_TAB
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
      if (rest === "questions") return { kind: "questions" }
      if (rest === "settings") return { kind: "settings" }
      if (rest.startsWith("settings/") && rest.length > "settings/".length) return { kind: "settings", section: rest.slice("settings/".length) }
      return { kind: "page", stationId: id }
    default:
      return { kind: "page", stationId: id }
  }
}

export const sessionOfTab = (id: string): string | null => {
  const ref = decodeTab(id)
  if (ref.kind === "session" || ref.kind === "terminal") return ref.sessionId
  return ref.kind === "desk" ? sessionOfKey(ref.key) : null
}

export const tabStationId = (ref: TabRef): string | null =>
  ref.kind === "page" || ref.kind === "desk" ? ref.stationId : null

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

/** A session's desk tab follows its session: once the session stands in
 *  another station, the tab names that station's desk for it. */
export const followSession = (
  id: string,
  stationOf: (sessionId: string) => string | undefined,
): string => {
  const ref = decodeTab(id)
  if (ref.kind !== "desk") return id
  const session = sessionOfKey(ref.key)
  if (session === null) return id
  const station = stationOf(session)
  return station === undefined || station === ref.stationId ? id : sessionDeskTab(station, session)
}
