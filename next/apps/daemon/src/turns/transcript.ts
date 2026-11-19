import { at, decodeWith, struct, transcriptRow, type At, type Cursor, type PersonLine, type Row, type TranscriptPage, type TranscriptRow } from "../../../../packages/protocol/src/index"
import { FileError, type Clock, type Files } from "../../../../packages/world/src/index"

export type { Cursor, PersonLine, Row, TranscriptPage } from "../../../../packages/protocol/src/index"

export type TurnRow = TranscriptRow

export const PAGE = 50

type Stored = { readonly at: At; readonly row: TurnRow }

const stored = struct<Stored>({ at, row: transcriptRow })

export const rowLine = (at: At, row: TurnRow): string => `${JSON.stringify({ at, row })}\n`

export const stampOf = (clock: Clock): At => new Date(clock.now()).toISOString()

export type Transcript = {
  append(rows: readonly TurnRow[]): Promise<readonly Row[]>
  page(at: Cursor | null): Promise<TranscriptPage>
  personLines(): Promise<readonly PersonLine[]>
  rows(): Promise<readonly TurnRow[]>
}

const spanOf = (cursor: Cursor | null, total: number): readonly [number, number] => {
  if (cursor === null) return [Math.max(0, total - PAGE), total]
  if (cursor.kind === "before") {
    const to = Math.min(cursor.row, total)
    return [Math.max(0, to - PAGE), to]
  }
  const from = Math.min(cursor.row + 1, total)
  return [from, Math.min(from + PAGE, total)]
}

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

const linesOf = (bytes: Uint8Array): string[] => new TextDecoder().decode(bytes).split("\n").filter((line) => line !== "")

export const transcript = (files: Files, clock: Clock, path: string): Transcript => {
  const lines: string[] = []
  const decoded = new Map<number, Row>()
  let loaded: Promise<void> | null = null
  let written: Promise<void> = Promise.resolve()

  const load = (): Promise<void> => {
    loaded ??= files.read(path).then(
      (bytes) => { lines.push(...linesOf(bytes)) },
      (error: unknown) => {
        if (error instanceof FileError && error.kind === "missing") return
        loaded = null
        throw error
      },
    )
    return loaded
  }

  const rowAt = (n: number): Row => {
    const known = decoded.get(n)
    if (known !== undefined) return known
    const read = decodeWith(stored, parsed(lines[n] ?? ""))
    const made: Row = read.kind === "decoded"
      ? { n, ...read.value }
      : { n, at: stampOf(clock), row: { kind: "note", words: "This row could not be read.", detail: read.why } }
    decoded.set(n, made)
    return made
  }

  const append = async (rows: readonly TurnRow[]): Promise<readonly Row[]> => {
    await load()
    if (rows.length === 0) return []
    const stamp = stampOf(clock)
    const added = rows.map((row) => rowLine(stamp, row))
    const made = rows.map((row, offset): Row => ({ n: lines.length + offset, at: stamp, row }))
    for (const row of made) decoded.set(row.n, row)
    lines.push(...added.map((line) => line.slice(0, -1)))
    const bytes = new TextEncoder().encode(added.join(""))
    const write = written.then(() => files.appendPrivate(path, bytes))
    written = write.catch(() => undefined)
    await write
    return made
  }

  const page = async (cursor: Cursor | null): Promise<TranscriptPage> => {
    await load()
    const [from, to] = spanOf(cursor, lines.length)
    const rows = Array.from({ length: to - from }, (_, offset) => rowAt(from + offset))
    return {
      rows,
      older: from > 0 ? { kind: "before", row: from } : null,
      newer: to < lines.length ? { kind: "after", row: to - 1 } : null,
    }
  }

  const personLines = async (): Promise<readonly PersonLine[]> => {
    await load()
    const found: PersonLine[] = []
    let answered: string | null = null
    for (let n = 0; n < lines.length; n += 1) {
      const { row, at: when } = rowAt(n)
      if (row.kind === "agent" && row.words.trim() !== "") answered = row.words
      if (row.kind === "person") {
        found.push({ line: row.words, answered, at: when })
        answered = null
      }
    }
    return found
  }

  const rows = async (): Promise<readonly TurnRow[]> => {
    await load()
    return Array.from({ length: lines.length }, (_, n) => rowAt(n).row)
  }

  return { append, page, personLines, rows }
}
