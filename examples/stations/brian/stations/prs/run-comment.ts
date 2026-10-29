import type { InferActionInput } from "tend"

import { claimMarker, short, type Head } from "./facts"
import type { Verdict } from "./memory"

export const LEAVES = { done: "🌿", underway: "🌱", experiment: "🍃", stopped: "🍂", mutation: "🍁", informing: "☘️", wind: "༄" } as const
export const SIGN_OFFS: readonly string[] = ["༄🍃", "༄🍂🍃", "🍃༄🍂", "༄˖°🍂", "༄🍃🍂"]
export const LOADING_PHRASES: readonly string[] = [
  "turning over the diff",
  "following the threads",
  "listening to the tests",
  "tracing the roots",
  "reading between the lines",
  "walking the paths",
  "sifting through the changes",
  "watching the checks settle",
  "raking through the commits",
  "looking under the leaves",
  "following the grain",
  "turning the soil",
]
export const CLOSING_VERBS: readonly string[] = ["drift", "wander", "float", "blow", "rustle", "flutter", "tumble", "sway", "scatter", "whirl", "twirl", "glide", "spin", "sail"]
export const AGENT_LEAVES: readonly string[] = [LEAVES.experiment, LEAVES.mutation, LEAVES.stopped]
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
const seedOf = (text: string): number => [...text].reduce((hash, char) => Math.imul(hash ^ char.codePointAt(0)!, 16_777_619) >>> 0, 2_166_136_261)
/** The loading phrase for this edit of a comment at this head: the same edit always reads the same, and the next edit never repeats it. */
export const phraseOf = (head: Head, edit: number): string => LOADING_PHRASES[(seedOf(head) + edit) % LOADING_PHRASES.length]!
/** The sign-off one comment carries, the same each time it renders. */
export const signOffOf = (comment: string): string => SIGN_OFFS[seedOf(comment) % SIGN_OFFS.length]!
/** The goodbye a finished comment ends with, the same each time it renders. */
export const closingOf = (comment: string): string => `Bye for now, I'll ${CLOSING_VERBS[seedOf(`${comment}:away`) % CLOSING_VERBS.length]!} away ${signOffOf(comment)}`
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

const MUTATION_STEP = REVIEW_STEPS[2]
const NOT_RERUN = /^(?:skipped|not rerun)\s*[:,—-]\s*(.+)$/i
const UNCHANGED = /^unchanged (since .+)$/i
const STOPPED = /^stopped\s*[:,—-]\s*(.+)$/i
const NOTED = /^(.*?)\s*\(([^()]+)\)$/

type NotRerun = { reason: string; name: string }
const notRerunOf = (step: Step): NotRerun | null => {
  if (step.state !== "done" || step.line === null) return null
  const unchanged = step.line.match(UNCHANGED)
  const said = unchanged === null ? step.line.match(NOT_RERUN)?.[1] : `nothing changed ${unchanged[1]}`
  if (said === undefined) return null
  const noted = sentence(said).match(NOTED)
  const reason = noted === null ? sentence(said) : noted[1]!
  const name = `${step.name.charAt(0).toLowerCase()}${step.name.slice(1)}`
  return { reason, name: noted === null ? name : `${name} (${noted[2]})` }
}
const notRerunLines = (steps: readonly Step[]): string[] => {
  const byReason = new Map<string, string[]>()
  for (const step of steps.map(notRerunOf).filter((each): each is NotRerun => each !== null)) byReason.set(step.reason, [...(byReason.get(step.reason) ?? []), step.name])
  return [...byReason].map(([reason, names]) => `Not rerun, ${reason}: ${names.join(", ")}.`)
}

const stepLine = (step: Step): string => {
  const stopped = step.state === "done" ? step.line?.match(STOPPED) ?? null : null
  if (stopped !== null) return `${LEAVES.stopped} ${step.name} stopped: ${stopped[1]}`
  const said = step.line === null ? step.name : `${step.name}: ${step.line}`
  return step.state === "done" && step.name === MUTATION_STEP ? `${LEAVES.mutation} ${said}` : said
}
const experimentLine = (experiment: Experiment) => `${experiment.symbol} ${experiment.line}${countsOf(experiment.counts)}`
const isShown = (step: Step) => step.state !== "todo" && notRerunOf(step) === null && !(step.state === "done" && step.name === LAST_REVIEW_STEP)

/** The step lines of the steps worked so far, each with its experiments under it, and the steps not rerun folded into one line per reason. */
export const stepLinesOf = (steps: readonly Step[]): string[] => [
  ...steps.filter(isShown).flatMap((step) => [stepLine(step), ...step.experiments.map(experimentLine)]),
  ...notRerunLines(steps),
]

export const VOICE = "Tend"

const tallyOf = (run: Run): string => {
  if (run.steps.length === 0) return ""
  const done = run.steps.filter((step) => step.state === "done").length
  return ` · ${done} of ${run.steps.length} steps`
}

const VERDICT_WORDS: Readonly<Record<Verdict, string>> = { APPROVE: "approves", REQUEST_CHANGES: "asks for changes" }

/** The comment's first line after its marker; `edit` counts the comment's edits, so a running header's phrase moves on with each one. */
export const headerOf = (run: Run, me: string, edit: number): string => {
  const at = short(run.head)
  const ending = run.ending
  if (ending === null) return `${LEAVES.underway} ${VOICE} is ${phraseOf(run.head, edit)} in head ${at}${tallyOf(run)}`
  switch (ending.kind) {
    case "posted": return `${LEAVES.done} ${VOICE} reviewed head ${at} and ${VERDICT_WORDS[ending.verdict]}.`
    case "held": return `${LEAVES.informing} ${VOICE} reviewed head ${at}: the review is waiting for @${me} to read it.`
    case "pushed": return `${LEAVES.done} ${VOICE} pushed ${short(ending.commit)} on head ${at}: ${sentence(capped(ending.line))}.`
    case "prepared": return `${LEAVES.informing} ${VOICE} prepared a fix on head ${at}, waiting for @${me} to push it: ${sentence(capped(ending.line))}.`
    case "stopped": return `${LEAVES.stopped} ${VOICE} stopped at head ${at}: ${sentence(capped(ending.why))}.`
  }
}

export const fixMarker = (agent: string, head: Head) => `<!-- ${agent}:progress lane=fix head=${head} -->`
/** Whether a comment is a fix run's progress comment: the station's own word, never a sign its fixer moved. */
export const isFixProgress = (body: string) => /^<!--\s*[a-z0-9_-]+:progress lane=fix /.test(body)
export const markerOf = (agent: string, run: Run): string => (run.lane === "review" ? claimMarker(agent, run.head) : fixMarker(agent, run.head))

export const bodyOf = (agent: string, run: Run, me: string, edit: number): string => {
  const marker = markerOf(agent, run)
  const steps = stepLinesOf(run.steps)
  const closing = run.ending === null ? [] : [closingOf(marker)]
  return [`${marker}\n${headerOf(run, me, edit)}`, ...(steps.length === 0 ? [] : [steps.join("\n")]), ...closing].join("\n\n")
}

export type CommentWrites = {
  /** Posts an issue comment on the PR and answers its id. */
  post: (pr: number, body: string) => Promise<number>
  /** Replaces a comment's body; `gone` when GitHub no longer has it. */
  edit: (id: number, body: string) => Promise<"edited" | "gone">
  /** Deletes a comment; `gone` when GitHub no longer has it. */
  remove: (id: number) => Promise<"deleted" | "gone">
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
type Kept = { pr: number; id: number | null; isQuiet: boolean; isRetired: boolean; run: Run; shownAt: number; isDirty: boolean; edits: number }
type At = { number: number; head: Head }

const keyOf = (pr: number, lane: RunLane) => `${pr}:${lane}`
const keptOf = (text: string | null): Map<string, Kept> => {
  if (text === null || text.trim() === "") return new Map()
  const entries = JSON.parse(text) as (Omit<Kept, "edits" | "isRetired"> & { edits?: number; isRetired?: boolean })[]
  return new Map(entries.map((entry) => [keyOf(entry.pr, entry.run.lane), { ...entry, edits: entry.edits ?? 0, isRetired: entry.isRetired ?? false }]))
}

/** The one progress comment each PR's review or fix run keeps on GitHub: opened when the run starts, edited at most every 30 seconds as its worker reports, and flushed when the run ends; a review's is deleted once its review posts, since the review carries the same steps, and stays retired at that head so nothing reposts it. */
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
    const body = bodyOf(io.agent, entry.run, io.me, entry.edits)
    const edited = entry.id === null ? "gone" : await io.github.edit(entry.id, body)
    const id = edited === "edited" ? entry.id : await io.github.post(entry.pr, body)
    return { ...entry, id, shownAt: io.now(), isDirty: false, edits: entry.edits + 1 }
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
  const retired = async (entry: Kept) => {
    await put({ ...entry, id: null, isRetired: true, isDirty: false })
    if (entry.isQuiet || entry.id === null) return
    try {
      if (await io.github.remove(entry.id) === "gone") io.warn(`#${entry.pr}'s review progress comment ${entry.id} was already gone from GitHub when its review posted.`)
    } catch (error) {
      io.warn(`#${entry.pr}'s review progress comment ${entry.id} could not be deleted after its review posted: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return {
    load: async () => { kept = keptOf(await io.read()) },
    /** Opens the run's comment; a refused post throws, so a review never starts unclaimed. */
    begin: (pr: At, lane: RunLane, opening: Opening) => serial(async () => {
      const standing = kept.get(keyOf(pr.number, lane))
      const entry: Kept = { pr: pr.number, id: opening === "reuse" ? standing?.id ?? null : null, isQuiet: opening === "quiet", isRetired: false, run: freshRun(lane, pr.head), shownAt: 0, isDirty: false, edits: standing?.edits ?? 0 }
      await put(await shown(entry))
    }),
    /** The comment kept for a run at this head, if any. */
    standing: (pr: number, lane: RunLane): { id: number | null; head: Head } | null => {
      const entry = kept.get(keyOf(pr, lane))
      return entry === undefined || entry.isRetired ? null : { id: entry.id, head: entry.run.head }
    },
    report: (pr: At, lane: RunLane, call: ProgressCall) => serial(async () => {
      const standing = kept.get(keyOf(pr.number, lane)) ?? { pr: pr.number, id: null, isQuiet: false, isRetired: false, run: freshRun(lane, pr.head), shownAt: 0, isDirty: false, edits: 0 }
      if (standing.isRetired && standing.run.head === pr.head) return
      const next = { ...standing, run: applied(standing.run, call), isDirty: true }
      await put(isDue(next) ? await shownQuietly(next) : next)
    }),
    flush: () => serial(async () => {
      for (const entry of [...kept.values()].filter((each) => each.isDirty && isDue(each))) await put(await shownQuietly(entry))
    }),
    finish: (pr: number, lane: RunLane, ending: Ending) => serial(async () => {
      const standing = kept.get(keyOf(pr, lane))
      if (standing === undefined || standing.isRetired) return
      if (lane === "review" && ending.kind === "posted") return retired(standing)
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
  outcome: { type: "string", optional: true, description: "With done: what the step came to, such as \"no: the policy joins on the caller's workspace\"; \"not rerun: <why> (<what it found last time>)\" or \"skipped: <why>\" folds the step into one line with the others that share its why; \"stopped: <why>\" when it could not finish." },
  done: { type: "boolean", optional: true, description: "true when the step ends. Default false: the step is underway." },
  after: { type: "string", optional: true, description: "For a step of your own: the step it follows. Default: before Write the review." },
  experiment: {
    type: "object",
    optional: true,
    description: "One experiment or check under the step: what you tried and what happened.",
    properties: {
      kind: { type: "string", description: "Your own short label, such as fuzzing, mutation testing, race, property test, rerun with seeds." },
      line: { type: "string", description: "Your own sentence on what you tried and what happened." },
      symbol: { type: "string", optional: true, description: "🍃 for an experiment you ran (the default), 🍁 for a mutation result, 🍂 for one that stopped; anything else shows as 🍃." },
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
