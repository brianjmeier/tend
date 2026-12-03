export type Header = { readonly id: string | null; readonly title: string | null; readonly status: string | null; readonly created: string | null; readonly landed: string | null }

const FIELD = /^(ID|Status|Created|Landed):[ \t]*(.*)$/

const DAY = /^\d{4}-\d{2}-\d{2}/

const TICKET_LINK = /\]\(([^)\s]+\/issues\/[^)\s]+\.md)\)/g

type Field = "ID" | "Status" | "Created" | "Landed"

const headLines = (text: string): readonly string[] => {
  const lines = text.split(/\r?\n/)
  const body = lines.findIndex((line) => line.startsWith("## "))
  return body === -1 ? lines : lines.slice(0, body)
}

const fieldsIn = (lines: readonly string[]): ReadonlyMap<Field, string> => {
  const found = new Map<Field, string>()
  lines.forEach((line) => {
    const match = FIELD.exec(line)
    const field = match?.[1] as Field | undefined
    if (match === null || field === undefined || found.has(field)) return
    found.set(field, match[2]!.trim())
  })
  return found
}

const filled = (value: string | undefined): string | null => (value === undefined || value === "" ? null : value)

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
  const created = DAY.exec(fields.get("Created") ?? "")?.[0] ?? null
  return { id, title: titleIn(lines, id), status: filled(fields.get("Status")), created, landed: filled(fields.get("Landed")) }
}

export const readmeOrder = (text: string): readonly string[] => [...new Set([...text.matchAll(TICKET_LINK)].map((found) => `backlog/${found[1]!}`))]
