import { useCallback, useEffect, useState, type ReactNode } from "react"

import { isRefused, type Client, type Refused } from "../../../packages/client/src/index"
import { startedBy, type Answer, type Answered, type RoleId, type TendyId } from "../../../packages/protocol/src/index"
import { fillBoard, HOME_NAME } from "../../../packages/view/src/fill"
import { boardOf, homeOf, type Act, type Acts, type Choice, type Data, type Tendy } from "../../../packages/view/src/index"
import type { Clock } from "../../../packages/world/src/index"
import { ArchivePage } from "./archive/archive-page"
import { useArchive } from "./archive/use-archive"
import { NOTHING_HELD, Talk, type Held } from "./conversation/conversation"
import type { Every } from "./conversation/transcript"
import { Icon } from "./kit/icons"
import { EmptyState, pressClass } from "./kit/primitives"
import { RefusalStrip, type Notice } from "./kit/refusal"
import { TimersContext } from "./kit/tip"
import type { Appearances } from "./settings/appearance"
import { gardensOf } from "./settings/gardens"
import { RenameTendyDialog, type Renamed } from "./rename/rename"
import { SettingsPage } from "./settings/settings-page"
import { GardenShell } from "./shell/shell"
import { useTabs, type HeldTabs, type Opening } from "./shell/tabs"
import { SpawnTendyDialog, type Spawned } from "./spawn/spawn"
import type { Outside } from "./transcript/markdown"
import type { Leaves } from "./transcript/tail-loader"
import type { ViewerClock } from "./transcript/turn-time"

export const HOME_OPENING: Opening = { open: [], active: { kind: "home" } }

export const NOW_EVERY_MS = 60_000

type Daemon = { readonly kind: "connecting" } | { readonly kind: "ready"; readonly data: Data } | { readonly kind: "down"; readonly why: string }

const useDaemon = (client: Client, attempt: number): Daemon => {
  const [daemon, setDaemon] = useState<Daemon>({ kind: "connecting" })
  useEffect(() => {
    const stop = new AbortController()
    setDaemon({ kind: "connecting" })
    client
      .data(stop.signal, (data) => setDaemon({ kind: "ready", data }))
      .then(
        () => undefined,
        (error: unknown) => {
          if (!stop.signal.aborted) setDaemon({ kind: "down", why: error instanceof Error ? error.message : String(error) })
        },
      )
    return () => stop.abort()
  }, [client, attempt])
  return daemon
}

const useNow = (clock: Clock, every: Every): number => {
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => every(NOW_EVERY_MS, () => setNow(clock.now())), [clock, every])
  return now
}

const refusalOf = (answer: Answer | Refused): string | null => {
  if (isRefused(answer)) return answer.why
  if (answer.kind === "refused") return answer.refusal.why
  if (answer.kind === "queued") return `It waits for ${answer.condition.waitsFor}.`
  return null
}

const NOT_BUILT: Readonly<Partial<Record<Act["kind"], string>>> = {
  jump: "Jumping to a garden or a Tendy",
  drop: "Changing a board's layout",
  discard: "Changing a board's layout",
  lock: "Changing a board's layout",
}

const notBuilt = (act: Act): string => `${NOT_BUILT[act.kind] ?? act.kind} is not in this version of Tend yet.`

export type GardenAppProps = {
  readonly client: Client
  readonly clock: Clock
  readonly every: Every
  readonly opening: Opening
  readonly viewer: ViewerClock
  readonly outside: Outside
  readonly leaves: Leaves
  readonly appearance: Appearances
}

type Holds = ReadonlyMap<TendyId, Held>

const NO_TENDIES: Data["tendies"] = []

type Holding = (tendy: TendyId) => (change: (held: Held) => Held) => void

type ShellProps = Omit<GardenAppProps, "opening"> & {
  readonly data: Data
  readonly home: Tendy
  readonly tabs: HeldTabs
  readonly holds: Holds
  readonly holding: Holding
}

function Shell({ client, clock, every, viewer, outside, leaves, appearance, data, home, tabs, holds, holding }: ShellProps) {
  const now = useNow(clock, every)
  const [notice, setNotice] = useState<Notice | null>(null)
  const setRefusal = (words: string | null): void => setNotice(words === null ? null : { words, tone: "error" })
  const [starting, setStarting] = useState<TendyId | null>(null)
  const [renaming, setRenaming] = useState<TendyId | null>(null)
  const subject = tabs.tabs.active
  const garden = boardOf(data, subject)
  const board = garden === null ? null : fillBoard(subject, garden, data, now)
  const onScreen = board === null ? home.id : board.of
  const roles: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  const startingIn = starting === null ? null : (data.tendies.find((each) => each.id === starting) ?? null)
  const renamed = renaming === null ? null : (data.tendies.find((each) => each.id === renaming) ?? null)

  const said = (answer: Answer | Refused): void => setRefusal(refusalOf(answer))

  const onAct: Acts = (act) => {
    if (act.kind === "open") return tabs.open(act.subject)
    if (act.kind === "close") return tabs.close(act.subject)
    setRefusal(null)
    if (act.kind === "spawn") return setStarting(act.parent)
    if (act.kind === "rename") return setRenaming(act.tendy)
    if (act.kind === "move") return client.call("tendies.takeRole", { tendy: act.tendy, role: act.role }).then(said)
    if (act.kind === "adopt") return client.call("tendies.adopt", { tendy: act.tendy, parent: act.parent }).then(said)
    if (act.kind === "restart") return client.call("tendies.startOver", { tendy: act.tendy }).then(said)
    if (act.kind === "archive") return client.call("tendies.end", { tendy: act.tendy, why: "Archived from its row's menu." }).then(said)
    if (act.kind === "answer") return client.call("asks.answer", { ask: act.ask, values: [act.value] }).then(answeredOrRefused)
    setRefusal(notBuilt(act))
  }

  const answeredOrRefused = (answer: Answered | Refused): void => {
    if (!isRefused(answer)) return
    setRefusal(answer.why)
    throw new Error(answer.why)
  }

  const start = async (parent: Tendy, role: RoleId, brief: string): Promise<Spawned> => {
    const answer = await client.call("tendies.start", { role, parent: parent.id, brief, machine: parent.machine })
    if (isRefused(answer)) return { kind: "refused", why: answer.why }
    if (answer.kind === "refused") return { kind: "refused", why: answer.refusal.why }
    setStarting(null)
    if (answer.kind === "queued") {
      setRefusal(`The new Tendy waits for ${answer.condition.waitsFor}.`)
      return { kind: "started" }
    }
    const started = startedBy(answer)
    if (started === null) setRefusal("The daemon did not name the Tendy it started.")
    else tabs.open({ kind: "tendy", tendy: started })
    return { kind: "started" }
  }

  const rename = async (tendy: TendyId, name: string): Promise<Renamed> => {
    const answer = await client.call("tendies.rename", { tendy, name })
    if (isRefused(answer)) return { kind: "refused", why: answer.why }
    if (answer.kind === "refused") return { kind: "refused", why: answer.refusal.why }
    setRefusal(refusalOf(answer))
    return { kind: "renamed" }
  }

  const conversation = (tendy: TendyId, started: ReactNode): ReactNode => {
    const found = data.tendies.find((each) => each.id === tendy)
    if (found === undefined) return null
    return (
      <Talk
        key={tendy}
        client={client}
        data={data}
        tendy={found}
        every={every}
        started={started}
        now={now}
        viewer={viewer}
        outside={outside}
        leaves={leaves}
        notice={setNotice}
        held={holds.get(tendy) ?? NOTHING_HELD}
        onHeld={holding(tendy)}
      />
    )
  }

  return (
    <div className="relative flex h-dvh flex-col" data-app="">
      <GardenShell
        tabs={tabs.tabs}
        board={board}
        onScreen={onScreen}
        onAct={onAct}
        surfaces={{ conversation }}
        settings={<SettingsPage client={client} home={home.id} gardens={gardensOf(data)} appearance={appearance} />}
        archive={<Archive client={client} data={data} now={now} open={(tendy) => tabs.open({ kind: "tendy", tendy })} />}
      />
      {startingIn === null ? null : (
        <SpawnTendyDialog
          key={startingIn.id}
          garden={startingIn.id === home.id ? HOME_NAME : startingIn.name}
          roles={roles}
          onStart={(role, brief) => start(startingIn, role, brief)}
          onCancel={() => setStarting(null)}
        />
      )}
      {renamed === null ? null : <RenameTendyDialog key={renamed.id} name={renamed.name} onRename={(name) => rename(renamed.id, name)} onClose={() => setRenaming(null)} />}
      <RefusalStrip notice={notice} onGone={() => setNotice(null)} />
    </div>
  )
}

function Archive({ client, data, now, open }: { readonly client: Client; readonly data: Data; readonly now: number; readonly open: (tendy: TendyId) => void }) {
  return <ArchivePage archive={useArchive(client, data, open)} data={data} now={now} />
}

export function GardenApp(props: GardenAppProps) {
  const [attempt, setAttempt] = useState(0)
  const daemon = useDaemon(props.client, attempt)
  const tendies = daemon.kind === "ready" ? daemon.data.tendies : NO_TENDIES
  const nameOf = useCallback((tendy: TendyId): string | null => tendies.find((each) => each.id === tendy)?.name ?? null, [tendies])
  const tabs = useTabs(props.opening, nameOf)
  const [holds, setHolds] = useState<Holds>(new Map())
  const holding: Holding = useCallback(
    (tendy: TendyId) => (change: (held: Held) => Held) => setHolds((now) => new Map(now).set(tendy, change(now.get(tendy) ?? NOTHING_HELD))),
    [],
  )
  const page = (): ReactNode => {
    if (daemon.kind === "connecting")
      return (
        <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
          <EmptyState icon="leaf">Connecting to Tend.</EmptyState>
        </div>
      )
    if (daemon.kind === "down")
      return (
        <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-paper text-ink" data-app="">
          <h1 className="m-0 text-pane-title font-semibold">The daemon is not reachable</h1>
          <p role="alert" className="m-0 text-ui text-muted">
            {daemon.why}
          </p>
          <button type="button" className={pressClass("quiet")} onClick={() => setAttempt((count) => count + 1)}>
            <Icon name="retry" size={14} />
            Try again
          </button>
        </div>
      )
    const home = homeOf(daemon.data)
    if (home === null)
      return (
        <div className="flex h-dvh items-center justify-center bg-paper text-ink" data-app="">
          <EmptyState icon="leaf">Home has no Tendy yet.</EmptyState>
        </div>
      )
    return <Shell {...props} data={daemon.data} home={home} tabs={tabs} holds={holds} holding={holding} />
  }
  return <TimersContext.Provider value={props.clock}>{page()}</TimersContext.Provider>
}
