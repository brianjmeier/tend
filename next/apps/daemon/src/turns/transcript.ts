import { at, decodeWith, SEGMENT_BYTES, struct, transcriptRow, type At, type Cursor, type Cut, type PersonLine, type Row, type TranscriptPage, type TranscriptRow, type WholePart, type WholeSegment } from "../../../../packages/protocol/src/index"
import { FileError, type Clock, type Files } from "../../../../packages/world/src/index"

export type { Cursor, PersonLine, Row, TranscriptPage } from "../../../../packages/protocol/src/index"

export type TurnRow = TranscriptRow

export const PAGE = 50

export const WHOLES_BYTES = 256 * 1024 * 1024

type Stored = { readonly at: At; readonly row: TurnRow }

const stored = struct<Stored>({ at, row: transcriptRow })

export const rowLine = (at: At, row: TurnRow): string => `${JSON.stringify({ at, row })}\n`

export const stampOf = (clock: Clock): At => new Date(clock.now()).toISOString()

export type Whole = { readonly part: WholePart; readonly text: string }

export type Kept = { readonly row: TurnRow; readonly wholes: readonly Whole[] }

export type WholeRead = { readonly kind: "read"; readonly segment: WholeSegment } | { readonly kind: "refused"; readonly why: string }

export type Transcript = {
  append(rows: readonly TurnRow[]): Promise<readonly Row[]>
  keep(rows: readonly Kept[]): Promise<readonly Row[]>
  whole(n: number, part: WholePart, from: number): Promise<WholeRead>
  dropWholes(): Promise<void>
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

const cutOf = (row: TurnRow, part: WholePart): Cut | null => {
  if (part === "words" && row.kind === "thinking") return row.cut
  if (part === "output" && row.kind === "tool") return row.cut
  if (part === "summary" && row.kind === "compacted" && row.summary.kind === "said") return row.summary.cut
  return null
}

const PARTS: readonly WholePart[] = ["words", "output", "summary"]

type Held = { readonly n: number; readonly part: WholePart; readonly bytes: number }

const startsCharacter = (bytes: Uint8Array, at: number): boolean => at >= bytes.length || ((bytes[at] ?? 0) & 0xc0) !== 0x80

const segmentOf = (bytes: Uint8Array, from: number): WholeSegment => {
  let end = Math.min(bytes.length, from + SEGMENT_BYTES)
  while (end > from && !startsCharacter(bytes, end)) end -= 1
  return { text: new TextDecoder().decode(bytes.subarray(from, end)), next: end < bytes.length ? end : null }
}

const linesOf = (bytes: Uint8Array): string[] => new TextDecoder().decode(bytes).split("\n").filter((line) => line !== "")

export const transcript = (files: Files, clock: Clock, path: string, wholesBytes: number): Transcript => {
  const wholes = `${path.slice(0, path.lastIndexOf("/"))}/whole`
  const wholeAt = (n: number, part: WholePart): string => `${wholes}/${n}.${part}`
  const lines: string[] = []
  const decoded = new Map<number, Row>()
  let held: Held[] | null = null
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

  const heldOf = (name: string): readonly Held[] => {
    const [row, part] = name.slice(name.lastIndexOf("/") + 1).split(".")
    const n = Number(row)
    const known = PARTS.find((one) => one === part) ?? null
    if (known === null || !Number.isSafeInteger(n) || n < 0 || n >= lines.length) return []
    const cut = cutOf(rowAt(n).row, known)
    return cut !== null && cut.kind === "cut" && cut.rest.kind === "kept" ? [{ n, part: known, bytes: cut.rest.bytes }] : []
  }

  const heldNow = async (): Promise<Held[]> => {
    if (held !== null) return held
    const names = await files.list(wholes).catch((error: unknown) => {
      if (error instanceof FileError && error.kind === "missing") return []
      throw error
    })
    held = names.flatMap(heldOf).sort((a, b) => a.n - b.n)
    return held
  }

  const lettingGo = async (before: number): Promise<void> => {
    const all = await heldNow()
    let total = all.reduce((sum, one) => sum + one.bytes, 0)
    while (total > wholesBytes && all.length > 0 && all[0]!.n < before) {
      const oldest = all.shift()!
      await files.remove(wholeAt(oldest.n, oldest.part))
      total -= oldest.bytes
    }
  }

  const keep = async (kept: readonly Kept[]): Promise<readonly Row[]> => {
    await load()
    if (kept.length === 0) return []
    const rows = kept.map((one) => one.row)
    const stamp = stampOf(clock)
    const added = rows.map((row) => rowLine(stamp, row))
    const first = lines.length
    const made = rows.map((row, offset): Row => ({ n: first + offset, at: stamp, row }))
    if (kept.some((one) => one.wholes.length > 0)) {
      const all = await heldNow()
      for (const [offset, one] of kept.entries()) {
        for (const whole of one.wholes) {
          const bytes = new TextEncoder().encode(whole.text)
          await files.writePrivate(wholeAt(first + offset, whole.part), bytes)
          all.push({ n: first + offset, part: whole.part, bytes: bytes.length })
        }
      }
      await lettingGo(first)
    }
    for (const row of made) decoded.set(row.n, row)
    lines.push(...added.map((line) => line.slice(0, -1)))
    const bytes = new TextEncoder().encode(added.join(""))
    const write = written.then(() => files.appendPrivate(path, bytes))
    written = write.catch(() => undefined)
    await write
    return made
  }

  const append = (rows: readonly TurnRow[]): Promise<readonly Row[]> => keep(rows.map((row) => ({ row, wholes: [] })))

  const whole = async (n: number, part: WholePart, from: number): Promise<WholeRead> => {
    await load()
    if (n >= lines.length) return { kind: "refused", why: `this conversation has no row ${n}` }
    const cut = cutOf(rowAt(n).row, part)
    if (cut === null || cut.kind === "whole") return { kind: "refused", why: `row ${n} has no ${part} that was cut, so there is nothing more to read` }
    if (cut.rest.kind === "lost") return { kind: "refused", why: `row ${n}'s ${part} was cut for good: ${cut.rest.why}` }
    const bytes = await files.read(wholeAt(n, part)).catch((error: unknown) => {
      if (error instanceof FileError && error.kind === "missing") return null
      throw error
    })
    if (bytes === null) return { kind: "refused", why: `the whole of row ${n}'s ${part} is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over` }
    if (from > bytes.length || !startsCharacter(bytes, from)) return { kind: "refused", why: `byte ${from} is not where a character of row ${n}'s ${part} starts` }
    return { kind: "read", segment: segmentOf(bytes, from) }
  }

  const dropWholes = async (): Promise<void> => {
    await files.remove(wholes)
    held = []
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

  return { append, keep, whole, dropWholes, page, personLines, rows }
}
