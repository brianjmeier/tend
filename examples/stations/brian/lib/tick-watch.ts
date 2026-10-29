import type { GitHubLine } from "./github-service"

export type TickWatchIo = {
  readonly now: () => number
  readonly pause: (ms: number, signal: AbortSignal) => Promise<void>
  readonly warn: (line: string) => void
  readonly githubLine: (since: number) => GitHubLine | null
}

export type TickLimits = {
  readonly subjectMs: number
  readonly stepMs: number
  readonly phaseMs: number
  readonly slowPassMs: number
  readonly slowPhaseMs: number
}

export const TICK_LIMITS: TickLimits = { subjectMs: 45_000, stepMs: 30_000, phaseMs: 180_000, slowPassMs: 30_000, slowPhaseMs: 10_000 }

export class PhaseOverran extends Error {
  constructor(readonly phase: string, readonly ms: number, readonly step: string | null, why: string) {
    super(`${phase}${step === null ? "" : ` (at ${step})`} waited past ${Math.round(ms / 1000)} s${why}, so this pass stopped there; the next pass tries again.`)
    this.name = "PhaseOverran"
  }
}

export type PassWatch = {
  readonly phase: <A>(name: string, work: () => Promise<A>) => Promise<A>
  readonly subject: (label: string, work: () => Promise<void>) => Promise<void>
  readonly step: <A>(label: string, work: () => Promise<A>) => Promise<A>
  readonly attempt: <A>(label: string, work: () => Promise<A>) => Promise<Attempted<A>>
}

export type Attempted<A> = { readonly kind: "done"; readonly value: A } | { readonly kind: "skipped" }
const SKIPPED: Attempted<never> = { kind: "skipped" }

type Timed = { readonly name: string; readonly ms: number }
type Overrun = { readonly kind: "overran" }
const OVERRAN: Overrun = { kind: "overran" }

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`
const wholeSeconds = (ms: number): string => `${Math.round(ms / 1000)} s`
const callsText = (count: number): string => `${count} GitHub ${count === 1 ? "call" : "calls"}`
const whyOf = (line: GitHubLine | null): string => {
  if (line === null) return ""
  if (line.waitedMs >= line.answeringMs) return `: it waited ${wholeSeconds(line.waitedMs)} in line behind ${callsText(line.behind)}`
  return `: GitHub was slow, taking ${wholeSeconds(line.answeringMs)} to answer`
}
const timedText = (timed: readonly Timed[]): string => timed.map((each) => `${each.name} ${seconds(each.ms)}`).join(", ")

export const tickWatch = (name: string, io: TickWatchIo, limits: TickLimits = TICK_LIMITS) => {
  let began = io.now()
  let phases: Timed[] = []
  let subjects: Timed[] = []
  const phasesNow: string[] = []
  const subjectsNow: string[] = []
  const stepsNow: { readonly label: string; readonly at: number }[] = []
  const why = (label: string | undefined, since: number): string => (label !== undefined && /\bGitHub\b/.test(label) ? whyOf(io.githubLine(since)) : "")

  const within = async <A>(ms: number, work: () => Promise<A>): Promise<A | Overrun> => {
    const stop = new AbortController()
    const deadline = io.now() + ms
    const never = () => new Promise<never>(() => {})
    const overran = io.pause(ms, stop.signal).then(() => (io.now() >= deadline ? OVERRAN : never()), never)
    try { return await Promise.race([work(), overran]) }
    finally { stop.abort() }
  }

  const phase = async <A>(phaseName: string, work: () => Promise<A>): Promise<A> => {
    const at = io.now()
    phasesNow.push(phaseName)
    try {
      const result = await within(limits.phaseMs, work)
      const inside = stepsNow.at(-1)
      if (result === OVERRAN) throw new PhaseOverran(phaseName, limits.phaseMs, inside?.label ?? null, why(inside?.label, inside?.at ?? at))
      return result as A
    }
    finally {
      phasesNow.splice(phasesNow.lastIndexOf(phaseName), 1)
      phases.push({ name: phaseName, ms: io.now() - at })
    }
  }

  const subject = async (label: string, work: () => Promise<void>): Promise<void> => {
    const at = io.now()
    const during = phasesNow.at(-1) ?? name
    subjectsNow.push(label)
    try {
      const result = await within(limits.subjectMs, work)
      if (result === OVERRAN) io.warn(`${label} was skipped this pass: ${during} waited on it past ${seconds(limits.subjectMs)}.`)
    }
    finally {
      subjectsNow.splice(subjectsNow.lastIndexOf(label), 1)
      subjects.push({ name: label, ms: io.now() - at })
    }
  }

  const stepping = async <A>(label: string, work: (at: number) => Promise<A>): Promise<A> => {
    const entry = { label, at: io.now() }
    stepsNow.push(entry)
    try { return await work(entry.at) }
    finally { stepsNow.splice(stepsNow.lastIndexOf(entry), 1) }
  }

  const step = <A>(label: string, work: () => Promise<A>): Promise<A> => stepping(label, async (at) => {
    const during = phasesNow.at(-1) ?? name
    const running = work()
    const result = await within(limits.stepMs, () => running)
    if (result !== OVERRAN) return result as A
    io.warn(`${during}: ${label} waited past ${wholeSeconds(limits.stepMs)}${why(label, at)}.`)
    return running
  })

  const attempt = <A>(label: string, work: () => Promise<A>): Promise<Attempted<A>> => stepping(label, async (at) => {
    const during = phasesNow.at(-1) ?? name
    const result = await within(limits.subjectMs, work)
    if (result !== OVERRAN) return { kind: "done", value: result as A }
    io.warn(`${during}: ${label} waited past ${wholeSeconds(limits.subjectMs)}${why(label, at)}, so it was skipped this pass; the next pass tries it again.`)
    return SKIPPED
  })

  const begin = () => {
    began = io.now()
    phases = []
    subjects = []
  }

  const end = () => {
    const ms = io.now() - began
    const slowPhases = phases.filter((each) => each.ms > limits.slowPhaseMs)
    if (ms <= limits.slowPassMs && slowPhases.length === 0) return
    const byTime = (all: readonly Timed[]) => [...all].sort((a, b) => b.ms - a.ms).slice(0, 5)
    const slowest = byTime(subjects)
    io.warn(`${name} took ${seconds(ms)}; slowest phases: ${timedText(byTime(phases))}${slowest.length === 0 ? "" : `; slowest pull requests: ${timedText(slowest)}`}.`)
  }

  const where = (): string => {
    const at = phasesNow.at(-1)
    const on = subjectsNow.at(-1)
    const inside = stepsNow.at(-1)?.label
    return `${name}${at === undefined ? "" : `, in ${at}`}${on === undefined ? "" : `, on ${on}`}${inside === undefined ? "" : `, at ${inside}`}`
  }

  const watched = async <A>(work: () => Promise<A>): Promise<A> => {
    begin()
    try { return await work() }
    finally { end() }
  }

  return { phase, subject, step, attempt, where, watched } satisfies PassWatch & Record<string, unknown>
}

export type TickWatch = ReturnType<typeof tickWatch>

export const UNWATCHED: PassWatch = {
  phase: (_name, work) => work(),
  subject: (_label, work) => work(),
  step: (_label, work) => work(),
  attempt: async (_label, work) => ({ kind: "done", value: await work() }),
}
