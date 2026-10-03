
export type TimingSample = {
  readonly type: string
  readonly toPaint: number
}

export type LongTask = { readonly start: number; readonly duration: number }

export type TimingRecord = {
  readonly samples: readonly TimingSample[]
  readonly longTasks: readonly LongTask[]
}

export type TimingSummary = {
  readonly inputs: number
  readonly p50: number
  readonly p95: number
  readonly max: number
  readonly longTasks: number
  readonly longTaskMs: number
  readonly worstTaskMs: number
}

declare global {
  interface Window {
    __boardProofTiming?: { samples: TimingSample[]; longTasks: LongTask[] }
  }
}

export type FrameSource = {
  readonly frame: (run: () => void) => void
  readonly afterFrame: (run: () => void) => void
}

export const installTimingInPage = (frames?: FrameSource): (() => void) => {
  const record: { samples: TimingSample[]; longTasks: LongTask[] } = { samples: [], longTasks: [] }
  window.__boardProofTiming = record
  type Input = { type: string; at: number }
  let waiting: Input[] = []
  let committed: Input[] = []
  let frameAsked = false
  let changed = false
  const changes = new MutationObserver(() => {
    changed = true
  })
  changes.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  const channel = frames === undefined ? new MessageChannel() : null
  const source: FrameSource = frames ?? {
    frame: (run) => {
      requestAnimationFrame(() => run())
    },
    afterFrame: (run) => {
      channel!.port1.onmessage = () => run()
      channel!.port2.postMessage(null)
    },
  }
  const askFrame = (): void => {
    if (frameAsked) return
    frameAsked = true
    source.frame(() => {
      changes.takeRecords()
      changed = false
      source.afterFrame(() => {
        frameAsked = false
        const done = performance.now()
        const changedAfterFrame = changed || changes.takeRecords().length > 0
        changed = false
        const painted = committed
        committed = []
        if (changedAfterFrame) committed = waiting
        else painted.push(...waiting)
        waiting = []
        for (const input of painted) record.samples.push({ type: input.type, toPaint: done - input.at })
        if (committed.length > 0) askFrame()
      })
    })
  }
  const onInput = (event: Event) => {
    waiting.push({ type: event.type, at: event.timeStamp })
    askFrame()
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
  }
  return () => {
    for (const type of types) window.removeEventListener(type, onInput, { capture: true })
    observer?.disconnect()
    changes.disconnect()
    channel?.port1.close()
    channel?.port2.close()
    if (window.__boardProofTiming === record) delete window.__boardProofTiming
  }
}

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

export const describeTiming = (summary: TimingSummary): string =>
  `inputs ${summary.inputs} · to paint p50 ${summary.p50} ms p95 ${summary.p95} ms max ${summary.max} ms · long tasks ${summary.longTasks} (${summary.longTaskMs} ms, worst ${summary.worstTaskMs} ms)`
