import { CONVERSATION_RENDERER_HISTORY_BYTES, ConversationReadFailure, sameConversationTimeline, type ConversationPage, type ConversationPageEntry, type ConversationTimeline } from "../../../protocol/src/conversation-pages"

type Segment = { page: ConversationPage; messages: unknown[]; revision: number; bytes: number; touched: number }
export type HistoryRow = { metadata: ConversationPageEntry; message: unknown; revision: number }
export type HistoryNavigation = { before: string | null; after: string | null; gaps: Array<{ afterKey: string; cursor: string }> }

/** Loaded coverage is separate from current controls and transient paint. Each
 * retained segment keeps both refill boundaries, even when another is evicted. */
export const createConversationHistory = ({ maxBytes = CONVERSATION_RENDERER_HISTORY_BYTES }: { maxBytes?: number } = {}) => {
  let segments: Segment[] = []; let timeline: ConversationTimeline | undefined
  let visible = new Set<string>(); let clock = 0
  const utf8 = new TextEncoder()
  const bytesOf = (value: unknown) => utf8.encode(JSON.stringify(value)).byteLength
  const rows = (): HistoryRow[] => {
    const held = new Map<string, HistoryRow>()
    for (const segment of segments) segment.page.entries.forEach((metadata, n) => {
      const previous = held.get(metadata.key)
      if (!previous || previous.revision <= segment.revision) held.set(metadata.key, { metadata, message: segment.messages[n], revision: segment.revision })
    })
    return [...held.values()].sort((a, b) => a.metadata.order - b.metadata.order)
  }
  const merge = (page: ConversationPage, messages: unknown[], revision: number): boolean => {
    const changed = timeline !== undefined && !sameConversationTimeline(timeline, page.timeline)
    if (changed && page.mode !== "recent") throw new ConversationReadFailure("stale-cursor", "The conversation changed while history was loading")
    if (page.entries.length !== messages.length || page.entries.some((entry, n) => entry.order !== page.start + n) || page.end - page.start !== messages.length) throw new Error("Invalid conversation page coverage")
    const previous = changed ? [] : segments
    const next: Segment = { page, messages, revision, bytes: bytesOf({ page, messages }) * 6, touched: ++clock }
    // Reserve six times the UTF-8 wire footprint for UTF-16 source strings,
    // derived text, stable-row serialization and object bookkeeping.
    // Keep disjoint coverage: a sliding baseline replaces overlapping rows,
    // rather than retaining another complete copy protected by the same pin.
    // Cursors at a cut come from the replacing page's exact opaque boundary.
    const subtract = (item: Segment, replacement: Segment): Segment[] => {
      const left = Math.max(item.page.start, replacement.page.start)
      const right = Math.min(item.page.end, replacement.page.end)
      if (left >= right) return [item]
      const part = (start: number, end: number): Segment => {
        const from = start - item.page.start, to = end - item.page.start
        const partPage = { ...item.page, start, end, entries: item.page.entries.slice(from, to),
          before: start === item.page.start ? item.page.before : replacement.page.after,
          after: end === item.page.end ? item.page.after : replacement.page.before }
        const partMessages = item.messages.slice(from, to)
        return { ...item, page: partPage, messages: partMessages, bytes: bytesOf({ page: partPage, messages: partMessages }) * 6 }
      }
      return [ ...(item.page.start < left ? [part(item.page.start, left)] : []),
        ...(right < item.page.end ? [part(right, item.page.end)] : []) ]
    }
    let incoming = [next]
    const kept = previous.flatMap(item => {
      if (item.revision <= revision) return subtract(item, next)
      incoming = incoming.flatMap(part => subtract(part, item))
      return [item]
    })
    let candidates = [...kept, ...incoming]
    const latest = candidates.filter(item => item.page.mode === "recent").sort((a, b) => b.revision - a.revision || b.touched - a.touched)[0]
    let bytes = candidates.reduce((sum, item) => sum + item.bytes, 0)
    while (bytes > maxBytes) {
      const victim = candidates.filter(item => item !== latest && !incoming.includes(item) && !item.page.entries.some(entry => visible.has(entry.key))).sort((a, b) => a.touched - b.touched)[0]
      if (!victim) throw new ConversationReadFailure("resource-limit", "The visible history fills its memory budget. Show a smaller range before loading more.")
      candidates = candidates.filter(item => item !== victim); bytes -= victim.bytes
    }
    segments = candidates; timeline = page.timeline
    return changed
  }
  return {
    merge, rows,
    timeline: () => timeline,
    byteLength: () => segments.reduce((sum, item) => sum + item.bytes, 0),
    pin: (keys: readonly string[]) => { visible = new Set(keys); for (const item of segments) if (item.page.entries.some(entry => visible.has(entry.key))) item.touched = ++clock },
    clear: () => { segments = []; timeline = undefined; visible.clear() },
    navigation: (): HistoryNavigation => {
      const ordered = [...segments].sort((a, b) => a.page.start - b.page.start || a.page.end - b.page.end)
      if (!ordered.length) return { before: null, after: null, gaps: [] }
      let edge = ordered[0]!.page; const before = edge.before; const gaps: HistoryNavigation["gaps"] = []
      for (const item of ordered.slice(1)) {
        if (item.page.start > edge.end && edge.after && edge.entries.at(-1)) gaps.push({ afterKey: edge.entries.at(-1)!.key, cursor: edge.after })
        if (item.page.end > edge.end) edge = item.page
      }
      return { before, after: edge.after, gaps }
    },
  }
}
