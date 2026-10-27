import type { LogGroup, LogSubject } from "../../../../packages/tend/src/index"

export type LogFile = {
  stat(path: string): Promise<{ readonly size: number; readonly ino: number } | null>
  read(path: string, start: number, end: number): Promise<Uint8Array>
}

const MAX_READ_BYTES = 8 * 1024 * 1024
const DETAIL_LINES = 8
const NEWLINE = 0x0a
const HEAD = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (info|warn|error)\s+(.*)$/u
const GIT_FATAL = /\bfatal:|\bexit 128\b|exited with code 128/u
const STALL = /\bstalled for\b/u
const THREW = /^\[tend\] actions\.[^.\s]+\.[^.\s]+ threw /u

const VARYING: readonly (readonly [RegExp, string])[] = [
  [/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, "<time>"],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu, "<id>"],
  [/\bsess-[0-9a-f-]+/giu, "sess-<id>"],
  [/\b[0-9a-f]{12,}\b/giu, "<hex>"],
  [/\d+/gu, "#"],
]

const SUBJECTS_KEPT = 20
const SUBJECT = /\bsess-[0-9a-f]+(?:-[0-9a-f]+)*|\bR-\d+\b|#\d+\b|\b[\w.-]+@[\w.-]+\b/giu

const subjectsIn = (lines: readonly string[]): readonly string[] =>
  [...new Set(lines.flatMap((line) => line.match(SUBJECT) ?? []))]

const shapeOf = (message: string): string => VARYING.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), message)

const kindOf = (level: string, message: string): LogGroup["kind"] | null => {
  if (GIT_FATAL.test(message)) return "git"
  if (STALL.test(message)) return "stall"
  if (level !== "error") return null
  return THREW.test(message) ? "threw" : "error"
}

type Entry = { at: string; level: string; message: string; detail: string[] }

const entriesOf = (text: string): Entry[] => {
  const entries: Entry[] = []
  for (const line of text.split("\n")) {
    const head = HEAD.exec(line)
    if (head !== null) entries.push({ at: head[1]!, level: head[2]!, message: head[3]!, detail: [] })
    else if (line.startsWith("    ") && entries.length > 0) {
      const held = entries.at(-1)!
      if (held.detail.length < DETAIL_LINES) held.detail.push(line.slice(4))
    }
  }
  return entries
}

export const createLogGroups = (options: { path: string; file: LogFile }) => {
  let offset = 0
  let ino: number | null = null
  const groups = new Map<string, Omit<LogGroup, "subjects" | "moreSubjects">>()
  const subjects = new Map<string, Map<string, LogSubject>>()
  const more = new Map<string, Set<string>>()
  let tail: Promise<unknown> = Promise.resolve()

  const take = (entry: Entry): void => {
    const kind = kindOf(entry.level, entry.message)
    if (kind === null) return
    const key = `${kind}\n${shapeOf(entry.message)}\n${shapeOf(entry.detail[0] ?? "")}`
    const held = groups.get(key)
    const named = subjects.get(key) ?? new Map<string, LogSubject>()
    subjects.set(key, named)
    for (const id of subjectsIn([entry.message, ...entry.detail.slice(0, 1)])) {
      const subject = named.get(id)
      if (subject !== undefined) named.set(id, { ...subject, count: subject.count + 1, lastAt: entry.at })
      else if (named.size < SUBJECTS_KEPT) named.set(id, { id, count: 1, firstAt: entry.at, lastAt: entry.at })
      else more.set(key, (more.get(key) ?? new Set<string>()).add(id))
    }
    groups.set(key, held === undefined
      ? { key, kind, message: entry.message, detail: entry.detail, count: 1, firstAt: entry.at, lastAt: entry.at }
      : { ...held, message: entry.message, detail: entry.detail.length > 0 ? entry.detail : held.detail, count: held.count + 1, lastAt: entry.at })
  }

  const scan = async (): Promise<readonly LogGroup[]> => {
    const stat = await options.file.stat(options.path)
    if (stat === null) return listed()
    if (stat.ino !== ino || stat.size < offset) {
      ino = stat.ino
      offset = 0
    }
    const end = Math.min(stat.size, offset + MAX_READ_BYTES)
    if (end > offset) {
      const bytes = await options.file.read(options.path, offset, end)
      const complete = bytes.lastIndexOf(NEWLINE) + 1
      if (complete === 0 && bytes.length >= MAX_READ_BYTES) offset += bytes.length
      else {
        entriesOf(new TextDecoder().decode(bytes.subarray(0, complete))).forEach(take)
        offset += complete
      }
    }
    return listed()
  }

  const listed = (): readonly LogGroup[] => [...groups.values()].map((group) => ({
    ...group,
    subjects: [...(subjects.get(group.key)?.values() ?? [])].sort((a, b) => b.lastAt.localeCompare(a.lastAt) || b.count - a.count),
    moreSubjects: more.get(group.key)?.size ?? 0,
  }))

  return {
    read: (): Promise<readonly LogGroup[]> => {
      const result = tail.then(scan)
      tail = result.then(() => undefined, () => undefined)
      return result
    },
  }
}

export type LogGroups = ReturnType<typeof createLogGroups>
