/**
 * Delivery continuation — the authored view for the copy-owned example in
 * this directory (WF-03.1, bounded slice). Copy it with the station; it is
 * yours. It composes the shipped kit only (`tend/kit`, ledger 116) and reads
 * public facts only: the region's own props (`draw`, `sessions`, `stage`,
 * `dispatch`) and the runtime the shell wraps a region in.
 *
 * What it shows, and what it refuses to say:
 *
 * - The map is STATION-LOCAL. `RegionProps`, `DeskProps` and
 *   `useStationView` carry this station's sessions and nothing else, so the
 *   configured destination is a node whose current workers are "not
 *   observed from this view". No cross-station fetch is invented.
 * - `activationReceipt` is a historical accepted-load record.
 *   `source.retained` is a filesystem existence read. `children[].status` is
 *   the authored claim/setup record. `children[].result` is unreviewed
 *   text. None of them is printed as current readiness, activity or
 *   completion, and no word here says "ready" or "complete".
 * - A child whose recorded session id is not among the current sessions is
 *   "not on this board · location unknown from here" — never "moved",
 *   never "finished". The same session identity joins the claim to a
 *   current row when it IS here.
 * - Sessions come from the props, not from `draw.sessions`: the snapshot is
 *   the current truth, the loop's copy can be a pass behind.
 * - Pause and Resume are the declared `pause`/`resume` actions. Each press
 *   is offered exactly when the station the shell hands `useStationView`
 *   declares that action by name — Pause on `pause`, Resume on `resume`,
 *   each on its own. `admission` in the draw is a reading, never the
 *   authority for a control: a declared press stands with no admission
 *   drawn, and no press stands on admission alone. A draw without
 *   `admission` says "unknown", never "running". Pause closes local
 *   admission and REQUESTS abort; its answer is printed per target as
 *   acceptance beside observed transcript status, never as "stopped" or
 *   "settled". Resume reopens admission and prompts, revives and restarts
 *   nothing. Redirect is not implemented and gets no control. `move` moves
 *   the authenticated worker and gets no user press. `report` belongs to
 *   the accepted child alone.
 * - Admission knowledge is ordered by generation, not by arrival: every
 *   Pause and every Resume opens a fresh generation, so the higher number
 *   is the newer reading. A late answer or an older loop draw never
 *   regresses a newer reading, and an answer the view cannot read invents
 *   no success.
 *
 * The accessible list ("List") and the map ("Map") are two renderings of
 * ONE derived model (`modelOf`), so they cannot disagree.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"
import {
  Chip,
  Confirm,
  EmptyState,
  Icon,
  IntakeField,
  IntakeInput,
  IntakeText,
  Menu,
  Plate,
  Press,
  Refusal,
  RegionIntake,
  Row,
  STATE_WORD,
  Segmented,
  StateDot,
  StateWord,
  ageOf,
  cx,
  sessionKey,
  sessionOfKey,
  useStationView,
  useNow,
  useControls,
  useDismiss,
  useSessionAffordances,
  type StationPresenter,
  type DeskProps,
  type DotState,
  type LifeState,
  type MenuItem,
  type RegionProps,
  type SessionOpening,
} from "tend/kit"

import type { ChildClaim, DeliveryDraw } from "./types"

/* ————— the model: one derivation both renderings read ————— */

export type Worker = RegionProps<DeliveryDraw>["sessions"][number]
type Receipt = NonNullable<DeliveryDraw["activationReceipt"]>

/** Where an authored child's recorded session stands, as far as THIS view
 *  can see. `elsewhere` is not "moved": it is "not among the current
 *  sessions here", which a removed session also satisfies. */
export type Place = "here" | "elsewhere" | "unrecorded"

export type Origin =
  | { readonly kind: "user" }
  | { readonly kind: "session"; readonly id: string; readonly session: Worker | undefined }

export type ChildFacts = {
  readonly claim: ChildClaim
  readonly session: Worker | undefined
  readonly place: Place
  readonly origin: Origin
}

export type DestinationFacts = {
  /** The canonical destination name from the receipt, or the source
   *  directory's last segment while no receipt is recorded. */
  readonly name: string
  readonly stationId: string | null
  readonly directory: string | null
  /** `source.retained`: a filesystem read, never activation or ownership. */
  readonly sourceOnDisk: boolean | null
  readonly receipt: Receipt | null
}

/** This example's local admission reading: which generation is open or
 *  closed for its authored spawn/create/move. It says nothing about any
 *  conversation's settlement or about workflow-global state. */
export type Admission = { readonly mode: "running" | "paused"; readonly generation: number }

export type DeliveryModel = {
  readonly stationId: string
  /** The current sessions of this station — the snapshot's truth. */
  readonly workers: readonly Worker[]
  readonly children: readonly ChildFacts[]
  /** Present only in the configured originating station (the draw carries
   *  `source` exactly then). */
  readonly destination: DestinationFacts | null
  readonly originating: boolean
  /** The draw's own admission reading; null when the draw carries none (an
   *  older loop pass, or a copy without the admission control). */
  readonly admission: Admission | null
}

export const PLACE_WORD: Readonly<Record<Place, string>> = {
  here: "on this board",
  elsewhere: "not on this board · location unknown from here",
  unrecorded: "no session identity recorded",
}

/** `children[].status` is the authored acceptance/setup record. */
export const CLAIM_WORD: Readonly<Record<ChildClaim["status"], string>> = {
  pending: "claim pending · setup unfinished",
  spawned: "claim accepted · setup recorded",
}

export const NOT_OBSERVED = "Current workers there are not observed from this view."
export const RECEIPT_IS_HISTORY = "historical · not a sign the destination is active now"
export const REPORT_IS_UNREVIEWED = "reported (unreviewed)"
export const NOT_IMPLEMENTED = "Redirect is not implemented in this example and is not offered."

/** A session's life state from its public facts — this view's own reading,
 *  not the shell's `sessionState` (which a view cannot import). */
export const lifeOf = (session: {
  readonly alive: boolean
  readonly conversation?: { readonly status: string; readonly pendingRequests: number }
}): LifeState => {
  if (!session.alive) return "resting"
  const talk = session.conversation
  if (talk === undefined) return "settled"
  if (talk.status === "stopping") return "stopping"
  if (talk.pendingRequests > 0 || talk.status === "waiting") return "needs"
  if (talk.status === "running" || talk.status === "compacting") return "working"
  if (talk.status === "exited") return "resting"
  if (talk.status === "failed") return "broken"
  return "settled"
}

const lastSegment = (path: string): string => {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0)
  return parts[parts.length - 1] ?? path
}

export const modelOf = (draw: DeliveryDraw | null, sessions: readonly Worker[], stationId: string): DeliveryModel => {
  const byId = new Map(sessions.map((session) => [session.id, session] as const))
  const children: ChildFacts[] = (draw?.children ?? []).map((claim) => {
    const session = claim.sessionId === undefined ? undefined : byId.get(claim.sessionId)
    const place: Place = claim.sessionId === undefined ? "unrecorded" : session === undefined ? "elsewhere" : "here"
    const origin: Origin =
      claim.originSessionId === null
        ? { kind: "user" }
        : { kind: "session", id: claim.originSessionId, session: byId.get(claim.originSessionId) }
    return { claim, session, place, origin }
  })
  const source = draw?.source ?? null
  const receipt = draw?.activationReceipt ?? null
  const destination: DestinationFacts | null =
    source === null && receipt === null
      ? null
      : {
          name: receipt?.destinationName ?? (source === null ? "destination" : lastSegment(source.directory)),
          stationId: receipt?.stationId ?? null,
          directory: source?.directory ?? null,
          sourceOnDisk: source === null ? null : source.retained,
          receipt,
        }
  return {
    stationId: draw?.stationId ?? stationId,
    workers: sessions,
    children,
    destination,
    originating: source !== null,
    admission: admissionOf(draw?.admission),
  }
}

/** One current session in the map's tree: its canonical claim (if it is an
 *  authored child), its depth, the current sessions it called for, and
 *  the claims it called for whose session is not here. */
export type SessionTree = {
  readonly session: Worker
  readonly claim: ChildFacts | undefined
  readonly depth: number
  readonly children: readonly SessionTree[]
  readonly lines: readonly ChildFacts[]
}

/**
 * The current sessions as a forest, each session placed EXACTLY once.
 * Authored edges are records, not a guarantee: a session may be recorded
 * by several claims (duplicate or conflicting edges) and records can loop.
 * So: one canonical parent per session — the first claim recording it,
 * when that claim's caller is a different current session; a visited set,
 * so a loop never recurses past a session already placed; and every
 * session no root reaches (a pure cycle) stands as a root of its own. The
 * recursion is bounded by the number of sessions.
 */
export const forestOf = (model: DeliveryModel): readonly SessionTree[] => {
  const claimBySession = new Map<string, ChildFacts>()
  for (const child of model.children) {
    if (child.session !== undefined && !claimBySession.has(child.session.id)) claimBySession.set(child.session.id, child)
  }
  const parentOf = (id: string): string | null => {
    const claim = claimBySession.get(id)
    return claim !== undefined && claim.origin.kind === "session" && claim.origin.session !== undefined && claim.origin.id !== id ? claim.origin.id : null
  }
  const placed = new Set<string>()
  const build = (session: Worker, depth: number): SessionTree => {
    placed.add(session.id)
    const children: SessionTree[] = []
    for (const candidate of model.workers) {
      if (!placed.has(candidate.id) && parentOf(candidate.id) === session.id) children.push(build(candidate, depth + 1))
    }
    const lines = model.children.filter((child) => child.place !== "here" && child.origin.kind === "session" && child.origin.id === session.id)
    return { session, claim: claimBySession.get(session.id), depth, children, lines }
  }
  const forest: SessionTree[] = []
  for (const session of model.workers) if (parentOf(session.id) === null) forest.push(build(session, 0))
  for (const session of model.workers) if (!placed.has(session.id)) forest.push(build(session, 0))
  return forest
}

/** The desk key a session row opens: the kit's own spelling now that every
 *  way into a session opens its desk (DK-09). Re-exported because this
 *  view's tests name it. */
export { sessionKey }

const originWord = (origin: Origin): string =>
  origin.kind === "user" ? "from user" : `from ${origin.session?.displayName ?? origin.id}${origin.session === undefined ? " (not on this board)" : ""}`

const receiptWords = (receipt: Receipt): string =>
  `activation accepted · ${receipt.activation.machine} · revision ${receipt.activation.revision} · view ${receipt.viewStatus}`

/* ————— admission: Pause and Resume, read defensively ————— */

export const ADMISSION_WORD: Readonly<Record<Admission["mode"], string>> = {
  running: "admission running",
  paused: "admission paused",
}
export const ADMISSION_UNKNOWN = "admission unknown · this draw does not report it · not assumed running"
export const ADMISSION_GOVERNS = "governs spawn, create and move here · says nothing about conversation settlement"
export const ABORT_WORD = {
  accepted: "abort accepted · a request, not a stop",
  refused: "abort refused",
  unknown: "abort acceptance not reported",
} as const
export const STILL_RUNNING = "still running when observed"
export const TRANSCRIPT_NOT_REPORTED = "transcript status not reported"
export const NO_TARGETS = "no conversation was targeted · nothing was aborted"
export const PAUSE_UNREADABLE = "Pause answered without readable per-target results · nothing is assumed aborted"
export const RESUME_UNREADABLE = "Resume answered without a readable admission · admission not assumed reopened"
export const RESUME_TAIL = "No conversation was prompted, revived or restarted."
export const CURRENT_ADMISSION = "current admission"
export const CLAIMS_NOT_READ = "claim records not read"
export const PAUSE_PENDING = "Pause requested · waiting for the answer"
export const RESUME_PENDING = "Resume requested · waiting for the answer"

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const wordOf = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null)
const numberOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null)

/** An admission reading from any answer or draw; null unless both the mode
 *  and the generation are readable. */
export const admissionOf = (value: unknown): Admission | null => {
  if (!isRecord(value)) return null
  const generation = numberOf(value.generation)
  return (value.mode === "running" || value.mode === "paused") && generation !== null ? { mode: value.mode, generation } : null
}

/**
 * The newer of two admission readings. Every Pause and every Resume opens
 * a fresh generation, so the higher generation is the newer reading; the
 * same generation is the same reading and keeps what was held — no
 * transition is invented inside a generation. Order-independent, so a late
 * answer or an older loop draw can never overwrite a newer reading.
 */
export const newerAdmission = (held: Admission | null, candidate: Admission | null): Admission | null => {
  if (held === null) return candidate
  if (candidate === null) return held
  return candidate.generation > held.generation ? candidate : held
}

/**
 * The action names the shell's station declares: `board.actions` is an
 * optional readonly array of descriptors (`name`, `title`, `takesInput`,
 * optional `primary`). Absent declares nothing.
 */
export const declaredActionNames = (actions: readonly { readonly name: string }[] | undefined): ReadonlySet<string> =>
  new Set(actions === undefined ? [] : actions.map((action) => action.name))

export type AbortFact = { readonly accepted: true } | { readonly accepted: false; readonly error: string } | { readonly accepted: null }
export type ObservedFact = { readonly status: string; readonly held: boolean | null; readonly epoch: number | null; readonly revision: number | null }
export type TargetOutcome = {
  readonly id: string
  /** Whether the abort REQUEST was accepted — not whether anything stopped. */
  readonly abort: AbortFact
  /** The transcript as observed right after the request, if it was. */
  readonly observed: ObservedFact | null
  readonly observationError: string | null
}
export type PauseFacts = {
  /** False when the answer carried no `sessions` array at all. */
  readonly readable: boolean
  readonly requestedGeneration: number | null
  /** The admission the backend read after its requests, if reported. */
  readonly admission: Admission | null
  readonly targets: readonly TargetOutcome[]
  readonly unreadableTargets: number
  readonly claimObservationError: string | null
}

const targetOf = (value: unknown): TargetOutcome | null => {
  if (!isRecord(value)) return null
  const id = wordOf(value.id)
  if (id === null) return null
  const abortRaw = isRecord(value.abort) ? value.abort : null
  const abort: AbortFact =
    abortRaw?.accepted === true
      ? { accepted: true }
      : abortRaw?.accepted === false
        ? { accepted: false, error: wordOf(abortRaw.error) ?? "refused without a reason" }
        : { accepted: null }
  const observedRaw = isRecord(value.observed) ? value.observed : null
  const status = observedRaw === null ? null : wordOf(observedRaw.status)
  const observed: ObservedFact | null =
    observedRaw === null || status === null
      ? null
      : {
          status,
          held: typeof observedRaw.held === "boolean" ? observedRaw.held : null,
          epoch: numberOf(observedRaw.epoch),
          revision: numberOf(observedRaw.revision),
        }
  return { id, abort, observed, observationError: wordOf(value.observationError) }
}

/** The Pause answer, field by field; nothing missing becomes success. */
export const decodePause = (answer: unknown): PauseFacts => {
  const record = isRecord(answer) ? answer : {}
  const entries = Array.isArray(record.sessions) ? record.sessions : null
  const targets: TargetOutcome[] = []
  let unreadableTargets = 0
  for (const entry of entries ?? []) {
    const target = targetOf(entry)
    if (target === null) unreadableTargets += 1
    else targets.push(target)
  }
  return {
    readable: entries !== null,
    requestedGeneration: numberOf(record.requestedGeneration),
    admission: admissionOf(record.admission),
    targets,
    unreadableTargets,
    claimObservationError: wordOf(record.claimObservationError),
  }
}

/** The Resume answer: its admission, or null when unreadable. */
export const decodeResume = (answer: unknown): Admission | null => admissionOf(isRecord(answer) ? answer.admission : undefined)

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`

const knownWords = (known: Admission | null): string => (known === null ? "admission now unknown" : `admission now ${known.mode} · generation ${known.generation}`)

/** What the admission line says: the newest reading, and when the loop's
 *  own draw is behind it or silent, that too. */
export const admissionWords = (known: Admission | null, drawn: Admission | null): string => {
  if (known === null) return ADMISSION_UNKNOWN
  const head = `${ADMISSION_WORD[known.mode]} · generation ${known.generation}`
  if (drawn !== null && drawn.mode === known.mode && drawn.generation === known.generation) return head
  return `${head} · newer than the loop's draw, which ${drawn === null ? "does not report admission" : `still reports ${drawn.mode} · generation ${drawn.generation}`}`
}

/** Whether a Pause answer describes the admission known now, or history. */
export const standingOf = (facts: PauseFacts, known: Admission | null): string => {
  if (facts.requestedGeneration === null) return `requested generation not reported · not the admission known now · ${knownWords(known)}`
  if (known !== null && known.mode === "paused" && known.generation === facts.requestedGeneration) return CURRENT_ADMISSION
  if (facts.admission === null) return `admission after this Pause not reported · ${knownWords(known)}`
  return `history · ${knownWords(known)}`
}

export const pauseSummary = (facts: PauseFacts): string => {
  const parts = [
    facts.requestedGeneration === null ? "requested generation not reported" : `requested generation ${facts.requestedGeneration}`,
    facts.admission === null ? "admission after the request not reported" : `admission then read ${facts.admission.mode} · generation ${facts.admission.generation}`,
  ]
  if (!facts.readable) parts.push(PAUSE_UNREADABLE)
  else if (facts.targets.length === 0 && facts.unreadableTargets === 0) parts.push(NO_TARGETS)
  else {
    const accepted = facts.targets.filter((target) => target.abort.accepted === true).length
    const refused = facts.targets.filter((target) => target.abort.accepted === false).length
    const unknown = facts.targets.length - accepted - refused
    const observed = facts.targets.filter((target) => target.observed !== null).length
    const unobserved = facts.targets.length - observed
    parts.push(plural(facts.targets.length, "target"), `${accepted} abort accepted`)
    if (refused > 0) parts.push(`${refused} abort refused`)
    if (unknown > 0) parts.push(`${unknown} abort acceptance not reported`)
    parts.push(`${observed} transcript observed`)
    if (unobserved > 0) parts.push(`${unobserved} not observed`)
    if (facts.unreadableTargets > 0) parts.push(`${plural(facts.unreadableTargets, "target entry")} unreadable`)
  }
  return parts.join(" · ")
}

export const abortWords = (abort: AbortFact): string =>
  abort.accepted === true ? ABORT_WORD.accepted : abort.accepted === false ? `${ABORT_WORD.refused} · ${abort.error}` : ABORT_WORD.unknown

export const observedWords = (target: TargetOutcome): string => {
  const error = target.observationError === null ? "" : ` · observation error · ${target.observationError}`
  if (target.observed === null) return target.observationError === null ? TRANSCRIPT_NOT_REPORTED : `transcript not observed${error}`
  const seen = target.observed
  const live = seen.status === "running" || seen.status === "compacting" || seen.status === "stopping" ? ` · ${STILL_RUNNING}` : ""
  return `transcript observed · ${seen.status}${seen.held === true ? " · held" : ""}${seen.epoch === null ? "" : ` · epoch ${seen.epoch}`}${seen.revision === null ? "" : ` · revision ${seen.revision}`}${live}${error}`
}

export const resumeWords = (admission: Admission | null): string =>
  admission === null
    ? RESUME_UNREADABLE
    : admission.mode === "running"
      ? `Admission reopened · running · generation ${admission.generation}. ${RESUME_TAIL}`
      : `Resume answered · admission still paused · generation ${admission.generation}. ${RESUME_TAIL}`

/** One press of Pause or Resume, kept with its own answer. Requests are
 *  numbered per mount, newest first; an answer settles only its own
 *  request, so a late answer can never speak for a newer press. */
type Settled<Facts> = { readonly kind: "answered"; readonly facts: Facts } | { readonly kind: "refused"; readonly reason: string }
type AdmissionRequest<Facts> = { readonly seq: number; readonly state: { readonly kind: "pending" } | Settled<Facts> }
type SettledRequest<Facts> = { readonly seq: number; readonly state: Settled<Facts> }

const settle = <Facts,>(held: readonly AdmissionRequest<Facts>[], seq: number, state: Settled<Facts>): readonly AdmissionRequest<Facts>[] =>
  held.map((request) => (request.seq === seq ? { seq, state } : request))
const settledOf = <Facts,>(held: readonly AdmissionRequest<Facts>[]): readonly SettledRequest<Facts>[] =>
  held.flatMap((request) => (request.state.kind === "pending" ? [] : [{ seq: request.seq, state: request.state }]))
const pendingWords = (verb: "Pause" | "Resume", count: number): string | undefined =>
  count === 0 ? undefined : count === 1 ? (verb === "Pause" ? PAUSE_PENDING : RESUME_PENDING) : `${count} ${verb} requests waiting for answers`
const reasonOf = (failure: unknown, verb: string): string =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : `Tend refused the ${verb}, and did not say why.`

/* ————— the region ————— */

type Mode = "map" | "list"

export default function DeliveryView({ draw, sessions, dispatch, stage }: RegionProps<DeliveryDraw>) {
  const board = useStationView()
  const affordances = useSessionAffordances()
  const model = useMemo(() => modelOf(draw, sessions, board.id), [draw, sessions, board.id])
  const now = useNow()
  const [mode, setMode] = useState<Mode>("map")
  const controls = useControls(dispatch)
  const [confirming, setConfirming] = useState<"create" | "remove" | null>(null)
  /* One request id per mount: a second press is an exact retry, which
     the backend answers with the accepted receipt (frontend-contract). */
  const requestId = useRef(freshRequestId())

  /* The spawn intake (the region's +), fields the action's schema names. */
  const [chunkKey, setChunkKey] = useState("")
  const [brief, setBrief] = useState("")

  /* A row's ⋯ when the shell lends no session menu: the same verbs, ours. */
  const [menu, setMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const insideMenu = useCallback((target: EventTarget | null) => target instanceof Node && menuRef.current?.contains(target) === true, [])
  const closeMenu = useCallback(() => setMenu(null), [])
  useDismiss(menu !== null, insideMenu, closeMenu)

  /* Inline rename through the shipped affordance, when the shell lends it. */
  const [editing, setEditing] = useState<{ readonly id: string; readonly value: string } | null>(null)
  const [renameFailure, setRenameFailure] = useState<string | undefined>()

  /* Pause and Resume: each press is its own numbered request, answered in
     place. The admission known here is the newest reading by generation
     across the draws seen and every answer — never the last to arrive. */
  const requestSeq = useRef(0)
  const [pauses, setPauses] = useState<readonly AdmissionRequest<PauseFacts>[]>([])
  const [resumes, setResumes] = useState<readonly AdmissionRequest<Admission | null>[]>([])
  const [drawnBefore, setDrawnBefore] = useState<Admission | null>(null)
  useEffect(() => {
    setDrawnBefore((held) => newerAdmission(held, model.admission))
  }, [model.admission])
  let known = newerAdmission(drawnBefore, model.admission)
  for (const request of pauses) if (request.state.kind === "answered") known = newerAdmission(known, request.state.facts.admission)
  for (const request of resumes) if (request.state.kind === "answered") known = newerAdmission(known, request.state.facts)
  /* Each press is offered exactly when the shell's station declares that
     action by name. Admission is a reading shown beside them, never the
     authority: a declared press stands with none drawn, and none stands
     on admission alone. */
  const declared = declaredActionNames(board.actions)

  const requestPause = () => {
    const seq = ++requestSeq.current
    setPauses((held) => [{ seq, state: { kind: "pending" } }, ...held])
    void dispatch("pause", {}).then(
      (answer) => setPauses((held) => settle(held, seq, { kind: "answered", facts: decodePause(answer) })),
      (failure: unknown) => setPauses((held) => settle(held, seq, { kind: "refused", reason: reasonOf(failure, "pause") })),
    )
  }
  const requestResume = () => {
    const seq = ++requestSeq.current
    setResumes((held) => [{ seq, state: { kind: "pending" } }, ...held])
    void dispatch("resume", {}).then(
      (answer) => setResumes((held) => settle(held, seq, { kind: "answered", facts: decodeResume(answer) })),
      (failure: unknown) => setResumes((held) => settle(held, seq, { kind: "refused", reason: reasonOf(failure, "resume") })),
    )
  }
  const pendingPauses = pauses.filter((request) => request.state.kind === "pending").length
  const pendingResumes = resumes.filter((request) => request.state.kind === "pending").length
  const settledPauses = settledOf(pauses)
  const settledResumes = settledOf(resumes)
  const newestPause = settledPauses[0]
  const newestResume = settledResumes[0]
  /* The newest refusal stands beside its press; answers stand under it
     (Pause) or beside it (Resume). Older Pause refusals stay listed as
     lines under the press; Resume shows its latest feedback only. */
  const pauseFailure = newestPause?.state.kind === "refused" ? newestPause.state.reason : undefined
  const resumeFailure = newestResume?.state.kind === "refused" ? newestResume.state.reason : undefined
  const resumeNote = pendingResumes > 0 ? pendingWords("Resume", pendingResumes) : newestResume?.state.kind === "answered" ? resumeWords(newestResume.state.facts) : undefined
  const listedPauses = settledPauses.filter((request) => !(request === newestPause && request.state.kind === "refused"))

  const openWorker = (id: string, how: SessionOpening) => {
    if (stage.openSession !== undefined) stage.openSession(id, how)
    else stage.open(sessionKey(id), how)
  }
  const commitRename = () => {
    if (editing === null) return
    const target = board.sessions.find((session) => session.id === editing.id)
    const name = editing.value.trim()
    setEditing(null)
    if (affordances === undefined || target === undefined || name.length === 0 || name === target.displayName) return
    setRenameFailure(undefined)
    void affordances.rename(target, name).catch((failure: unknown) => {
      setRenameFailure(failure instanceof Error && failure.message.length > 0 ? failure.message : "Tend refused the rename, and did not say why.")
    })
  }

  const rowOf = (session: Worker, child: ChildFacts | undefined, nested: boolean): ReactNode => {
    const state = lifeOf(session)
    /* The identity first, then the authored facts (the chunk; a report as
       its unreviewed flag, never its text), then the machine and model. */
    const chips = [
      session.id,
      ...(child === undefined ? [] : [`chunk ${child.claim.key}`]),
      ...(child?.claim.result === undefined ? [] : [REPORT_IS_UNREVIEWED]),
      session.machine,
      ...(session.conversation?.model === undefined ? [] : [session.conversation.model]),
    ]
    const menuOpen = stage.menuFor === session.id || menu?.id === session.id
    return (
      <Row
        key={session.id}
        name={session.displayName.length > 0 ? session.displayName : session.id}
        state={state}
        word={STATE_WORD[state]}
        age={ageOf(session.lastActiveAt ?? session.createdAt, now)}
        chips={chips}
        child={nested}
        menuOpen={menuOpen}
        onOpen={() => openWorker(session.id, "replace")}
        onOpenBeside={() => openWorker(session.id, "beside")}
        {...(affordances === undefined ? {} : { onRename: () => setEditing({ id: session.id, value: session.displayName }) })}
        {...(editing?.id === session.id
          ? {
              editing: {
                value: editing.value,
                onInput: (value: string) => setEditing({ id: session.id, value }),
                onCommit: commitRename,
                onCancel: () => setEditing(null),
              },
            }
          : {})}
        onMore={(event) => {
          if (stage.sessionMenu !== undefined) stage.sessionMenu(session.id, { x: event.clientX, y: event.clientY })
          else setMenu({ id: session.id, x: event.clientX, y: event.clientY })
        }}
      />
    )
  }

  /* Rows: every current session exactly once, filed under its caller when
     that caller is here — to any depth (a child may spawn further
     children; the backend sets no level limit). Claims whose recorded
     session is not here print as quiet lines under their caller, never as
     rows. `forestOf` breaks cycles and duplicate edges so no session hides. */
  const forest = forestOf(model)
  const orphaned = model.children.filter((child) => child.place !== "here" && (child.origin.kind === "user" || child.origin.session === undefined))
  const renderTree = (tree: SessionTree): ReactNode => (
    <div key={tree.session.id} data-worker={tree.session.id} data-depth={tree.depth} className={tree.depth >= 2 ? "pl-[22px]" : undefined}>
      {rowOf(tree.session, tree.claim, tree.depth > 0)}
      {tree.children.map(renderTree)}
      {tree.lines.map((child) => (
        <ClaimLine key={child.claim.key} child={child} nested />
      ))}
    </div>
  )

  const menuItems: readonly MenuItem[] =
    menu === null
      ? []
      : [
          ...(stage.openSession === undefined
            ? []
            : [
                { label: "Open", onSelect: () => { openWorker(menu.id, "replace"); closeMenu() } },
                { label: "Open beside", onSelect: () => { openWorker(menu.id, "beside"); closeMenu() } },
                { label: "Open as tab", onSelect: () => { openWorker(menu.id, "tab"); closeMenu() } },
              ]),
          { label: "Open on desk", onSelect: () => { stage.open(sessionKey(menu.id)); closeMenu() } },
          { label: "Open on desk beside", onSelect: () => { stage.open(sessionKey(menu.id), "beside"); closeMenu() } },
        ]

  const currentNode = (
    <MapNode title={board.title} id={model.stationId} sub={`${model.workers.length} ${model.workers.length === 1 ? "session" : "sessions"} on this board`}>
      {model.workers.length === 0 && orphaned.length === 0 ? (
        <div className="px-3 py-3 text-meta text-muted">No sessions on this board. A station stays meaningful with none.</div>
      ) : null}
      {model.workers.length > 0 ? (
        <div className="px-2 pb-2">
          <Plate label="Sessions here" count={model.workers.length} />
          {forest.map(renderTree)}
        </div>
      ) : null}
      {orphaned.length > 0 ? (
        <div className="px-2 pb-2">
          <Plate label="Authored claims without a session here" count={orphaned.length} />
          {orphaned.map((child) => (
            <ClaimLine key={child.claim.key} child={child} />
          ))}
        </div>
      ) : null}
    </MapNode>
  )

  const destinationNode =
    model.destination === null ? null : (
      <MapNode title={model.destination.name} id={model.destination.stationId ?? "no declared identity recorded"} sub="not observed from here">
        <ul className="m-0 list-none px-3 py-2 text-meta text-muted" aria-label="Destination facts">
          {destinationFacts(model.destination).map((fact) => (
            <li key={fact} className="py-[2px]">
              {fact}
            </li>
          ))}
        </ul>
      </MapNode>
    )

  return (
    <div className="flex flex-col gap-3 px-3 pb-3 pt-2 phone:gap-2 phone:px-0 phone:pt-0" data-delivery-view="">
      <RegionIntake
        label="Spawn child"
        title="Spawn a distinct child"
        submitLabel="Spawn"
        canSubmit={chunkKey.trim().length > 0 && brief.trim().length > 0}
        onSubmit={() =>
          dispatch("spawn", { key: chunkKey.trim(), brief: brief.trim() }).then((answer) => {
            setChunkKey("")
            setBrief("")
            return answer
          })
        }
        onRequest={(prefill) => {
          if (prefill?.prompt !== undefined) setBrief(prefill.prompt)
        }}
      >
        <IntakeField label="Chunk key">
          <IntakeInput value={chunkKey} mono placeholder="chunk-a" autoFocus onInput={setChunkKey} />
        </IntakeField>
        <IntakeField label="Brief">
          <IntakeText value={brief} placeholder="What this child should do…" onInput={setBrief} />
        </IntakeField>
      </RegionIntake>

      <div className="flex flex-wrap items-center gap-3 phone:px-4 phone:pt-[10px]" data-delivery-toolbar="">
        <Segmented<Mode> label="Show" value={mode} options={[{ value: "map", label: "Map" }, { value: "list", label: "List" }]} onChange={setMode} />
        <Press
          size="sm"
          icon="refresh"
          busy={controls.state("inspect").busy === true}
          onClick={() => controls.run("inspect", "inspect", {}, (answer) => inspectedNote(answer as Partial<DeliveryDraw>))}
        >
          Inspect
        </Press>
        <Note text={controls.state("inspect").note} />
        <Refusal text={controls.state("inspect").failure} />
        <Refusal text={renameFailure} />
      </div>

      {draw === null && sessions.length === 0 ? (
        <EmptyState icon="map">No inspection drawn yet</EmptyState>
      ) : mode === "map" ? (
        <div
          role="group"
          aria-label="Station map"
          data-delivery-map=""
          className={cx("grid items-start gap-3", destinationNode === null ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] phone:grid-cols-1 phone:gap-2")}
        >
          {currentNode}
          {destinationNode === null ? null : (
            <>
              <Edge label="create · move" note="declared here · worker-invoked" />
              {destinationNode}
            </>
          )}
        </div>
      ) : (
        <FactList model={model} title={board.title} now={now} onOpen={(id) => openWorker(id, "replace")} />
      )}

      <DeclaredActions
        model={model}
        declared={declared}
        admission={<AdmissionLine known={known} drawn={model.admission} />}
        busy={(name) => (name === "pause" ? pendingPauses > 0 : name === "resume" ? pendingResumes > 0 : controls.state(name).busy === true)}
        note={(name) => (name === "pause" ? pendingWords("Pause", pendingPauses) : name === "resume" ? resumeNote : controls.state(name).note)}
        failure={(name) => (name === "pause" ? pauseFailure : name === "resume" ? resumeFailure : controls.state(name).failure)}
        detail={(name) => (name === "pause" && listedPauses.length > 0 ? <PauseOutcomes requests={listedPauses} known={known} workers={model.workers} /> : null)}
        onRun={(name) => {
          if (name === "create" || name === "remove") setConfirming(name)
          else if (name === "retain") controls.run("retain", "retain", {}, () => "Source kept. Nothing else changed.")
          else if (name === "pause") requestPause()
          else if (name === "resume") requestResume()
        }}
      />

      {confirming === "remove" && model.destination !== null ? (
        <Confirm
          title="Remove the created source?"
          verb="Remove source"
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null)
            controls.run("remove", "remove", {}, (answer) => {
              const removed = answer as { readonly stationId?: string }
              return `Source removed${removed.stationId === undefined ? "" : ` for ${removed.stationId}`}. Existing sessions stay visible under the unavailable station; none was deleted.`
            })
          }}
        >
          {model.destination.directory ?? model.destination.name} is removed only if it still matches the source this example wrote. Sessions are not deleted.
        </Confirm>
      ) : null}
      {confirming === "create" && model.destination !== null ? (
        <Confirm
          title="Create the destination?"
          verb="Create"
          danger={false}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null)
            controls.run("create", "create", { requestId: requestId.current }, (answer) => {
              const receipt = answer as Partial<Receipt>
              return `Activation accepted${receipt.stationId === undefined ? "" : ` for ${receipt.stationId}`} — a receipt, ${RECEIPT_IS_HISTORY}.`
            })
          }}
        >
          Writes the configured source at {model.destination.directory ?? model.destination.name} and waits for its accepted activation. Request {requestId.current}.
        </Confirm>
      ) : null}

      {menu === null ? null : (
        <div ref={menuRef} className="fixed z-[var(--z-menu)]" style={{ left: menu.x, top: menu.y }} data-delivery-menu="">
          <Menu items={menuItems} width={200} />
        </div>
      )}
    </div>
  )
}

const freshRequestId = (): string => {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `view-${random}`
}

const inspectedNote = (answer: Partial<DeliveryDraw>): string => {
  const claims = answer.children?.length
  const sessions = answer.sessions?.length
  return `Inspected${sessions === undefined ? "" : ` · ${sessions} sessions`}${claims === undefined ? "" : ` · ${claims} authored claims`}`
}

export const destinationFacts = (destination: DestinationFacts): readonly string[] => [
  destination.receipt === null ? "no activation receipt recorded" : `${receiptWords(destination.receipt)} — ${RECEIPT_IS_HISTORY}`,
  destination.sourceOnDisk === null
    ? "source directory not configured from here"
    : `${destination.sourceOnDisk ? "source directory present on disk" : "source directory absent on disk"}${destination.directory === null ? "" : ` · ${destination.directory}`} — existence only, not activation or ownership`,
  NOT_OBSERVED,
]

/* ————— pieces ————— */

function MapNode({ title, id, sub, children }: { readonly title: string; readonly id: string; readonly sub?: string; readonly children: ReactNode }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} data-node={id} className="min-w-0 rounded-card border border-line bg-surface shadow-card">
      <header className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <h3 id={headingId} className="m-0 truncate text-row-title font-semibold text-ink">
          {title}
        </h3>
        <Chip title={id}>{id}</Chip>
        {sub === undefined ? null : <span className="ml-auto text-meta text-muted">{sub}</span>}
      </header>
      {children}
    </section>
  )
}

function Edge({ label, note }: { readonly label: string; readonly note: string }) {
  return (
    <div
      role="note"
      aria-label={`Route ${label}: ${note}`}
      data-edge={label}
      className="flex flex-col items-center justify-center gap-1 self-center px-1 py-2 text-center phone:flex-row phone:justify-start phone:gap-2 phone:px-4 phone:py-0 phone:text-left"
    >
      <span className="text-faint phone:hidden">
        <Icon name="chevron_r" size={14} />
      </span>
      <span className="hidden text-faint phone:inline-flex">
        <Icon name="chevron_d" size={14} />
      </span>
      <span className="font-mono text-fact text-muted">{label}</span>
      <span className="text-meta text-faint">{note}</span>
    </div>
  )
}

/** An authored claim whose recorded session is not on this board — or has
 *  no recorded session yet. Nothing here opens, so it is not a row. */
function ClaimLine({ child, nested }: { readonly child: ChildFacts; readonly nested?: boolean }) {
  const dot: DotState = child.place === "unrecorded" ? "queued" : "gone"
  return (
    <div
      data-claim={child.claim.key}
      data-place={child.place}
      className={cx("flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line py-1 pr-2 text-meta text-muted phone:min-h-11 phone:pr-3", nested ? "pl-[34px]" : "pl-3")}
    >
      <StateDot state={dot} />
      <span className="font-medium text-ink">Chunk {child.claim.key}</span>
      <span>{PLACE_WORD[child.place]}</span>
      {child.claim.sessionId === undefined ? null : (
        <Chip title={child.claim.sessionId} className="max-w-[16ch]">
          {child.claim.sessionId}
        </Chip>
      )}
      <span>· {originWord(child.origin)}</span>
      <span>· {CLAIM_WORD[child.claim.status]}</span>
      {child.claim.result === undefined ? null : <span>· {REPORT_IS_UNREVIEWED}</span>}
    </div>
  )
}

/** The same model as sentences: full identities, one item per fact — the
 *  screen reader's map and the phone's fallback. */
function FactList({ model, title, now, onOpen }: { readonly model: DeliveryModel; readonly title: string; readonly now: number; readonly onOpen: (id: string) => void }) {
  const claimOf = (id: string) => model.children.find((child) => child.session?.id === id)
  return (
    <ul aria-label="Delivery facts" data-delivery-list="" className="m-0 flex list-none flex-col gap-1 p-0 text-meta text-muted phone:px-4">
      <li data-fact="station">
        <span className="font-medium text-ink">{title}</span> <Code>{model.stationId}</Code> · {model.workers.length} {model.workers.length === 1 ? "session" : "sessions"} on this board
        {model.originating ? " · originating station: create, retain and remove are declared here" : ""}
      </li>
      {model.workers.map((session) => {
        const state = lifeOf(session)
        const child = claimOf(session.id)
        return (
          <li key={session.id} data-fact="session" className="flex flex-wrap items-center gap-x-2">
            <StateWord state={state}>{STATE_WORD[state]}</StateWord>
            <button
              type="button"
              className="cursor-pointer rounded-chip border-0 bg-transparent p-0 font-medium text-ink underline-offset-2 hover:underline"
              onClick={() => onOpen(session.id)}
            >
              {session.displayName.length > 0 ? session.displayName : session.id}
            </button>
            <Code>{session.id}</Code>
            <span>{session.machine}</span>
            {session.conversation?.model === undefined ? null : <span>{session.conversation.model}</span>}
            <span>{PLACE_WORD.here}</span>
            {child === undefined ? null : (
              <>
                <span>· chunk {child.claim.key}</span>
                <span>· {originWord(child.origin)}</span>
                <span>· {CLAIM_WORD[child.claim.status]}</span>
                {child.claim.result === undefined ? null : <span>· {REPORT_IS_UNREVIEWED}</span>}
              </>
            )}
            {ageOf(session.lastActiveAt ?? session.createdAt, now).length === 0 ? null : <span className="font-mono text-fact text-faint">{ageOf(session.lastActiveAt ?? session.createdAt, now)}</span>}
          </li>
        )
      })}
      {model.children
        .filter((child) => child.place !== "here")
        .map((child) => (
          <li key={child.claim.key} data-fact="claim" className="flex flex-wrap items-center gap-x-2">
            <StateDot state={child.place === "unrecorded" ? "queued" : "gone"} />
            <span className="font-medium text-ink">Chunk {child.claim.key}</span>
            {child.claim.sessionId === undefined ? null : <Code>{child.claim.sessionId}</Code>}
            <span>{PLACE_WORD[child.place]}</span>
            <span>· {originWord(child.origin)}</span>
            <span>· {CLAIM_WORD[child.claim.status]}</span>
            {child.claim.result === undefined ? null : <span>· {REPORT_IS_UNREVIEWED}</span>}
          </li>
        ))}
      {model.destination === null ? null : (
        <li data-fact="destination">
          <span className="font-medium text-ink">{model.destination.name}</span> <Code>{model.destination.stationId ?? "no declared identity recorded"}</Code>
          <ul className="m-0 list-none p-0 pl-4">
            {destinationFacts(model.destination).map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
        </li>
      )}
    </ul>
  )
}

function Code({ children }: { readonly children: ReactNode }) {
  return <code className="break-all font-mono text-fact text-muted">{children}</code>
}

function Note({ text }: { readonly text?: string | undefined }) {
  return text === undefined ? null : (
    <span className="text-meta text-muted" role="status">
      {text}
    </span>
  )
}

/** The admission this view knows, as one line above the declared actions:
 *  unknown until a draw or an answer reports it — never "running" by
 *  default — and marked when it is newer than the loop's own draw. */
function AdmissionLine({ known, drawn }: { readonly known: Admission | null; readonly drawn: Admission | null }) {
  return (
    <li data-admission={known?.mode ?? "unknown"} data-generation={known?.generation} className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1 pl-3 pr-2 text-meta text-muted phone:min-h-11">
      <span className="text-ink">{admissionWords(known, drawn)}</span>
      <span className="text-faint">· {ADMISSION_GOVERNS}</span>
    </li>
  )
}

/** Every settled Pause request, newest first, each with what its answer
 *  actually said: the request's generation and standing (current or
 *  history), then per target the abort ACCEPTANCE and, separately, the
 *  transcript as observed. Only the newest answer is announced. */
function PauseOutcomes({ requests, known, workers }: { readonly requests: readonly SettledRequest<PauseFacts>[]; readonly known: Admission | null; readonly workers: readonly Worker[] }) {
  const nameOf = (id: string): string => {
    const worker = workers.find((session) => session.id === id)
    return worker === undefined ? "not among the current sessions here" : worker.displayName.length > 0 ? worker.displayName : worker.id
  }
  return (
    <ul aria-label="Pause outcomes" data-pause-outcomes="" className="m-0 basis-full list-none p-0 pl-2">
      {requests.map((request, index) => (
        <li key={request.seq} data-pause-request={request.seq} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line py-1">
          <span className="font-mono text-fact text-faint">request {request.seq}</span>
          {request.state.kind === "refused" ? (
            <span className="text-red">Pause refused · {request.state.reason}</span>
          ) : (
            <PauseAnswer facts={request.state.facts} known={known} announced={index === 0} nameOf={nameOf} />
          )}
        </li>
      ))}
    </ul>
  )
}

function PauseAnswer({ facts, known, announced, nameOf }: { readonly facts: PauseFacts; readonly known: Admission | null; readonly announced: boolean; readonly nameOf: (id: string) => string }) {
  const summary = pauseSummary(facts)
  const standing = standingOf(facts, known)
  return (
    <>
      {announced ? <Note text={summary} /> : <span>{summary}</span>}
      <span data-standing={standing === CURRENT_ADMISSION ? "current" : "history"} className="text-ink">
        · {standing}
      </span>
      {facts.claimObservationError === null ? null : (
        <span data-claim-observation-error="" className="basis-full text-red">
          {CLAIMS_NOT_READ} · {facts.claimObservationError} · sessions recorded by claims may be missing from these targets
        </span>
      )}
      {facts.targets.length === 0 ? null : (
        <ul aria-label={`Pause targets · request${facts.requestedGeneration === null ? "" : ` · generation ${facts.requestedGeneration}`}`} className="m-0 basis-full list-none p-0 pl-3">
          {facts.targets.map((target) => (
            <li key={target.id} data-pause-target={target.id} data-abort={target.abort.accepted === true ? "accepted" : target.abort.accepted === false ? "refused" : "unknown"} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-[2px]">
              <Code>{target.id}</Code>
              <span>{nameOf(target.id)}</span>
              <span data-abort-words="" className={target.abort.accepted === false ? "text-red" : undefined}>
                · {abortWords(target.abort)}
              </span>
              <span data-observed-words="" className={target.observed === null && target.observationError !== null ? "text-red" : undefined}>
                · {observedWords(target)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The user-pressable declared actions this view runs itself. `inspect` has
 *  its own press in the toolbar and `spawn` is the region's +. */
export type PressableAction = "create" | "retain" | "remove" | "pause" | "resume"

type DeclaredAction = {
  readonly name: string
  readonly who: string
  readonly what: string
  /** Only in the originating station (the draw carries `source` there). */
  readonly originating?: true
  /** Only when the shell's station declares this action by name. */
  readonly declaredOnly?: true
  /** The user's press, when the action takes one; absent = no control. */
  readonly press?: { readonly run: PressableAction; readonly label: string; readonly kind: "quiet" | "danger" }
}

export const DECLARED_ACTIONS: readonly DeclaredAction[] = [
  { name: "inspect", who: "current-station agents and user", what: "returns the inspection drawn above" },
  { name: "spawn", who: "current-station agents and user", what: "one distinct child per chunk key; the + above" },
  { name: "report", who: "the accepted child only", what: "records unreviewed result text" },
  { name: "pause", who: "user only", what: "closes this station's admission at a fresh generation and requests abort for its known conversations; answered per target, never as settlement", declaredOnly: true, press: { run: "pause", label: "Pause admission", kind: "danger" } },
  { name: "resume", who: "user only", what: "reopens admission at a fresh generation; prompts, revives and restarts nothing", declaredOnly: true, press: { run: "resume", label: "Resume admission", kind: "quiet" } },
  { name: "create", who: "originating station; user or agent", what: "writes the destination source and waits for its accepted activation", originating: true, press: { run: "create", label: "Create destination", kind: "quiet" } },
  { name: "move", who: "the authenticated worker only", what: "moves that same worker into an already-active destination named by id, or into this station's created destination; no user press" },
  { name: "retain", who: "user only, originating station", what: "keeps the source; returns the inspection", originating: true, press: { run: "retain", label: "Keep destination", kind: "quiet" } },
  { name: "remove", who: "user only, originating station", what: "removes unchanged owned source; sessions are not deleted", originating: true, press: { run: "remove", label: "Remove destination source", kind: "danger" } },
]

function DeclaredActions({
  model,
  declared,
  admission,
  busy,
  note,
  failure,
  detail,
  onRun,
}: {
  readonly model: DeliveryModel
  readonly declared: ReadonlySet<string>
  readonly admission: ReactNode
  readonly busy: (name: string) => boolean
  readonly note: (name: string) => string | undefined
  readonly failure: (name: string) => string | undefined
  readonly detail: (name: string) => ReactNode
  readonly onRun: (name: PressableAction) => void
}) {
  const [open, setOpen] = useState(true)
  const actions = DECLARED_ACTIONS.filter((action) => (action.originating !== true || model.originating) && (action.declaredOnly !== true || declared.has(action.name)))
  return (
    <section aria-label="Declared actions" data-declared-actions="" className="px-2 phone:px-0">
      <Plate label="Declared actions" count={actions.length} open={open} onToggle={() => setOpen((held) => !held)} />
      {open ? (
        <ul className="m-0 list-none p-0 phone:px-4">
          {admission}
          {actions.map((action) => (
            <li key={action.name} data-action={action.name} className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-1 pl-3 pr-2 text-meta text-muted phone:min-h-11">
              <code className="font-mono text-fact text-ink">{action.name}</code>
              <span>{action.who}</span>
              <span className="text-faint">· {action.what}</span>
              {/* Feedback stands beside the press that ran the verb — only
                  rows with a press print any. `inspect` runs from the
                  toolbar and speaks there; a row without a press is a fact
                  line and says nothing twice. */}
              {action.press === undefined ? null : (
                <span className="ml-auto inline-flex items-center gap-2">
                  <Press size="sm" kind={action.press.kind} busy={busy(action.name)} onClick={() => onRun(action.press!.run)}>
                    {action.press.label}
                  </Press>
                  <Note text={note(action.name)} />
                  <Refusal text={failure(action.name)} />
                </span>
              )}
              {detail(action.name)}
            </li>
          ))}
          <li className="py-2 pl-3 text-meta text-faint" data-action="not-implemented">
            {NOT_IMPLEMENTED}
          </li>
        </ul>
      ) : null}
    </section>
  )
}

/* ————— the desk: one session on the stage, with the shell's conversation ————— */

export function Desk({ staged, sessions, draw, stage, Conversation }: DeskProps<DeliveryDraw>) {
  const board = useStationView()
  const id = sessionOfKey(staged)
  const model = modelOf(draw, sessions, board.id)
  const session = id === null ? undefined : sessions.find((candidate) => candidate.id === id)
  const child = id === null ? undefined : model.children.find((candidate) => candidate.claim.sessionId === id)
  const now = useNow()
  return (
    <div className="flex h-full min-h-0 flex-col" data-delivery-desk={staged}>
      <div className="flex min-h-[50px] flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 phone:px-4">
        <span className="truncate text-pane-title font-semibold text-ink">{session === undefined ? (child === undefined ? "Not on this board" : `Chunk ${child.claim.key}`) : session.displayName.length > 0 ? session.displayName : session.id}</span>
        {id === null ? null : <Chip title={id}>{id}</Chip>}
        {session === undefined ? null : <StateWord state={lifeOf(session)}>{STATE_WORD[lifeOf(session)]}</StateWord>}
        {session === undefined ? null : <span className="font-mono text-fact text-faint">{ageOf(session.lastActiveAt ?? session.createdAt, now)}</span>}
        <span className="flex-1" />
        {session !== undefined && stage.openSession !== undefined ? (
          <Press size="sm" kind="ghost" icon="split" onClick={() => stage.openSession?.(session.id, "tab")}>
            Open as tab
          </Press>
        ) : null}
        <Press size="sm" kind="ghost" icon="x" onClick={() => stage.close()}>
          Close
        </Press>
      </div>
      {child === undefined ? null : (
        <div className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2 text-meta text-muted" data-desk-claim={child.claim.key}>
          <span className="font-medium text-ink">Chunk {child.claim.key}</span>
          <span>· {originWord(child.origin)}</span>
          <span>· {CLAIM_WORD[child.claim.status]}</span>
          <span>· {PLACE_WORD[child.place]}</span>
          <span className="basis-full truncate" title={child.claim.brief}>
            Brief: {child.claim.brief}
          </span>
          {child.claim.result === undefined ? null : (
            <span className="basis-full truncate" title={child.claim.result}>
              {REPORT_IS_UNREVIEWED}: {child.claim.result}
            </span>
          )}
        </div>
      )}
      {session === undefined ? (
        <EmptyState icon="users">
          {id === null ? "Nothing on this desk" : "This session is not on this station's board; its conversation opens from the station it is in now."}
        </EmptyState>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col" data-desk-conversation={session.id}>
          <Conversation sessionId={session.id} />
        </div>
      )}
    </div>
  )
}

/* ————— the presenter: authored child rows for the shell's own composition ————— */

/** Relationships the shell may show in its own furniture (sidebar child
 *  rows, the page subtitle's 'N inside'): only children whose recorded
 *  session AND caller are both on this board. `originSessionId` is this
 *  example's caller record, not global lineage — so nothing is claimed for
 *  a caller or child that is not here. */
export const present: StationPresenter<DeliveryDraw | null> = ({ draw, sessions }) => {
  /* The renderer hands the snapshot's draw through as-is: absent before
     the first loop pass. Truthiness covers null and undefined alike. */
  if (!draw) return {}
  const here = new Map(sessions.map((session) => [session.id, session] as const))
  const relatedSessions = draw.children.flatMap((child) => {
    if (child.sessionId === undefined || child.originSessionId === null) return []
    const session = here.get(child.sessionId)
    if (session === undefined || !here.has(child.originSessionId)) return []
    return [
      {
        id: session.id,
        parent: child.originSessionId,
        sessionId: session.id,
        title: session.displayName.length > 0 ? session.displayName : session.id,
        state: lifeOf(session),
        live: session.alive,
        ...(session.createdAt === undefined ? {} : { at: session.createdAt }),
        ...(session.conversation?.model === undefined ? {} : { model: session.conversation.model }),
      },
    ]
  })
  return relatedSessions.length === 0 ? {} : { relatedSessions }
}
