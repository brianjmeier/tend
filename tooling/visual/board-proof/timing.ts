/** Frame timing, measured in the page: for every input the board receives,
 *  the time from the event to the moment the frame that answers it has done
 *  its work, and every long task the PerformanceObserver reports. The
 *  sampler is installed before the page's own scripts run; `summarize`
 *  turns what it gathered into the p50/p95 a scenario prints.
 *
 *  The moment is taken in a task queued from the animation frame after the
 *  input, with `performance.now()`. Chromium delivers a pointermove aligned
 *  to the frame, so the frame's own timestamp (the rAF argument) precedes
 *  the handler; and what React schedules from the handler (its Scheduler
 *  posts a message) runs as a task after that frame, before the one queued
 *  here — so a stamp taken there stands after the handler, after the
 *  frame's style, layout and paint, and after the render the input asked
 *  for. Nothing is clamped: a gap that reads negative is a bug to see. */

export type TimingSample = {
  /** The input's type: pointermove, keydown, touchmove, wheel… */
  readonly type: string
  /** Milliseconds from the event's timestamp to the end of the frame's work after it. */
  readonly toPaint: number
}

export type LongTask = { readonly start: number; readonly duration: number }

export type TimingRecord = {
  readonly samples: readonly TimingSample[]
  readonly longTasks: readonly LongTask[]
}

export type TimingSummary = {
  readonly inputs: number
  /** Event-to-paint milliseconds at the median and the 95th percentile; 0 with no input. */
  readonly p50: number
  readonly p95: number
  readonly max: number
  readonly longTasks: number
  /** All long tasks' milliseconds together, and the longest one. */
  readonly longTaskMs: number
  readonly worstTaskMs: number
}

declare global {
  interface Window {
    __boardProofTiming?: { samples: TimingSample[]; longTasks: LongTask[] }
  }
}

/** The window's part: runs in the page (through `page.addInitScript`), so
 *  it names only what a browser has and nothing from this module. Each
 *  input is answered by one animation frame; every input that landed
 *  before that frame shares its stamp. Returns the uninstall, for a test
 *  that shares its window with others. */
export const installTimingInPage = (): (() => void) => {
  const record: { samples: TimingSample[]; longTasks: LongTask[] } = { samples: [], longTasks: [] }
  window.__boardProofTiming = record
  let pending: Array<{ type: string; at: number }> = []
  let frameAsked = false
  const channel = new MessageChannel()
  const afterFrame = (run: () => void): void => {
    channel.port1.onmessage = () => run()
    channel.port2.postMessage(null)
  }
  const onInput = (event: Event) => {
    pending.push({ type: event.type, at: event.timeStamp })
    if (frameAsked) return
    frameAsked = true
    requestAnimationFrame(() => {
      afterFrame(() => {
        frameAsked = false
        const done = performance.now()
        const answered = pending
        pending = []
        for (const input of answered) record.samples.push({ type: input.type, toPaint: done - input.at })
      })
    })
  }
  const types = ["pointerdown", "pointermove", "pointerup", "touchstart", "touchmove", "touchend", "keydown", "wheel"]
  for (const type of types) window.addEventListener(type, onInput, { capture: true, passive: true })
  let observer: PerformanceObserver | null = null
  try {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) record.longTasks.push({ start: entry.startTime, duration: entry.duration })
    })
    observer.observe({ entryTypes: ["longtask"] })
  } catch {
    /* A browser without the long-task entry type still measures frames. */
  }
  return () => {
    for (const type of types) window.removeEventListener(type, onInput, { capture: true })
    observer?.disconnect()
    channel.port1.close()
    channel.port2.close()
    if (window.__boardProofTiming === record) delete window.__boardProofTiming
  }
}

/** Also runs in the page: hands over what was gathered and starts afresh. */
export const takeTimingFromPage = (): TimingRecord => {
  const record = window.__boardProofTiming
  if (record === undefined) return { samples: [], longTasks: [] }
  return { samples: record.samples.splice(0), longTasks: record.longTasks.splice(0) }
}

const percentile = (sorted: readonly number[], p: number): number => {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)
  return sorted[Math.max(0, index)]!
}

const tenths = (n: number): number => Math.round(n * 10) / 10

export const summarizeTiming = (record: TimingRecord): TimingSummary => {
  const sorted = record.samples.map((sample) => sample.toPaint).sort((a, b) => a - b)
  const durations = record.longTasks.map((task) => task.duration)
  return {
    inputs: sorted.length,
    p50: tenths(percentile(sorted, 0.5)),
    p95: tenths(percentile(sorted, 0.95)),
    max: tenths(sorted.length === 0 ? 0 : sorted[sorted.length - 1]!),
    longTasks: durations.length,
    longTaskMs: tenths(durations.reduce((sum, d) => sum + d, 0)),
    worstTaskMs: tenths(durations.length === 0 ? 0 : Math.max(...durations)),
  }
}

/** One line for the run's log: `inputs 412 · to paint p50 8.3 ms p95 17.1 ms max 41.0 ms · long tasks 2 (63.0 ms, worst 52.0 ms)`. */
export const describeTiming = (summary: TimingSummary): string =>
  `inputs ${summary.inputs} · to paint p50 ${summary.p50} ms p95 ${summary.p95} ms max ${summary.max} ms · long tasks ${summary.longTasks} (${summary.longTaskMs} ms, worst ${summary.worstTaskMs} ms)`
