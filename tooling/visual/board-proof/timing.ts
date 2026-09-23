/** Frame timing, measured in the page: for every input the board receives,
 *  the time from the event to the moment the frame that shows its answer
 *  has done its work, and every long task the PerformanceObserver reports.
 *  The sampler is installed before the page's own scripts run; `summarize`
 *  turns what it gathered into the p50/p95 a scenario prints.
 *
 *  The moment is taken with `performance.now()` in a task queued from an
 *  animation frame, and which frame is decided by watching the DOM. An
 *  input's frame — the first after it — paints what its handler changed.
 *  What React schedules from the handler (its Scheduler posts a message)
 *  is a task that runs after that frame has painted: the DOM change it
 *  commits is on screen only with the next frame. So a mutation observer
 *  says whether the DOM changed between the frame's callbacks and the
 *  task after it; when it did, the inputs the frame answered wait for the
 *  next frame and are stamped after that one. A stamp is a task after a
 *  frame, so it also carries the tasks that ran before it — the render of
 *  the next input in a continuous stream — and never stands before the
 *  paint. A change made by another frame callback of the same frame reads
 *  as one made after it, which costs those inputs one frame more, never
 *  less. Nothing is clamped: a gap that reads negative is a bug to see. */

export type TimingSample = {
  /** The input's type: pointermove, keydown, touchmove, wheel… */
  readonly type: string
  /** Milliseconds from the event's timestamp to the end of the frame that painted its answer. */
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

/** Where the frames come from: the browser's animation frame and a task
 *  queued after it, unless a test plays the loop by hand. */
export type FrameSource = {
  readonly frame: (run: () => void) => void
  readonly afterFrame: (run: () => void) => void
}

/** The window's part: runs in the page (through `page.addInitScript`), so
 *  it names only what a browser has and nothing from this module. Every
 *  input that landed before a frame shares that frame's answer: the
 *  frame itself when the DOM did not change after it, the next frame when
 *  it did. Returns the uninstall, for a test that shares its window with
 *  others. */
export const installTimingInPage = (frames?: FrameSource): (() => void) => {
  const record: { samples: TimingSample[]; longTasks: LongTask[] } = { samples: [], longTasks: [] }
  window.__boardProofTiming = record
  type Input = { type: string; at: number }
  /* Inputs that have had no frame yet, and inputs whose frame passed and
     whose answer was committed to the DOM after it, painted by the next. */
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
      /* What changed up to here is painted by this frame. */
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
    /* A browser without the long-task entry type still measures frames. */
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
