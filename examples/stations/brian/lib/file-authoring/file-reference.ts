import { createHash } from 'node:crypto'
import type { FileReference, RootReader } from './rooted-read'
// Lines are 1-based; columns are 0-based UTF-16 code units, excluding CRLF.
// Ranges are start-inclusive/end-exclusive. The 500-line bound includes both
// endpoint lines, including an empty final line. BOM remains an ordinary column.
export type Position = { line: number; column: number }
export type Selection = { start: Position; end: Position }
export const EXCERPT_LIMIT = 32 * 1024
export const LINE_LIMIT = 500
export const revisionOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
// ignoreBOM preserves BOM as a literal code point and thus as a selectable column.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
export function readReference(roots: RootReader, reference: FileReference) {
  const bytes = roots.read(reference)
  return { text: decoder.decode(bytes), revision: revisionOf(bytes) }
}
export function selectExcerpt(source: { text: string }, selection: Selection): Buffer {
  const lines = source.text.split('\n'); const starts: number[] = []; let offset = 0
  for (const line of lines) { starts.push(offset); offset += line.length + 1 }
  const position = (point: Position) => {
    if (!Number.isSafeInteger(point.line) || !Number.isSafeInteger(point.column) || point.line < 1 || point.line > lines.length || point.column < 0) throw new Error('Invalid position')
    const line = lines[point.line - 1]!
    const length = point.line < lines.length && line.endsWith('\r') ? line.length - 1 : line.length
    if (point.column > length) throw new Error('Invalid column')
    const index = starts[point.line - 1]! + point.column
    const previous = source.text.charCodeAt(index - 1); const next = source.text.charCodeAt(index)
    if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) throw new Error('Position splits surrogate pair')
    return index
  }
  const start = position(selection.start); const end = position(selection.end)
  if (end < start) throw new Error('Reversed range')
  if (selection.end.line - selection.start.line + 1 > LINE_LIMIT) throw new Error('Excerpt line limit exceeded')
  const bytes = Buffer.from(source.text.slice(start, end), 'utf8')
  if (bytes.length > EXCERPT_LIMIT) throw new Error('Excerpt byte limit exceeded')
  return bytes
}
