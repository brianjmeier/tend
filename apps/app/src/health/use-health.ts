import { useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { MachineEntry, MachineLink } from "../../../../packages/protocol/src/index"
import { outcomeOf } from "../outcome"
import { asked, type Reading } from "./health"

export type Reads = { readonly links: readonly MachineLink[]; readonly reports: ReadonlyMap<string, Reading> }

const NOTHING_READ: Reads = { links: [], reports: new Map() }

export const useHealth = (client: Client, machines: readonly MachineEntry[], round: number): Reads => {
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
