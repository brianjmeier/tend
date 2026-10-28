import * as jsc from "bun:jsc"

export type SampledFrame = { name: string; sourceURL?: string | null; line: number }
export type SampledTrace = { frames: readonly SampledFrame[] }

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

export const hottestFrameOf = (traces: readonly SampledTrace[]): string | null => {
  const counts = new Map<string, number>()
  let hottest: string | null = null
  let most = 0
  for (const trace of traces) {
    const frame = describe(trace)
    if (frame === null) continue
    const count = (counts.get(frame) ?? 0) + 1
    counts.set(frame, count)
    if (count > most) { most = count; hottest = frame }
  }
  return hottest
}

export const NO_CPU_SAMPLE = (): string | null => null

type SamplingProfiler = {
  startSamplingProfiler(): void
  samplingProfilerStackTraces(): { traces: SampledTrace[] }
}

export const sampleMainThread = (): (() => string | null) => {
  const profiler = jsc as unknown as SamplingProfiler
  profiler.startSamplingProfiler()
  profiler.samplingProfilerStackTraces()
  return () => hottestFrameOf(profiler.samplingProfilerStackTraces().traces)
}
