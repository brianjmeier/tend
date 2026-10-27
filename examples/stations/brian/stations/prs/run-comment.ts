import type { InferActionInput } from "tend"

import { claimMarker, short, type Head } from "./facts"
import type { Verdict } from "./memory"

export const LEAVES = { done: "🌿", underway: "🌱", experiment: "🍃", stopped: "🍂", mutation: "🍁", informing: "☘️", wind: "༄" } as const
export const SIGN_OFF = `${LEAVES.wind}${LEAVES.experiment}${LEAVES.stopped}`
export const AGENT_LEAVES: readonly string[] = [LEAVES.done, LEAVES.underway, LEAVES.experiment, LEAVES.stopped, LEAVES.mutation, LEAVES.informing]
export const REFUSED_SYMBOLS: readonly string[] = ["🤖", "🪴", "❧", "☘︎", "⸙", "𖧧"]

/** The review backbone, in the order the review-pr skill's Tend mode reports it (its "Report progress" section). */
export const REVIEW_STEPS = [
  "Understand the change",
  "Exercise the changed behavior",
  "Mutation testing",
  "Security boundaries",
  "Independent security review",
  "Leanness review",
  "Architecture and project fit",
  "Write the review",
] as const
const LAST_REVIEW_STEP = REVIEW_STEPS[REVIEW_STEPS.length - 1]

export const LINE_CAP = 200
export const EDIT_EVERY_MS = 30_000
const INDENT = " "

export type RunLane = "review" | "fix"
export type Counts = { caught: number | null; missed: number | null; runs: number | null }
export type Experiment = { kind: string; line: string; symbol: string; counts: Counts }
export type StepState = "todo" | "underway" | "done"
export type Step = { name: string; line: string | null; state: StepState; experiments: Experiment[] }
export type Ending =
  | { kind: "posted"; verdict: Verdict }
  | { kind: "held" }
  | { kind: "pushed"; commit: Head; line: string }
  | { kind: "prepared"; line: string }
  | { kind: "stopped"; why: string }
export type Run = { lane: RunLane; head: Head; steps: Step[]; ending: Ending | null }

export type ProgressCall = {
  step: string
  detail: string | null
  outcome: string | null
  after: string | null
  experiment: { kind: string; line: string; symbol: string | null; counts: Counts } | null
  done: boolean
  finding: boolean
}

export class ProgressRefused extends Error {}

export const capped = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim().replace(/</g, "&lt;")
  return [...flat].length <= LINE_CAP ? flat : `${[...flat].slice(0, LINE_CAP - 1).join("").trimEnd()}…`
}
const leafOf = (symbol: string | null): string => (symbol !== null && AGENT_LEAVES.includes(symbol) ? symbol : LEAVES.experiment)
const sentence = (text: string) => text.replace(/[.\s]+$/, "")

export const freshRun = (lane: RunLane, head: Head): Run => ({
  lane,
  head,
  steps: lane === "review" ? REVIEW_STEPS.map((name) => ({ name, line: null, state: "todo", experiments: [] })) : [],
  ending: null,
})

const sameName = (name: string) => (step: Step) => step.name.toLowerCase() === name.trim().toLowerCase()

const placed = (steps: readonly Step[], step: Step, after: string | null): Step[] => {
  const named = after === null ? -1 : steps.findIndex(sameName(after))
  if (named >= 0) return [...steps.slice(0, named + 1), step, ...steps.slice(named + 1)]
  const last = steps.findIndex(sameName(LAST_REVIEW_STEP))
  return last >= 0 ? [...steps.slice(0, last), step, ...steps.slice(last)] : [...steps, step]
}

const advanced = (step: Step, call: ProgressCall): Step => {
  if (call.experiment !== null) {
    const experiment = { kind: capped(call.experiment.kind), line: capped(call.experiment.line), symbol: leafOf(call.experiment.symbol), counts: call.experiment.counts }
    return { ...step, state: step.state === "todo" ? "underway" : step.state, experiments: [...step.experiments, experiment] }
  }
  const said = call.done ? call.outcome ?? call.detail : call.detail
  return { ...step, state: call.done ? "done" : "underway", line: said === null ? step.line : capped(said) }
}

/** The run after one of its worker's progress calls; a call marked as a finding is refused, since findings wait for the review. */
export const applied = (run: Run, call: ProgressCall): Run => {
  if (call.finding) throw new ProgressRefused("A finding stays in your review until it is posted. Report what you checked and how the experiment came out instead.")
  if (call.step.trim() === "") throw new ProgressRefused("Name the step you are on, such as \"Security boundaries\".")
  const known = run.steps.find(sameName(call.step))
  const step = known ?? { name: capped(call.step), line: null, state: "todo" as const, experiments: [] }
  const steps = known === undefined ? placed(run.steps, step, call.after) : run.steps
  return { ...run, ending: null, steps: steps.map((each) => (each === step ? advanced(each, call) : each)) }
}

const countsOf = ({ caught, missed, runs }: Counts): string => {
  const parts = [
    caught !== null && missed !== null ? `${caught} of ${caught + missed} caught` : null,
    caught !== null && missed === null ? `${caught} caught` : null,
    caught === null && missed !== null ? `${missed} missed` : null,
    runs === null ? null : `${runs} runs`,
  ].filter((part): part is string => part !== null)
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`
}

const STEP_LEAF: Readonly<Record<Exclude<StepState, "todo">, string>> = { done: LEAVES.done, underway: LEAVES.underway }
const stepLine = (step: Step): string => {
  if (step.state === "todo") return `${INDENT} ${step.name}`
  return step.line === null ? `${STEP_LEAF[step.state]} ${step.name}` : `${STEP_LEAF[step.state]} ${step.name}: ${step.line}`
}
const experimentLine = (experiment: Experiment) => `${INDENT}${experiment.symbol} ${experiment.line}${countsOf(experiment.counts)}`

/** The step lines: every step, with its experiments under it; `worked` leaves out the steps still to come. */
export const stepLinesOf = (steps: readonly Step[], worked: boolean): string[] =>
  steps.filter((step) => !worked || step.state !== "todo").flatMap((step) => [stepLine(step), ...step.experiments.map(experimentLine)])

export const voiceOf = (me: string) => `Tend (running as @${me})`

const tallyOf = (run: Run): string => {
  if (run.steps.length === 0) return ""
  const done = run.steps.filter((step) => step.state === "done").length
  const now = [...run.steps].reverse().find((step) => step.state === "underway")
  return `: ${done} of ${run.steps.length} steps done${now === undefined ? "" : `, now on ${now.name}`}`
}

const VERDICT_WORDS: Readonly<Record<Verdict, string>> = { APPROVE: "approves", REQUEST_CHANGES: "asks for changes" }
const RUNNING: Readonly<Record<RunLane, string>> = { review: "is reviewing", fix: "is fixing" }

export const headerOf = (run: Run, me: string): string => {
  const who = voiceOf(me)
  const at = short(run.head)
  const ending = run.ending
  if (ending === null) return `${LEAVES.informing} ${who} ${RUNNING[run.lane]} head ${at}${tallyOf(run)}.`
  switch (ending.kind) {
    case "posted": return `${LEAVES.done} ${who} reviewed head ${at}: the review is posted and ${VERDICT_WORDS[ending.verdict]}.`
    case "held": return `${LEAVES.informing} ${who} reviewed head ${at}: the review is waiting for @${me} to read it.`
    case "pushed": return `${LEAVES.done} ${who} pushed ${short(ending.commit)} on head ${at}: ${sentence(capped(ending.line))}.`
    case "prepared": return `${LEAVES.informing} ${who} prepared a fix on head ${at}, waiting for @${me} to push it: ${sentence(capped(ending.line))}.`
    case "stopped": return `${LEAVES.stopped} ${who} stopped at head ${at}: ${sentence(capped(ending.why))}.`
  }
}

export const fixMarker = (agent: string, head: Head) => `<!-- ${agent}:progress lane=fix head=${head} -->`
/** Whether a comment is a fix run's progress comment: the station's own word, never a sign its fixer moved. */
export const isFixProgress = (body: string) => /^<!--\s*[a-z0-9_-]+:progress lane=fix /.test(body)
export const markerOf = (agent: string, run: Run): string => (run.lane === "review" ? claimMarker(agent, run.head) : fixMarker(agent, run.head))

export const bodyOf = (agent: string, run: Run, me: string): string => {
  const steps = stepLinesOf(run.steps, false)
  return [`${markerOf(agent, run)}\n${headerOf(run, me)}`, ...(steps.length === 0 ? [] : [steps.join("\n")]), SIGN_OFF].join("\n\n")
}

export type CommentWrites = {
  /** Posts an issue comment on the PR and answers its id. */
  post: (pr: number, body: string) => Promise<number>
  /** Replaces a comment's body; `gone` when GitHub no longer has it. */
  edit: (id: number, body: string) => Promise<"edited" | "gone">
}
export type RunCommentsIo = {
  agent: string
  me: string
  now: () => number
  read: () => Promise<string | null>
  write: (text: string) => Promise<void>
  github: CommentWrites
  warn: (line: string) => void
}
/** How a run opens its comment: post a new one, edit the one kept, or keep it off GitHub (a standing claim of ours made before comments were kept). */
export type Opening = "post" | "reuse" | "quiet"
type Kept = { pr: number; id: number | null; isQuiet: boolean; run: Run; shownAt: number; isDirty: boolean }
type At = { number: number; head: Head }

const keyOf = (pr: number, lane: RunLane) => `${pr}:${lane}`
const keptOf = (text: string | null): Map<string, Kept> => {
  if (text === null || text.trim() === "") return new Map()
  const entries = JSON.parse(text) as Kept[]
  return new Map(entries.map((entry) => [keyOf(entry.pr, entry.run.lane), entry]))
}

/** The one progress comment each PR's review or fix run keeps on GitHub: opened when the run starts, edited at most every 30 seconds as its worker reports, and flushed when the run ends. */
export const runCommentsOf = (io: RunCommentsIo) => {
  let kept = new Map<string, Kept>()
  let tail: Promise<unknown> = Promise.resolve()
  const serial = <T,>(work: () => Promise<T>): Promise<T> => {
    const task = tail.then(work)
    tail = task.catch(() => {})
    return task
  }
  const save = () => io.write(JSON.stringify([...kept.values()]))
  const shown = async (entry: Kept): Promise<Kept> => {
    if (entry.isQuiet) return { ...entry, isDirty: false }
    const body = bodyOf(io.agent, entry.run, io.me)
    const edited = entry.id === null ? "gone" : await io.github.edit(entry.id, body)
    const id = edited === "edited" ? entry.id : await io.github.post(entry.pr, body)
    return { ...entry, id, shownAt: io.now(), isDirty: false }
  }
  const shownQuietly = async (entry: Kept): Promise<Kept> => {
    try { return await shown(entry) }
    catch (error) {
      io.warn(`#${entry.pr}'s ${entry.run.lane} progress comment could not be updated: ${error instanceof Error ? error.message : String(error)}`)
      return { ...entry, isDirty: true }
    }
  }
  const put = async (entry: Kept) => {
    kept.set(keyOf(entry.pr, entry.run.lane), entry)
    await save()
  }
  const isDue = (entry: Kept) => io.now() - entry.shownAt >= EDIT_EVERY_MS

  return {
    load: async () => { kept = keptOf(await io.read()) },
    /** Opens the run's comment; a refused post throws, so a review never starts unclaimed. */
    begin: (pr: At, lane: RunLane, opening: Opening) => serial(async () => {
      const standing = kept.get(keyOf(pr.number, lane))
      const entry: Kept = { pr: pr.number, id: opening === "reuse" ? standing?.id ?? null : null, isQuiet: opening === "quiet", run: freshRun(lane, pr.head), shownAt: 0, isDirty: false }
      await put(await shown(entry))
    }),
    /** The comment kept for a run at this head, if any. */
    standing: (pr: number, lane: RunLane): { id: number | null; head: Head } | null => {
      const entry = kept.get(keyOf(pr, lane))
      return entry === undefined ? null : { id: entry.id, head: entry.run.head }
    },
    report: (pr: At, lane: RunLane, call: ProgressCall) => serial(async () => {
      const standing = kept.get(keyOf(pr.number, lane)) ?? { pr: pr.number, id: null, isQuiet: false, run: freshRun(lane, pr.head), shownAt: 0, isDirty: false }
      const next = { ...standing, run: applied(standing.run, call), isDirty: true }
      await put(isDue(next) ? await shownQuietly(next) : next)
    }),
    flush: () => serial(async () => {
      for (const entry of [...kept.values()].filter((each) => each.isDirty && isDue(each))) await put(await shownQuietly(entry))
    }),
    finish: (pr: number, lane: RunLane, ending: Ending) => serial(async () => {
      const standing = kept.get(keyOf(pr, lane))
      if (standing === undefined) return
      await put(await shownQuietly({ ...standing, run: { ...standing.run, ending } }))
    }),
    /** What the review run at this head worked through, for the posted review. */
    checkedOf: (pr: number, head: Head): Step[] => {
      const entry = kept.get(keyOf(pr, "review"))
      return entry === undefined || entry.run.head !== head ? [] : entry.run.steps
    },
  }
}
export type RunComments = ReturnType<typeof runCommentsOf>

export const progressInput = {
  pr: { type: "number", description: "The pull request your review or fix works on." },
  step: { type: "string", description: `The step, by name. A review's steps, in order: ${REVIEW_STEPS.join(" · ")}. Name a new one to add your own; a fix names one step per plan item, plus the tests it ran.` },
  detail: { type: "string", optional: true, description: "One plain line, in your own words, on what you are checking now, such as \"can another workspace read pdf_chunks through RLS?\"." },
  outcome: { type: "string", optional: true, description: "With done: what the step came to, such as \"no: the policy joins on the caller's workspace\", or \"skipped: <why>\"." },
  done: { type: "boolean", optional: true, description: "true when the step ends. Default false: the step is underway." },
  after: { type: "string", optional: true, description: "For a step of your own: the step it follows. Default: before Write the review." },
  experiment: {
    type: "object",
    optional: true,
    description: "One experiment or check under the step: what you tried and what happened.",
    properties: {
      kind: { type: "string", description: "Your own short label, such as fuzzing, mutation testing, race, property test, rerun with seeds." },
      line: { type: "string", description: "Your own sentence on what you tried and what happened." },
      symbol: { type: "string", optional: true, description: "One of 🍃 🍁 🍂 🌿 🌱 ☘️; anything else shows as 🍃. 🍁 suits a mutation run." },
      counts: { type: "object", optional: true, description: "What you counted, shown plainly after the line.", properties: {
        caught: { type: "number", optional: true, description: "Mutants or cases the tests caught." },
        missed: { type: "number", optional: true, description: "Mutants or cases they missed." },
        runs: { type: "number", optional: true, description: "Runs, seeds or reruns." },
      } },
    },
  },
  finding: { type: "boolean", optional: true, description: "Never needed: a finding stays in your review until it is posted, so a call marked true is refused." },
} as const
export type ProgressInput = InferActionInput<typeof progressInput>

export const callOf = (input: ProgressInput): ProgressCall => ({
  step: input.step,
  detail: input.detail ?? null,
  outcome: input.outcome ?? null,
  after: input.after ?? null,
  done: input.done ?? false,
  finding: input.finding ?? false,
  experiment: input.experiment === undefined ? null : {
    kind: input.experiment.kind,
    line: input.experiment.line,
    symbol: input.experiment.symbol ?? null,
    counts: { caught: input.experiment.counts?.caught ?? null, missed: input.experiment.counts?.missed ?? null, runs: input.experiment.counts?.runs ?? null },
  },
})
