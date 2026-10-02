/**
 * The Settings page (h6; page 5 G9/G10, G15 A, G16): five sections —
 * Appearance · Stations · Connections · Machines · Keyboard shortcuts —
 * behind a navigation (ledger 174): on a pane a 200px section column at
 * the left and ONE panel (G15 A, the lean); on the phone the index list
 * (44px rows: name · mono fact · chevron) with each section one screen
 * deep (G16). Changes apply instantly, no Cancel/Done. The phone and path
 * pieces are today's (PhoneSettings, PathField).
 *
 * Agents renders the daemon's agent policy view whole: the Tend-wide
 * default, fallback ladder and handoff, each station's override, and each
 * host's accounts.
 *
 * Credentials (CFG-05b) lists every host's declared credentials, entered
 * or not, and takes a value for this host's own.
 *
 * Stations (TDA-18) lists every discovered station under the directory
 * field — dot · name · machine · state · the verbs that exist — and carries
 * the one 'New station…' affordance (CB-01): the shipped Station builder's
 * page once it is discovered, else the offer to install it as a copy
 * through the daemon's own `stations.load` from the directory the field
 * names — Tend does not know where a checkout is. Machines (TDA-17)
 * lists machines, not stations: one row per machine with its state and the
 * stations on it; Release stands beside the station it moves, with the
 * sentence saying what it releases.
 */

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
  ["appearance", "Appearance"],
  ["stations", "Stations"],
  ["agents", "Agents"],
  ["credentials", "Credentials"],
  ["phone", "Connections"],
  ["machines", "Machines"],
  ["keyboard", "Keyboard"],
  ["updates", "Updates"],
]

/** Light · Dark · System (TDA-20): the saved preference; System follows
 *  the OS and the app resolves it to a concrete face. */
const APPEARANCES: ReadonlyArray<{ readonly value: TendSettings["appearance"]; readonly label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
]

/** The fields a settings edit can name (ledger 240 #4). */
const SETTING_KEYS = ["appearance", "stationsDirectory"] as const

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
 *  template copied — never linked — into the configured stations
 *  directory through the daemon's `stations.load`, where discovery
 *  activates it and its page opens. The destination is named whole, so a
 *  reader knows what would appear where. */
export const newStationOffer = (stationsDirectory: string | undefined): string => {
  const destination = stationsDirectory === undefined ? "the stations directory" : `${stationsDirectory.replace(/\/+$/, "")}/${BUILDER_STATION_ID}`
  return `New station… copies the shipped Station builder template into ${destination} — a copy, never a link; it refuses over an existing directory — and opens its page once the station is active.`
}

/** Source selection fills the ordinary load field; only the explicit press
 *  copies through `stations.load`. Native metadata may offer packaged paths. */
export const NEW_STATION_TEMPLATE = "Enter a prepared Station builder source directory on the machine holding your configuration. Choosing a path does not copy it."

const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

const preparationExample = (source: NonNullable<TendInitialSources["preparation"]>): string =>
  `bun run ${shellQuote(source.script)} --source ${shellQuote(source.sourceDirectory)} --output '/absolute/path/to/new recovery'`

/** The daemon takes an absolute path only; the page says so before it asks. */
export const NEW_STATION_ABSOLUTE = "The shipped template's directory must be an absolute path."

/** The builder stands: the press is live and opens it. */
export const BUILDER_INSTALLED = "The Station builder is installed: New station… opens its page, where Start builder… begins an ordinary session."

/** An admitted copy the daemon has not confirmed yet (a dropped answer, a
 *  closed pane, a restart): the page keeps its request and retries THAT —
 *  a fresh create would collide with the destination it already reserved. */
export const NEW_STATION_PENDING = (directory: string): string =>
  `A copy from ${directory} was sent and not confirmed. New station… sends that same request again; Start another… begins a fresh copy from the field and keeps this one on record.`

/** The record could not be written, so nothing was sent: a request that
 *  lives only in this page is the recovery a restart loses. */
export const NEW_STATION_UNRECORDED =
  "Tend could not keep this copy's request on record, so nothing was sent — a request must outlive this page to be retried. Free some browser storage and press New station… again."

/** The record is full of unconfirmed copies; none is dropped to make room. */
export const NEW_STATION_AT_CAPACITY = (unresolved: number): string =>
  `${unresolved} copies were sent and not confirmed — the most Tend keeps on record. Retry one of them; a new copy is refused until one is confirmed.`

/** A station the daemon refused by its settings file: the sheet is the way
 *  in, so the row says what is missing before the sheet opens. */
export const NEEDS_SETUP = { dot: "needs" as LifeState, word: "needs setup" }

/** A discovered station's standing (TDA-18): the daemon's settings refusal
 *  when the station behind the row has one, else Tend's own frame word when
 *  it has one, else reloading · outdated · active. A frame that is failing
 *  carries its detail, printed under the row the loud way. */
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
  /** The stations pinned here, in pin order; a pin whose station has left
   *  the board keeps its id for a title. */
  readonly boardStations: readonly { readonly pin: TendBoardMachinePin; readonly boardStation: TendBoardStation | undefined }[]
}

/** One row per machine (TDA-17), grouped from the pins. The wire says
 *  nothing about a machine's own reachability — a station's frame is that
 *  station's fact (a removed local station is 'unreachable' while its
 *  daemon is fine) — so the row carries no health word; each station under
 *  it prints its own standing. */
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

/** A pinned station the snapshot no longer carries: the pin is the only
 *  evidence, so the row says exactly that. */
export const NOT_ON_BOARD: ReturnType<typeof boardStanding> = { dot: "gone", word: "not on the board" }

export const stationStanding = (
  station: TendStation,
  byId: ReadonlyMap<string, TendBoardStation>,
  reloading: ReadonlySet<string>,
): ReturnType<typeof boardStanding> => {
  /* A failed directory has no declared id yet; its repair session belongs
     to the deterministic dir: row until it evaluates. */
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

/** The sentence beside Release (TDA-17): what it releases and where the
 *  station goes; or why it cannot yet. */
export const releaseSentence = (
  facts: { readonly title: string; readonly machine: string; readonly declared: string; readonly liveSessions: number },
): string =>
  facts.liveSessions > 0
    ? `${facts.liveSessions} live on ${shortMachine(facts.machine)} — archive them first.`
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

/** The docs, opened by the shell when one is installed, by the browser
 *  otherwise (the harness). */
function DocsLink() {
  return (
    <Link href={DOCS_HREF} variant="accent" leaves className="rounded-chip" onOpen={openExternalHref}>
      docs
    </Link>
  )
}

/** Under a Configure sheet: the station's own settings, opened on its page —
 *  for what its settings file cannot hold (a picker, a connection). */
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
  /** The snapshot's stations: the Stations list and the machines' tenants. */
  readonly boardStations: readonly TendBoardStation[]
  /** The stations the shell lists; this page reads them, never fetches them. */
  readonly stations: readonly TendStation[]
  /** Where the daemon reads written stations from; undefined until the
   *  shell's first stations read lands. */
  readonly stationsDirectory: string | undefined
  /** Why the shell's last stations read failed (ST-27): said in the Shipped
   *  section in place of a list that would be wrongly empty. */
  readonly stationsRefusal?: string
  readonly pins: readonly TendBoardMachinePin[]
  /** Stations whose reload is in flight. */
  readonly reloading: ReadonlySet<string>
  readonly releasing: ReadonlySet<string>
  /** Promote a station's waiting version — the one rebuild verb there is. */
  readonly onReload: (stationId: string) => void
  readonly onRelease: (stationId: string) => void
  readonly onOpenStation: (stationId: string) => void
  /** A station's own settings in its view (`presentation.configure`): the
   *  press that opens them there, offered under its Configure sheet; null for
   *  a station with none. */
  readonly ownSettingsOf: (stationId: string) => (() => void) | null
  /** Open the repair conversation the daemon spawned for a station. The
   *  session may not be on the board yet when the daemon answers, so the
   *  row's station — where the repair was spawned — rides with it. */
  readonly onOpenSession?: (sessionId: string, stationId: string) => void
  /** Ask the shell to read the stations again (a verb landed, or the
   *  section opened on a list that may have moved since). */
  readonly onRefreshStations: () => void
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
  const [stationsBusy, setStationsBusy] = useState<ReadonlySet<string>>(new Set())
  const [stationsFailures, setStationsFailures] = useState<ReadonlyMap<string, unknown>>(new Map())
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
  /* The stations list moves as copies are made and directories activate,
     and this page never fetches its own: entering the section asks the
     shell for a fresh read. The first render is not an entry — the shell's
     own mount read already stands. */
  const lastSection = useRef(section)
  useEffect(() => {
    const entered = lastSection.current !== section
    lastSection.current = section
    if (entered && section === "stations") onRefreshStations()
  }, [section, onRefreshStations])
  /* The reload sentence is about the section that is standing: leaving it
     takes the note back. */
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
  /* New station… (CB-01): the copy in hand is a durable record (local
     storage, new-station-request.ts) — its request id and directory
     outlive this page, a path edit and a restart, so an admitted copy the
     daemon never confirmed is retried under its own id. The field starts
     on the pending directory; the daemon's refusal, when there is one, is
     this render's alone. */
  const [record, setRecord] = useState(() => readNewStationRecord(storage ?? (typeof window === "undefined" ? undefined : window.localStorage)))
  const pendingCopy = record.pending
  const [template, setTemplate] = useState(pendingCopy?.directory ?? "")
  const [sourceSelection, setSourceSelection] = useState(0)
  const [installing, setInstalling] = useState(false)
  const [loadFailure, setLoadFailure] = useState<unknown | null>(null)
  /* The attempt the last send carried, so the banner's Retry sends it again. */
  const [lastSent, setLastSent] = useState<NewStationAttempt | null>(null)
  const mint = useMintId()
  const timers = useTimers()
  /** On disk first; a record the storage refused is not the page's to act on. */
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
  /** A fresh attempt from the field: the pending one, if any, is set aside on record. */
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
    /* Not on record means not sent: nothing was admitted, so the next press
       may try again from the field. */
    if (!persist(admission.record)) {
      setLoadFailure(NEW_STATION_UNRECORDED)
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
  const machines = machineRows(pins, boardStations)
  const machineNames = machines.map((machine) => machine.machine)
  const pinsById = new Map(pins.map((pin) => [pin.stationId, pin]))
  const natives = stations.filter((station) => station.origin === "native")
  /* A shipped station is hosted like any other, so its station is in the
     snapshot — it stands under Shipped, never a second time under Yours. */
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
                /* The list did not arrive (ST-27): say so where it would
                   stand, rather than an empty Shipped and the shipped
                   station under Yours. */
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
            {/* Classification needs the station list: when that read fails,
                the snapshot alone cannot say which stations are Shipped or
                Yours. Keep their ordinary navigation elsewhere in the app. */}
            {stationsRefusal === undefined ? (
            /* Every discovered station (TDA-18): dot · name · machine ·
                state · the verbs that exist — Open always, Reload while a
                version waits. Rebuild-on-demand, Reveal and Remove have no
                verb behind them and are not drawn. */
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
                      {/* A station that cannot run is one press from an
                          agent (ST-19) — one that never evaluated included,
                          whose row is its only door. */}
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
                <p className="m-0">To recover source, inspect the packaged preparation script, then run it in a terminal on this machine. Bun is required. Replace the example output path with a new directory inside an existing folder you choose.</p>
                <pre className="m-0 whitespace-pre-wrap break-all rounded-press bg-surface p-2 font-mono text-fact text-ink">{preparationExample(initialSources.preparation)}</pre>
                <p className="m-0">This creates editable source with its examples and drafts paths configured. It refuses an existing output directory and leaves earlier copies in place. Tend does not run this command.</p>
                <p className="m-0">Enter the prepared directory’s station-builder subdirectory below, then use New station… to load it. If the builder is already installed, review its configuration.ts and point it at the prepared examples and drafts instead; New station… opens the existing builder.</p>
              </section>
            )}
            {/* New station… (CB-01; TDA-04 moved adding here): the one
                affordance every entry lands on. With the shipped builder
                discovered the press opens its page; without it the field
                asks where the shipped template is and the press copies it
                through the daemon's stations.load — a refusal is a banner
                row with Retry (h8), never a heading — and the receipt's
                page opens. */}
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
        /* One row per machine (TDA-17): name · N stations — no health word,
           the wire has none — then the stations on it, each with its own
           observed standing; an adrift station carries Release and the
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
