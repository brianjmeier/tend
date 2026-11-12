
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
  Switch,
  useDismiss,
  Wait,
} from "../../../kit/src/index"
import type { AgentAccountRow, AgentLaunchPreview, AgentPolicyEdit, AgentPolicyHost, AgentPolicyListing, AgentStationProgram, AgentStationRow } from "../../../protocol/src/agents-wire"
import type { TendClientPort } from "../../../protocol/src/client"
import type { AgentChoice, AgentLadder, AgentModel, AgentOverride } from "../../../tend/src/index"
import { modelNameOf, modelOfValue, modelValueOf } from "../../../tend/src/agent-model"
import { REFUSAL_RETURNS, REST_OF_STATIONS, WARNING_MOVES, namedStationsOf, refusalReturnOf, type FallbackRules, type LadderStations, type RefusalReturn, type WarningMove } from "../../../tend/src/handoff"
import { ModelPicker } from "../sessions/model-picker"
import { modelsFromInfo } from "../sessions/use-chat"
import { accountWordsOf, FIRST_ACCOUNT_WORDS, shownAccountsOf } from "./AccountSettings"
import { ProxiedServerSettings } from "./ProxiedServerSettings"
import { isHomeProgram, subscriptionOf } from "../../../tend/src/program-accounts"

const NOTHING_LISTED: AgentPolicyListing = { hosts: [], unreachable: [] }
const lastListings = new WeakMap<object, AgentPolicyListing>()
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

const REFUSAL_RETURN_WORDS: Readonly<Record<RefusalReturn, string>> = {
  "on-next-prompt": "Go back on the next message",
  stay: "Stay on the refusal fallback",
}

const UNCHOSEN = "Choose…"
const MODEL_PLACEHOLDER = "Model"
const EFFORT_PLACEHOLDER = "Effort"

type FallbackDraft = { readonly name: string; readonly stations: LadderStations; readonly rung: AgentChoice; readonly rules: Partial<FallbackRules> }

const FIRST_LADDER = "default"

const completeRules = (draft: Partial<FallbackRules>): FallbackRules | undefined =>
  draft.onWarning === undefined || draft.compactFromPercent === undefined || draft.returnOnReset === undefined
    ? undefined
    : { onWarning: draft.onWarning, compactFromPercent: draft.compactFromPercent, returnOnReset: draft.returnOnReset, probes: draft.probes ?? [] }

const unrefusedCatalogOf = (catalog: unknown): unknown => {
  const models = (catalog as { readonly models?: { readonly models?: unknown } } | null)?.models
  if (models === undefined || !Array.isArray(models.models)) return catalog
  const rows = models.models.map((row: unknown) => {
    if (typeof row !== "object" || row === null || !("refusal" in row)) return row
    const { refusal: _stationOnly, ...unrefused } = row
    return unrefused
  })
  return { ...(catalog as object), models: { ...models, models: rows } }
}

const programsOf = (stations: readonly AgentStationRow[]): readonly AgentStationProgram[] => {
  const seen = new Map<string, AgentStationProgram>()
  for (const station of stations) {
    for (const program of station.programs) {
      const held = seen.get(program.id)
      const isBetterRow = held === undefined || (!held.available && program.available)
      if (isBetterRow) seen.set(program.id, { ...program, catalog: unrefusedCatalogOf(program.catalog) })
    }
  }
  return [...seen.values()]
}

const modelWordOf = (program: AgentStationProgram | undefined, model: AgentModel): string => {
  const value = modelValueOf(model)
  return modelsFromInfo(program?.catalog).find((row) => row.value === value)?.name ?? modelNameOf(model.modelId)
}

const previewModelWord = (preview: AgentLaunchPreview): string => {
  if (preview.model.kind === "unknown") return "Model preview unavailable"
  return preview.model.kind === "named" ? preview.model.name : preview.model.value
}

const previewEffortWord = (preview: AgentLaunchPreview): string => {
  if (preview.effort.kind === "unknown") return "effort preview unavailable"
  return preview.effort.kind === "not-offered" ? "no effort setting" : preview.effort.name
}

const previewWords = (preview: AgentLaunchPreview): string => {
  const model = preview.model.kind === "unknown" ? "model preview unavailable" : previewModelWord(preview)
  return [preview.program.label, model, previewEffortWord(preview)].join(" · ")
}

const shownModelWord = (program: AgentStationProgram | undefined, model: AgentModel | undefined, resolved: AgentLaunchPreview | undefined): string => {
  if (resolved === undefined) return model === undefined ? MODEL_PLACEHOLDER : modelWordOf(program, model)
  const isChosenOverPreview = model !== undefined && resolved.model.kind !== "unknown" && modelValueOf(model) !== resolved.model.value
  return isChosenOverPreview ? modelWordOf(program, model) : previewModelWord(resolved)
}

const shownEffortWord = (effort: string | undefined, resolved: AgentLaunchPreview | undefined): string => {
  if (effort !== undefined) return effort
  if (resolved === undefined) return EFFORT_PLACEHOLDER
  return resolved.effort.kind === "named" ? resolved.effort.name : "Effort preview unavailable"
}
const choiceWords = (choice: AgentOverride, programs: readonly AgentStationProgram[]): string => {
  const program = programs.find((candidate) => candidate.id === choice.program)
  return [
    program?.label ?? choice.program,
    choice.model === undefined ? undefined : modelWordOf(program, choice.model),
    choice.effort,
    choice.account === undefined ? undefined : accountWordsOf(choice.program ?? "", choice.account),
  ].filter((word): word is string => word !== undefined).join(" · ")
}

const stationWords = (station: AgentStationRow): string => {
  if (station.refusal !== undefined) return "refused"
  if (station.launchPreview !== undefined) return previewWords(station.launchPreview)
  return station.effective === undefined ? "Launch preview unavailable" : choiceWords(station.effective, station.programs)
}

const withPreview = (preview: AgentLaunchPreview | null | undefined): { readonly preview?: AgentLaunchPreview } =>
  preview === null || preview === undefined ? {} : { preview }

const RELEASE_MINUTES = [5, 15, 30, 60] as const
const NEVER_RELEASED = "never"
const releaseWords = (minutes: number): string => `after ${String(minutes)} minutes idle`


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
  const subscription = subscriptionOf(programId, value.account)
  const listedModels = modelsFromInfo(program?.catalog)
  const models = subscription === undefined ? listedModels : listedModels.filter((row) => {
    const offered = modelOfValue(row.value)
    return "provider" in offered && offered.provider === subscription.provider
  })
  const unavailable = (program?.catalog as { readonly message?: unknown } | undefined)?.message
  const listed = program?.efforts ?? []
  const efforts = value.effort === undefined || listed.includes(value.effort) ? listed : [...listed, value.effort]
  const programAccounts = shownAccountsOf(accounts).filter((account) => account.program === programId)
  const accountOptions = [
    ...(isHomeProgram(programId) ? [{ label: FIRST_ACCOUNT_WORDS, value: OWN_ACCOUNT }] : []),
    ...programAccounts.map((account) => ({ label: accountWordsOf(programId, account.name), value: account.name })),
  ]
  const model = value.model
  const resolved = preview?.program.id === programId ? preview : undefined
  const modelWord = shownModelWord(program, model, resolved)
  const programName = program?.label ?? programId
  const choose = (next: AgentOverride) => {
    setOpen(null)
    onChange(next)
  }
  const { model: _model, ...withoutModel } = value
  return (
    <div ref={root} role="group" aria-label={label} className="relative flex min-w-0 flex-wrap items-center gap-1" data-agent-choice={label}>
      <div className="relative">
        <ProgramTrigger named face={faceOfRow(programs, programId)} open={open === "program"} onPress={() => setOpen((held) => (held === "program" ? null : "program"))} />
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
            <ModelPicker
              rows={models}
              refreshing={false}
              current={model === undefined ? null : modelValueOf(model)}
              defaultKey={null}
              label={`${label} model`}
              emptyMessage={typeof unavailable === "string" ? unavailable : "No models listed"}
              programLabel={programName}
              {...(subscription === undefined ? {} : { note: `Only ${subscription.label} models are offered.` })}
              unset={{ label: `${programName}'s default`, onChoose: () => choose(withoutModel) }}
              onChoose={(choice) => choose({ ...value, program: programId, model: modelOfValue(choice.value) })}
            />
          </div>
        ) : null}
      </div>
      {efforts.length === 0 ? null : (
        <span role="group" aria-label={`${label} effort`}>
          <IntakeChoice
            icon="brain"
            value={shownEffortWord(value.effort, resolved)}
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
            value={accountWordsOf(programId, value.account ?? OWN_ACCOUNT)}
            options={accountOptions}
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
}: {
  readonly client: Pick<TendClientPort, "agents" | "configureStationDefaults">
  readonly phone?: boolean
}) {
  const lastListing = lastListings.get(client.agents)
  const [listing, setListing] = useState<AgentPolicyListing>(lastListing ?? NOTHING_LISTED)
  const [hasAnswered, setHasAnswered] = useState(lastListing !== undefined)
  const [readFailure, setReadFailure] = useState<string | null>(null)
  const [writeFailure, setWriteFailure] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<FallbackDraft | null>(null)
  const [newLadder, setNewLadder] = useState("")

  const read = () =>
    client.agents.policy().then(
      (answer) => {
        lastListings.set(client.agents, answer)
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


  const override = (stationId: string, agent: AgentOverride | null) =>
    write(() => client.configureStationDefaults(stationId, { agent }), "Tend could not change the station's agent.")

  const isReading = !hasAnswered && readFailure === null
  const line = phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui"
  const row = cx("flex items-center gap-3 border-b border-line text-ink", line)
  const inset = phone ? "pl-4" : "pl-[22px]"
  const note = cx("m-0 py-1 text-meta text-muted", phone ? "px-4" : "pl-[22px]")
  const pressSize = phone ? "touch" : "sm"
  const hosts = listing.hosts

  const policySection = (held: AgentPolicyHost) => {
    const configure = (change: AgentPolicyEdit) =>
      write(() => client.agents.configure({ machine: held.machine, ...change }), "Tend could not change the agent policy.")
    const programs = programsOf(held.stations)
    const accounts = held.accounts
    const firstProgram = programs[0]?.id
    const offer = (words: string, act: (program: string) => void) =>
      firstProgram === undefined ? null : (
        <Press kind="quiet" size={pressSize} icon="plus" onClick={() => act(firstProgram)}>{words}</Press>
      )
    const ladders = held.ladders
    const names = Object.keys(ladders).sort((left, right) => (left === FIRST_LADDER ? -1 : right === FIRST_LADDER ? 1 : left.localeCompare(right)))
    const drafting = draft !== null && !Object.hasOwn(ladders, draft.name) ? draft : null
    const isOneOfMany = names.length + (drafting === null ? 0 : 1) > 1
    const named = (name: string, words: string) => (isOneOfMany ? `${name} ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words)
    const redraft = (next: FallbackDraft) => {
      const rules = completeRules(next.rules)
      setDraft(next)
      if (rules === undefined) return
      write(() => client.agents.configure({ machine: held.machine, ladders: { [next.name]: { rungs: [next.rung], rules, stations: next.stations } } }).then(() => setDraft(null)), "Tend could not change the agent policy.")
    }
    const restHeldBy = names.find((name) => ladders[name]!.stations === REST_OF_STATIONS)
    const servesRow = (name: string, stations: LadderStations, change: (stationId: string, on: boolean) => void, serveRest: (on: boolean) => void) => (
      <div className={cx(row, inset)} data-agent-serves={name}>
        <span className="w-[72px] flex-none text-muted">Serves</span>
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1">
          <Switch label="Every other station" title={`${named(name, "Fallback")} serves every other station`} on={stations === REST_OF_STATIONS} {...(restHeldBy === undefined || restHeldBy === name ? { onFlip: serveRest } : {})} />
          {stations === REST_OF_STATIONS ? null : held.stations.length === 0 ? <span className="min-w-0 truncate text-muted">No station here runs an agent</span> : held.stations.map((station) => (
            <Switch key={station.stationId} label={station.title} title={`${named(name, "Fallback")} serves ${station.title}`} on={stations.includes(station.stationId)} onFlip={(on) => change(station.stationId, on)} />
          ))}
        </span>
      </div>
    )
    const rulesRows = (name: string, shownRules: Partial<FallbackRules>, chooseRule: (change: Partial<FallbackRules>) => void, refusal: FallbackRules | undefined) => (
      <>
        <div className={cx(row, inset)} data-agent-rule="warning">
          <span className="w-[72px] flex-none text-muted">Warning</span>
          <span role="group" aria-label={named(name, "On a warning")} className="min-w-0 flex-1">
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
          <span role="group" aria-label={named(name, "Compact from")} className="min-w-0 flex-1">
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
          <span role="group" aria-label={named(name, "After the reset")} className="min-w-0 flex-1">
            <IntakeChoice
              icon="refresh"
              value={shownRules.returnOnReset === undefined ? UNCHOSEN : shownRules.returnOnReset ? RETURN_WORDS.back : RETURN_WORDS.stay}
              options={[{ label: RETURN_WORDS.back, value: "back" }, { label: RETURN_WORDS.stay, value: "stay" }]}
              onChoose={(choice) => chooseRule({ returnOnReset: choice === "back" })}
            />
          </span>
        </div>
        {refusal === undefined ? null : (
          <div className={cx(row, inset)} data-agent-rule="refusal-return">
            <span className="w-[72px] flex-none text-muted">Back</span>
            <span role="group" aria-label={named(name, "After a refusal")} className="min-w-0 flex-1">
              <IntakeChoice
                icon="refresh"
                value={REFUSAL_RETURN_WORDS[refusalReturnOf(refusal)]}
                options={REFUSAL_RETURNS.map((move) => ({ label: REFUSAL_RETURN_WORDS[move], value: move }))}
                onChoose={(move) => {
                  const chosen = REFUSAL_RETURNS.find((each) => each === move)
                  if (chosen !== undefined) chooseRule({ returnAfterRefusal: chosen })
                }}
              />
            </span>
          </div>
        )}
      </>
    )
    const ladderBlock = (name: string, ladder: AgentLadder) => {
      const writeLadder = (next: AgentLadder | null) => configure({ ladders: { [name]: next } })
      const rungs = ladder.rungs
      const withRungs = (next: readonly AgentChoice[]) => writeLadder(next.length === 0 ? null : { ...ladder, rungs: next })
      const withRung = (index: number, rung: AgentChoice) => withRungs(rungs.map((each, at) => (at === index ? rung : each)))
      const moved = (index: number, by: -1 | 1) => {
        const next = [...rungs]
        const [rung] = next.splice(index, 1)
        next.splice(index + by, 0, rung!)
        withRungs(next)
      }
      const serve = (stationId: string, on: boolean) => {
        if (!on) {
          writeLadder({ ...ladder, stations: namedStationsOf(ladder).filter((id) => id !== stationId) })
          return
        }
        const others = Object.fromEntries(Object.entries(ladders)
          .filter(([other, each]) => other !== name && namedStationsOf(each).includes(stationId))
          .map(([other, each]) => [other, { ...each, stations: namedStationsOf(each).filter((id) => id !== stationId) }]))
        configure({ ladders: { ...others, [name]: { ...ladder, stations: [...namedStationsOf(ladder), stationId] } } })
      }
      const serveRest = (on: boolean) => writeLadder({ ...ladder, stations: on ? REST_OF_STATIONS : [] })
      const onRefusal = ladder.onRefusal
      return (
        <div key={name} data-agent-ladder={name}>
          {isOneOfMany ? (
            <div className={cx(row, inset)}>
              <span className="w-[72px] flex-none text-muted">Ladder</span>
              <span className="min-w-0 flex-1 truncate font-mono">{name}</span>
              <IconButton name="trash" label={`Remove the ladder ${name}`} size={13} box={24} tone="faint" onClick={() => writeLadder(null)} />
            </div>
          ) : null}
          {servesRow(name, ladder.stations, serve, serveRest)}
          {rungs.map((rung, index) => (
            <div key={`${index}:${rung.program}`} className={cx(row, inset)} data-agent-rung={index + 1}>
              <span className="w-[72px] flex-none text-muted">{index === 0 ? "Fallback" : ""} <span className="font-mono text-fact">{index + 1}</span></span>
              <div className="min-w-0 flex-1">
                <AgentChoiceEditor label={named(name, `Fallback ${index + 1}`)} value={rung} {...withPreview(held.ladderPreviews?.[name]?.[index])} programs={programs} accounts={accounts} onChange={(next) => withRung(index, { ...next, program: next.program ?? rung.program })} />
              </div>
              <IconButton name="chevron_d" label={`Move ${named(name, "fallback")} ${index + 1} up`} size={13} box={24} tone="faint" className="rotate-180" disabled={index === 0} onClick={() => moved(index, -1)} />
              <IconButton name="chevron_d" label={`Move ${named(name, "fallback")} ${index + 1} down`} size={13} box={24} tone="faint" disabled={index === rungs.length - 1} onClick={() => moved(index, 1)} />
              <IconButton name="trash" label={`Remove ${named(name, "fallback")} ${index + 1}`} size={13} box={24} tone="faint" onClick={() => withRungs(rungs.filter((_, at) => at !== index))} />
            </div>
          ))}
          <div className={cx(row, inset)}>
            <span className="w-[72px] flex-none" />
            <span className="min-w-0 flex-1" />
            {offer(named(name, "Add fallback"), (program) => writeLadder({ ...ladder, rungs: [...rungs, { program }] }))}
          </div>
          <div className={cx(row, inset)} data-agent-refusal="">
            <span className="w-[72px] flex-none text-muted">Refused</span>
            {onRefusal === undefined ? (
              <>
                <span className="min-w-0 flex-1 truncate text-muted">None — a refused turn stops</span>
                {offer(named(name, "Set refusal fallback"), (program) => writeLadder({ ...ladder, onRefusal: { program } }))}
              </>
            ) : (
              <>
                <div className="min-w-0 flex-1">
                  <AgentChoiceEditor label={named(name, "On a refusal")} value={onRefusal} programs={programs} accounts={accounts} onChange={(next) => writeLadder({ ...ladder, onRefusal: { ...next, program: next.program ?? onRefusal.program } })} />
                </div>
                <IconButton name="x" label={`Clear the ${named(name, "refusal fallback")}`} size={13} box={24} tone="faint" onClick={() => writeLadder({ rungs: ladder.rungs, rules: ladder.rules, stations: ladder.stations })} />
              </>
            )}
          </div>
          {rulesRows(name, ladder.rules, (change) => writeLadder({ ...ladder, rules: { ...ladder.rules, ...change } }), onRefusal === undefined ? undefined : ladder.rules)}
        </div>
      )
    }
    const draftBlock = (drafted: FallbackDraft) => (
      <div data-agent-ladder={drafted.name}>
        {isOneOfMany ? (
          <div className={cx(row, inset)}>
            <span className="w-[72px] flex-none text-muted">Ladder</span>
            <span className="min-w-0 flex-1 truncate font-mono">{drafted.name}</span>
          </div>
        ) : null}
        {servesRow(drafted.name, drafted.stations, (stationId, on) =>
          setDraft({ ...drafted, stations: on ? [...namedStationsOf(drafted), stationId] : namedStationsOf(drafted).filter((id) => id !== stationId) }),
        (on) => setDraft({ ...drafted, stations: on ? REST_OF_STATIONS : [] }))}
        <div className={cx(row, inset)} data-agent-rung="1">
          <span className="w-[72px] flex-none text-muted">Fallback <span className="font-mono text-fact">1</span></span>
          <div className="min-w-0 flex-1">
            <AgentChoiceEditor label={named(drafted.name, "Fallback 1")} value={drafted.rung} programs={programs} accounts={accounts} onChange={(next) => redraft({ ...drafted, rung: { ...next, program: next.program ?? drafted.rung.program } })} />
          </div>
          <IconButton name="x" label={`Discard the ${named(drafted.name, "new fallback")}`} size={13} box={24} tone="faint" onClick={() => setDraft(null)} />
        </div>
        {rulesRows(drafted.name, drafted.rules, (change) => redraft({ ...drafted, rules: { ...drafted.rules, ...change } }), undefined)}
      </div>
    )
    const typedName = newLadder.trim()
    const canAdd = typedName !== "" && !Object.hasOwn(ladders, typedName) && drafting === null
    return (
      <div data-agent-policy={held.machine}>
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
        {names.map((name) => ladderBlock(name, ladders[name]!))}
        {drafting === null ? null : draftBlock(drafting)}
        {names.length === 0 && drafting === null ? (
          <div className={cx(row, inset)}>
            <span className="w-[72px] flex-none text-muted">Fallback</span>
            <span className="min-w-0 flex-1 truncate text-muted">None — a spent agent waits for its limit to reset</span>
            {offer("Add fallback", (program) => setDraft({ name: FIRST_LADDER, stations: restHeldBy === undefined ? REST_OF_STATIONS : [], rung: { program }, rules: {} }))}
          </div>
        ) : null}
        {names.length === 0 ? null : (
          <div className={cx(row, inset)} data-agent-new-ladder="">
            <span className="w-[72px] flex-none text-muted">Ladder</span>
            <span className="min-w-0 flex-1">
              <input
                type="text"
                aria-label="New ladder name"
                placeholder="ladder name"
                value={newLadder}
                onChange={(event) => setNewLadder(event.target.value)}
                className="h-6 w-[200px] min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink outline-none"
              />
            </span>
            {firstProgram === undefined ? null : (
              <Press kind="quiet" size={pressSize} icon="plus" disabled={!canAdd} onClick={() => {
                setDraft({ name: typedName, stations: [], rung: { program: firstProgram }, rules: {} })
                setNewLadder("")
              }}>Add ladder</Press>
            )}
          </div>
        )}
        <div className={cx(row, inset)} data-agent-release="">
          <span className="w-[72px] flex-none text-muted">Release</span>
          <span role="group" aria-label="Release idle conversations" className="min-w-0 flex-1">
            <IntakeChoice
              icon="clock"
              value={held.release === undefined ? NEVER_RELEASED : releaseWords(held.release.afterIdleMinutes)}
              options={[...RELEASE_MINUTES.map((minutes) => ({ label: releaseWords(minutes), value: String(minutes) })), { label: NEVER_RELEASED, value: "never" }]}
              onChoose={(choice) => configure({ release: choice === "never" ? null : { afterIdleMinutes: Number(choice) } })}
            />
          </span>
        </div>
      </div>
    )
  }

  const stationRow = (host: AgentPolicyHost, station: AgentStationRow) => {
    const key = `${host.machine}/${station.stationId}`
    const isEditing = editing === key
    const hasOverride = station.override !== undefined
    const preview = stationWords(station)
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
      {readFailure === null ? null : <Banner tone="lost" onRetry={() => void read()}>{readFailure}</Banner>}
      {writeFailure === null ? null : <Banner tone="lost">{writeFailure}</Banner>}
      {isReading ? (
        <div className={cx("flex items-center text-muted", line)} data-agent-reading="">
          <Wait busy size="sm">{READING_WORDS}</Wait>
        </div>
      ) : null}
      {hasAnswered && hosts.length === 0 && listing.unreachable.length === 0 ? <EmptyState icon="leaf">No machine answered</EmptyState> : null}
      {hosts.map((host) => (
        <section key={host.machine} aria-label={host.machine} data-agent-host={host.machine}>
          <div className={row}>
            <Icon name="bolt" size={14} className="text-faint" />
            <span className="min-w-0 flex-1 truncate font-mono font-medium">{host.machine}</span>
            <span className="font-mono text-fact text-muted">
              {host.stations.length} {host.stations.length === 1 ? "station" : "stations"}
            </span>
          </div>
          {policySection(host)}
          <ProxiedServerSettings machine={host.machine} servers={host.proxied} agents={client.agents} {...(phone === undefined ? {} : { phone })} onChanged={() => void read()} />
          {host.stations.length === 0 ? <p className={note}>No station here runs an agent.</p> : null}
          {host.stations.map((station) => stationRow(host, station))}
        </section>
      ))}
      {listing.unreachable.map((entry) => (
        <section key={entry.machineId} aria-label={entry.machineId} data-agent-host={entry.machineId} data-agent-unreachable="">
          <div className={row}>
            <StateDot state="gone" size={6} />
            <span className="min-w-0 flex-1 truncate font-mono font-medium">{entry.machineId}</span>
            <span className="font-mono text-fact text-muted" title={entry.detail}>waiting</span>
          </div>
          <p className={note}>Its settings appear when it answers.</p>
        </section>
      ))}
    </div>
  )
}
