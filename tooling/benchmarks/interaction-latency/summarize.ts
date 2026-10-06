import { readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import type { Sample } from "./browser-probe"

type Capture = {
  scenarios: { name: string; sampleIds: string[]; screenshot: string }[]
  blockers: unknown[]
  browser: string
  mode: string
  viewport: { width: number; height: number }
  probe: { samples: Sample[]; longTasks: unknown[]; eventTimings: { duration: number }[] }
}

const source = resolve(Bun.argv[2] ?? "samples.json")
const capture = JSON.parse(await readFile(source, "utf8")) as Capture
const round = (value: number) => Math.round(value * 100) / 100
const stats = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) throw new Error("An audited scenario has no samples")
  return { p50: round(sorted[Math.ceil(sorted.length * .5) - 1]!),
    p95: sorted.length < 10 ? null : round(sorted[Math.ceil(sorted.length * .95) - 1]!), max: round(sorted.at(-1)!) }
}
const rows = capture.scenarios.map(scenario => {
  const samples = capture.probe.samples.filter(sample => scenario.sampleIds.includes(sample.id))
  const feedback = stats(samples.map(sample => sample.feedbackMs))
  const nextFrame = stats(samples.map(sample => sample.nextFrameMs))
  return { name: scenario.name, n: samples.length, feedback, nextFrame,
    inputDelay: stats(samples.map(sample => sample.inputDelayMs)),
    handlerToFeedback: stats(samples.map(sample => sample.handlerToFeedbackMs)),
    feedbackBudgetMiss: samples.some(sample => sample.feedbackMs >= 16),
    nextFrameBudgetMiss: samples.some(sample => sample.nextFrameMs >= 16) }
})
const summary = { budgetMs: 16, source: "samples.json", browser: capture.browser, mode: capture.mode, viewport: capture.viewport,
  blockers: capture.blockers, rows, samples: capture.probe.samples,
  longTaskCount: capture.probe.longTasks.length,
  eventTiming: { count: capture.probe.eventTimings.length, maximumDuration: Math.max(0, ...capture.probe.eventTimings.map(entry => entry.duration)) },
  notes: ["DOM feedback and next requestAnimationFrame are separate metrics; neither establishes compositor paint time.",
    "p95 requires at least 10 samples; smaller samples are smoke measurements.",
    "Normal production React disables Profiler duration callbacks; null reactMs is unavailable, not zero.",
    "Event Timing contains all observed events, is quantized, and is not an INP score for these named actions."] }
const destination = join(dirname(source), "summary.json")
await writeFile(destination, JSON.stringify(summary, null, 2) + "\n")
console.log(destination)
for (const row of rows) console.log(`${row.name}: n=${row.n}, feedback max=${row.feedback.max}ms, next frame max=${row.nextFrame.max}ms`)
