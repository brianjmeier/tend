import { lineBetween, textsOf, type Lists, type Texts } from "../../../../packages/protocol/src/index"
import type { Pulse } from "./pulse"

type Latest = { readonly sequence: number; readonly texts: Texts; readonly lines: Map<Texts | null, Uint8Array> }

const encoder = new TextEncoder()

export const dataLines = (pulse: Pulse, data: () => Lists): ((signal: AbortSignal) => AsyncGenerator<Uint8Array>) => {
  let latest: Latest | null = null

  const latestAt = (sequence: number): Latest => {
    if (latest === null || latest.sequence < sequence) latest = { sequence, texts: textsOf(data()), lines: new Map() }
    return latest
  }

  const lineFrom = (now: Latest, sent: Texts | null): Uint8Array => {
    const kept = now.lines.get(sent)
    if (kept !== undefined) return kept
    const line = encoder.encode(`${lineBetween(sent, now.texts, now.sequence)}\n`)
    now.lines.set(sent, line)
    return line
  }

  return async function* (signal) {
    let sent: Texts | null = null
    let seen: number | null = pulse.sequence()
    while (seen !== null) {
      const now = latestAt(seen)
      yield lineFrom(now, sent)
      sent = now.texts
      seen = await pulse.after(now.sequence, signal)
    }
  }
}
