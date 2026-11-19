import { useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { MachineEntry, MachineLink } from "../../../../packages/protocol/src/index"
import { Icon } from "../kit/icons"
import { EmptyState, pressClass } from "../kit/primitives"
import { outcomeOf } from "../outcome"
import type { ViewerClock } from "../transcript/turn-time"
import { asked, healthView, NOTHING_WRONG, type HealthBody, type MachineHealth, type Reading } from "./health"

type Reads = { readonly links: readonly MachineLink[]; readonly reports: ReadonlyMap<string, Reading> }

const NOTHING_READ: Reads = { links: [], reports: new Map() }

const useHealth = (client: Client, machines: readonly MachineEntry[], round: number): Reads => {
  const [reads, setReads] = useState<Reads>(NOTHING_READ)
  const latest = useRef(machines)
  latest.current = machines
  useEffect(() => {
    let gone = false
    const ask = latest.current.filter(asked).map((entry) => entry.machine)
    setReads((was) => ({ links: was.links, reports: new Map(ask.map((machine) => [machine, { kind: "reading" }])) }))
    void client.call("machines.links", {}).then((called) => {
      const outcome = outcomeOf(called)
      if (!gone && outcome.kind === "answer") setReads((was) => ({ ...was, links: outcome.answer }))
    })
    for (const machine of ask) {
      void client.call("daemon.report", { machine }).then((called) => {
        const outcome = outcomeOf(called)
        const reading: Reading = outcome.kind === "answer" ? { kind: "read", report: outcome.answer } : { kind: "refused", why: outcome.why }
        if (!gone) setReads((was) => ({ ...was, reports: new Map(was.reports).set(machine, reading) }))
      })
    }
    return () => {
      gone = true
    }
  }, [client, round])
  return reads
}

function Body({ body }: { readonly body: HealthBody }) {
  if (body.kind === "reading") return <p className="m-0 text-ui text-muted">Reading its report…</p>
  if (body.kind === "out")
    return (
      <p role="status" className="m-0 text-ui text-muted">
        {body.words}
      </p>
    )
  if (body.kind === "refused")
    return (
      <p role="alert" className="m-0 text-ui text-red">
        {body.words}
      </p>
    )
  return (
    <div className="flex flex-col gap-4">
      <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-ui">
        <dt className="text-muted">Build</dt>
        <dd className="m-0 font-mono text-ink">{body.build}</dd>
        <dt className="text-muted">Running since</dt>
        <dd className="m-0 text-ink">{body.since}</dd>
      </dl>
      <section aria-label="Its start" className="flex flex-col gap-1">
        <h3 className="m-0 text-meta font-semibold text-muted">{body.started}</h3>
        <ol className="m-0 grid w-full max-w-[320px] list-none grid-cols-[1fr_max-content] gap-x-4 p-0 text-ui">
          {body.phases.map((phase) => (
            <li key={phase.name} className="contents">
              <span className="text-ink">{phase.name}</span>
              <span className="text-right font-mono text-meta text-muted">{phase.took}</span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-label="What went wrong" className="flex flex-col gap-1">
        <h3 className="m-0 text-meta font-semibold text-muted">What went wrong</h3>
        {body.trouble.length === 0 ? (
          <p className="m-0 text-ui text-ink">{NOTHING_WRONG}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {body.trouble.map((line) => (
              <li key={line.key} data-trouble="" className="flex flex-col gap-[2px] py-2">
                <span className="text-ui text-ink">{line.words}</span>
                <span className="text-meta text-muted">
                  {line.about}, {line.times}, {line.when}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Machine({ machine }: { readonly machine: MachineHealth }) {
  return (
    <section aria-label={machine.name} data-health-machine={machine.machine} className="flex flex-col gap-3 rounded-pane border border-line bg-surface p-4">
      <h2 className="m-0 flex items-center gap-2 text-ui font-semibold text-ink">
        <Icon name="machine" size={14} />
        {machine.name}
        {machine.here ? <span className="text-meta font-normal text-muted">this machine</span> : null}
      </h2>
      <Body body={machine.body} />
    </section>
  )
}

export function HealthPage({
  client,
  machines,
  nameOf,
  now,
  viewer,
}: {
  readonly client: Client
  readonly machines: readonly MachineEntry[]
  readonly nameOf: (machine: string) => string
  readonly now: number
  readonly viewer: ViewerClock
}) {
  const [round, setRound] = useState(0)
  const reads = useHealth(client, machines, round)
  const shown = healthView(machines, reads.links, reads.reports, nameOf, now, viewer)
  return (
    <>
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-page-header="">
        <div className="min-w-0">
          <div data-page-title="" className="truncate text-pane-title font-semibold text-ink">
            Health
          </div>
          <div className="truncate text-meta text-muted">{shown.length === 1 ? "1 machine" : `${shown.length} machines`}</div>
        </div>
        <span className="flex-1" />
        <button type="button" className={pressClass("quiet")} onClick={() => setRound((was) => was + 1)}>
          <Icon name="retry" size={14} />
          Read again
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {shown.length === 0 ? (
          <EmptyState icon="machine">No machine is listed yet.</EmptyState>
        ) : (
          <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
            {shown.map((machine) => (
              <Machine key={machine.machine} machine={machine} />
            ))}
          </div>
        )}
      </div>
    </>
  )
}
