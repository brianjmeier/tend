/**
 * The Settings page (h6; page 5 G9/G10, G15 A, G16): five sections —
 * Appearance · Stations · Connections · Machines · Keyboard shortcuts —
 * behind a navigation (ledger 174): on a pane a 200px section column at
 * the left and ONE panel (G15 A, the lean); on the phone the index list
 * (44px rows: name · mono fact · chevron) with each section one screen
 * deep (G16). Changes apply instantly, no Cancel/Done. The phone and path
 * pieces are today's (PhoneSettings, PathField).
 *
 * Stations (TDA-18) lists every discovered station under the directory
 * field — dot · name · machine · state · the verbs that exist — and carries
 * the one 'New station…' affordance (CB-01): the shipped Station builder's
 * page once it is discovered, else the offer to install it as a copy
 * through the daemon's own `contexts.load` from the directory the field
 * names — Tend does not know where a checkout is. Machines (TDA-17)
 * lists machines, not stations: one row per machine with its state and the
 * stations on it; Release stands beside the station it moves, with the
 * sentence saying what it releases.
 */

import { useEffect, useRef, useState } from "react"

import { Banner, Chip, cx, EmptyState, FOCUS_RING, Icon, Intake, IntakeChoice, IntakeField, IntakeInput, IntakeText, Kbd, Link, PageHeader, Plate, Press, Segmented, StateDot, type IconName, type LifeState, type PaneNav } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardMachinePin, TendClientPort, TendSettings, TendInitialSources, TendStation } from "../../../protocol/src/client"
import { StationHeldElsewhere } from "../../../protocol/src/station-refusals"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { openExternalHref } from "../platform/external-links"
import { shortMachine } from "../sessions/names"
import { FRAME_WORD, frameBusy } from "./ContextPage"
import { BUILDER_CONTEXT_ID, builderInstalled, DOCS_HREF } from "./palette-index"
import { beginNewContext, newContextRequestId, readNewContextRecord, settleNewContext, writeNewContextRecord, type NewContextAttempt } from "./new-context-request"
import { PathField } from "./PathField"
import { PhoneSettings } from "./PhoneSettings"
import { getUpdatesPort } from "../platform/updates"
import { UpdateSettings } from "./UpdateSettings"

export type SettingsSection = "appearance" | "stations" | "phone" | "machines" | "keyboard" | "updates"

const SECTIONS: ReadonlyArray<readonly [SettingsSection, string, IconName]> = [
  ["appearance", "Appearance", "settings"],
  ["stations", "Stations", "file"],
  ["phone", "Connections", "kbd"],
  ["machines", "Machines", "bolt"],
  ["keyboard", "Keyboard", "command"],
  ["updates", "Updates", "refresh"],
]

/** Light · Dark · System (TDA-20): the saved preference; System follows
 *  the OS and the app resolves it to a concrete face. */
const APPEARANCES: ReadonlyArray<{ readonly value: TendSettings["appearance"]; readonly label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
]

/** The fields a settings edit can name (ledger 240 #4). */
const SETTING_KEYS = ["appearance", "contextsDirectory"] as const

export type SettingsPatch = Partial<TendSettings>

/** The edits still in flight: an edit leaves the moment the served
 *  settings carry it, so a choice made on another client is never fought
 *  by a stale local one (ledger 240 #4). */
export const pendingEdits = (edits: SettingsPatch, served: TendSettings | undefined): SettingsPatch => {
  if (served === undefined) return {}
  const rest: Record<string, unknown> = {}
  for (const key of SETTING_KEYS) {
    const edit = edits[key]
    if (edit !== undefined && edit !== served[key]) rest[key] = edit
  }
  return rest as SettingsPatch
}

/** A settings panel's reading measure (TDA-20): every section reads at the
 *  same ~560px, whatever the pane's width. */
const SETTINGS_MEASURE_PX = 560

/** The tab's label for a section id (ledger 252); the id itself when the
 *  trail holds a section this build does not know. */
export const settingsSectionLabel = (section: string): string =>
  SECTIONS.find(([id]) => id === section)?.[1] ?? section

/** What 'New station…' offers (CB-01): the shipped Station builder
 *  template copied — never linked — into the configured contexts
 *  directory through the daemon's `contexts.load`, where discovery
 *  activates it and its page opens. The destination is named whole, so a
 *  reader knows what would appear where. */
export const newContextOffer = (contextsDirectory: string | undefined): string => {
  const destination = contextsDirectory === undefined ? "the contexts directory" : `${contextsDirectory.replace(/\/+$/, "")}/${BUILDER_CONTEXT_ID}`
  return `New station… copies the shipped Station builder template into ${destination} — a copy, never a link; it refuses over an existing directory — and opens its page once the context is active.`
}

/** Source selection fills the ordinary load field; only the explicit press
 *  copies through `contexts.load`. Native metadata may offer packaged paths. */
export const NEW_CONTEXT_TEMPLATE = "Enter a prepared Station builder source directory on the machine holding your configuration. Choosing a path does not copy it."

const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

const preparationExample = (source: NonNullable<TendInitialSources["preparation"]>): string =>
  `bun run ${shellQuote(source.script)} --source ${shellQuote(source.sourceDirectory)} --output '/absolute/path/to/new recovery'`

/** The daemon takes an absolute path only; the page says so before it asks. */
export const NEW_CONTEXT_ABSOLUTE = "The shipped template's directory must be an absolute path."

/** The builder stands: the press is live and opens it. */
export const BUILDER_INSTALLED = "The Station builder is installed: New station… opens its page, where Start builder… begins an ordinary session."

/** An admitted copy the daemon has not confirmed yet (a dropped answer, a
 *  closed pane, a restart): the page keeps its request and retries THAT —
 *  a fresh create would collide with the destination it already reserved. */
export const NEW_CONTEXT_PENDING = (directory: string): string =>
  `A copy from ${directory} was sent and not confirmed. New station… sends that same request again; Start another… begins a fresh copy from the field and keeps this one on record.`

/** The record could not be written, so nothing was sent: a request that
 *  lives only in this page is the recovery a restart loses. */
export const NEW_CONTEXT_UNRECORDED =
  "Tend could not keep this copy's request on record, so nothing was sent — a request must outlive this page to be retried. Free some browser storage and press New station… again."

/** The record is full of unconfirmed copies; none is dropped to make room. */
export const NEW_CONTEXT_AT_CAPACITY = (unresolved: number): string =>
  `${unresolved} copies were sent and not confirmed — the most Tend keeps on record. Retry one of them; a new copy is refused until one is confirmed.`

/** A station the daemon refused by its settings file: the sheet is the way
 *  in, so the row says what is missing before the sheet opens. */
export const NEEDS_SETUP = { dot: "needs" as LifeState, word: "needs setup" }

/** A discovered context's standing (TDA-18): the daemon's settings refusal
 *  when the station behind the row has one, else Tend's own frame word when
 *  it has one, else reloading · outdated · active. A frame that is failing
 *  carries its detail, printed under the row the loud way. */
export const contextStanding = (
  context: Pick<TendBoardStation, "frame" | "pendingVersion">,
  reloading: boolean,
  station?: Pick<TendStation, "needsSetup">,
): { readonly dot: LifeState; readonly word: string; readonly failure?: string } => {
  if (station !== undefined && station.needsSetup !== undefined) return NEEDS_SETUP
  if (context.frame !== null) {
    const busy = frameBusy(context.frame.kind)
    return {
      dot: busy ? "needs" : "broken",
      word: (FRAME_WORD[context.frame.kind] ?? context.frame.kind).toLowerCase(),
      ...(busy ? {} : { failure: context.frame.detail }),
    }
  }
  if (reloading) return { dot: "working", word: "reloading" }
  if (context.pendingVersion !== null) return { dot: "needs", word: "outdated" }
  return { dot: "settled", word: "active" }
}

export type MachineRow = {
  readonly machine: string
  /** The contexts pinned here, in pin order; a pin whose context has left
   *  the board keeps its id for a title. */
  readonly contexts: readonly { readonly pin: TendBoardMachinePin; readonly context: TendBoardStation | undefined }[]
}

/** One row per machine (TDA-17), grouped from the pins. The wire says
 *  nothing about a machine's own reachability — a context's frame is that
 *  context's fact (a removed local context is 'unreachable' while its
 *  daemon is fine) — so the row carries no health word; each context under
 *  it prints its own standing. */
export const machineRows = (
  pins: readonly TendBoardMachinePin[],
  contexts: readonly TendBoardStation[],
): readonly MachineRow[] => {
  const byId = new Map(contexts.map((context) => [context.id, context]))
  const machines = new Map<string, MachineRow["contexts"][number][]>()
  for (const pin of pins) {
    const rows = machines.get(pin.pinned) ?? []
    rows.push({ pin, context: byId.get(pin.contextId) })
    machines.set(pin.pinned, rows)
  }
  return [...machines.entries()].map(([machine, rows]) => ({ machine, contexts: rows }))
}

/** A pinned context the snapshot no longer carries: the pin is the only
 *  evidence, so the row says exactly that. */
export const NOT_ON_BOARD: ReturnType<typeof contextStanding> = { dot: "gone", word: "not on the board" }

export const stationStanding = (
  station: TendStation,
  byId: ReadonlyMap<string, TendBoardStation>,
  reloading: ReadonlySet<string>,
): ReturnType<typeof contextStanding> => {
  const context = station.contextId === undefined ? undefined : byId.get(station.contextId)
  if (context === undefined) return station.needsSetup === undefined ? NOT_ON_BOARD : NEEDS_SETUP
  return contextStanding(context, reloading.has(context.id), station)
}

export const stationTitle = (station: TendStation): string =>
  station.title === undefined ? station.name : station.title

const stationRefusal = (error: unknown): string => {
  if (typeof error === "string") return error
  if (error instanceof Error) return error.message
  return "Tend could not reach the station."
}

const Refusal = ({
  error,
  onMachines,
  onRetry,
}: {
  readonly error: unknown
  readonly onMachines: () => void
  readonly onRetry?: () => void
}) => (
  <Banner tone="lost" {...(onRetry === undefined ? {} : { onRetry })}>
    <span className="inline-flex flex-wrap items-center gap-[10px]">
      {stationRefusal(error)}
      {error instanceof StationHeldElsewhere ? (
        <Press kind="quiet" size="sm" icon="bolt" label="Open Machines" onClick={onMachines}>
          Open Machines
        </Press>
      ) : null}
    </span>
  </Banner>
)

type StationSettings = NonNullable<TendStation["settings"]>
type StationSettingField = StationSettings["schema"][string]

const settingList = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []

/** What a control holds when the sheet opens: text as itself, a list as its
 *  lines, a machine as its host (local when the settings name none). A
 *  secret has no control a person may type into. */
const settingText = (field: StationSettingField, value: unknown): string => {
  if (field.kind === "list") {
    if (Array.isArray(value)) return settingList(value).join("\n")
    return field.default === undefined ? "" : [...field.default].join("\n")
  }
  if (field.kind === "machine") return typeof value === "string" ? value : "local"
  if (field.kind === "text") {
    if (typeof value === "string") return value
    return field.default === undefined ? "" : field.default
  }
  return ""
}

const settingsDraft = (settings: StationSettings): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(settings.schema).map(([key, field]) => [key, settingText(field, settings.values[key])]))

/** The answers the daemon validates: a list is its non-empty trimmed lines;
 *  a text and a machine are as typed; a secret is never invented here. */
const configuredValues = (
  schema: StationSettings["schema"],
  draft: Readonly<Record<string, string>>,
): Readonly<Record<string, unknown>> => {
  const values: Record<string, unknown> = {}
  for (const [key, field] of Object.entries(schema)) {
    const text = draft[key] === undefined ? "" : draft[key]
    if (field.kind === "list") values[key] = text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0)
    else if (field.kind === "text" || field.kind === "machine") values[key] = text
  }
  return values
}

/** The Configure sheet (S3): the kit's Intake, one field per declared
 *  setting, the file named for hand-editors, the daemon's refusal printed
 *  where it stands. Presentational — the page owns the verb. */
const ConfigureSheet = ({
  station,
  settings,
  machines,
  busy,
  refusal,
  onSave,
  onCancel,
}: {
  readonly station: TendStation
  readonly settings: StationSettings
  readonly machines: readonly string[]
  readonly busy: boolean
  readonly refusal: unknown
  readonly onSave: (values: Readonly<Record<string, unknown>>) => void
  readonly onCancel: () => void
}) => {
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>(() => settingsDraft(settings))
  const choices = [
    { label: "local", value: "local" },
    ...machines.filter((machine) => machine !== "local").map((machine) => ({ label: machine, value: machine })),
  ]
  const update = (key: string, value: string) => setDraft((held) => ({ ...held, [key]: value }))
  return (
    <Intake
      title={`Configure ${stationTitle(station)}`}
      submitLabel="Save"
      submitIcon="check"
      busy={busy}
      {...(refusal === undefined ? {} : { refusal: stationRefusal(refusal) })}
      onSubmit={() => onSave(configuredValues(settings.schema, draft))}
      onCancel={onCancel}
    >
      <p className="m-0 font-mono text-fact text-muted">{settings.file}</p>
      {Object.entries(settings.schema).map(([key, field]) => (
        <IntakeField key={key} label={field.title}>
          {field.kind === "text" ? (
            <IntakeInput value={draft[key]} onInput={(value) => update(key, value)} />
          ) : field.kind === "list" ? (
            <IntakeText rows={4} value={draft[key]} onInput={(value) => update(key, value)} />
          ) : field.kind === "machine" ? (
            <IntakeChoice value={draft[key]} options={choices} onChoose={(value) => update(key, value)} />
          ) : (
            <IntakeInput value="" disabled placeholder="Secrets arrive with CFG-05" onInput={() => {}} />
          )}
        </IntakeField>
      ))}
    </Intake>
  )
}

/** The sentence beside Release (TDA-17): what it releases and where the
 *  context goes; or why it cannot yet. */
export const releaseSentence = (
  facts: { readonly title: string; readonly machine: string; readonly declared: string; readonly liveSessions: number },
): string =>
  facts.liveSessions > 0
    ? `${facts.liveSessions} live on ${shortMachine(facts.machine)} — kill or archive them first.`
    : `Releases ${facts.title} from ${shortMachine(facts.machine)}; its next load moves it to ${shortMachine(facts.declared)}.`

/** The Keyboard page (page 5 G10): plates Shell · Session · Sheet ·
 *  Composer, kbd chips (two chips for '⌘Z · ⌘⇧Z'). */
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
      /* keys.ts: a bare ⌫ / ⌦ archives the session row that holds focus (WK-03). */
      ["⌫ · ⌦", "Archive the focused row"],
      ["⌘,", "Settings"],
      ["⌘⇧R", "Reload contexts"],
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
      ["⌥↑ ⌥↓", "Thinking level"],
      ["⌘S", "Stash"],
      ["Esc", "Abort"],
      ["/", "Commands"],
    ],
  ],
]

const keyCount = KEYS.reduce((sum, [, rows]) => sum + rows.length, 0)

/** The docs, opened by the shell when one is installed, by the browser
 *  otherwise (the harness). */
function DocsLink() {
  return (
    <Link href={DOCS_HREF} variant="accent" leaves className="rounded-chip" onOpen={openExternalHref}>
      docs
    </Link>
  )
}

export function SettingsPage({
  client,
  settings,
  initialSources,
  contexts,
  pins,
  reloading,
  releasing,
  onReload,
  onRelease,
  onOpenContext,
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
  /** The snapshot's contexts: the Contexts list and the machines' tenants. */
  readonly contexts: readonly TendBoardStation[]
  readonly pins: readonly TendBoardMachinePin[]
  /** Contexts whose reload is in flight. */
  readonly reloading: ReadonlySet<string>
  readonly releasing: ReadonlySet<string>
  /** Promote a context's waiting version — the one rebuild verb there is. */
  readonly onReload: (contextId: string) => void
  readonly onRelease: (contextId: string) => void
  readonly onOpenContext: (contextId: string) => void
  readonly directorySuggestions?: DirectorySuggestionsPort
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  /** The section the page opens on (the sidebar's machines press, ⌘K's
   *  'Add a station…'). */
  readonly initialSection?: SettingsSection
  /** The section as the tab names it (ledger 252): the shell owns the step
   *  and ‹ walks the trail; absent, the page keeps its own. */
  readonly section?: string | null
  readonly onSection?: (section: SettingsSection | null) => void
  /** Where the New station… record lives; absent, the window's local storage. */
  readonly storage?: Storage
}) {
  const [failure, setFailure] = useState<string | null>(null)
  const [stations, setStations] = useState<readonly TendStation[]>([])
  const [stationsBusy, setStationsBusy] = useState<ReadonlySet<string>>(new Set())
  const [stationsFailures, setStationsFailures] = useState<ReadonlyMap<string, unknown>>(new Map())
  const [stationsRevision, setStationsRevision] = useState(0)
  /** The station whose Configure sheet stands open under its row. */
  const [configuring, setConfiguring] = useState<string | null>(null)
  /** A save waiting for the reload it asks for. */
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set())
  /* The phone starts on the index (null); a pane on the first section. */
  const [ownSection, setOwnSection] = useState<SettingsSection | null>(initialSection ?? (phone ? null : "appearance"))
  const section = onSection === undefined ? ownSection : (controlledSection as SettingsSection | null | undefined) ?? null
  const setSection = onSection ?? setOwnSection
  /* Ledger 240 #4: an edit names a FIELD, never the whole object. The
     overlay holds the fields whose save is still in flight, so a second
     edit is merged onto the first instead of the older snapshot the props
     still carry; each field leaves the overlay as soon as the served
     settings say it landed. */
  const [edits, setEdits] = useState<SettingsPatch>({})
  const pending = pendingEdits(edits, settings)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(() => {
    /* A field the served settings confirmed leaves the overlay for good —
       otherwise a later choice from another client would be fought by an
       edit that already landed. */
    setEdits((held) => {
      const kept = pendingEdits(held, settings)
      return Object.keys(kept).length === Object.keys(held).length ? held : kept
    })
  }, [settings])
  useEffect(() => {
    if (section !== "stations") return
    let reading = true
    client.listStations().then(
      (rows) => {
        if (reading) setStations(rows)
      },
      () => {},
    )
    return () => {
      reading = false
    }
  }, [client, section, stationsRevision])
  /* The reload sentence is about the section that is standing: leaving it
     takes the note back. */
  useEffect(() => {
    setSaved((held) => (held.size === 0 ? held : new Set()))
  }, [section])
  const refetchStations = () => setStationsRevision((revision) => revision + 1)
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
        refetchStations()
      })
  }
  /** Opening the sheet clears the row's last refusal: what prints inside is
   *  this sheet's answer, never a Customize that came before it. */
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
  /** The reload the save's sentence asks for: pressing it takes the note
   *  back, whether or not the daemon answers. */
  const reloadContext = (context: TendBoardStation, station: TendStation | undefined) => {
    setSaved((held) => {
      const key = station === undefined ? context.id : station.name
      if (!held.has(key)) return held
      const next = new Set(held)
      next.delete(key)
      return next
    })
    onReload(context.id)
  }
  const live = settings === undefined ? undefined : { ...settings, ...pending }
  /* New station… (CB-01): the copy in hand is a durable record (local
     storage, new-context-request.ts) — its request id and directory
     outlive this page, a path edit and a restart, so an admitted copy the
     daemon never confirmed is retried under its own id. The field starts
     on the pending directory; the daemon's refusal, when there is one, is
     this render's alone. */
  const [record, setRecord] = useState(() => readNewContextRecord(storage ?? (typeof window === "undefined" ? undefined : window.localStorage)))
  const pendingCopy = record.pending
  const [template, setTemplate] = useState(pendingCopy?.directory ?? "")
  const [sourceSelection, setSourceSelection] = useState(0)
  const [installing, setInstalling] = useState(false)
  const [loadFailure, setLoadFailure] = useState<unknown | null>(null)
  /* The attempt the last send carried, so the banner's Retry sends it again. */
  const [lastSent, setLastSent] = useState<NewContextAttempt | null>(null)
  /** On disk first; a record the storage refused is not the page's to act on. */
  const persist = (next: ReturnType<typeof readNewContextRecord>): boolean => {
    if (!writeNewContextRecord(next, storage ?? (typeof window === "undefined" ? undefined : window.localStorage))) return false
    setRecord(next)
    return true
  }
  const send = (attempt: NewContextAttempt) => {
    setLoadFailure(null)
    setLastSent(attempt)
    setInstalling(true)
    void client
      .loadContext({ requestId: attempt.requestId, source: { machine: "local", directory: attempt.directory }, destinationName: BUILDER_CONTEXT_ID, operation: { kind: "create" } })
      .then(
        (receipt) => {
          persist(settleNewContext())
          onOpenContext(receipt.contextId)
        },
        (error: unknown) => setLoadFailure(error instanceof Error ? error : "Tend could not copy the shipped template."),
      )
      .finally(() => setInstalling(false))
  }
  /** A fresh attempt from the field: the pending one, if any, is set aside on record. */
  const startAnother = () => {
    const directory = template.trim().replace(/\/+$/, "")
    if (!directory.startsWith("/")) {
      setLoadFailure(NEW_CONTEXT_ABSOLUTE)
      return
    }
    const attempt: NewContextAttempt = { requestId: newContextRequestId(), directory, at: new Date().toISOString() }
    const admission = beginNewContext(record, attempt)
    if (admission.kind === "at-capacity") {
      setLoadFailure(NEW_CONTEXT_AT_CAPACITY(admission.unresolved))
      return
    }
    /* Not on record means not sent: nothing was admitted, so the next press
       may try again from the field. */
    if (!persist(admission.record)) {
      setLoadFailure(NEW_CONTEXT_UNRECORDED)
      return
    }
    send(attempt)
  }
  /** The press: the pending request again while one stands, else a first attempt. */
  const installBuilder = () => {
    if (pendingCopy !== null) send(pendingCopy)
    else startAnother()
  }
  /** The banner's Retry: whatever was sent last, else the press. */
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
      /* A refusal takes its own edit back — never a later one on the same
         field — and says why (h8). */
      setEdits((held) => {
        const rest: Record<string, unknown> = { ...held }
        for (const key of SETTING_KEYS) if (patch[key] !== undefined && rest[key] === patch[key]) delete rest[key]
        return rest as SettingsPatch
      })
      setFailure(error instanceof Error ? error.message : "Tend could not save these settings.")
    })
  }
  const machines = machineRows(pins, contexts)
  const machineNames = machines.map((machine) => machine.machine)
  const pinsById = new Map(pins.map((pin) => [pin.contextId, pin]))
  const natives = stations.filter((station) => station.origin === "native")
  const stationContexts = new Map(contexts.map((context) => [context.id, context]))
  /* A Yours row is a context; the station behind it (its settings, its
     refusal) is the one whose activation declared that id — or, for a
     directory that never once evaluated, the one whose directory the
     daemon titled the row after (`dir:<name>`). A station that fails on
     its settings has no declared id, and it is exactly the row that must
     carry the sentence. */
  const stationOf = (contextId: string): TendStation | undefined =>
    stations.find(
      (station) =>
        station.contextId === contextId || `dir:${station.name}` === contextId,
    )
  const facts: Readonly<Record<SettingsSection, string>> = {
    appearance: live?.appearance ?? "",
    stations: live?.contextsDirectory.replace(/^\/Users\/[^/]+/, "~") ?? "",
    phone: "",
    machines: String(machines.length),
    keyboard: String(keyCount),
    updates: "",
  }
  const updates = getUpdatesPort()
  const shown = SECTIONS.filter(([id]) => !(phone && id === "keyboard") && !(id === "updates" && updates === undefined))
  const current = shown.find(([id]) => id === section)
  /* One row voice for the two lists: 34px on a pane, the phone's 44px. */
  const row = cx("flex items-center gap-3 border-b border-line text-ink", phone ? "min-h-11 px-4 py-1 text-[15px]" : "min-h-[34px] py-1 text-ui")
  const pressSize = phone ? "touch" : "sm"
  const panel = (id: SettingsSection) => {
    switch (id) {
      case "updates":
        return updates === undefined ? null : <UpdateSettings port={updates} />
      case "appearance":
        /* The chosen appearance wears the wash, the rest are quiet words
           (TDA-20 / TDA-40). */
        return live === undefined ? null : (
          <div className={cx("flex", phone ? "h-[52px] items-center px-4" : "px-[10px] py-1")}>
            <Segmented label="Appearance" value={live.appearance} options={APPEARANCES} onChange={(appearance) => save({ appearance })} size={phone ? "touch" : "sm"} />
          </div>
        )
      case "stations":
        return (
          <div className="grid content-start gap-[18px]">
            {live === undefined ? null : (
              <form
                className={cx("grid content-start gap-[18px]", phone ? "px-4 py-2" : "px-[10px] py-1")}
                onSubmit={(event) => event.preventDefault()}
                onBlur={(event) => {
                  const data = new FormData(event.currentTarget)
                  save({ contextsDirectory: String(data.get("contextsDirectory") ?? live.contextsDirectory) })
                }}
              >
                <PathField
                  label="Stations directory"
                  name="contextsDirectory"
                  defaultValue={live.contextsDirectory}
                  disabled={false}
                  suggest={directorySuggestions}
                />
              </form>
            )}
            <section aria-label="Shipped stations" className={cx("min-w-0", phone ? "" : "px-[10px]")} data-shipped-stations="">
              <Plate label="Shipped" count={natives.length} className={phone ? "" : "mt-0 px-0"} />
              <p className={cx("m-0 text-meta text-muted", phone ? "px-4" : "")}>
                Shipped stations run from the app and update with it. Customize copies one into the stations directory above, where it becomes yours and stops updating.
              </p>
              {natives.map((station) => {
                const title = stationTitle(station)
                const standing = stationStanding(station, stationContexts, reloading)
                const contextId = station.contextId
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
                    {contextId === undefined ? null : (
                      <Press kind="quiet" size={pressSize} label={`Open ${title}`} onClick={() => onOpenContext(contextId)}>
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
                    {sheet || refusal === undefined ? null : <Refusal error={refusal} onMachines={() => setSection("machines")} />}
                    {station.needsSetup === undefined ? null : <Banner tone="lost">{station.needsSetup}</Banner>}
                    {sheet && station.settings !== undefined ? (
                      <div className={cx(phone ? "px-4 py-2" : "px-[10px] py-2")}>
                        <ConfigureSheet
                          key={station.name}
                          station={station}
                          settings={station.settings}
                          machines={machineNames}
                          busy={stationsBusy.has(station.name)}
                          refusal={refusal}
                          onSave={(values) => saveConfigure(station, values)}
                          onCancel={() => setConfiguring(null)}
                        />
                      </div>
                    ) : null}
                    {saved.has(station.name) ? <Banner>{`Saved. Reload ${title} to apply.`}</Banner> : null}
                  </div>
                )
              })}
            </section>
            {/* Every discovered context (TDA-18): dot · name · machine ·
                state · the verbs that exist — Open always, Reload while a
                version waits. Rebuild-on-demand, Reveal and Remove have no
                verb behind them and are not drawn. */}
            <section aria-label="Discovered contexts" className={cx("min-w-0", phone ? "" : "px-[10px]")} data-discovered-contexts="">
              <Plate label="Yours" count={contexts.length} className={phone ? "" : "mt-0 px-0"} />
              {contexts.length === 0 ? (
                <EmptyState icon="leaf">No stations yet</EmptyState>
              ) : (
                contexts.map((context) => {
                  const pin = pinsById.get(context.id)
                  const station = stationOf(context.id)
                  const stationSettings = station === undefined ? undefined : station.settings
                  const stationNeedsSetup = station === undefined ? undefined : station.needsSetup
                  const standing = contextStanding(context, reloading.has(context.id), station)
                  const pending = context.pendingVersion !== null && !reloading.has(context.id)
                  const title = station === undefined ? context.title : stationTitle(station)
                  const sheet = station !== undefined && configuring === station.name
                  return (
                    <div key={context.id} data-context-row={context.id} data-context-standing={standing.word}>
                      <div className={row}>
                        <StateDot state={standing.dot} size={6} />
                        <span className="min-w-0 flex-1 truncate font-medium">{context.title}</span>
                        {pin === undefined ? null : <span className="font-mono text-fact text-muted">{shortMachine(pin.pinned)}</span>}
                        <span className="font-mono text-fact text-muted">{standing.word}</span>
                        {pending ? (
                          <Press kind="quiet" size={pressSize} label={`Reload ${context.title}`} onClick={() => reloadContext(context, station)}>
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
                        <Press kind="quiet" size={pressSize} label={`Open ${context.title}`} onClick={() => onOpenContext(context.id)}>
                          Open
                        </Press>
                      </div>
                      {stationNeedsSetup === undefined ? null : <Banner tone="lost">{stationNeedsSetup}</Banner>}
                      {standing.failure === undefined ? null : (
                        <Banner tone="lost">
                          {standing.word}: {standing.failure}
                        </Banner>
                      )}
                      {sheet && station !== undefined && stationSettings !== undefined ? (
                        <div className={cx(phone ? "px-4 py-2" : "px-[10px] py-2")}>
                          <ConfigureSheet
                            key={station.name}
                            station={station}
                            settings={stationSettings}
                            machines={machineNames}
                            busy={stationsBusy.has(station.name)}
                            refusal={stationsFailures.get(station.name)}
                            onSave={(values) => saveConfigure(station, values)}
                            onCancel={() => setConfiguring(null)}
                          />
                        </div>
                      ) : null}
                      {station === undefined || !saved.has(station.name) ? null : <Banner>{`Saved. Reload ${title} to apply.`}</Banner>}
                    </div>
                  )
                })
              )}
            </section>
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
                <p className="m-0">To recover source, inspect the packaged preparation script, then run it in a terminal on this machine. Bun is required. Replace the example output path with a new directory inside an existing folder you choose.</p>
                <pre className="m-0 whitespace-pre-wrap break-all rounded-press bg-surface p-2 font-mono text-fact text-ink">{preparationExample(initialSources.preparation)}</pre>
                <p className="m-0">This creates editable source with its examples and drafts paths configured. It refuses an existing output directory and leaves earlier copies in place. Tend does not run this command.</p>
                <p className="m-0">Enter the prepared directory’s context-builder subdirectory below, then use New station… to load it. If the builder is already installed, review its configuration.ts and point it at the prepared examples and drafts instead; New station… opens the existing builder.</p>
              </section>
            )}
            {/* New station… (CB-01; TDA-04 moved adding here): the one
                affordance every entry lands on. With the shipped builder
                discovered the press opens its page; without it the field
                asks where the shipped template is and the press copies it
                through the daemon's contexts.load — a refusal is a banner
                row with Retry (h8), never a heading — and the receipt's
                page opens. */}
            {builderInstalled(contexts) ? (
              <section aria-label="New station" className={cx("grid gap-2", phone ? "px-4" : "px-[10px]")} data-new-station="installed">
                <div>
                  <Press kind="quiet" size={pressSize} icon="plus" onClick={() => onOpenContext(BUILDER_CONTEXT_ID)}>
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
                  <div className="flex flex-wrap gap-2" aria-label="Available context sources">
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
                    {...(pendingCopy === null && template.trim().length === 0 ? { title: NEW_CONTEXT_TEMPLATE } : {})}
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
                    {NEW_CONTEXT_PENDING(pendingCopy.directory)}
                  </p>
                )}
                {/* Every copy set aside for a newer one stays retryable under
                    its own request until a receipt settles the destination. */}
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
                {loadFailure === null ? null : <Refusal error={loadFailure} onMachines={() => setSection("machines")} onRetry={retryLast} />}
                <p className="m-0 text-meta text-muted">
                  {newContextOffer(settings?.contextsDirectory)} {NEW_CONTEXT_TEMPLATE} <DocsLink />
                </p>
              </section>
            )}
          </div>
        )
      case "phone":
        return (
          <div className={phone ? "px-4 py-2" : "px-[10px] py-1"}>
            <PhoneSettings gateway={client.gateway} />
          </div>
        )
      case "machines":
        /* One row per machine (TDA-17): name · N contexts — no health word,
           the wire has none — then the contexts on it, each with its own
           observed standing; an adrift context carries Release and the
           sentence saying what that releases. */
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
                      {machine.contexts.length} {machine.contexts.length === 1 ? "station" : "stations"}
                    </span>
                  </div>
                  {machine.contexts.map(({ pin, context }) => {
                    const title = context?.title ?? pin.contextId
                    const standing = context === undefined ? NOT_ON_BOARD : contextStanding(context, reloading.has(context.id))
                    const adrift = pin.declared !== null && pin.declared !== pin.pinned
                    const liveSessions = context?.sessions.filter((session) => session.alive).length ?? 0
                    const sentence = adrift ? releaseSentence({ title, machine: pin.pinned, declared: pin.declared!, liveSessions }) : null
                    return (
                      <div key={pin.contextId} className={cx(phone ? "pl-4" : "pl-[22px]")} data-machine-context={pin.contextId} data-context-standing={standing.word}>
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
                              disabled={releasing.has(pin.contextId) || liveSessions > 0}
                              busy={releasing.has(pin.contextId)}
                              title={sentence ?? undefined}
                              onClick={() => onRelease(pin.contextId)}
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
                    /* min-h, not h: at the 560px measure a long label ("Archive the focused row") wraps, and a
                       fixed 28px row let the second line print over the row below (F4). The row grows instead,
                       and the key column is the widest chip ('Space + drag'), not 150px of air. */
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
  /* The phone: the index, or one section a screen deep with its own bar. */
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
