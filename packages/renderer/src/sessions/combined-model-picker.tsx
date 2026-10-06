import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ConversationProgramsAnswer } from "../../../tend/src/index"
import { cx, faceOfRow, FOCUS_RING, Icon, ProgramMark, ProviderModelMenu, programNameOf, useIntents, useProgramAvailability, type ProgramIdentity, type ProgramMenuTimers } from "../../../kit/src/index"
import { PROVIDER_REFRESH_MS } from "../../../kit/src/program-menu"
import { useDismiss } from "../shell/use-dismiss"
import { ModelMenu } from "./model-menu"
import { shortModel } from "./names"
import type { ModelChoice } from "./use-chat"
import { useProgramCatalogs } from "./use-program-catalogs"
import { intentScopeKey } from "../chat/intent-scope"

export type CombinedModelPickerProps = {
  readonly sessionId: string
  readonly intentScope?: object
  readonly holdInputs?: () => () => void
  readonly face: ProgramIdentity
  readonly active: boolean
  readonly busy: boolean
  readonly blocked: boolean
  readonly busyReason?: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly modelName: string | null
  readonly currentModel: string | null
  readonly rows: readonly ModelChoice[]
  readonly defaultKey: string | null
  readonly onModel: (choice: ModelChoice) => void | Promise<boolean>
  readonly onDefault?: (choice: ModelChoice | null) => void
  readonly loadPrograms: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly loadCatalog: (program: string, signal: AbortSignal) => Promise<unknown>
  readonly retryTimers: ProgramMenuTimers
  readonly onProgramModel: (program: string, choice: ModelChoice) => Promise<boolean>
  readonly failureReason?: () => string | null
  readonly note?: string
  readonly emptyMessage?: string
  readonly modelLabel?: string
  readonly disabled: boolean
}

const matches = (choice: ModelChoice, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const route = "provider" in choice ? `${choice.provider}/${choice.id}` : choice.id
  const haystack = `${choice.name} ${choice.value} ${route}`.toLocaleLowerCase()
  return terms.every(term => haystack.includes(term))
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
  return facts.modelName !== null &&
    (facts.modelValue !== choice.before.modelValue || (choice.targetValue !== undefined && facts.modelValue === choice.targetValue))
}

type ChoiceRow = { readonly id: string; readonly facts: VisibleFacts; readonly choice: AcceptedChoice | null }
type Selection = { readonly program: string; readonly model: ModelChoice; readonly choice: AcceptedChoice }
type ChoiceOwner = { tail: Promise<object> | null; operatingProgram: string; views: number; readonly attach: () => void; readonly retire: () => void }

const choiceOwners = new WeakMap<object, Map<string, ChoiceOwner>>()
const choiceOwnerFor = (scope: object, sessionId: string, program: string): ChoiceOwner => {
  const owners = choiceOwners.get(scope) ?? new Map<string, ChoiceOwner>()
  choiceOwners.set(scope, owners)
  const known = owners.get(sessionId)
  if (known !== undefined) return known
  const owner: ChoiceOwner = { tail: null, operatingProgram: program, views: 0,
    attach: () => { owners.set(sessionId, owner); owner.views += 1 },
    retire: () => { if (owner.views === 0 && owner.tail === null && owners.get(sessionId) === owner) owners.delete(sessionId) },
  }
  owners.set(sessionId, owner)
  return owner
}

export function CombinedModelPicker(props: CombinedModelPickerProps) {
  const { sessionId, face, active, busy, blocked, open, onOpenChange, modelName, currentModel, rows, defaultKey, onModel, onDefault, loadPrograms, loadCatalog, onProgramModel, note, emptyMessage, modelLabel, disabled, retryTimers } = props
  const [tab, setTab] = useState(face.program)
  const [query, setQuery] = useState("")
  const container = useRef<HTMLDivElement | null>(null)
  const browsed = useRef(false)
  const scope = props.intentScope ?? loadPrograms
  const choiceOwner = useMemo(() => choiceOwnerFor(scope, sessionId, face.program), [scope, sessionId])
  useLayoutEffect(() => { choiceOwner.attach(); return () => { choiceOwner.views -= 1; choiceOwner.retire() } }, [choiceOwner])
  const selectedCurrent = useRef(false)
  const initialProgram = useRef(face.program)
  const faceMoved = useRef(false)
  const faceMovedNow = faceMoved.current || face.program !== initialProgram.current
  useLayoutEffect(() => { if (face.program !== initialProgram.current) faceMoved.current = true }, [face.program])
  const facts = useRef<VisibleFacts>({ program: face.program, modelName, modelValue: currentModel })
  useLayoutEffect(() => { facts.current = { program: face.program, modelName, modelValue: currentModel } }, [face.program, modelName, currentModel])
  const busyId = useId()
  const load = useCallback((signal: AbortSignal) => loadPrograms(signal), [loadPrograms])
  const shownOpen = open && !blocked
  const availability = useProgramAvailability({ open: shownOpen, active, key: sessionId, load, timers: retryTimers, intervalMs: PROVIDER_REFRESH_MS, preload: true })
  useLayoutEffect(() => { if (choiceOwner.tail === null) choiceOwner.operatingProgram = face.program }, [face.program, choiceOwner])
  const intents = useIntents<ChoiceRow>({
    identity: `chat-program-model:${intentScopeKey(props.intentScope ?? loadPrograms)}:${sessionId}`,
    rows: [{ id: sessionId, facts: { program: face.program, modelName, modelValue: currentModel }, choice: null }],
    keyOf: row => row.id,
    dispatch: (_action, input) => {
      const selection = input as Selection
      const release = props.holdInputs?.()
      const run = async () => {
        try {
          const answer = choiceOwner.operatingProgram === selection.program
            ? await onModel(selection.model)
            : await onProgramModel(selection.program, selection.model)
          if (answer === false) throw new Error(props.failureReason?.() ?? "Could not change program and model.")
          choiceOwner.operatingProgram = selection.program
          availability.accept(selection.program)
          return {}
        } finally { release?.() }
      }
      const pending = choiceOwner.tail === null ? run() : choiceOwner.tail.then(run, run)
      choiceOwner.tail = pending
      const settled = () => { if (choiceOwner.tail === pending) { choiceOwner.tail = null; choiceOwner.retire() } }
      void pending.then(settled, settled)
      return pending
    },
    projectionOf: (_action, input) => {
      const selection = input as Selection
      return {
        subject: sessionId,
        project: row => ({ ...row, choice: selection.choice }),
        isSettled: (row, answered) => row === undefined ? answered :
          (row.facts.program === selection.program || answered) && authorityCaughtUp(selection.choice, row.facts),
      }
    },
  })
  const choiceState = intents.controls.state("choice")
  const optimistic = intents.rows[0]?.choice ?? null
  useDismiss(shownOpen, target => target instanceof Node && (container.current?.contains(target) ?? false), () => onOpenChange(false))

  useEffect(() => { if (blocked && open) onOpenChange(false) }, [blocked, open, onOpenChange])
  useEffect(() => { setTab(face.program) }, [face.program, sessionId])
  useEffect(() => { if (!open) { setQuery(""); browsed.current = false; selectedCurrent.current = false } }, [open])
  useEffect(() => {
    if (shownOpen && availability.currentProgram && !browsed.current) setTab(availability.currentProgram)
  }, [shownOpen, availability.currentProgram])
  const currentProgram = optimistic?.face.program ?? (faceMovedNow ? face.program : availability.currentProgram || face.program)
  const target = useProgramCatalogs({ sessionId, active, programs: availability.rows, currentProgram: face.program, tab, open: shownOpen, load: loadCatalog, timers: retryTimers })
  const currentFace = optimistic?.face ?? (faceMovedNow ? face : shownOpen && availability.currentProgram ? faceOfRow(availability.rows, availability.currentProgram) : face)
  const programName = programNameOf(currentFace)
  const programs = availability.rows.length > 0 ? availability.rows : [{ id: face.program, label: programName, state: "ready" as const, available: true }]
  const selected = programs.find(row => row.id === tab)
  const liveModels = tab === face.program
  const targetReady = !liveModels && selected?.available === true && target?.program === tab && target.status === "ok"
  const listed = (liveModels ? rows : targetReady ? target.rows : []).filter(choice => matches(choice, query))
  const catalogNote = liveModels
    ? [note, busy ? "Model changes apply to the next turn." : null].filter(Boolean).join(" · ") || undefined
    : target?.note
  const modelDisabled = liveModels ? disabled : busy || !target?.selectable
  const shownModelName = optimistic?.modelName ?? modelName
  const loadingModels = target?.program === tab && target.status === "loading"
  const choose = (choice: ModelChoice) => {
    if (blocked) return
    if (liveModels) {
      if (disabled || selectedCurrent.current) return
      selectedCurrent.current = true
    } else if (busy || !targetReady || !target.selectable) return
    intents.controls.run("choice", "choose", { program: tab, model: choice, choice: { face: faceOfRow(programs, tab), modelName: shortModel(choice.name), before: facts.current, targetValue: choice.value } } satisfies Selection)
    onOpenChange(false)
  }
  const chooseCurrentDefault = (choice: ModelChoice | null) => {
    if (onDefault === undefined || tab !== currentProgram || currentProgram !== face.program || busy || blocked || disabled) return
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
      showModels={liveModels || targetReady}
      onTab={id => { browsed.current = true; setTab(id); setQuery("") }}
      search={query}
      onSearch={setQuery}
      models={<ModelMenu key={tab} rows={listed} current={tab === currentProgram ? optimistic?.targetValue ?? currentModel : null} defaultKey={defaultKey} onChoose={choose}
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
      </>}
    /> : null}
    {choiceState.failure ? <p role="status" className="m-0 text-meta text-red">{choiceState.failure}</p> : null}
    {choiceState.busy ? <span role="status" className="sr-only">Applying program and model choice</span> : null}
  </div>
}
