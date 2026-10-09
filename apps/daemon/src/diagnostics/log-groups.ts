import type { LogGroup } from "../../../../packages/tend/src/index"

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
  const groups = new Map<string, LogGroup>()
  let tail: Promise<unknown> = Promise.resolve()

  const take = (entry: Entry): void => {
    const kind = kindOf(entry.level, entry.message)
    if (kind === null) return
    const key = `${kind}\n${shapeOf(entry.message)}`
    const held = groups.get(key)
    groups.set(key, held === undefined
      ? { key, kind, message: entry.message, detail: entry.detail, count: 1, firstAt: entry.at, lastAt: entry.at }
      : { ...held, message: entry.message, detail: entry.detail.length > 0 ? entry.detail : held.detail, count: held.count + 1, lastAt: entry.at })
  }

  const scan = async (): Promise<readonly LogGroup[]> => {
    const stat = await options.file.stat(options.path)
    if (stat === null) return [...groups.values()]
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
    return [...groups.values()]
  }

  return {
    read: (): Promise<readonly LogGroup[]> => {
      const result = tail.then(scan)
      tail = result.then(() => undefined, () => undefined)
      return result
    },
  }
}

export type LogGroups = ReturnType<typeof createLogGroups>
