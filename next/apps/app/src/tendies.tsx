import { Plus } from "lucide-react"
import { useState } from "react"

import { isRefused, type Client } from "../../../packages/client/src/index"
import { GARDENER, startedBy, type RoleId, type TendyId } from "../../../packages/protocol/src/index"
import { faceOf, homeOf, paletteOf, type Data, type FaceState, type Palette, type Tendy } from "../../../packages/view/src/index"

const BUILDER = "builder"

const CHIPS: Readonly<Record<Palette, string>> = {
  "role-1": "bg-role-1-wash text-role-1-text",
  "role-2": "bg-role-2-wash text-role-2-text",
  "role-3": "bg-role-3-wash text-role-3-text",
  "role-4": "bg-role-4-wash text-role-4-text",
  "role-5": "bg-role-5-wash text-role-5-text",
  "role-6": "bg-role-6-wash text-role-6-text",
  home: "bg-home-wash text-home-text",
}

const DOTS: Readonly<Record<FaceState, string>> = {
  needs: "bg-amber",
  working: "bg-accent animate-working",
  idle: "bg-line-strong",
}

export type Wearing = { readonly name: string; readonly palette: Palette }

export const wearingOf = (data: Data, role: RoleId): Wearing => {
  const info = data.roles.find((one) => one.id === role)
  if (info === undefined) return { name: role, palette: "home" }
  return { name: info.name, palette: info.id === GARDENER ? "home" : paletteOf(info) }
}

export function RoleChip({ wearing }: { readonly wearing: Wearing }) {
  return <span className={`rounded-chip px-[6px] py-px text-meta font-medium ${CHIPS[wearing.palette]}`}>{wearing.name}</span>
}

export function FaceOf({ tendy }: { readonly tendy: Tendy }) {
  const face = faceOf(tendy.state)
  return (
    <span className="flex min-w-0 items-center gap-[6px] text-meta text-muted">
      <span aria-hidden="true" className={`size-2 flex-none rounded-full ${DOTS[face.state]}`} />
      <span className="truncate">{face.word}</span>
    </span>
  )
}

type Starting = { readonly kind: "ready" } | { readonly kind: "starting" } | { readonly kind: "refused"; readonly why: string }

type StartReady = { readonly kind: "ready"; readonly home: Tendy; readonly builder: RoleId } | { readonly kind: "unready"; readonly why: string }

const startReady = (data: Data): StartReady => {
  const home = homeOf(data)
  if (home === null) return { kind: "unready", why: "Home has no Tendy yet." }
  const builder = data.roles.find((role) => role.id === BUILDER)
  if (builder === undefined) return { kind: "unready", why: "No Builder role is loaded." }
  return { kind: "ready", home, builder: builder.id }
}

function StartBuilder({ client, data, onStarted }: { readonly client: Client; readonly data: Data; readonly onStarted: (tendy: TendyId) => void }) {
  const [starting, setStarting] = useState<Starting>({ kind: "ready" })
  const ready = startReady(data)
  const start = async () => {
    if (ready.kind === "unready") return
    setStarting({ kind: "starting" })
    const answer = await client.call("tendies.start", { role: ready.builder, parent: ready.home.id, brief: "", machine: ready.home.machine })
    if (isRefused(answer)) return setStarting({ kind: "refused", why: answer.why })
    if (answer.kind === "refused") return setStarting({ kind: "refused", why: answer.refusal.why })
    const started = startedBy(answer)
    if (started === null) return setStarting({ kind: "refused", why: answer.kind === "queued" ? `it waits for ${answer.condition.waitsFor}` : "the daemon did not name the Tendy it started" })
    setStarting({ kind: "ready" })
    onStarted(started)
  }
  const why = ready.kind === "unready" ? ready.why : null
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={ready.kind === "unready" || starting.kind === "starting"}
        aria-describedby={why === null ? undefined : "start-why"}
        className="flex h-8 items-center justify-center gap-[6px] rounded-press bg-accent px-3 text-ui font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50"
      >
        <Plus aria-hidden="true" size={15} strokeWidth={2} />
        {starting.kind === "starting" ? "Starting a Builder…" : "Start a Builder"}
      </button>
      {why === null ? null : (
        <p id="start-why" className="m-0 text-meta text-muted">
          {why}
        </p>
      )}
      {starting.kind === "refused" ? (
        <p role="alert" className="m-0 rounded-row bg-red-wash px-2 py-[6px] text-meta text-red">
          The Builder did not start: {starting.why}
        </p>
      ) : null}
    </div>
  )
}

const homeFirst = (data: Data): readonly Tendy[] => {
  const home = homeOf(data)
  return home === null ? data.tendies : [home, ...data.tendies.filter((tendy) => tendy.id !== home.id)]
}

export type TendiesProps = {
  readonly client: Client
  readonly data: Data
  readonly picked: TendyId | null
  readonly onPick: (tendy: TendyId) => void
}

export function Tendies({ client, data, picked, onPick }: TendiesProps) {
  const tendies = homeFirst(data)
  return (
    <nav aria-labelledby="home-title" className="flex w-[280px] flex-none flex-col gap-3 border-r border-line bg-paper-deep p-3">
      <h1 id="home-title" className="m-0 type-wordmark text-ink">
        Home
      </h1>
      <StartBuilder client={client} data={data} onStarted={onPick} />
      {tendies.length === 0 ? (
        <p className="m-0 text-meta text-muted">No Tendies yet.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-[2px] overflow-y-auto p-0">
          {tendies.map((tendy) => (
            <li key={tendy.id}>
              <button
                type="button"
                aria-current={tendy.id === picked ? "true" : undefined}
                onClick={() => onPick(tendy.id)}
                className="flex w-full flex-col items-start gap-1 rounded-row px-2 py-[6px] text-left hover:bg-hover aria-[current=true]:bg-selected"
              >
                <span className="flex w-full items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-row-title font-medium text-ink">{tendy.name}</span>
                  <RoleChip wearing={wearingOf(data, tendy.role)} />
                </span>
                <FaceOf tendy={tendy} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tendies.length === 1 ? <p className="m-0 px-2 text-meta text-muted">Nothing started under Home yet.</p> : null}
    </nav>
  )
}
