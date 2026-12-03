import { FIELD_LINE_CHARS, HEADER_CHARS, README_LINE_CHARS } from "./bounds"

export type Header = { readonly id: string | null; readonly title: string | null; readonly status: string | null; readonly created: string | null; readonly landed: string | null }

const DAY = /^\d{4}-\d{2}-\d{2}/

const LINK = /\]\(([^()[\]\s]+)\)/g

const ISSUES = "/issues/"

const TICKET_END = ".md"

type Field = "ID" | "Status" | "Created" | "Landed"

const FIELDS: readonly Field[] = ["ID", "Status", "Created", "Landed"]

export const groupIn = (found: RegExpMatchArray, at: number): string => {
  const value = found[at]
  return value === undefined ? "" : value
}

const fieldOf = (name: string): Field | null => {
  const found = FIELDS.find((one) => one === name)
  return found === undefined ? null : found
}

const headLines = (text: string): readonly string[] => {
  const lines = text.slice(0, HEADER_CHARS).split(/\r?\n/)
  const body = lines.findIndex((line) => line.startsWith("## "))
  return body === -1 ? lines : lines.slice(0, body)
}

const fieldsIn = (lines: readonly string[]): ReadonlyMap<Field, string> => {
  const found = new Map<Field, string>()
  lines.forEach((line) => {
    const colon = line.indexOf(":")
    if (line.length > FIELD_LINE_CHARS || colon === -1) return
    const field = fieldOf(line.slice(0, colon))
    if (field === null || found.has(field)) return
    found.set(field, line.slice(colon + 1).trim())
  })
  return found
}

const filled = (value: string | undefined): string | null => (value === undefined || value === "" ? null : value)

const dayIn = (value: string | undefined): string | null => {
  if (value === undefined) return null
  const day = DAY.exec(value)
  return day === null ? null : day[0]
}

const titleIn = (lines: readonly string[], id: string | null): string | null => {
  const heading = lines.find((line) => line.startsWith("# "))
  if (heading === undefined) return null
  const title = heading.slice(2).trim()
  const named = id === null ? null : `${id} — `
  return named !== null && title.startsWith(named) ? title.slice(named.length).trim() : title
}

export const headerOf = (text: string): Header => {
  const lines = headLines(text)
  const fields = fieldsIn(lines)
  const id = filled(fields.get("ID"))
  return { id, title: titleIn(lines, id), status: filled(fields.get("Status")), created: dayIn(fields.get("Created")), landed: filled(fields.get("Landed")) }
}

export const landedOf = (text: string): string | null => headerOf(text).landed

const isTicket = (target: string): boolean => {
  const at = target.indexOf(ISSUES)
  return at > 0 && target.endsWith(TICKET_END) && target.length > at + ISSUES.length + TICKET_END.length
}

const linksIn = (line: string): readonly string[] => (line.length > README_LINE_CHARS ? [] : [...line.matchAll(LINK)].map((found) => groupIn(found, 1)))

export const readmeOrder = (text: string): readonly string[] => [...new Set(text.split("\n").flatMap(linksIn).filter(isTicket).map((target) => `backlog/${target}`))]
