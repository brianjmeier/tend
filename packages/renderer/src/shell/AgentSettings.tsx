
import { useEffect, useRef, useState } from "react"

import {
  Banner,
  cx,
  EmptyState,
  faceOfRow,
  Icon,
  IconButton,
  IntakeChoice,
  Press,
  ProgramMenu,
  ProgramTrigger,
  refusalOf,
  StateDot,
  useDismiss,
  Wait,
} from "../../../kit/src/index"
import type { AgentAccountRow, AgentLaunchPreview, AgentPolicyChange, AgentPolicyHost, AgentPolicyListing, AgentStationProgram, AgentStationRow } from "../../../protocol/src/agents-wire"
import type { TendClientPort } from "../../../protocol/src/client"
import type { AgentChoice, AgentModel, AgentOverride } from "../../../tend/src/index"
import { modelNameOf, modelOfValue, modelValueOf } from "../../../tend/src/agent-model"
import { WARNING_MOVES, type FallbackRules, type WarningMove } from "../../../tend/src/handoff"
import { ModelMenu } from "../sessions/model-menu"
import { catalogAgeFromInfo, modelsFromInfo } from "../sessions/use-chat"
import { AccountSettings, accountWordsOf } from "./AccountSettings"

const NOTHING_LISTED: AgentPolicyListing = { hosts: [], unreachable: [] }
export const READING_WORDS = "Reading the agent settings…"
const NO_ACCOUNTS: readonly AgentAccountRow[] = Object.freeze([])
const NO_OVERRIDE: AgentOverride = Object.freeze({})
const DEFAULT_EFFORT = ""
const OWN_ACCOUNT = "own"

const WARNING_WORDS: Readonly<Record<WarningMove, string>> = {
  stay: "Stay until the limit is spent",
  "write-handoff-and-move": "Write a handoff, then move",
}

const COMPACTION_FLOORS: readonly number[] = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

const RETURN_WORDS = { back: "Go back when the limit resets", stay: "Stay on the fallback" } as const

const UNCHOSEN = "Choose…"

type FallbackDraft = { readonly rung: AgentChoice; readonly rules: Partial<FallbackRules> }

const completeRules = (draft: Partial<FallbackRules>): FallbackRules | undefined =>
  draft.onWarning === undefined || draft.compactFromPercent === undefined || draft.returnOnReset === undefined
    ? undefined
    : { onWarning: draft.onWarning, compactFromPercent: draft.compactFromPercent, returnOnReset: draft.returnOnReset }

const rulesSentences = (rules: FallbackRules): readonly string[] => [
  rules.onWarning === "stay"
    ? "On a usage warning the conversation stays where it is."
    : "On a usage warning the conversation finishes its turn, the same agent writes a handoff while it still has usage, and the next rung that is not spent starts from that handoff alone.",
  `When a limit is spent — including before a warned turn ends — the conversation moves to the next rung that is not spent, carrying the whole conversation, compacted there when it fills at least ${String(rules.compactFromPercent)}% of its window, and the prompt the limit refused is sent again.`,
  rules.returnOnReset
    ? "Once the limit it left resets, it goes back at its first idle moment, whoever moved it since."
    : "It stays on the fallback after the limit it left resets.",
]

const programsOf = (stations: readonly AgentStationRow[]): readonly AgentStationProgram[] => {
  const seen = new Map<string, AgentStationProgram>()
  for (const station of stations) {
    for (const program of station.programs) {
      const held = seen.get(program.id)
      const isBetterRow = held === undefined || (!held.available && program.available)
      if (isBetterRow) seen.set(program.id, program)
    }
  }
  return [...seen.values()]
}

const modelWordOf = (program: AgentStationProgram | undefined, model: AgentModel): string => {
  const value = modelValueOf(model)
  return modelsFromInfo(program?.catalog).find((row) => row.value === value)?.name ?? modelNameOf(model.modelId)
}

const previewModelWord = (preview: AgentLaunchPreview | undefined): string => {
  if (preview === undefined || preview.model.kind === "unknown") return "Model preview unavailable"
  return preview.model.kind === "named" ? preview.model.name : preview.model.value
}

const previewEffortWord = (preview: AgentLaunchPreview | undefined): string => {
  if (preview === undefined || preview.effort.kind === "unknown") return "effort preview unavailable"
  return preview.effort.kind === "not-offered" ? "no effort setting" : preview.effort.name
}

const previewWords = (preview: AgentLaunchPreview | undefined): string => {
  if (preview === undefined) return "Launch preview unavailable"
  const model = preview.model.kind === "unknown" ? "model preview unavailable" : previewModelWord(preview)
  return [preview.program.label, model, previewEffortWord(preview)].join(" · ")
}
const choiceWords = (choice: AgentOverride, programs: readonly AgentStationProgram[]): string => {
  const program = programs.find((candidate) => candidate.id === choice.program)
  return [
    program?.label ?? choice.program,
    choice.model === undefined ? undefined : modelWordOf(program, choice.model),
    choice.effort,
    choice.account === undefined ? undefined : accountWordsOf(choice.account),
  ].filter((word): word is string => word !== undefined).join(" · ")
}

const withPreview = (preview: AgentLaunchPreview | null | undefined): { readonly preview?: AgentLaunchPreview } =>
  preview === null || preview === undefined ? {} : { preview }

const isPolicyShared = (hosts: readonly AgentPolicyHost[]): boolean => {
  const policyOf = (host: AgentPolicyHost) => JSON.stringify([host.default ?? null, host.fallback, host.handoff])
  return hosts.every((host) => policyOf(host) === policyOf(hosts[0]!))
}

function AgentChoiceEditor({
  label,
  value,
  inherited,
  preview,
  programs,
  accounts,
  onChange,
}: {
  readonly label: string
  readonly value: AgentOverride
  readonly inherited?: string
  readonly preview?: AgentLaunchPreview
  readonly programs: readonly AgentStationProgram[]
  readonly accounts: readonly AgentAccountRow[]
  readonly onChange: (next: AgentOverride) => void
}) {
  const [open, setOpen] = useState<"program" | "model" | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  useDismiss(open !== null, (target) => target instanceof Node && root.current?.contains(target) === true, () => setOpen(null))
  const programId = value.program ?? preview?.program.id ?? inherited ?? ""
  const program = programs.find((candidate) => candidate.id === programId)
  const models = modelsFromInfo(program?.catalog)
  const age = catalogAgeFromInfo(program?.catalog)
  const isCatalogOld = age !== null && !age.selectable
  const unavailable = (program?.catalog as { readonly message?: unknown } | undefined)?.message
  const listed = program?.efforts ?? []
  const efforts = value.effort === undefined || listed.includes(value.effort) ? listed : [...listed, value.effort]
  const programAccounts = accounts.filter((account) => account.program === programId)
  const model = value.model
  const resolved = preview?.program.id === programId ? preview : undefined
  let modelWord = previewModelWord(resolved)
  if (resolved === undefined && model !== undefined) modelWord = modelWordOf(program, model)
  if (resolved !== undefined && resolved.model.kind !== "unknown" && model !== undefined && modelValueOf(model) !== resolved.model.value) {
    modelWord = modelWordOf(program, model)
  }
  const choose = (next: AgentOverride) => {
    setOpen(null)
    onChange(next)
  }
  const { model: _model, ...withoutModel } = value
  return (
    <div ref={root} role="group" aria-label={label} className="relative flex min-w-0 flex-wrap items-center gap-1" data-agent-choice={label}>
      <div className="relative">
        <ProgramTrigger face={faceOfRow(programs, programId)} open={open === "program"} onPress={() => setOpen((held) => (held === "program" ? null : "program"))} />
        {open === "program" ? (
          <ProgramMenu rows={programs} currentId={programId} placement="below" onChoose={(row) => choose({ program: row.id })} />
        ) : null}
      </div>
      <div className="relative">
        <Press kind="ghost" size="sm" icon="sparkles" label={`${label} model: ${modelWord}`} onClick={() => setOpen((held) => (held === "model" ? null : "model"))}>
          <span className="max-w-[160px] truncate">{modelWord}</span>
        </Press>
        {open === "model" ? (
          <div className="absolute left-0 top-7 z-[30] w-[320px]">
            <ModelMenu
              rows={models}
              current={model === undefined ? null : modelValueOf(model)}
              defaultKey={null}
              label={`${label} model`}
              emptyMessage={typeof unavailable === "string" ? unavailable : "No models listed"}
              {...(isCatalogOld ? { note: "This catalog is too old to choose from; start a session to refresh it." } : {})}
              disabled={isCatalogOld}
              programLabel={program?.label ?? programId}
              onChoose={(choice) => choose({ ...value, program: programId, model: modelOfValue(choice.value) })}
            />
          </div>
        ) : null}
      </div>
      {model === undefined ? null : (
        <IconButton name="x" label={`Clear ${label} model`} size={12} box={24} tone="faint" onClick={() => onChange(withoutModel)} />
      )}
      {efforts.length === 0 ? null : (
        <span role="group" aria-label={`${label} effort`}>
          <IntakeChoice
            icon="brain"
            value={value.effort ?? (resolved?.effort.kind === "named" ? resolved.effort.name : "Effort preview unavailable")}
            options={[{ label: "default effort", value: DEFAULT_EFFORT }, ...efforts.map((effort) => ({ label: effort, value: effort }))]}
            onChoose={(effort) => {
              const { effort: _effort, ...withoutEffort } = value
              onChange(effort === DEFAULT_EFFORT ? withoutEffort : { ...value, program: programId, effort })
            }}
          />
        </span>
      )}
      {programAccounts.length === 0 ? null : (
        <span role="group" aria-label={`${label} account`}>
          <IntakeChoice
            icon="users"
            value={accountWordsOf(value.account ?? OWN_ACCOUNT)}
            options={programAccounts.map((account) => ({ label: accountWordsOf(account.name), value: account.name }))}
            onChoose={(account) => {
              const { account: _account, ...withoutAccount } = value
              onChange(account === OWN_ACCOUNT ? withoutAccount : { ...value, program: programId, account })
            }}
          />
        </span>
      )}
    </div>
  )
}

export function AgentSettings({
  client,
  phone,
  signInPollMs,
}: {
  readonly client: Pick<TendClientPort, "agents" | "configureStationDefaults">
  readonly phone?: boolean
  readonly signInPollMs?: number
}) {
  const [listing, setListing] = useState<AgentPolicyListing>(NOTHING_LISTED)
  const [hasAnswered, setHasAnswered] = useState(false)
  const [readFailure, setReadFailure] = useState<string | null>(null)
  const [writeFailure, setWriteFailure] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<FallbackDraft | null>(null)

  const read = () =>
    client.agents.policy().then(
      (answer) => {
        setListing(answer)
        setReadFailure(null)
        setHasAnswered(true)
      },
      (error: unknown) => setReadFailure(refusalOf(error, "Tend could not read the agent settings.")),
    )

  useEffect(() => {
    void read()
  }, [client])

  const write = (verb: () => Promise<unknown>, fallback: string) => {
    setWriteFailure(null)
    void verb().then(
      () => read(),
      (error: unknown) => setWriteFailure(refusalOf(error, fallback)),
    )
  }

  const configure = (change: AgentPolicyChange) =>
    write(() => client.agents.configure(change), "Tend could not change the agent policy.")

  const override = (stationId: string, agent: AgentOverride | null) =>
    write(() => client.configureStationDefaults(stationId, { agent }), "Tend could not change the station's agent.")

  const isReading = !hasAnswered && readFailure === null
  const line = phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui"
  const row = cx("flex items-center gap-3 border-b border-line text-ink", line)
  const inset = phone ? "pl-4" : "pl-[22px]"
  const note = cx("m-0 py-1 text-meta text-muted", phone ? "px-4" : "pl-[22px]")
  const pressSize = phone ? "touch" : "sm"
  const hosts = listing.hosts
  const policy = hosts.find((host) => host.local) ?? hosts[0]
  const programs = programsOf(hosts.flatMap((host) => host.stations))
  const accounts = policy?.accounts ?? NO_ACCOUNTS
  const firstProgram = programs[0]?.id
  const labelOf = (program: string): string => programs.find((candidate) => candidate.id === program)?.label ?? program

  const offer = (words: string, act: (program: string) => void) =>
    firstProgram === undefined ? null : (
      <Press kind="quiet" size={pressSize} icon="plus" onClick={() => act(firstProgram)}>{words}</Press>
    )

  const policySection = (held: AgentPolicyHost) => {
    const fallback = held.fallback
    const rungs = fallback?.rungs ?? []
    const withRungs = (next: readonly AgentChoice[]): AgentPolicyChange =>
      fallback === null || next.length === 0 ? { fallback: null } : { fallback: { rungs: next, rules: fallback.rules } }
    const withRung = (index: number, rung: AgentChoice) => withRungs(rungs.map((each, at) => (at === index ? rung : each)))
    const moved = (index: number, by: -1 | 1) => {
      const next = [...rungs]
      const [rung] = next.splice(index, 1)
      next.splice(index + by, 0, rung!)
      return withRungs(next)
    }
    const drafting = fallback === null ? draft : null
    const shownRules: Partial<FallbackRules> = fallback === null ? drafting?.rules ?? {} : fallback.rules
    const redraft = (next: FallbackDraft) => {
      const rules = completeRules(next.rules)
      setDraft(next)
      if (rules === undefined) return
      write(() => client.agents.configure({ fallback: { rungs: [next.rung], rules } }).then(() => setDraft(null)), "Tend could not change the agent policy.")
    }
    const chooseRule = (change: Partial<FallbackRules>) => {
      if (fallback !== null) configure({ fallback: { rungs: fallback.rungs, rules: { ...fallback.rules, ...change } } })
      else if (drafting !== null) redraft({ ...drafting, rules: { ...drafting.rules, ...change } })
    }
    return (
      <section aria-label="Every machine" data-agent-policy="">
        <div className={row}>
          <Icon name="users" size={14} className="text-faint" />
          <span className="min-w-0 flex-1 truncate font-medium">Every machine</span>
          <span className="font-mono text-fact text-muted">written to each reachable host</span>
        </div>
        {isPolicyShared(hosts) ? null : (
          <p className={note}>The machines hold different policies; the next change here writes this one to all of them.</p>
        )}
        <div className={cx(row, inset)} data-agent-default="">
          <span className="w-[72px] flex-none text-muted">Default</span>
          {held.default === undefined ? (
            <>
              <span className="min-w-0 flex-1 truncate text-muted">Each station's own agent</span>
              {offer("Set default", (program) => configure({ default: { program } }))}
            </>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <AgentChoiceEditor label="Default" value={held.default} preview={held.defaultPreview} programs={programs} accounts={accounts} onChange={(next) => configure({ default: { ...next, program: next.program ?? held.default!.program } })} />
              </div>
              <IconButton name="x" label="Clear the default" size={13} box={24} tone="faint" onClick={() => configure({ default: null })} />
            </>
          )}
        </div>
        {rungs.map((rung, index) => (
          <div key={`${index}:${rung.program}`} className={cx(row, inset)} data-agent-rung={index + 1}>
            <span className="w-[72px] flex-none text-muted">{index === 0 ? "Fallback" : ""} <span className="font-mono text-fact">{index + 1}</span></span>
            <div className="min-w-0 flex-1">
              <AgentChoiceEditor label={`Fallback ${index + 1}`} value={rung} {...withPreview(held.rungPreviews?.[index])} programs={programs} accounts={accounts} onChange={(next) => configure(withRung(index, { ...next, program: next.program ?? rung.program }))} />
            </div>
            <IconButton name="chevron_d" label={`Move fallback ${index + 1} up`} size={13} box={24} tone="faint" className="rotate-180" disabled={index === 0} onClick={() => configure(moved(index, -1))} />
            <IconButton name="chevron_d" label={`Move fallback ${index + 1} down`} size={13} box={24} tone="faint" disabled={index === rungs.length - 1} onClick={() => configure(moved(index, 1))} />
            <IconButton name="trash" label={`Remove fallback ${index + 1}`} size={13} box={24} tone="faint" onClick={() => configure(withRungs(rungs.filter((_, at) => at !== index)))} />
          </div>
        ))}
        {drafting === null ? null : (
          <div className={cx(row, inset)} data-agent-rung="1">
            <span className="w-[72px] flex-none text-muted">Fallback <span className="font-mono text-fact">1</span></span>
            <div className="min-w-0 flex-1">
              <AgentChoiceEditor label="Fallback 1" value={drafting.rung} programs={programs} accounts={accounts} onChange={(next) => redraft({ ...drafting, rung: { ...next, program: next.program ?? drafting.rung.program } })} />
            </div>
            <IconButton name="x" label="Discard the new fallback" size={13} box={24} tone="faint" onClick={() => setDraft(null)} />
          </div>
        )}
        {fallback === null && drafting === null ? (
          <div className={cx(row, inset)}>
            <span className="w-[72px] flex-none text-muted">Fallback</span>
            <span className="min-w-0 flex-1 truncate text-muted">None — a spent agent waits for its limit to reset</span>
            {offer("Add fallback", (program) => setDraft({ rung: { program }, rules: {} }))}
          </div>
        ) : null}
        {fallback === null ? null : (
          <>
            <div className={cx(row, inset)}>
              <span className="w-[72px] flex-none" />
              <span className="min-w-0 flex-1" />
              {offer("Add fallback", (program) => configure({ fallback: { rungs: [...rungs, { program }], rules: fallback.rules } }))}
            </div>
          </>
        )}
        {fallback === null && drafting === null ? null : (
          <>
            <div className={cx(row, inset)} data-agent-rule="warning">
              <span className="w-[72px] flex-none text-muted">Warning</span>
              <span role="group" aria-label="On a warning" className="min-w-0 flex-1">
                <IntakeChoice
                  icon="bolt"
                  value={shownRules.onWarning === undefined ? UNCHOSEN : WARNING_WORDS[shownRules.onWarning]}
                  options={WARNING_MOVES.map((move) => ({ label: WARNING_WORDS[move], value: move }))}
                  onChoose={(move) => {
                    const chosen = WARNING_MOVES.find((each) => each === move)
                    if (chosen !== undefined) chooseRule({ onWarning: chosen })
                  }}
                />
              </span>
            </div>
            <div className={cx(row, inset)} data-agent-rule="compaction">
              <span className="w-[72px] flex-none text-muted">Compact</span>
              <span role="group" aria-label="Compact from" className="min-w-0 flex-1">
                <IntakeChoice
                  icon="package"
                  value={shownRules.compactFromPercent === undefined ? UNCHOSEN : `from ${String(shownRules.compactFromPercent)}% full`}
                  options={COMPACTION_FLOORS.map((percent) => ({ label: `from ${String(percent)}% full`, value: String(percent) }))}
                  onChoose={(percent) => chooseRule({ compactFromPercent: Number(percent) })}
                />
              </span>
            </div>
            <div className={cx(row, inset)} data-agent-rule="return">
              <span className="w-[72px] flex-none text-muted">Return</span>
              <span role="group" aria-label="After the reset" className="min-w-0 flex-1">
                <IntakeChoice
                  icon="refresh"
                  value={shownRules.returnOnReset === undefined ? UNCHOSEN : shownRules.returnOnReset ? RETURN_WORDS.back : RETURN_WORDS.stay}
                  options={[{ label: RETURN_WORDS.back, value: "back" }, { label: RETURN_WORDS.stay, value: "stay" }]}
                  onChoose={(choice) => chooseRule({ returnOnReset: choice === "back" })}
                />
              </span>
            </div>
          </>
        )}
        {fallback === null ? null : (
          <div data-agent-rules-words="">
            {rulesSentences(fallback.rules).map((sentence) => <p key={sentence} className={note}>{sentence}</p>)}
          </div>
        )}
      </section>
    )
  }

  const stationRow = (host: AgentPolicyHost, station: AgentStationRow) => {
    const key = `${host.machine}/${station.stationId}`
    const isEditing = editing === key
    const hasOverride = station.override !== undefined
    const preview = station.refusal !== undefined ? "refused" : previewWords(station.launchPreview)
    return (
      <div key={station.stationId} className={inset} data-agent-station={station.stationId}>
        <div className={row}>
          <StateDot state={station.refusal === undefined ? "settled" : "broken"} size={6} />
          <span className="w-[120px] max-w-[35%] flex-none truncate" title={station.title}>{station.title}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-fact text-muted" title={preview}>
            {preview}
          </span>
          {hasOverride ? <span className="shrink-0 font-mono text-fact text-accent">override</span> : null}
          <IconButton name="pencil" label={`Change ${station.title}'s agent`} size={13} box={24} tone="faint" active={isEditing} onClick={() => setEditing((held) => (held === key ? null : key))} />
          {hasOverride ? (
            <IconButton name="x" label={`Clear ${station.title}'s override`} size={13} box={24} tone="faint" onClick={() => override(station.stationId, null)} />
          ) : null}
        </div>
        {station.refusal === undefined ? null : <p className={cx(note, "text-red")}>{station.refusal}</p>}

        {isEditing ? (
          <div className="py-2">
            <p className={note}>Changes here apply to this station. Clearing the override restores its inherited agent settings.</p>
            <AgentChoiceEditor
              label={`${station.title} override`}
              value={station.override ?? NO_OVERRIDE}
              preview={station.launchPreview}
              {...(station.effective === undefined ? {} : { inherited: station.effective.program })}
              programs={station.programs}
              accounts={host.accounts}
              onChange={(next) => override(station.stationId, next)}
            />
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className={phone ? "" : "px-[10px] py-1"} data-agent-settings="">
      <p className={cx("m-0 pb-2 text-meta text-muted", phone && "px-4")}>Manage agent defaults and station overrides. Sign-in accounts are listed under the machine that holds them.</p>
      {readFailure === null ? null : <Banner tone="lost" onRetry={() => void read()}>{readFailure}</Banner>}
      {writeFailure === null ? null : <Banner tone="lost">{writeFailure}</Banner>}
      {isReading ? (
        <div className={cx("flex items-center text-muted", line)} data-agent-reading="">
          <Wait busy size="sm">{READING_WORDS}</Wait>
        </div>
      ) : null}
      {hasAnswered && hosts.length === 0 && listing.unreachable.length === 0 ? <EmptyState icon="leaf">No machine answered</EmptyState> : null}
      {policy === undefined ? null : policySection(policy)}
      {hosts.map((host) => (
        <section key={host.machine} aria-label={host.machine} data-agent-host={host.machine}>
          <div className={row}>
            <Icon name="bolt" size={14} className="text-faint" />
            <span className="min-w-0 flex-1 truncate font-mono font-medium">{host.machine}</span>
            <span className="font-mono text-fact text-muted">
              {host.stations.length} {host.stations.length === 1 ? "station" : "stations"}
            </span>
          </div>
          {host.stations.length === 0 ? <p className={note}>No station here runs an agent.</p> : null}
          {host.stations.map((station) => stationRow(host, station))}
          <AccountSettings
            machine={host.machine}
            accounts={host.accounts}
            programLabel={labelOf}
            agents={client.agents}
            onChanged={() => void read()}
            {...(phone === undefined ? {} : { phone })}
            {...(signInPollMs === undefined ? {} : { pollMs: signInPollMs })}
          />
        </section>
      ))}
      {listing.unreachable.map((entry) => (
        <section key={entry.machineId} aria-label={entry.machineId} data-agent-host={entry.machineId} data-agent-unreachable="">
          <div className={row}>
            <StateDot state="gone" size={6} />
            <span className="min-w-0 flex-1 truncate font-mono font-medium">{entry.machineId}</span>
            <span className="font-mono text-fact text-muted">out of reach</span>
          </div>
          <p className={note}>{entry.detail}</p>
        </section>
      ))}
    </div>
  )
}
