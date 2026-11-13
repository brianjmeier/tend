import * as jsc from "bun:jsc"

export type SampledFrame = { name: string; sourceURL?: string | null; line: number }
export type SampledTrace = { frames: readonly SampledFrame[] }
export type HotFrame = { frame: string; samples: number }

const HOT_FRAMES = 3
const START_UP_MS = 60_000
const AFTER_BLOCK_MS = 60_000
const SAMPLE_INTERVAL_US = 10_000
const TRACES_READ = 300

const placeOf = (frame: SampledFrame): string | null => {
  if (!frame.sourceURL || frame.line <= 0 || frame.line >= 4_294_967_295) return null
  const file = frame.sourceURL.split("/").at(-1) ?? frame.sourceURL
  return `${frame.name || "(anonymous)"} (${file}:${frame.line})`
}

const describe = (trace: SampledTrace): string | null => {
  const leaf = trace.frames[0]
  if (leaf === undefined) return null
  const placed = trace.frames.map(placeOf).find((place) => place !== null)
  if (placed === undefined) return leaf.name || null
  if (placeOf(leaf) !== null || !leaf.name) return placed
  return `${leaf.name} in ${placed}`
}

export const hottestFramesOf = (traces: readonly SampledTrace[]): HotFrame[] => {
  const counts = new Map<string, number>()
  for (const trace of traces) {
    const frame = describe(trace)
    if (frame !== null) counts.set(frame, (counts.get(frame) ?? 0) + 1)
  }
  return [...counts]
    .sort((left, right) => right[1] - left[1])
    .slice(0, HOT_FRAMES)
    .map(([frame, samples]) => ({ frame, samples }))
}

export type SamplingProfiler = {
  start(): void
  stop(): void
  traces(): readonly SampledTrace[]
}

export type MainThreadSampler = {
  sampling(): boolean
  beat(): void
  hottestFrames(): readonly HotFrame[]
  blocked(): void
  closedMinute(busy: boolean): void
}

export const NOT_SAMPLED: MainThreadSampler = {
  sampling: () => false,
  beat: () => {},
  hottestFrames: () => [],
  blocked: () => {},
  closedMinute: () => {},
}

export const sampleWindows = (options: {
  clock: { now(): number }
  profiler: SamplingProfiler
  alwaysOn: boolean
}): MainThreadSampler => {
  const { clock, profiler, alwaysOn } = options
  let until = alwaysOn ? Infinity : clock.now() + START_UP_MS
  let running = true
  let busy = false
  profiler.start()
  const beat = (): void => {
    if (!running || busy || clock.now() < until) return
    running = false
    profiler.stop()
  }
  const start = (): void => {
    if (running) return
    running = true
    profiler.start()
  }
  return {
    sampling: () => running,
    beat,
    hottestFrames: () => {
      if (!running) return []
      const frames = hottestFramesOf(profiler.traces().slice(-TRACES_READ))
      beat()
      return frames
    },
    blocked: () => {
      until = Math.max(until, clock.now() + AFTER_BLOCK_MS)
      start()
    },
    closedMinute: (closedBusy) => {
      busy = closedBusy
      if (busy) start()
      else beat()
    },
  }
}

type JscProfiling = {
  profile(work: () => Promise<void>, sampleIntervalUs: number): Promise<unknown>
  samplingProfilerStackTraces(): { traces: SampledTrace[] }
}

export const jscProfiler = (report: (error: unknown) => void): SamplingProfiler => {
  const profiling = jsc as unknown as JscProfiling
  let release: (() => void) | null = null
  return {
    start: () => {
      if (release !== null) return
      const window = Promise.withResolvers<void>()
      release = window.resolve
      profiling.profile(() => window.promise, SAMPLE_INTERVAL_US).catch(report)
    },
    stop: () => {
      profiling.samplingProfilerStackTraces()
      release?.()
      release = null
    },
    traces: () => profiling.samplingProfilerStackTraces().traces,
  }
}
