
import { useEffect, useRef, useState } from "react"
import { useTimers } from "../../../kit/src/clock"
import { useMintId } from "../platform/ids"

import { Banner, Chip, cx, EmptyState, FOCUS_RING, Icon, Kbd, Link, PageHeader, Plate, Press, Segmented, StateDot, StationRefusal, StationSettings, type LifeState, type PaneNav } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardMachinePin, TendClientPort, TendSettings, TendInitialSources, TendStation } from "../../../protocol/src/client"
import { StationHeldElsewhere } from "../../../protocol/src/station-refusals"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { openExternalHref } from "../platform/external-links"
import { shortMachine } from "../sessions/names"
import { FRAME_WORD, frameBusy } from "./StationPage"
import { BUILDER_STATION_ID, builderInstalled, builderStationIdOn, DOCS_HREF } from "./palette-index"
import { beginNewStation, newStationRequestId, readNewStationRecord, settleNewStation, writeNewStationRecord, type NewStationAttempt } from "./new-station-request"
import { AgentSettings } from "./AgentSettings"
import { CredentialSettings } from "./CredentialSettings"
import { PathField } from "./PathField"
import { PhoneSettings } from "./PhoneSettings"
import { stationOf } from "./station-of"
import { getUpdatesPort } from "../platform/updates"
import { UpdateSettings } from "./UpdateSettings"

export type SettingsSection = "appearance" | "stations" | "agents" | "credentials" | "phone" | "machines" | "keyboard" | "updates"

export const isSettingsSection = (value: string | undefined): value is SettingsSection =>
  SECTIONS.some(([section]) => section === value)

const SECTIONS: ReadonlyArray<readonly [SettingsSection, string]> = [
  ["updates", "Updates"],
  ["appearance", "Appearance"],
  ["stations", "Stations"],
  ["agents", "Agents"],
  ["credentials", "Credentials"],
  ["phone", "Connections"],
  ["machines", "Machines"],
  ["keyboard", "Keyboard"],
]

const APPEARANCES: ReadonlyArray<{ readonly value: TendSettings["appearance"]; readonly label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
]

const SETTING_KEYS = ["appearance", "stationsDirectory"] as const

export type SettingsPatch = Partial<TendSettings>

export const pendingEdits = (edits: SettingsPatch, served: TendSettings | undefined): SettingsPatch => {
  if (served === undefined) return {}
  const rest: Record<string, unknown> = {}
  for (const key of SETTING_KEYS) {
    const edit = edits[key]
    if (edit !== undefined && edit !== served[key]) rest[key] = edit
  }
  return rest as SettingsPatch
}

const SETTINGS_MEASURE_PX = 560

export const settingsSectionLabel = (section: string): string =>
  SECTIONS.find(([id]) => id === section)?.[1] ?? section

export const newStationOffer = (stationsDirectory: string | undefined): string => {
  const destination = stationsDirectory === undefined ? "the stations directory" : `${stationsDirectory.replace(/\/+$/, "")}/${BUILDER_STATION_ID}`
  return `New station… copies the shipped Station builder template into ${destination} — a copy, never a link; it refuses over an existing directory — and opens its page once the station is active.`
}

export const NEW_STATION_TEMPLATE = "Enter a prepared Station builder source directory on the machine holding your configuration. Choosing a path does not copy it."

const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

const preparationExample = (source: NonNullable<TendInitialSources["preparation"]>): string =>
  `bun run ${shellQuote(source.script)} --source ${shellQuote(source.sourceDirectory)} --output '/absolute/path/to/new recovery'`

export const NEW_STATION_ABSOLUTE = "The shipped template's directory must be an absolute path."

export const BUILDER_INSTALLED = "The Station builder is installed: New station… opens its page, where Start builder… begins an ordinary session."

export const NEW_STATION_PENDING = (directory: string): string =>
  `A copy from ${directory} was sent and not confirmed. New station… sends that same request again; Start another… begins a fresh copy from the field and keeps this one on record.`

export const NEW_STATION_UNRECORDED =
  "Tend could not keep this copy's request on record, so nothing was sent — a request must outlive this page to be retried. Free some browser storage and press New station… again."

export const NEW_STATION_AT_CAPACITY = (unresolved: number): string =>
  `${unresolved} copies were sent and not confirmed — the most Tend keeps on record. Retry one of them; a new copy is refused until one is confirmed.`

export const NEEDS_SETUP = { dot: "needs" as LifeState, word: "needs setup" }

export const boardStanding = (
  boardStation: Pick<TendBoardStation, "frame" | "pendingVersion">,
  reloading: boolean,
  station?: Pick<TendStation, "needsSetup">,
): { readonly dot: LifeState; readonly word: string; readonly failure?: string } => {
  if (station !== undefined && station.needsSetup !== undefined) return NEEDS_SETUP
  if (boardStation.frame !== null) {
    const busy = frameBusy(boardStation.frame.kind)
    return {
      dot: busy ? "needs" : "broken",
      word: (FRAME_WORD[boardStation.frame.kind] ?? boardStation.frame.kind).toLowerCase(),
      ...(busy ? {} : { failure: boardStation.frame.detail }),
    }
  }
  if (reloading) return { dot: "working", word: "reloading" }
  if (boardStation.pendingVersion !== null) return { dot: "needs", word: "outdated" }
  return { dot: "settled", word: "active" }
}

export type MachineRow = {
  readonly machine: string
  readonly boardStations: readonly { readonly pin: TendBoardMachinePin; readonly boardStation: TendBoardStation | undefined }[]
}

export const machineRows = (
  pins: readonly TendBoardMachinePin[],
  boardStations: readonly TendBoardStation[],
): readonly MachineRow[] => {
  const byId = new Map(boardStations.map((boardStation) => [boardStation.id, boardStation]))
  const machines = new Map<string, MachineRow["boardStations"][number][]>()
  for (const pin of pins) {
    const rows = machines.get(pin.pinned) ?? []
    rows.push({ pin, boardStation: byId.get(pin.stationId) })
    machines.set(pin.pinned, rows)
  }
  return [...machines.entries()].map(([machine, rows]) => ({ machine, boardStations: rows }))
}

export const NOT_ON_BOARD: ReturnType<typeof boardStanding> = { dot: "gone", word: "not on the board" }

export const stationStanding = (
  station: TendStation,
  byId: ReadonlyMap<string, TendBoardStation>,
  reloading: ReadonlySet<string>,
): ReturnType<typeof boardStanding> => {
  const boardStation = byId.get(station.stationId ?? `dir:${station.name}`)
  if (boardStation === undefined) return station.needsSetup === undefined ? NOT_ON_BOARD : NEEDS_SETUP
  return boardStanding(boardStation, reloading.has(boardStation.id), station)
}

export const stationTitle = (station: TendStation): string =>
  station.title === undefined ? station.name : station.title

const stationRefusal = (error: unknown): string => {
  if (typeof error === "string") return error
  if (error instanceof Error) return error.message
  return "Tend could not reach the station."
}

export const releaseSentence = (
  facts: { readonly title: string; readonly machine: string; readonly declared: string; readonly liveSessions: number },
): string =>
  facts.liveSessions > 0
    ? `${facts.liveSessions} live on ${shortMachine(facts.machine)} — archive them first.`
    : `Releases ${facts.title} from ${shortMachine(facts.machine)}; its next load moves it to ${shortMachine(facts.declared)}.`

export const KEYS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  [
    "Shell",
    [
      ["⌘K", "Jump to…"],
      ["⌘B", "Sidebar"],
      ["⌘\\", "Split right"],
      ["⌘⇧\\", "Split down"],
      ["⌘W", "Close tab"],
      ["⌘1…9", "Focus pane"],
      ["⌘⇧]", "Next tab"],
      ["⌘⇧[", "Previous tab"],
      ["⌘[", "Back"],
      ["⌘]", "Forward"],
      ["⌘↵", "Open beside"],
      ["⌘E", "Archive"],
      ["⌫ · ⌦", "Archive the focused row"],
      ["⌘,", "Settings"],
      ["⌘⇧R", "Reload stations"],
    ],
  ],
  [
    "Session",
    [
      ["R", "Rename"],
      ["B", "Board"],
      ["⌘⇧B", "Board, from anywhere"],
      ["↑ ↓", "Move between option cards"],
      ["↵", "Answer the card"],
      ["A B C", "Jump to a card"],
      ["Esc", "Abort the run · close a menu"],
    ],
  ],
  [
    "Sheet",
    [
      ["V", "Select"],
      ["H", "Hand"],
      ["S", "Smart draw"],
      ["R", "Rectangle"],
      ["D", "Diamond"],
      ["O", "Ellipse"],
      ["A", "Arrow"],
      ["L", "Line"],
      ["P", "Pencil"],
      ["T", "Text"],
      ["E", "Eraser"],
      ["C", "Colour"],
      ["Esc", "Clear the selection"],
      ["⌘A", "Select all"],
      ["⌫", "Delete"],
      ["⌘D", "Duplicate"],
      ["⌘Z · ⌘⇧Z", "Undo · redo"],
      ["Space + drag", "Pan"],
      ["⌘ + wheel", "Zoom"],
    ],
  ],
  [
    "Composer",
    [
      ["↵", "Send"],
      ["⇧↵", "New line"],
      ["⌘↵", "Follow-up"],
      ["Tab", "Queue while a run is live"],
      ["↑ ↓", "Sent messages"],
      ["⌥↑ ⌥↓", "Thinking level"],
      ["⌘S", "Stash · again to restore"],
      ["Esc", "Abort"],
      ["/", "Commands"],
    ],
  ],
]

const keyCount = KEYS.reduce((sum, [, rows]) => sum + rows.length, 0)

function DocsLink() {
  return (
    <Link href={DOCS_HREF} variant="accent" leaves className="rounded-chip" onOpen={openExternalHref}>
      docs
    </Link>
  )
}

function OwnSettings({ title, open, size }: { readonly title: string; readonly open: (() => void) | null; readonly size: "touch" | "sm" }) {
  if (open === null) return null
  return (
    <div data-own-settings="" className="flex justify-end pt-2">
      <Press kind="quiet" size={size} icon="arrow_ur" label={`More settings in ${title}`} onClick={open}>
        {`More in ${title}`}
      </Press>
    </div>
  )
}

export function SettingsPage({
  client,
  settings,
  initialSources,
  boardStations,
  stations,
  stationsDirectory,
  stationsRefusal,
  pins,
  reloading,
  releasing,
  onReload,
  onRelease,
  onOpenStation,
  ownSettingsOf,
  onOpenSession,
  onRefreshStations,
  directorySuggestions,
  nav,
  phone,
  inset,
  initialSection,
  section: controlledSection,
  onSection,
  storage,
}: {
  readonly client: TendClientPort
  readonly settings: TendSettings | undefined
  readonly initialSources?: TendInitialSources
  readonly boardStations: readonly TendBoardStation[]
  readonly stations: readonly TendStation[]
  readonly stationsDirectory: string | undefined
  readonly stationsRefusal?: string
  readonly pins: readonly TendBoardMachinePin[]
  readonly reloading: ReadonlySet<string>
  readonly releasing: ReadonlySet<string>
  readonly onReload: (stationId: string) => void
  readonly onRelease: (stationId: string) => void
  readonly onOpenStation: (stationId: string) => void
  readonly ownSettingsOf: (stationId: string) => (() => void) | null
  readonly onOpenSession?: (sessionId: string, stationId: string) => void
  readonly onRefreshStations: () => void
  readonly directorySuggestions?: DirectorySuggestionsPort
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  readonly initialSection?: SettingsSection
  readonly section?: string | null
  readonly onSection?: (section: SettingsSection | null) => void
  readonly storage?: Storage
}) {
  const [failure, setFailure] = useState<string | null>(null)
  const [stationsBusy, setStationsBusy] = useState<ReadonlySet<string>>(new Set())
  const [stationsFailures, setStationsFailures] = useState<ReadonlyMap<string, unknown>>(new Map())
  const [configuring, setConfiguring] = useState<string | null>(null)
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set())
  const [ownSection, setOwnSection] = useState<SettingsSection | null>(initialSection ?? (phone ? null : "appearance"))
  const section = onSection === undefined ? ownSection : (controlledSection as SettingsSection | null | undefined) ?? null
  const setSection = onSection ?? setOwnSection
  const [edits, setEdits] = useState<SettingsPatch>({})
  const pending = pendingEdits(edits, settings)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(() => {
    setEdits((held) => {
      const kept = pendingEdits(held, settings)
      return Object.keys(kept).length === Object.keys(held).length ? held : kept
    })
  }, [settings])
  const lastSection = useRef(section)
  useEffect(() => {
    const entered = lastSection.current !== section
    lastSection.current = section
    if (entered && section === "stations") onRefreshStations()
  }, [section, onRefreshStations])
  useEffect(() => {
    setSaved((held) => (held.size === 0 ? held : new Set()))
  }, [section])
  const openSession = onOpenSession === undefined ? () => {} : onOpenSession
  const runStationVerb = (name: string, verb: () => Promise<void>) => {
    setStationsBusy((names) => new Set(names).add(name))
    setStationsFailures((held) => {
      const next = new Map(held)
      next.delete(name)
      return next
    })
    verb()
      .then(
        () => {},
        (error: unknown) => setStationsFailures((held) => new Map(held).set(name, error)),
      )
      .finally(() => {
        setStationsBusy((names) => {
          const next = new Set(names)
          next.delete(name)
          return next
        })
        onRefreshStations()
      })
  }
  const fixStation = (name: string, stationId: string | undefined) =>
    runStationVerb(name, () =>
      client.repairStation(name).then(({ sessionId }) => {
        openSession(sessionId, stationId ?? `dir:${name}`)
      }),
    )
  const openConfigure = (name: string) => {
    setConfiguring(name)
    setStationsFailures((held) => {
      if (!held.has(name)) return held
      const next = new Map(held)
      next.delete(name)
      return next
    })
  }
  const saveConfigure = (station: TendStation, values: Readonly<Record<string, unknown>>) => {
    runStationVerb(station.name, async () => {
      await client.configureStation(station.name, values)
      setConfiguring(null)
      setSaved((held) => new Set(held).add(station.name))
    })
  }
  const reloadStation = (boardStation: TendBoardStation, station: TendStation | undefined) => {
    setSaved((held) => {
      const key = station === undefined ? boardStation.id : station.name
      if (!held.has(key)) return held
      const next = new Set(held)
      next.delete(key)
      return next
    })
    onReload(boardStation.id)
  }
  const live = settings === undefined ? undefined : { ...settings, ...pending }
  const shownStationsDirectory = pending.stationsDirectory ?? stationsDirectory
  const [record, setRecord] = useState(() => readNewStationRecord(storage ?? (typeof window === "undefined" ? undefined : window.localStorage)))
  const pendingCopy = record.pending
  const [template, setTemplate] = useState(pendingCopy?.directory ?? "")
  const [sourceSelection, setSourceSelection] = useState(0)
  const [installing, setInstalling] = useState(false)
  const [loadFailure, setLoadFailure] = useState<unknown | null>(null)
  const [lastSent, setLastSent] = useState<NewStationAttempt | null>(null)
  const mint = useMintId()
  const timers = useTimers()
  const persist = (next: ReturnType<typeof readNewStationRecord>): boolean => {
    if (!writeNewStationRecord(next, storage ?? (typeof window === "undefined" ? undefined : window.localStorage))) return false
    setRecord(next)
    return true
  }
  const send = (attempt: NewStationAttempt) => {
    setLoadFailure(null)
    setLastSent(attempt)
    setInstalling(true)
    void client
      .loadStation({ requestId: attempt.requestId, source: { machine: "local", directory: attempt.directory }, destinationName: BUILDER_STATION_ID, operation: { kind: "create" } })
      .then(
        (receipt) => {
          persist(settleNewStation())
          onOpenStation(receipt.stationId)
        },
        (error: unknown) => setLoadFailure(error instanceof Error ? error : "Tend could not copy the shipped template."),
      )
      .finally(() => setInstalling(false))
  }
  const startAnother = () => {
    const directory = template.trim().replace(/\/+$/, "")
    if (!directory.startsWith("/")) {
      setLoadFailure(NEW_STATION_ABSOLUTE)
      return
    }
    const attempt: NewStationAttempt = { requestId: newStationRequestId(mint), directory, at: new Date(timers.now()).toISOString() }
    const admission = beginNewStation(record, attempt)
    if (admission.kind === "at-capacity") {
      setLoadFailure(NEW_STATION_AT_CAPACITY(admission.unresolved))
      return
    }
    if (!persist(admission.record)) {
      setLoadFailure(NEW_STATION_UNRECORDED)
      return
    }
    send(attempt)
  }
  const installBuilder = () => {
    if (pendingCopy !== null) send(pendingCopy)
    else startAnother()
  }
  const retryLast = () => {
    if (lastSent !== null) send(lastSent)
    else installBuilder()
  }
  const save = (patch: SettingsPatch) => {
    if (settings === undefined) return
    setFailure(null)
    const merged = { ...pendingRef.current, ...patch }
    pendingRef.current = merged
    setEdits(merged)
    void client.updateSettings({ ...settings, ...merged }).catch((error: unknown) => {
      setEdits((held) => {
        const rest: Record<string, unknown> = { ...held }
        for (const key of SETTING_KEYS) if (patch[key] !== undefined && rest[key] === patch[key]) delete rest[key]
        return rest as SettingsPatch
      })
      setFailure(error instanceof Error ? error.message : "Tend could not save these settings.")
    })
  }
  const machines = machineRows(pins, boardStations)
  const machineNames = machines.map((machine) => machine.machine)
  const pinsById = new Map(pins.map((pin) => [pin.stationId, pin]))
  const natives = stations.filter((station) => station.origin === "native")
  const isShipped = (boardStation: TendBoardStation): boolean => stationOf(natives, boardStation.id) !== undefined
  const yours = boardStations.filter((boardStation) => !isShipped(boardStation))
  const boardStationsById = new Map(boardStations.map((boardStation) => [boardStation.id, boardStation]))
  const facts: Readonly<Record<SettingsSection, string>> = {
    appearance: live?.appearance ?? "",
    stations: shownStationsDirectory?.replace(/^\/Users\/[^/]+/, "~") ?? "",
    agents: "",
    credentials: "",
    phone: "",
    machines: String(machines.length),
    keyboard: String(keyCount),
    updates: "",
  }
  const updates = getUpdatesPort()
  const shown = SECTIONS.filter(([id]) => !(phone && id === "keyboard") && !(id === "updates" && updates === undefined))
  const current = shown.find(([id]) => id === section)
  const row = cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")
  const pressSize = phone ? "touch" : "sm"
  const panel = (id: SettingsSection) => {
    switch (id) {
      case "updates":
        return updates === undefined ? null : <UpdateSettings port={updates} />
      case "appearance":
        return live === undefined ? null : (
          <div className={cx("flex", phone ? "h-[52px] items-center px-4" : "px-[10px] py-1")}>
            <Segmented label="Appearance" value={live.appearance} options={APPEARANCES} onChange={(appearance) => save({ appearance })} size={phone ? "touch" : "sm"} />
          </div>
        )
      case "stations":
        return (
          <div className="grid content-start gap-[18px]">
            {shownStationsDirectory === undefined ? null : (
              <form
                className={cx("grid content-start gap-[18px]", phone ? "px-4 py-2" : "px-[10px] py-1")}
                onSubmit={(event) => event.preventDefault()}
                onBlur={(event) => {
                  const data = new FormData(event.currentTarget)
                  save({ stationsDirectory: String(data.get("stationsDirectory") ?? shownStationsDirectory) })
                }}
              >
                <PathField
                  key={shownStationsDirectory}
                  label="Stations directory"
                  name="stationsDirectory"
                  defaultValue={shownStationsDirectory}
                  disabled={false}
                  suggest={directorySuggestions}
                />
              </form>
            )}
            <section aria-label="Shipped stations" className={cx("min-w-0", phone ? "" : "px-[10px]")} data-shipped-stations="">
              {stationsRefusal !== undefined ? (
                <Banner tone="lost" onRetry={onRefreshStations}>{`Tend could not list the stations: ${stationsRefusal}`}</Banner>
              ) : (
                <>
                <Plate label="Shipped" count={natives.length} className={phone ? "" : "mt-0 px-0"} />
                <div className={cx("grid gap-1 text-meta text-muted", phone ? "px-4" : "")}>
                  <p className="m-0">A station is your view and actions over sessions. Tend ships Workers today; Pull requests and Tunnels are planned. Tend renders the workflow you write; it does not prescribe one.</p>
                  <p className="m-0">Customize copies Workers under its name. The copy takes over, keeps your settings, and stops updating with Tend. Returning to managed source is proposed; there is no switch yet, and it must preserve your copy.</p>
                </div>
                {natives.map((station) => {
                  const title = stationTitle(station)
                  const standing = stationStanding(station, boardStationsById, reloading)
                  const stationId = station.stationId
                  const refusal = stationsFailures.get(station.name)
                  const sheet = configuring === station.name
                  const facts = (
                    <>
                      <Chip>shipped</Chip>
                      <span className="font-mono text-fact text-muted">{standing.word}</span>
                    </>
                  )
                  const presses = (
                    <>
                      <Press
                        kind="quiet"
                        size={pressSize}
                        icon="package"
                        label={`Customize ${title}`}
                        disabled={stationsBusy.has(station.name)}
                        onClick={() => runStationVerb(station.name, () => client.customizeStation(station.name))}
                      >
                        Customize
                      </Press>
                      {station.settings === undefined ? null : (
                        <Press
                          kind="quiet"
                          size={pressSize}
                          icon="settings"
                          label={`Configure ${title}`}
                          disabled={stationsBusy.has(station.name)}
                          onClick={() => openConfigure(station.name)}
                        >
                          Configure
                        </Press>
                      )}
                      {stationId === undefined ? null : (
                        <Press kind="quiet" size={pressSize} label={`Open ${title}`} onClick={() => onOpenStation(stationId)}>
                          Open
                        </Press>
                      )}
                    </>
                  )
                  return (
                    <div key={station.name} data-station-row={station.name} data-station-standing={standing.word}>
                      {phone ? (
                        <div className={cx(row, "flex-wrap")}>
                          <StateDot state={standing.dot} size={6} />
                          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
                          <span data-station-facts="" className="flex w-full flex-wrap items-center gap-3 pl-[18px]">
                            {facts}
                            {presses}
                          </span>
                        </div>
                      ) : (
                        <div className={row}>
                          <StateDot state={standing.dot} size={6} />
                          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
                          {facts}
                          {presses}
                        </div>
                      )}
                      {sheet || refusal === undefined ? null : (
                        <StationRefusal
                          sentence={stationRefusal(refusal)}
                          onFix={() => fixStation(station.name, station.stationId)}
                          {...(refusal instanceof StationHeldElsewhere ? { onMachines: () => setSection("machines") } : {})}
                        />
                      )}
                      {station.needsSetup === undefined ? null : <StationRefusal sentence={station.needsSetup} onFix={() => fixStation(station.name, station.stationId)} />}
                      {sheet || refusal !== undefined || station.needsSetup !== undefined || standing.failure === undefined ? null : (
                        <StationRefusal sentence={`${standing.word}: ${standing.failure}`} onFix={() => fixStation(station.name, station.stationId)} />
                      )}
                      {sheet && station.settings !== undefined ? (
                        <div className={cx(phone ? "px-4 py-2" : "px-[10px] py-2")}>
                          <StationSettings
                            key={station.name}
                            title={title}
                            schema={station.settings.schema}
                            values={station.settings.values}
                            file={station.settings.file}
                            machines={machineNames}
                            saving={stationsBusy.has(station.name)}
                            {...(refusal === undefined ? {} : { refusal: stationRefusal(refusal) })}
                            onSave={(values) => saveConfigure(station, values)}
                            onCancel={() => setConfiguring(null)}
                            onFix={() => fixStation(station.name, station.stationId)}
                          />
                          <OwnSettings title={title} open={stationId === undefined ? null : ownSettingsOf(stationId)} size={pressSize} />
                        </div>
                      ) : null}
                      {saved.has(station.name) ? <Banner>{`Saved. Reload ${title} to apply.`}</Banner> : null}
                    </div>
                  )
                })}
                </>
              )}
            </section>
            {

}
            {stationsRefusal === undefined ? (
            <section aria-label="Discovered stations" className={cx("min-w-0", phone ? "" : "px-[10px]")} data-discovered-stations="">
              <Plate label="Yours" count={yours.length} className={phone ? "" : "mt-0 px-0"} />
              {yours.length === 0 ? (
                <EmptyState icon="leaf">No stations yet</EmptyState>
              ) : (
                yours.map((boardStation) => {
                  const pin = pinsById.get(boardStation.id)
                  const station = stationOf(stations, boardStation.id)
                  const stationSettings = station === undefined ? undefined : station.settings
                  const stationNeedsSetup = station === undefined ? undefined : station.needsSetup
                  const stationFailure = station === undefined ? undefined : stationsFailures.get(station.name)
                  const standing = boardStanding(boardStation, reloading.has(boardStation.id), station)
                  const pending = boardStation.pendingVersion !== null && !reloading.has(boardStation.id)
                  const title = station === undefined ? boardStation.title : stationTitle(station)
                  const sheet = station !== undefined && configuring === station.name
                  return (
                    <div key={boardStation.id} data-board-row={boardStation.id} data-board-standing={standing.word}>
                      <div className={row}>
                        <StateDot state={standing.dot} size={6} />
                        <span className="min-w-0 flex-1 truncate font-medium">{boardStation.title}</span>
                        {pin === undefined ? null : <span className="font-mono text-fact text-muted">{shortMachine(pin.pinned)}</span>}
                        <span className="font-mono text-fact text-muted">{standing.word}</span>
                        {pending ? (
                          <Press kind="quiet" size={pressSize} label={`Reload ${boardStation.title}`} onClick={() => reloadStation(boardStation, station)}>
                            Reload
                          </Press>
                        ) : null}
                        {stationSettings === undefined || station === undefined ? null : (
                          <Press
                            kind="quiet"
                            size={pressSize}
                            icon="settings"
                            label={`Configure ${title}`}
                            disabled={stationsBusy.has(station.name)}
                            onClick={() => openConfigure(station.name)}
                          >
                            Configure
                          </Press>
                        )}
                        <Press kind="quiet" size={pressSize} label={`Open ${boardStation.title}`} onClick={() => onOpenStation(boardStation.id)}>
                          Open
                        </Press>
                      </div>
                      {stationNeedsSetup === undefined ? null : (
                        <StationRefusal
                          sentence={stationNeedsSetup}
                          {...(station === undefined ? {} : { onFix: () => fixStation(station.name, boardStation.id) })}
                        />
                      )}
                      {

}
                      {standing.failure === undefined ? null : station === undefined ? (
                        <Banner tone="lost">
                          {standing.word}: {standing.failure}
                        </Banner>
                      ) : (
                        <StationRefusal
                          sentence={`${standing.word}: ${standing.failure}`}
                          {...(stationNeedsSetup === undefined ? { onFix: () => fixStation(station.name, boardStation.id) } : {})}
                        />
                      )}
                      {sheet && station !== undefined && stationSettings !== undefined ? (
                        <div className={cx(phone ? "px-4 py-2" : "px-[10px] py-2")}>
                          <StationSettings
                            key={station.name}
                            title={title}
                            schema={stationSettings.schema}
                            values={stationSettings.values}
                            file={stationSettings.file}
                            machines={machineNames}
                            saving={stationsBusy.has(station.name)}
                            {...(stationFailure === undefined ? {} : { refusal: stationRefusal(stationFailure) })}
                            onSave={(values) => saveConfigure(station, values)}
                            onCancel={() => setConfiguring(null)}
                            onFix={() => fixStation(station.name, boardStation.id)}
                          />
                          <OwnSettings title={title} open={ownSettingsOf(boardStation.id)} size={pressSize} />
                        </div>
                      ) : null}
                      {station === undefined || !saved.has(station.name) ? null : <Banner>{`Saved. Reload ${title} to apply.`}</Banner>}
                    </div>
                  )
                })
              )}
            </section>
            ) : null}
            {initialSources?.outcome.status === "incomplete" ? (
              <section aria-label="Initial source setup" className={phone ? "px-4" : "px-[10px]"}>
                <Banner tone="lost">
                  <p className="m-0">Initial source setup is incomplete. It will not retry automatically.</p>
                  {initialSources.outcome.detail === undefined ? null : <p className="m-0">{initialSources.outcome.detail}</p>}
                  <p className="m-0">Review the copied files before using New station… to continue.</p>
                </Banner>
              </section>
            ) : null}
            {initialSources?.preparation === undefined ? null : (
              <section aria-label="Prepare editable source" className={cx("grid gap-2 text-meta text-muted", phone ? "px-4" : "px-[10px]")}>
                <details open={initialSources.outcome.status === "incomplete"}>
                  <summary className={cx("cursor-pointer text-ink", FOCUS_RING)}>Prepare or recover station source</summary>
                  <div className="mt-2 grid gap-2">
                    <p className="m-0">To recover source, inspect the packaged preparation script, then run it in a terminal on this machine. Bun is required. Replace the example output path with a new directory inside an existing folder you choose.</p>
                    <pre className="m-0 whitespace-pre-wrap break-all rounded-press bg-surface p-2 font-mono text-fact text-ink">{preparationExample(initialSources.preparation)}</pre>
                    <p className="m-0">This creates editable source with its examples and drafts paths configured. It refuses an existing output directory and leaves earlier copies in place. Tend does not run this command.</p>
                    <p className="m-0">Enter the prepared directory’s station-builder subdirectory below, then use New station… to load it. If the builder is already installed, review its configuration.ts and point it at the prepared examples and drafts instead; New station… opens the existing builder.</p>
                  </div>
                </details>
              </section>
            )}
            {





}
            {builderInstalled(boardStations) ? (
              <section aria-label="New station" className={cx("grid gap-2", phone ? "px-4" : "px-[10px]")} data-new-station="installed">
                <div>
                  <Press kind="quiet" size={pressSize} icon="plus" onClick={() => onOpenStation(builderStationIdOn(boardStations) ?? BUILDER_STATION_ID)}>
                    New station…
                  </Press>
                </div>
                <p className="m-0 text-meta text-muted">
                  {BUILDER_INSTALLED} <DocsLink />
                </p>
              </section>
            ) : (
              <section aria-label="New station" className={cx("grid gap-[10px]", phone ? "px-4" : "px-[10px]")} data-new-station="absent">
                {initialSources === undefined || initialSources.available.length === 0 ? null : (
                  <div className="flex flex-wrap gap-2" aria-label="Available station sources">
                    {initialSources.available.map((source) => (
                      <Press key={source.directory} kind="quiet" size={pressSize} disabled={installing} title={source.directory}
                        label={`Use ${source.name} source`}
                        onClick={() => { setTemplate(source.directory); setSourceSelection((value) => value + 1) }}>
                        Use {source.name} source
                      </Press>
                    ))}
                  </div>
                )}
                <PathField
                  key={sourceSelection}
                  label="Shipped template"
                  name="templateDirectory"
                  defaultValue={template}
                  disabled={installing}
                  {...(directorySuggestions === undefined ? {} : { suggest: directorySuggestions })}
                  onChange={setTemplate}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Press
                    kind="quiet"
                    size={pressSize}
                    icon="plus"
                    disabled={installing || (pendingCopy === null && template.trim().length === 0)}
                    busy={installing}
                    {...(pendingCopy === null && template.trim().length === 0 ? { title: NEW_STATION_TEMPLATE } : {})}
                    onClick={installBuilder}
                  >
                    New station…
                  </Press>
                  {pendingCopy === null ? null : (
                    <Press kind="ghost" size={pressSize} disabled={installing || template.trim().length === 0} onClick={startAnother}>
                      Start another…
                    </Press>
                  )}
                </div>
                {pendingCopy === null ? null : (
                  <p className="m-0 text-meta text-muted" data-new-station-pending={pendingCopy.requestId}>
                    {NEW_STATION_PENDING(pendingCopy.directory)}
                  </p>
                )}
                {
}
                {record.earlier.length === 0 ? null : (
                  <ul className="m-0 grid list-none gap-1 p-0" aria-label="Earlier copies" data-new-station-earlier={record.earlier.length}>
                    {record.earlier.map((attempt) => (
                      <li key={attempt.requestId} className={cx(row, "text-meta")} data-new-station-attempt={attempt.requestId}>
                        <span className="min-w-0 flex-1 truncate font-mono text-fact text-muted" title={attempt.directory}>{attempt.directory}</span>
                        <span className="font-mono text-fact text-faint">{attempt.at.slice(0, 16).replace("T", " ")}</span>
                        <Press kind="ghost" size={pressSize} disabled={installing} label={`Retry ${attempt.directory}`} onClick={() => send(attempt)}>
                          Retry
                        </Press>
                      </li>
                    ))}
                  </ul>
                )}
                {loadFailure === null ? null : (
                  <StationRefusal
                    sentence={stationRefusal(loadFailure)}
                    onRetry={retryLast}
                    {...(loadFailure instanceof StationHeldElsewhere ? { onMachines: () => setSection("machines") } : {})}
                  />
                )}
                <p className="m-0 text-meta text-muted">
                  {newStationOffer(stationsDirectory)} {NEW_STATION_TEMPLATE} <DocsLink />
                </p>
              </section>
            )}
          </div>
        )
      case "agents":
        return <AgentSettings client={client} phone={phone} />
      case "credentials":
        return <CredentialSettings client={client} phone={phone} />
      case "phone":
        return (
          <div className={phone ? "px-4 py-2" : "px-[10px] py-1"}>
            <PhoneSettings gateway={client.gateway} />
          </div>
        )
      case "machines":
        return (
          <div id="machines" className={phone ? "" : "px-[10px] py-1"} data-machines="">
            {machines.length === 0 ? (
              <EmptyState icon="bolt">No machines yet</EmptyState>
            ) : (
              machines.map((machine) => (
                <section key={machine.machine} aria-label={machine.machine} data-machine-row={machine.machine}>
                  <div className={row}>
                    <Icon name="bolt" size={14} className="text-faint" />
                    <span className="min-w-0 flex-1 truncate font-mono font-medium">{machine.machine}</span>
                    <span className="font-mono text-fact text-muted">
                      {machine.boardStations.length} {machine.boardStations.length === 1 ? "station" : "stations"}
                    </span>
                  </div>
                  {machine.boardStations.map(({ pin, boardStation }) => {
                    const title = boardStation?.title ?? pin.stationId
                    const standing = boardStation === undefined ? NOT_ON_BOARD : boardStanding(boardStation, reloading.has(boardStation.id))
                    const adrift = pin.declared !== null && pin.declared !== pin.pinned
                    const liveSessions = boardStation?.sessions.filter((session) => session.alive).length ?? 0
                    const sentence = adrift ? releaseSentence({ title, machine: pin.pinned, declared: pin.declared!, liveSessions }) : null
                    return (
                      <div key={pin.stationId} className={cx(phone ? "pl-4" : "pl-[22px]")} data-machine-station={pin.stationId} data-board-standing={standing.word}>
                        <div className={row}>
                          <StateDot state={standing.dot} size={6} />
                          <span className="min-w-0 flex-1 truncate">{title}</span>
                          <span className="font-mono text-fact text-muted">{standing.word}</span>
                          {adrift ? <span className="font-mono text-fact text-muted">declared {shortMachine(pin.declared!)}</span> : null}
                          {adrift ? (
                            <Press
                              kind="quiet"
                              size={pressSize}
                              label={`Release ${title}`}
                              disabled={releasing.has(pin.stationId) || liveSessions > 0}
                              busy={releasing.has(pin.stationId)}
                              title={sentence ?? undefined}
                              onClick={() => onRelease(pin.stationId)}
                            >
                              Release
                            </Press>
                          ) : null}
                        </div>
                        {standing.failure === undefined ? null : <p className={cx("m-0 pb-1 text-meta text-muted", phone && "px-4")}>{standing.failure}</p>}
                        {sentence === null ? null : <p className={cx("m-0 pb-2 text-meta text-muted", phone && "px-4")}>{sentence}</p>}
                      </div>
                    )
                  })}
                </section>
              ))
            )}
          </div>
        )
      case "keyboard":
        return (
          <div>
            {KEYS.map(([group, rows]) => (
              <div key={group}>
                <Plate label={group} count={rows.length} />
                <div className="grid grid-cols-2 gap-x-6 pb-1">
                  {rows.map(([keys, what]) => (
                    <div key={keys} className="flex min-h-7 items-center gap-3 px-[10px] py-[3px] text-ui text-ink" data-key-row={keys}>
                      <span className="inline-flex w-[100px] flex-none gap-1">
                        {keys.split(" · ").map((part) => (
                          <Kbd key={part}>{part}</Kbd>
                        ))}
                      </span>
                      <span className="text-muted">{what}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
    }
  }
  if (phone) {
    if (current === undefined) {
      return (
        <>
          <PageHeader title="Settings" phone nav={nav} />
          <div className="min-h-0 flex-1 overflow-y-auto pt-[6px]" data-settings-index="">
            {shown.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={cx("flex h-11 w-full cursor-pointer items-center gap-[10px] border-0 bg-transparent px-4 text-left text-[15px] text-ink active:bg-hover", FOCUS_RING)}
                onClick={() => setSection(id)}
              >
                <span className="flex-1">{label}</span>
                <span className="max-w-[170px] truncate font-mono text-[12px] text-faint">{facts[id]}</span>
                <span className="text-faint">
                  <Icon name="chevron_r" size={14} />
                </span>
              </button>
            ))}
          </div>
        </>
      )
    }
    const [id, label] = current
    return (
      <>
        <PageHeader
          title={label}
          sub="Settings"
          phone
          nav={onSection === undefined || nav === undefined ? { back: "Settings", forward: null, onBack: () => setSection(null), onForward: () => {} } : nav}
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-[6px]" data-settings-section={id}>
          {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
          {panel(id)}
        </div>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Settings" sub={current?.[1]} nav={nav} inset={inset} />
      <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="border-r border-line bg-paper p-2">
          {shown.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              className={cx(
                "flex h-7 w-full cursor-pointer items-center rounded-press border-0 px-[10px] text-left text-ui",
                section === id ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
                FOCUS_RING,
              )}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto px-2 py-3" data-settings-section={section ?? undefined}>
          <div className="w-full" style={{ maxWidth: SETTINGS_MEASURE_PX }} data-settings-measure="">
            {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
            {section === null ? null : panel(section)}
          </div>
        </div>
      </div>
    </>
  )
}
