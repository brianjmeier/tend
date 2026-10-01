/** One conversation control for program and model. Browsing is read-only;
 * a target model is chosen through one atomic program/model configure. */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ConversationProgramsAnswer } from "../../../tend/src/index"
import { cx, faceOfRow, FOCUS_RING, Icon, ProgramMark, ProviderModelMenu, programNameOf, useProgramAvailability, type ProgramIdentity, type ProgramMenuTimers } from "../../../kit/src/index"
import { useDismiss } from "../shell/use-dismiss"
import { ModelMenu } from "./model-menu"
import { shortModel } from "./names"
import { catalogAgeFromInfo, modelsFromInfo, type ModelChoice } from "./use-chat"

export type CombinedModelPickerProps = {
  readonly sessionId: string
  readonly face: ProgramIdentity
  readonly active: boolean
  readonly busy: boolean
  /** A pending answer must be resolved before opening this control. */
  readonly blocked?: boolean
  readonly busyReason?: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly modelName: string | null
  readonly currentModel: string | null
  readonly rows: readonly ModelChoice[]
  readonly defaultKey: string | null
  readonly onModel: (choice: ModelChoice) => void
  /** Present only when this session may edit its station's declared default. */
  readonly onDefault?: (choice: ModelChoice | null) => void
  readonly loadPrograms: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly loadCatalog: (program: string) => Promise<unknown>
  readonly retryTimers?: ProgramMenuTimers
  /** One catalogued configure with `setting: "program"` and `targetModel`. */
  readonly onProgramModel: (program: string, choice: ModelChoice) => Promise<boolean>
  /** The controller records a refusal notice before a configure returns false. */
  readonly failureReason?: () => string | null
  readonly note?: string
  readonly emptyMessage?: string
  readonly modelLabel?: string
  readonly disabled?: boolean
}

const matches = (choice: ModelChoice, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const route = "provider" in choice ? `${choice.provider}/${choice.id}` : choice.id
  const haystack = `${choice.name} ${choice.value} ${route}`.toLocaleLowerCase()
  return terms.every(term => haystack.includes(term))
}

type TargetCatalog = {
  readonly program: string
  readonly status: "loading" | "ok" | "unavailable"
  readonly rows: readonly ModelChoice[]
  readonly selectable: boolean
  readonly retry: boolean
  readonly note?: string
}

type VisibleFacts = { readonly program: string; readonly modelName: string | null; readonly modelValue: string | null }
type AcceptedChoice = {
  readonly face: ProgramIdentity
  readonly modelName: string
  readonly before: VisibleFacts
  readonly targetValue?: string
}

const authorityCaughtUp = (choice: AcceptedChoice, facts: VisibleFacts): boolean => {
  if (facts.program !== choice.face.program) return facts.program !== choice.before.program
  if (facts.modelName !== choice.before.modelName) return true
  /* A target can use the same printed name as the source. Its setting
     value still identifies the new model once that name is present. */
  return facts.modelName !== null &&
    (facts.modelValue !== choice.before.modelValue || (choice.targetValue !== undefined && facts.modelValue === choice.targetValue))
}

const targetCatalogOf = (program: string, answer: unknown): TargetCatalog => {
  const info = typeof answer === "object" && answer !== null ? answer as Record<string, unknown> : {}
  if (info.status !== "ok" || info.sourceProgram !== program) return { program, status: "unavailable", rows: [], selectable: false, retry: true }
  const catalog = catalogAgeFromInfo(answer)
  const age = catalog === null ? "" : !catalog.selectable ? " · too old to select; waiting for refresh" : catalog.stale ? " · may be stale" : ""
  const note = catalog === null ? undefined : `Catalog updated ${catalog.updatedAt.slice(0, 16).replace("T", " ")} UTC${age}`
  return { program, status: "ok", rows: modelsFromInfo(answer), selectable: catalog?.selectable !== false, retry: catalog?.stale === true || catalog?.selectable === false, ...(note === undefined ? {} : { note }) }
}

/* A cold cache may finish its 15 s discovery after the earlier reads.
   A tab visit gets one finite budget (0, 1, 3, 7, 11, 15, 19 s with
   immediate answers); leaving the tab cancels it, returning starts anew. */
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 4_000, 4_000, 4_000] as const
const WINDOW_TIMERS: ProgramMenuTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export function CombinedModelPicker(props: CombinedModelPickerProps) {
  const { sessionId, face, active, busy, blocked = false, open, onOpenChange, modelName, currentModel, rows, defaultKey, onModel, onDefault, loadPrograms, loadCatalog, onProgramModel, note, emptyMessage, modelLabel, disabled = false, retryTimers = WINDOW_TIMERS } = props
  const [tab, setTab] = useState(face.program)
  const [query, setQuery] = useState("")
  const [target, setTarget] = useState<TargetCatalog | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [accepted, setAccepted] = useState<AcceptedChoice | null>(null)
  const container = useRef<HTMLDivElement | null>(null)
  const browsed = useRef(false)
  const inFlight = useRef(false)
  const selectedCurrent = useRef(false)
  const live = useRef(true)
  const initialProgram = useRef(face.program)
  const faceMoved = useRef(false)
  const faceMovedNow = faceMoved.current || face.program !== initialProgram.current
  useLayoutEffect(() => { if (face.program !== initialProgram.current) faceMoved.current = true }, [face.program])
  const facts = useRef<VisibleFacts>({ program: face.program, modelName, modelValue: currentModel })
  useLayoutEffect(() => { facts.current = { program: face.program, modelName, modelValue: currentModel } }, [face.program, modelName, currentModel])
  const busyId = useId()
  const load = useCallback((signal: AbortSignal) => loadPrograms(signal), [loadPrograms])
  const shownOpen = open && !blocked
  const availability = useProgramAvailability({ open: shownOpen, active, key: sessionId, load })
  useDismiss(shownOpen, target => target instanceof Node && (container.current?.contains(target) ?? false), () => onOpenChange(false))

  useEffect(() => { if (blocked && open) onOpenChange(false) }, [blocked, open, onOpenChange])
  useEffect(() => { setTab(face.program) }, [face.program, sessionId])
  useEffect(() => { setAccepted(null) }, [sessionId])
  useEffect(() => { if (!open) { setQuery(""); setFailure(null); browsed.current = false; selectedCurrent.current = false } }, [open])
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  useEffect(() => {
    if (shownOpen && availability.currentProgram && !browsed.current) setTab(availability.currentProgram)
  }, [shownOpen, availability.currentProgram])
  const authoritative = { program: face.program, modelName, modelValue: currentModel }
  const caughtUp = accepted !== null && authorityCaughtUp(accepted, authoritative)
  const optimistic = caughtUp ? null : accepted
  useEffect(() => { if (caughtUp) setAccepted(null) }, [caughtUp])
  const currentProgram = optimistic?.face.program ?? (faceMovedNow ? face.program : availability.currentProgram || face.program)
  useEffect(() => {
    if (!shownOpen || !active || tab === currentProgram) { setTarget(null); return }
    let cancelled = false
    let timer: unknown = null
    let retries = 0
    setTarget({ program: tab, status: "loading", rows: [], selectable: false, retry: false })
    const schedule = (retry: boolean) => {
      if (!retry || retries === RETRY_DELAYS_MS.length) return
      timer = retryTimers.setTimeout(read, RETRY_DELAYS_MS[retries++]!)
    }
    const read = () => {
      timer = null
      void Promise.resolve().then(() => loadCatalog(tab)).then(
        answer => {
          if (cancelled) return
          const next = targetCatalogOf(tab, answer)
          setTarget(next)
          schedule(next.retry)
        },
        () => {
          if (cancelled) return
          setTarget({ program: tab, status: "unavailable", rows: [], selectable: false, retry: true })
          schedule(true)
        },
      )
    }
    read()
    return () => { cancelled = true; if (timer !== null) retryTimers.clearTimeout(timer) }
  }, [shownOpen, active, tab, currentProgram, loadCatalog, retryTimers, sessionId])
  const currentFace = optimistic?.face ?? (faceMovedNow ? face : shownOpen && availability.currentProgram ? faceOfRow(availability.rows, availability.currentProgram) : face)
  const programName = programNameOf(currentFace)
  const programs = availability.rows.length > 0 ? availability.rows : [{ id: face.program, label: programName, state: "ready" as const, available: true }]
  const selected = programs.find(row => row.id === tab)
  const targetReady = tab !== currentProgram && selected?.available === true && target?.program === tab && target.status === "ok"
  const awaitingGlance = optimistic !== null
  const listed = (tab === currentProgram ? rows : targetReady ? target.rows : []).filter(choice => matches(choice, query))
  const catalogNote = tab === currentProgram
    ? [note, busy ? "Model changes apply to the next turn." : null].filter(Boolean).join(" · ") || undefined
    : target?.note
  const modelDisabled = submitting || (tab === currentProgram ? disabled : busy || !target?.selectable)
  const shownModelName = optimistic?.modelName ?? modelName
  const loadingModels = (awaitingGlance && tab === currentProgram) || (target?.program === tab && target.status === "loading")
  const switchProgram = async (program: string, nextModelName: string, configure: () => Promise<boolean>, fallbackFailure: string, targetValue?: string) => {
    if (inFlight.current) return
    const before = facts.current
    inFlight.current = true
    setSubmitting(true)
    setFailure(null)
    const switched = await configure().catch(() => false)
    inFlight.current = false
    if (!live.current) return
    setSubmitting(false)
    if (!switched) { setFailure(props.failureReason?.() ?? fallbackFailure); return }
    const choice: AcceptedChoice = { face: faceOfRow(programs, program), modelName: nextModelName, before, ...(targetValue === undefined ? {} : { targetValue }) }
    setAccepted(authorityCaughtUp(choice, facts.current) ? null : choice)
    availability.accept(program)
    onOpenChange(false)
  }
  const choose = (choice: ModelChoice) => {
    if (inFlight.current || submitting || blocked) return
    if (tab === currentProgram) {
      if (disabled || selectedCurrent.current) return
      selectedCurrent.current = true
      onModel(choice)
      onOpenChange(false)
      return
    }
    if (busy || !targetReady || !target.selectable) return
    void switchProgram(tab, shortModel(choice.name), () => onProgramModel(tab, choice), "Could not switch program and model.", choice.value)
  }
  const chooseCurrentDefault = (choice: ModelChoice | null) => {
    if (onDefault === undefined || tab !== currentProgram || currentProgram !== face.program || inFlight.current || submitting || busy || blocked || disabled) return
    onDefault(choice)
  }

  return <div ref={container} className="relative flex min-w-0 shrink-0 items-center" data-provider-control="">
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={shownOpen}
      aria-label={`Provider and model: ${programName}, ${shownModelName || "choose model"}`}
      aria-describedby={blocked ? busyId : undefined}
      disabled={blocked}
      title={`${programName} · ${shownModelName || "Choose model"}`}
      className={cx("flex h-6 min-w-0 max-w-[200px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50", shownOpen && "bg-selected", FOCUS_RING)}
      onClick={() => onOpenChange(!open)}
    >
      <ProgramMark program={currentFace.program} label={programName} icon={currentFace.icon} size={14} />
      <span className="truncate text-ui text-ink">{shownModelName || "Model"}</span>
      <Icon name="chevron_d" size={10} />
    </button>
    {blocked ? <span id={busyId} className="sr-only">{props.busyReason ?? "Answer request first"}</span> : null}
    {shownOpen ? <ProviderModelMenu
      programs={programs}
      selectedId={tab}
      currentId={currentProgram}
      showModels={(tab === currentProgram && !awaitingGlance) || targetReady}
      onTab={id => { browsed.current = true; setTab(id); setQuery(""); setFailure(null) }}
      search={query}
      onSearch={setQuery}
      models={<ModelMenu key={tab} rows={listed} current={tab === currentProgram ? currentModel : null} defaultKey={defaultKey} onChoose={choose}
        programLabel={selected?.label ?? (tab === currentProgram ? programName : tab)}
        {...(onDefault !== undefined && !busy && tab === currentProgram && currentProgram === face.program ? { onDefault: chooseCurrentDefault } : {})}
        disabled={modelDisabled} searching={query.trim() !== ""} {...(modelLabel === undefined ? {} : { label: modelLabel })}
        {...(catalogNote === undefined ? {} : { note: catalogNote })}
        emptyMessage={query ? "No matching models" : tab === currentProgram ? emptyMessage ?? "No models yet" : "No models offered by this program"} />}
      other={<div className="px-2 py-2 text-ui text-muted">
        <p className="m-0">{loadingModels ? "Loading models…" : `Model catalog unavailable for ${selected?.label ?? tab}.`}</p>
        {selected?.reason ? <p className="mt-2">{selected.reason}</p> : null}
      </div>}
      status={<>
        {busy && tab !== currentProgram ? <p role="status" className="m-0 px-2 text-meta text-muted">Change programs after the current turn finishes.</p> : null}
        {availability.loading ? <p role="status" className="m-0 px-2 text-meta text-muted">Loading providers…</p> : null}
        {availability.error ? <p role="status" className="m-0 px-2 text-meta text-red">{availability.error}</p> : null}
        {failure ? <p role="status" className="m-0 px-2 text-meta text-red">{failure}</p> : null}
      </>}
    /> : null}
  </div>
}
