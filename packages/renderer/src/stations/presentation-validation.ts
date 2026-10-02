import {
  MENU_REASON_MAX,
  NOTICE_HEADLINE_MAX,
  NOTICE_ID_MAX,
  NOTICES_MAX,
  type StationPresentation,
} from "../../../protocol/src/presentation"
import { isIconName } from "../../../protocol/src/wire-vocabulary"

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string"
const state = (value: unknown): boolean => typeof value === "string" &&
  ["working", "settled", "queued", "needs", "returned", "resting", "gone", "broken", "lost"].includes(value)

const navigationRow = (row: unknown): row is Record<string, unknown> => record(row) && typeof row.id === "string" &&
  typeof row.title === "string" && optionalString(row.subtitle) && optionalString(row.sessionId) && optionalString(row.stationId) && optionalString(row.parent) &&
  (row.state === undefined || state(row.state)) && record(row.target) &&
  ((typeof row.target.session === "string" && row.target.desk === undefined) ||
    (typeof row.target.desk === "string" && row.target.session === undefined))

/** A press: a row's verb (CK-04) and a menu action share the shape, the
 *  action adding its control. */
const press = (verb: unknown): verb is Record<string, unknown> => record(verb) && typeof verb.id === "string" &&
  typeof verb.label === "string" && typeof verb.action === "string" && (verb.input === undefined || record(verb.input))

const isOneLine = (text: unknown, max: number): boolean => typeof text === "string" && text.length > 0 &&
  text.length <= max && !/[\r\n]/.test(text)

const isCount = (value: unknown): boolean => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const isNotice = (notice: unknown): boolean => record(notice) && isOneLine(notice.id, NOTICE_ID_MAX) &&
  isOneLine(notice.headline, NOTICE_HEADLINE_MAX) && (notice.severity === "info" || notice.severity === "needs") &&
  (notice.opens === undefined || (record(notice.opens) && isOneLine(notice.opens.sessionId, NOTICE_ID_MAX)))

const hasValidNotices = (notices: unknown): boolean => Array.isArray(notices) && notices.length <= NOTICES_MAX &&
  notices.every(isNotice) && new Set(notices.map((notice: Record<string, unknown>) => notice.id)).size === notices.length

const hasValidDisabled = (entry: Record<string, unknown>): boolean =>
  entry.disabled === undefined || (record(entry.disabled) && isOneLine(entry.disabled.reason, MENU_REASON_MAX))

/** A ⋯ entry the station's own view answers: an opaque key, no action. */
const isOpening = (entry: unknown): boolean => record(entry) && typeof entry.id === "string" &&
  typeof entry.label === "string" && typeof entry.opens === "string" && entry.opens.length > 0 &&
  entry.action === undefined && optionalString(entry.group) && hasValidDisabled(entry)

const searchRow = (row: unknown): boolean => {
  if (!navigationRow(row) || !optionalString(row.subtitle) || !optionalString(row.word) || !optionalString(row.age)) return false
  if (row.keywords !== undefined && (!Array.isArray(row.keywords) || !row.keywords.every((word: unknown) => typeof word === "string"))) return false
  if (row.verbs !== undefined && (!Array.isArray(row.verbs) || !row.verbs.every(press))) return false
  if (row.preview === undefined) return true
  return record(row.preview) && optionalString(row.preview.summary) && Array.isArray(row.preview.fields) &&
    row.preview.fields.every((field: unknown) => record(field) && typeof field.label === "string" && typeof field.value === "string")
}

/** The explicit presentation surface is validated once before any shared UI consumes it. */
export const validPresentation = (value: unknown): value is StationPresentation => {
  if (!record(value) || !optionalString(value.subtitle)) return false
  if (value.boardIntake !== undefined && typeof value.boardIntake !== "function") return false
  if (value.configurationKey !== undefined &&
    (typeof value.configurationKey !== "string" || value.configurationKey.length === 0)) return false
  if (value.navigation !== undefined) {
    const navigation = value.navigation
    if (!record(navigation) || typeof navigation.label !== "string" || !Array.isArray(navigation.rows)) return false
    if (!navigation.rows.every(navigationRow)) return false
  }
  if (value.grouping !== undefined) {
    if (!Array.isArray(value.grouping)) return false
    const groups = new Set<string>()
    if (!value.grouping.every((group: unknown) => {
      if (!record(group) || typeof group.id !== "string" || group.id.length === 0) return false
      if (typeof group.label !== "string" || groups.has(group.id)) return false
      groups.add(group.id)
      return Array.isArray(group.sessions) && group.sessions.every((id: unknown) => typeof id === "string")
    })) return false
  }
  if (value.search !== undefined) {
    const ids = new Set<string>()
    if (!Array.isArray(value.search) || !value.search.every((section: unknown) =>
      record(section) && typeof section.label === "string" && Array.isArray(section.rows) && section.rows.every((row: unknown) => {
        if (!searchRow(row) || !record(row) || typeof row.id !== "string" || ids.has(row.id)) return false
        ids.add(row.id)
        return true
      }))) return false
  }
  if (value.relatedSessions !== undefined) {
    if (!Array.isArray(value.relatedSessions) || !value.relatedSessions.every((row: unknown) => record(row) &&
      typeof row.id === "string" && typeof row.parent === "string" &&
      (row.sessionId === null || typeof row.sessionId === "string") && typeof row.title === "string" &&
      state(row.state) && typeof row.live === "boolean" && optionalString(row.at) &&
      optionalString(row.summary) && optionalString(row.model))) return false
  }
  if (value.icon !== undefined && !isIconName(value.icon)) return false
  if (value.configure !== undefined && (!record(value.configure) || typeof value.configure.opens !== "string" || value.configure.opens.length === 0)) return false
  if (value.count !== undefined && !isCount(value.count)) return false
  if (value.notices !== undefined && !hasValidNotices(value.notices)) return false
  if (value.menu !== undefined) {
    if (!Array.isArray(value.menu) || !value.menu.every((action: unknown) => {
      if (record(action) && "opens" in action) return isOpening(action)
      if (!press(action) || !optionalString(action.group) || !hasValidDisabled(action)) return false
      if (action.control === undefined) return true
      const control = action.control
      return record(control) && (typeof control.value === "boolean" || typeof control.value === "string") &&
        typeof control.input === "function" && (control.options === undefined ||
          (Array.isArray(control.options) && control.options.every((option: unknown) => record(option) &&
            typeof option.value === "string" && typeof option.label === "string")))
    })) return false
  }
  return true
}
