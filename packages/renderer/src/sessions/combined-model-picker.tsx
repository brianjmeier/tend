/** One conversation control for program and model. Program tabs only browse;
 * the current program's model can be chosen through its existing setting.
 * Other programs need a future atomic program/model SDK gesture. */
import { useCallback, useEffect, useId, useRef, useState } from "react"
import type { ConversationProgramsAnswer } from "../../../tend/src/index"
import { cx, faceOfRow, FOCUS_RING, Icon, ProgramMark, ProviderModelMenu, programNameOf, useProgramAvailability, useRestoreFocus, type ProgramIdentity } from "../../../kit/src/index"
import { useDismiss } from "../shell/use-dismiss"
import { ModelMenu } from "./model-menu"
import type { ModelChoice } from "./use-chat"

export type CombinedModelPickerProps = {
  readonly sessionId: string
  readonly face: ProgramIdentity
  readonly active: boolean
  readonly busy: boolean
  readonly busyReason?: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly modelName: string | null
  readonly currentModel: string | null
  readonly rows: readonly ModelChoice[]
  readonly defaultKey: string | null
  readonly onModel: (choice: ModelChoice) => void
  readonly onDefault: (choice: ModelChoice | null) => void
  readonly loadPrograms: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly note?: string
  readonly emptyMessage?: string
  readonly modelLabel?: string
  readonly disabled?: boolean
}

const matches = (choice: ModelChoice, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const haystack = `${choice.name} ${choice.provider}/${choice.id}`.toLocaleLowerCase()
  return terms.every(term => haystack.includes(term))
}

export function CombinedModelPicker(props: CombinedModelPickerProps) {
  const { sessionId, face, active, busy, open, onOpenChange, modelName, currentModel, rows, defaultKey, onModel, onDefault, loadPrograms, note, emptyMessage, modelLabel, disabled = false } = props
  const [tab, setTab] = useState(face.program)
  const [query, setQuery] = useState("")
  const container = useRef<HTMLDivElement | null>(null)
  const browsed = useRef(false)
  const busyId = useId()
  const load = useCallback((signal: AbortSignal) => loadPrograms(signal), [loadPrograms])
  const shownOpen = open && !busy
  const availability = useProgramAvailability({ open: shownOpen, active, key: sessionId, load })
  useRestoreFocus(shownOpen)
  useDismiss(shownOpen, target => target instanceof Node && (container.current?.contains(target) ?? false), () => onOpenChange(false))

  useEffect(() => { if (busy && open) onOpenChange(false) }, [busy, open, onOpenChange])
  useEffect(() => { setTab(face.program) }, [face.program, sessionId])
  useEffect(() => { if (!open) { setQuery(""); browsed.current = false } }, [open])
  useEffect(() => {
    if (shownOpen && availability.currentProgram && !browsed.current) setTab(availability.currentProgram)
  }, [shownOpen, availability.currentProgram])
  const currentProgram = availability.currentProgram || face.program
  const currentFace = shownOpen && availability.currentProgram ? faceOfRow(availability.rows, availability.currentProgram) : face
  const programName = programNameOf(currentFace)
  const programs = availability.rows.length > 0 ? availability.rows : [{ id: face.program, label: programName, state: "ready" as const, available: true }]
  const listed = rows.filter(choice => matches(choice, query))

  return <div ref={container} className="relative flex min-w-0 shrink-0 items-center" data-provider-control="">
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={shownOpen}
      aria-label={`Provider and model: ${programName}, ${modelName || "choose model"}`}
      aria-describedby={busy ? busyId : undefined}
      disabled={busy}
      title={`${programName} · ${modelName || "Choose model"}`}
      className={cx("flex h-6 min-w-0 max-w-[200px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50", shownOpen && "bg-selected", FOCUS_RING)}
      onClick={() => onOpenChange(!open)}
    >
      <ProgramMark program={currentFace.program} label={programName} icon={currentFace.icon} size={14} />
      <span className="truncate text-ui text-ink">{modelName || "Model"}</span>
      <Icon name="chevron_d" size={10} />
    </button>
    {busy ? <span id={busyId} className="sr-only">{props.busyReason ?? "Available when idle"}</span> : null}
    {shownOpen ? <ProviderModelMenu
      programs={programs}
      selectedId={tab}
      currentId={currentProgram}
      onTab={id => { browsed.current = true; setTab(id); setQuery("") }}
      search={query}
      onSearch={setQuery}
      models={<ModelMenu rows={listed} current={currentModel} defaultKey={defaultKey} onChoose={choice => { if (disabled) return; onModel(choice); onOpenChange(false) }} onDefault={onDefault}
        disabled={disabled} {...(modelLabel === undefined ? {} : { label: modelLabel })}
        {...(note === undefined ? {} : { note })}
        emptyMessage={query ? "No matching models" : emptyMessage ?? "No models yet"} />}
      other={<div className="px-2 py-2 text-ui text-muted">
        <p className="m-0">Model choices for {programs.find(row => row.id === tab)?.label ?? tab} are unavailable here yet.</p>
        <p className="mt-2">Choosing one will switch the program and model together.</p>
        {programs.find(row => row.id === tab)?.reason ? <p className="mt-2">{programs.find(row => row.id === tab)?.reason}</p> : null}
      </div>}
      status={<>
        {availability.loading ? <p role="status" className="m-0 px-2 text-meta text-muted">Loading providers…</p> : null}
        {availability.error ? <p role="status" className="m-0 px-2 text-meta text-red">{availability.error}</p> : null}
      </>}
    /> : null}
  </div>
}
