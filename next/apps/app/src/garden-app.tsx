import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../packages/client/src/index"
import { startedBy, TendyId as TendyIdKind, type Answer, type Picked, type Answered, type ArchivedLine, type BoardChanged, type KeptName, type RoleId, type Subject, type TendyId } from "../../../packages/protocol/src/index"
import { fillBoard } from "../../../packages/view/src/fill"
import { homeSettingsWords, machineChoices, machineWords, secretWords } from "../../../packages/view/src/machines"
import { homeKnownOf } from "../../../packages/view/src/set-up"
import { boardOf, HOME_NAME, type Acts, type Board, type Choice, type Data, type Tendy } from "../../../packages/view/src/index"
import { nameIn, procedureWords } from "../../../packages/view/src/waiting"
import { paletteView, type PaletteRow } from "../../../packages/view/src/palette"
import { NO_PALETTE_HISTORY, type PaletteHistory } from "../../../packages/view/src/palette-history"
import type { Clock, Ids } from "../../../packages/world/src/index"
import { ArchivePage } from "./archive/archive-page"
import type { Alerts } from "./asks/alerts"
import { AskNotices } from "./asks/notices"
import { HealthPage } from "./health/health-page"
import { useDrafting, type Drafting } from "./comments/book"
import { DownloadsShelf, useDownloadsFeed, type Reveal } from "./files/downloads"
import { CommentsContext, type Aim, type Commenting } from "./comments/context"
import { PagesContext, usePageBook } from "./pages/context"
import { OutOfReachBanners, OutOfReachNotes, reconnect, type Naming } from "./reach/out-of-reach"
import { restoreTendy } from "./archive/restore"
import { useArchive } from "./archive/use-archive"
import type { ComposerCommand } from "./composer/keys"
import type { FilePorts } from "./composer/attachments"
import type { Stashes } from "./composer/stash"
import { NOTHING_HELD, Talk, type Boxes, type Held } from "./conversation/conversation"
import { EndedOr, EndedTalk } from "./conversation/ended"
import type { Every } from "./conversation/transcript"
import { Icon } from "./kit/icons"
import { EmptyState, pressClass } from "./kit/primitives"
import { RefusalStrip, type Notice } from "./kit/refusal"
import { noticeOf, outcomeOf, picksOf, recentsOf, toldOf, waitsForOf } from "./outcome"
import { TimersContext } from "./kit/timers"
import type { Appearances } from "./settings/appearance"
import { gardensOf } from "./settings/gardens"
import { JumpPalette, type Opens } from "./palette/palette"
import { RenameTendyDialog, type Renamed } from "./rename/rename"
import { daemonFactsOf } from "./settings/daemon-row"
import { SettingsPage, type FirstSection } from "./settings/settings-page"
import { FirstPage } from "./first-page"
import { ownerOf, ownsLetters, shellCommandOf, shortcutOf, type ShellCommand } from "./shell/keys"
import { besideFocused, closedIn, focusedAt, focusedLeaf, leaves as panesOf, split, tabKey, tabsOf, tabStepped, treeToggled, walked, type PaneId } from "./shell/layout"
import { GardenShell, NARROW_WORDS, roomOf } from "./shell/shell"
import { useLeaving, type Archiving } from "./shell/leaving"
import { openingOf, useTabs, type HeldTabs, type Opening } from "./shell/tabs"
import { SpawnTendyDialog, type ReadPicks, type Spawned } from "./spawn/spawn"
import { TerminalKeep, TerminalSeat, useTerminalHosts } from "./terminal/keep"
import { TerminalPanel } from "./terminal/panel"
import { terminalPort } from "./terminal/port"
import { WordsContext, type Outside } from "./transcript/markdown"
import { NO_TENDY_REFS } from "./transcript/tendy-refs"
import type { Leaves } from "./transcript/tail-loader"
import { instantWords, type ViewerClock } from "./transcript/turn-time"
import { ScrollContext, type Scroll } from "./transcript/scroll"
import { BuildsGate, UpdateSlot } from "./updates/update-settings"
import type { UpdatesPort } from "./updates/updates"

export const HOME_OPENING: Opening = openingOf([], { kind: "home" })

export const NOW_EVERY_MS = 60_000

type Daemon =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly data: Data }
  | { readonly kind: "down"; readonly why: string }
  | { readonly kind: "lost"; readonly data: Data; readonly since: number }

const REDIAL_MS: readonly number[] = [1_000, 2_000, 3_000]

const redialAfter = (missed: number): number => REDIAL_MS[Math.min(missed, REDIAL_MS.length - 1)]!

const ENDED = "the daemon ended the data stream"

const lostFrom = (was: Daemon, why: string, at: number): Daemon => {
  if (was.kind === "ready") return { kind: "lost", data: was.data, since: at }
  if (was.kind === "lost") return was
  return { kind: "down", why }
}

const dataOf = (daemon: Daemon): Data | null => (daemon.kind === "ready" || daemon.kind === "lost" ? daemon.data : null)

type Dialing = { readonly daemon: Daemon; readonly redial: () => void }

const useDaemon = (client: Client, clock: Clock): Dialing => {
  const [daemon, setDaemon] = useState<Daemon>({ kind: "connecting" })
  const [dial, setDial] = useState(0)
  const missed = useRef(0)
  const redial = useCallback(() => setDial((count) => count + 1), [])
  useEffect(() => {
    const stop = new AbortController()
    let waiting: unknown = null
    const over = (why: string): void => {
      if (stop.signal.aborted) return
      const at = clock.now()
      setDaemon((was) => lostFrom(was, why, at))
      waiting = clock.setTimeout(redial, redialAfter(missed.current))
      missed.current += 1
    }
    client
      .data(stop.signal, (data) => {
        missed.current = 0
        setDaemon({ kind: "ready", data })
      })
      .then(
        () => over(ENDED),
        (error: unknown) => over(error instanceof Error ? error.message : String(error)),
      )
    return () => {
      stop.abort()
      if (waiting !== null) clock.clearTimeout(waiting)
    }
  }, [client, clock, dial, redial])
  return { daemon, redial }
}

export type Lost = { readonly since: number; readonly redial: () => void }

function LostLine({ lost, now, viewer }: { readonly lost: Lost; readonly now: number; readonly viewer: ViewerClock }) {
  return (
    <div data-board-lost="" className="flex flex-none items-center justify-center gap-3 border-t border-line bg-surface px-3 py-1.5 text-ui text-muted">
      <span role="status">Tend has not been reachable since {instantWords(lost.since, now, viewer)}. Trying again.</span>
      <button type="button" className={pressClass("quiet")} onClick={lost.redial}>
        <Icon name="retry" size={14} />
        Try now
      </button>
    </div>
  )
}

const useNow = (clock: Clock, every: Every): number => {
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => every(NOW_EVERY_MS, () => setNow(clock.now())), [clock, every])
  return now
}

const changeNoticeOf = (called: BoardChanged | Refused | Waits, what: string): Notice | null => {
  const outcome = outcomeOf(called)
  if (outcome.kind === "waits") return { words: `${what} waits for the link to ${outcome.machine}.`, tone: "info" }
  if (outcome.kind === "refused") return { words: outcome.why, tone: "error" }
  return outcome.answer.kind === "refused" ? { words: outcome.answer.reasons.join(" "), tone: "error" } : null
}

export type GardenAppProps = {
  readonly stashes: Stashes
  readonly client: Client
  readonly clock: Clock
  readonly every: Every
  readonly opening: Opening
  readonly viewer: ViewerClock
  readonly outside: Outside
  readonly leaves: Leaves
  readonly appearance: Appearances
  readonly ids: Ids
  readonly scroll: Scroll
  readonly files: FilePorts
  readonly reveal: Reveal
  readonly alerts: Alerts
  readonly updates: UpdatesPort | null
}

type Holds = ReadonlyMap<TendyId, Held>

const NO_TENDIES: Data["tendies"] = []

const NO_PAGES: Data["pages"] = []

const NO_WAITING: Data["waiting"] = []

const NO_LINES: readonly ArchivedLine[] = []

const rowTendyOf = (target: EventTarget | null): TendyId | null => {
  const row = target instanceof Element ? target.closest<HTMLElement>('[role="treeitem"][data-garden]') : null
  if (row === null) return null
  const parsed = TendyIdKind.parse(row.dataset.garden ?? "")
  return parsed.kind === "id" ? parsed.id : null
}

const shownTendy = (tab: Subject, home: TendyId): readonly TendyId[] => {
  if (tab.kind === "home") return [home]
  return tab.kind === "tendy" ? [tab.tendy] : []
}

const BESIDE_NARROW = "This pane is too narrow to open beside."

type Remembered = { readonly history: PaletteHistory; readonly record: (row: string, query: string) => void }

const usePaletteHistory = (client: Client, open: boolean, refuse: (why: string) => void): Remembered => {
  const [history, setHistory] = useState<PaletteHistory>(NO_PALETTE_HISTORY)
  const said = useRef(refuse)
  said.current = refuse
  const read = useCallback(() => {
    void client.call("palette.history", {}).then((called) => {
      const outcome = outcomeOf(called)
      if (outcome.kind === "answer") return setHistory(outcome.answer)
      said.current(outcome.why)
    })
  }, [client])
  useEffect(read, [read])
  useEffect(() => {
    if (open) read()
  }, [open, read])
  const record = (row: string, query: string): void => {
    void client.call("palette.record", { row, query }).then((called) => {
      const outcome = outcomeOf(called)
      if (outcome.kind === "answer") return read()
      said.current(outcome.why)
    })
  }
  return { history, record }
}

const useArchivedWhileOpen = (client: Client, open: boolean): readonly ArchivedLine[] => {
  const [lines, setLines] = useState(NO_LINES)
  useEffect(() => {
    setLines(NO_LINES)
    if (!open) return
    void client.call("tendies.archived", {}).then((called) => {
      const outcome = outcomeOf(called)
      if (outcome.kind === "answer") setLines(outcome.answer)
    })
  }, [client, open])
  return lines
}

type Holding = (tendy: TendyId) => (change: (held: Held) => Held) => void

type ShellProps = GardenAppProps & {
  readonly drafting: Drafting
  readonly data: Data
  readonly home: Tendy
  readonly tabs: HeldTabs
  readonly holds: Holds
  readonly holding: Holding
  readonly lost: Lost | null
  readonly archiving: Archiving
}

const whoIn =
  (data: Data): Commenting["whoOf"] =>
  (hand) => {
    if (hand.kind === "person") return "you"
    if (hand.kind === "tend") return "Tend"
    return data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy
  }

const useBoxes = (): { readonly boxes: Boxes; readonly run: (tendy: TendyId, command: ComposerCommand) => void } => {
  const held = useRef(new Map<TendyId, (command: ComposerCommand) => void>())
  const boxes = useMemo<Boxes>(
    () => ({
      hold: (tendy, run) => {
        held.current.set(tendy, run)
        return () => {
          if (held.current.get(tendy) === run) held.current.delete(tendy)
        }
      },
    }),
    [],
  )
  return { boxes, run: (tendy, command) => held.current.get(tendy)?.(command) }
}

const ended = (called: Answer | Refused | Waits): boolean => {
  const outcome = outcomeOf(called)
  return outcome.kind === "answer" && outcome.answer.kind === "done"
}

function Shell({ client, ids, clock, every, opening, viewer, outside, leaves, appearance, stashes, files, reveal, alerts, updates, drafting, data, home, tabs, holds, holding, lost, archiving }: ShellProps) {
  const { boxes, run: runInBox } = useBoxes()
  const terminalHosts = useTerminalHosts()
  const now = useNow(clock, every)
  const [notice, setNotice] = useState<Notice | null>(null)
  const downloads = useDownloadsFeed({ call: client.call, timers: clock, changed: data, reveal, told: setNotice })
  const setRefusal = (words: string | null): void => setNotice(words === null ? null : { words, tone: "error" })
  const [starting, setStarting] = useState<TendyId | null>(null)
  const [renaming, setRenaming] = useState<TendyId | null>(null)
  const [jumping, setJumping] = useState<{ readonly query: string } | null>(null)
  const [settingsAt, setSettingsAt] = useState<{ readonly first: FirstSection; readonly times: number }>({ first: "appearance", times: 0 })
  const [aim, setAim] = useState<Aim | null>(null)
  const archived = useArchivedWhileOpen(client, jumping !== null)
  const remembered = usePaletteHistory(client, jumping !== null, setRefusal)
  const filled = new Map<string, Board | null>()
  const boardFor = (subject: Subject): Board | null => {
    const key = tabKey(subject)
    const known = filled.get(key)
    if (known !== undefined) return known
    const garden = boardOf(data, subject)
    const board = garden === null ? null : fillBoard(subject, garden, data, now)
    filled.set(key, board)
    return board
  }
  const board = boardFor(tabs.tabs.active)
  const onScreen = board === null ? home.id : board.of
  const roles: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  const startingIn = starting === null ? null : (data.tendies.find((each) => each.id === starting) ?? null)
  const renamed = renaming === null ? null : (data.tendies.find((each) => each.id === renaming) ?? null)

  const said = (called: Answer | Refused | Waits): void => setRefusal(noticeOf(called))

  const naming: Naming = { nameOf: (machine) => machineWords(data, machine), now, viewer }

  const redial = (machine: string): Promise<string | null> => reconnect(client.call, machine)

  const wordsOf = (procedure: KeptName, tendy: TendyId): string => procedureWords(procedure, nameIn(data, tendy))

  const told =
    (procedure: KeptName, tendy: TendyId) =>
    (called: Answer | Refused | Waits): void =>
      setNotice(toldOf(called, wordsOf(procedure, tendy)))

  const saidOrThrown = (called: Answer | Refused | Waits): void => {
    const why = noticeOf(called)
    setRefusal(why)
    if (why !== null) throw new Error(why)
  }

  const changed =
    (tendy: TendyId) =>
    (called: BoardChanged | Refused | Waits): void =>
      setNotice(changeNoticeOf(called, wordsOf("boards.drop", tendy)))

  const onAct: Acts = (act) => {
    if (act.kind === "open") return tabs.open(act.subject)
    if (act.kind === "close") return tabs.close(act.subject)
    setRefusal(null)
    if (act.kind === "spawn") return setStarting(act.parent)
    if (act.kind === "jump") {
      if (starting === null) toggle.current()
      return
    }
    if (act.kind === "rename") return setRenaming(act.tendy)
    if (act.kind === "move") return client.call("tendies.takeRole", { tendy: act.tendy, role: act.role }).then(told("tendies.takeRole", act.tendy))
    if (act.kind === "adopt") return client.call("tendies.adopt", { tendy: act.tendy, parent: act.parent }).then(told("tendies.adopt", act.tendy))
    if (act.kind === "restart") return client.call("tendies.startOver", { tendy: act.tendy }).then(said)
    if (act.kind === "archive") return archive(act.tendy)
    if (act.kind === "answer") return client.call("asks.answer", { ask: act.ask, replies: act.replies }).then(answeredOrRefused)
    if (act.kind === "dismiss") return client.call("asks.dismiss", { ask: act.ask }).then(answeredOrRefused)
    if (act.kind === "keepName") return client.call("tendies.keepName", { tendy: act.tendy }).then(saidOrThrown)
    if (act.kind === "dropName") return client.call("tendies.dropName", { tendy: act.tendy }).then(saidOrThrown)
    if (act.kind === "forget") return client.call("tendies.forget", { tendy: act.tendy }).then(saidOrThrown)
    if (act.kind === "dropDeletion") return client.call("tendies.dropDeletion", { tendy: act.tendy }).then(saidOrThrown)
    if (act.kind === "dropWaiting") return client.call("waiting.drop", { id: act.waiting }).then(saidOrThrown)
    if (act.kind === "settings") {
      const first: FirstSection = act.garden === home.id ? "home" : act.garden
      setSettingsAt((was) => ({ first, times: was.times + 1 }))
      return tabs.open({ kind: "settings" })
    }
    const board = { kind: "tendy", tendy: act.tendy } as const
    if (act.kind === "drop") return client.call("boards.drop", { board, proposal: act.proposal }).then(changed(act.tendy))
    if (act.kind === "discard") return client.call("boards.discard", { board }).then(changed(act.tendy))
    return client.call("boards.lock", { board }).then(changed(act.tendy))
  }

  const archive = (tendy: TendyId): Promise<void> => {
    const words = wordsOf("tendies.end", tendy)
    tabs.close({ kind: "tendy", tendy })
    tabs.close({ kind: "terminal", tendy })
    const answer = client.call("tendies.end", { tendy, why: "Archived from its row's menu." })
    archiving(tendy, answer.then(ended))
    return answer.then((called) => setNotice(toldOf(called, words)))
  }

  const toggle = useRef(() => {})
  toggle.current = () => setJumping((was) => (was === null ? { query: "" } : null))

  const live = (tab: Subject): boolean => (tab.kind !== "tendy" && tab.kind !== "terminal") || data.tendies.some((each) => each.id === tab.tendy)
  const tendyHere = (target: EventTarget | null): TendyId | null => {
    const row = rowTendyOf(target)
    if (row !== null) return row
    const shown = focusedLeaf(tabs.tabs.workspace).active
    return shown.kind === "tendy" && live(shown) ? shown.tendy : null
  }
  const openBeside = (subject: Subject): void => {
    const beside = besideFocused(tabs.tabs.workspace, subject, roomOf(focusedLeaf(tabs.tabs.workspace).id))
    if (beside.kind === "narrow") setRefusal(BESIDE_NARROW)
    tabs.change(() => beside.workspace)
  }
  const command = (order: ShellCommand, target: EventTarget | null): void => {
    const workspace = tabs.tabs.workspace
    const leaf = focusedLeaf(workspace)
    if (order.kind === "palette") return void onAct({ kind: "jump", tendy: onScreen })
    if (order.kind === "tree") return tabs.change(treeToggled)
    if (order.kind === "close-tab") return tabs.change((held) => closedIn(held, leaf.id, leaf.active))
    if (order.kind === "focus-pane") return tabs.change((held) => focusedAt(held, order.index))
    if (order.kind === "tab") return tabs.change((held) => tabStepped(held, order.delta))
    if (order.kind === "history") return tabs.change((held) => walked(held, order.delta, live))
    if (order.kind === "settings") return tabs.open({ kind: "settings" })
    if (order.kind === "reload") return opening.reload()
    if (order.kind === "split") {
      const splitting = split(workspace, order.edge, roomOf(leaf.id))
      if (splitting.kind === "narrow") return setRefusal(NARROW_WORDS)
      return tabs.change(() => splitting.workspace)
    }
    const tendy = tendyHere(target)
    if (order.kind === "composer") return tendy === null ? undefined : runInBox(tendy, order.command)
    if (order.kind === "beside") return tendy === null ? undefined : openBeside({ kind: "tendy", tendy })
    if (tendy === null) return
    if (order.kind === "rename") return setRenaming(tendy)
    if (tendy !== home.id) void onAct({ kind: "archive", tendy })
  }
  const commands = useRef(command)
  commands.current = command
  useEffect(() => {
    const answer = (event: KeyboardEvent) => {
      const order = shellCommandOf(event, { letters: ownsLetters(event.target), owner: ownerOf(event.target), row: rowTendyOf(event.target) !== null })
      if (order === null) return
      event.preventDefault()
      event.stopPropagation()
      commands.current(order, event.target)
    }
    const early = (event: KeyboardEvent) => {
      if (shortcutOf(event)?.reach === "row") answer(event)
    }
    const late = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && shortcutOf(event)?.reach !== "row") answer(event)
    }
    window.addEventListener("keydown", early, true)
    window.addEventListener("keydown", late)
    return () => {
      window.removeEventListener("keydown", early, true)
      window.removeEventListener("keydown", late)
    }
  }, [])

  const openFrom = (subject: Subject, opens: Opens): void => (opens === "beside" ? openBeside(subject) : tabs.open(subject))

  const runPalette = (row: PaletteRow, opens: Opens): void => {
    remembered.record(row.id, jumping?.query ?? "")
    setJumping(null)
    const { run } = row
    if (run.kind === "open") return openFrom(run.subject, opens)
    if (run.kind === "spawn") return void onAct({ kind: "spawn", parent: run.parent })
    restoreFrom(run.tendy, run.name, () => {
      if (opens === "beside") openBeside({ kind: "tendy", tendy: run.tendy })
    })
  }

  const restoreFrom = (tendy: TendyId, name: string, then: () => void): void => {
    setRefusal(null)
    void restoreTendy(client, tendy).then((refusal) => {
      if (refusal !== null) return setRefusal(refusal)
      tabs.openNamed(tendy, name)
      then()
    })
  }

  const openWindow = (subject: Subject, from: PaneId): void =>
    void opening.windows.open(subject, tabs.tabs.labelOf(subject)).then((refusal) => {
      setRefusal(refusal)
      if (refusal === null) tabs.change((held) => closedIn(held, from, subject))
    })

  const answeredOrRefused = <A,>(called: A | Refused | Waits): void => {
    const outcome = outcomeOf(called)
    if (outcome.kind !== "refused") return
    setRefusal(outcome.why)
    throw new Error(outcome.why)
  }

  const startingId = startingIn?.id ?? null
  const readPicks = useCallback<ReadPicks>(async (role, machine) => (startingId === null ? { kind: "reading" } : picksOf(await client.call("tendies.picks", { kind: "start", parent: startingId, role, machine }))), [client, startingId])

  const start = async (parent: Tendy, role: RoleId, name: string | null, brief: string, machine: string, route: Picked | null): Promise<Spawned> => {
    const outcome = outcomeOf(await client.call("tendies.start", { role, parent: parent.id, name, brief, machine, route }))
    if (outcome.kind === "refused") return { kind: "refused", why: outcome.why }
    if (outcome.kind === "answer" && outcome.answer.kind === "refused") return { kind: "refused", why: outcome.answer.refusal.why }
    setStarting(null)
    const waitsFor = waitsForOf(outcome)
    if (waitsFor !== null) {
      setRefusal(`The new Tendy waits for ${waitsFor}.`)
      return { kind: "started" }
    }
    const started = outcome.kind === "answer" ? startedBy(outcome.answer) : null
    if (started === null) setRefusal("The daemon did not name the Tendy it started.")
    else tabs.open({ kind: "tendy", tendy: started })
    return { kind: "started" }
  }

  const rename = async (tendy: TendyId, name: string): Promise<Renamed> => {
    const called = await client.call("tendies.rename", { tendy, name })
    const outcome = outcomeOf(called)
    if (outcome.kind === "refused") return { kind: "refused", why: outcome.why }
    if (outcome.kind === "answer" && outcome.answer.kind === "refused") return { kind: "refused", why: outcome.answer.refusal.why }
    setNotice(toldOf(called, wordsOf("tendies.rename", tendy)))
    return { kind: "renamed" }
  }

  const conversation = (tendy: TendyId, started: ReactNode): ReactNode => {
    const found = data.tendies.find((each) => each.id === tendy)
    if (found === undefined) return null
    return (
      <Talk
        key={tendy}
        client={client}
        ids={ids}
        data={data}
        tendy={found}
        started={started}
        now={now}
        viewer={viewer}
        outside={outside}
        leaves={leaves}
        notice={setNotice}
        held={holds.get(tendy) ?? NOTHING_HELD}
        onHeld={holding(tendy)}
        onSettings={(garden) => void onAct({ kind: "settings", garden })}
        stashAt={stashes(tendy)}
        boxes={boxes}
        onAct={onAct}
        files={files}
      />
    )
  }

  return (
    <div className="relative flex h-dvh flex-col" data-app="">
      {updates === null ? null : <UpdateSlot port={updates} daemon="up" />}
      {lost === null ? <OutOfReachBanners machines={data.machines} naming={naming} redial={redial} onRefuse={setRefusal} /> : null}
      <WordsContext.Provider value={{ ...outside, notice: setNotice, tendies: NO_TENDY_REFS, machine: null }}>
        <CommentsContext.Provider value={{ drafting, threads: data.threads, waiting: data.waiting, whoOf: whoIn(data), call: client.call, now, viewer, aim, aimAt: setAim, spend: (spent) => setAim((held) => (held === spent ? null : held)) }}>
          <DownloadsShelf.Provider value={downloads}>
            <GardenShell
              held={tabs}
              home={home.id}
              boardOf={boardFor}
              onAct={onAct}
              onWindow={openWindow}
              onNotice={setRefusal}
              surfaces={{ conversation }}
              settings={<SettingsPage key={settingsAt.times} first={settingsAt.first} client={client} here={data.machines.find((one) => one.kind === "here")?.machine ?? null} home={home.id} gardens={gardensOf(data)} appearance={appearance} heard={homeSettingsWords(data, now)} secrets={secretWords(data)} machines={data.machines.map((one) => ({ value: one.machine, label: machineWords(data, one.machine) }))} daemons={new Map(data.machines.map((one) => [one.machine, daemonFactsOf(data, one.machine)]))} roles={roles} now={now} viewer={viewer} onHealth={() => tabs.open({ kind: "health" })} updates={updates} />}
              archive={<Archive client={client} data={data} now={now} open={tabs.openNamed} />}
              ended={(tendy, gone) => (
                <EndedOr
                  key={tendy}
                  client={client}
                  tendy={tendy}
                  gone={gone}
                  shown={(line) => (
                    <div role="tabpanel" aria-label={line.name} className="flex min-h-0 flex-1 flex-col">
                      <EndedTalk client={client} line={line} data={data} now={now} viewer={viewer} onRestore={() => restoreFrom(line.id, line.name, () => {})} />
                    </div>
                  )}
                />
              )}
              health={<HealthPage client={client} machines={data.machines} nameOf={(machine) => machineWords(data, machine)} now={now} viewer={viewer} />}
              terminal={(tendy) => <TerminalSeat hosts={terminalHosts} tendy={tendy} />}
            />
            <TerminalKeep hosts={terminalHosts} open={terminalsOpen(tabsOf(tabs.tabs.workspace))} panel={(tendy) => <TendyTerminal client={client} ids={ids} data={data} tendy={tendy} appearance={appearance} still={leaves.still()} />} />
          </DownloadsShelf.Provider>
        </CommentsContext.Provider>
      </WordsContext.Provider>
      {jumping === null ? null : (
        <JumpPalette
          view={paletteView(jumping.query, { data, home, onScreen, history: remembered.history, archived, now })}
          query={jumping.query}
          onQuery={(query) => setJumping({ query })}
          onRun={runPalette}
          onCommand={(order) => {
            setJumping(null)
            command(order, null)
          }}
          onClose={() => setJumping(null)}
        />
      )}
      {startingIn === null ? null : (
        <SpawnTendyDialog
          key={startingIn.id}
          garden={startingIn.id === home.id ? HOME_NAME : startingIn.name}
          roles={roles}
          machines={machineChoices(data, now)}
          machine={startingIn.machine}
          readPicks={readPicks}
          host={{ now, viewer, recents: recentsOf(client.call) }}
          onSettings={() => {
            setStarting(null)
            void onAct({ kind: "settings", garden: startingIn.id })
          }}
          onStart={(role, name, brief, machine, route) => start(startingIn, role, name, brief, machine, route)}
          onCancel={() => setStarting(null)}
        />
      )}
      {renamed === null ? null : <RenameTendyDialog key={renamed.id} name={renamed.name} onRename={(name) => rename(renamed.id, name)} onClose={() => setRenaming(null)} />}
      {lost === null ? null : <LostLine lost={lost} now={now} viewer={viewer} />}
      {alerts.kind === "none" ? null : <OutOfReachNotes machines={data.machines} notifier={alerts.notifier} naming={naming} />}
      {alerts.kind === "none" ? null : (
        <AskNotices
          asks={data.asks}
          connected={lost === null}
          nameOf={(tendy) => nameIn(data, tendy)}
          inView={new Set(panesOf(tabs.tabs.workspace.panes).flatMap((leaf) => shownTendy(leaf.active, home.id)))}
          notifier={alerts.notifier}
          focus={alerts.focus}
          still={leaves.still()}
          onOpenTendy={(tendy) => tabs.open(tendy === home.id ? { kind: "home" } : { kind: "tendy", tendy })}
          onOpenAll={() => tabs.open({ kind: "home" })}
        />
      )}
      <RefusalStrip notice={notice} onGone={() => setNotice(null)} />
    </div>
  )
}

const terminalsOpen = (tabs: readonly Subject[]): readonly TendyId[] => [...new Set(tabs.flatMap((tab) => (tab.kind === "terminal" ? [tab.tendy] : [])))]

const GONE_MACHINE = "the machine it ran on"

function TendyTerminal({ client, ids, data, tendy, appearance, still }: { readonly client: Client; readonly ids: Ids; readonly data: Data; readonly tendy: TendyId; readonly appearance: Appearances; readonly still: boolean }) {
  const port = useMemo(() => terminalPort(client.call, tendy), [client, tendy])
  const lease = useCallback(() => ids.mint(), [ids])
  const found = data.tendies.find((each) => each.id === tendy)
  return <TerminalPanel port={port} lease={lease} appearance={appearance} still={still} machine={found === undefined ? GONE_MACHINE : machineWords(data, found.machine)} />
}

function Archive({ client, data, now, open }: { readonly client: Client; readonly data: Data; readonly now: number; readonly open: (tendy: TendyId, name: string) => void }) {
  return <ArchivePage archive={useArchive(client, data, open)} data={data} now={now} onRead={open} />
}

type SetUpShown = "unseen" | "shown" | "left"

export function GardenApp(props: GardenAppProps) {
  const { daemon, redial } = useDaemon(props.client, props.clock)
  const now = useNow(props.clock, props.every)
  const listed = dataOf(daemon)
  const { shown: data, archiving } = useLeaving(listed)
  const tendies = listed === null ? NO_TENDIES : listed.tendies
  const nameOf = useCallback((tendy: TendyId): string | null => tendies.find((each) => each.id === tendy)?.name ?? null, [tendies])
  const tabs = useTabs(props.opening, nameOf, tendies.find((tendy) => tendy.parent === null)?.id ?? null, data !== null)
  const [holds, setHolds] = useState<Holds>(new Map())
  const drafting = useDrafting(props.client.call, props.ids, data === null ? NO_WAITING : data.waiting)
  const pages = usePageBook(props.client.call, data === null ? NO_PAGES : data.pages)
  const [setUp, setSetUp] = useState<SetUpShown>("unseen")
  const holding: Holding = useCallback(
    (tendy: TendyId) => (change: (held: Held) => Held) => setHolds((now) => new Map(now).set(tendy, change(now.get(tendy) ?? NOTHING_HELD))),
    [],
  )
  const page = (): ReactNode => {
    if (daemon.kind === "down")
      return (
        <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-paper text-ink" data-app="">
          {props.updates === null ? null : (
            <div className="absolute inset-x-0 top-0">
              <UpdateSlot port={props.updates} daemon="down" />
            </div>
          )}
          <h1 className="m-0 text-pane-title font-semibold">The daemon is not reachable</h1>
          <p role="alert" className="m-0 text-ui text-muted">
            {daemon.why}
          </p>
          <p role="status" className="m-0 text-ui text-muted">
            Trying again.
          </p>
          <button type="button" className={pressClass("quiet")} onClick={redial}>
            <Icon name="retry" size={14} />
            Try now
          </button>
        </div>
      )
    if (data === null)
      return (
        <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
          <EmptyState icon="leaf">Connecting to Tend.</EmptyState>
        </div>
      )
    const known = homeKnownOf(data)
    if (known.kind === "place" && setUp === "unseen") setSetUp("shown")
    if (known.kind === "place" || (known.kind === "home" && setUp === "shown")) return <FirstPage client={props.client} data={data} now={now} every={props.every} onOpen={() => setSetUp("left")} />
    if (known.kind === "unheard")
      return (
        <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
          <EmptyState icon="leaf">This machine has not heard from Home yet.</EmptyState>
        </div>
      )
    const lost = daemon.kind === "lost" ? { since: daemon.since, redial } : null
    return <Shell {...props} drafting={drafting} data={data} home={known.home} tabs={tabs} holds={holds} holding={holding} lost={lost} archiving={archiving} />
  }
  return (
    <TimersContext.Provider value={props.clock}>
      <ScrollContext.Provider value={props.scroll}>
        <PagesContext.Provider value={pages}>
          {props.updates === null ? (
            page()
          ) : (
            <BuildsGate builds={props.updates.builds} clock={props.clock}>
              {page()}
            </BuildsGate>
          )}
        </PagesContext.Provider>
      </ScrollContext.Provider>
    </TimersContext.Provider>
  )
}
