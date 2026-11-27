import { useEffect, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import { kindsOf, type ProgramKinds } from "../kit/program-mark"
import { picksOf } from "../outcome"

const NOTHING_READ: ProgramKinds = new Map()

export const useProgramKinds = (client: Client, tendy: TendyId, program: string | null): ProgramKinds => {
  const [kinds, setKinds] = useState<ProgramKinds>(NOTHING_READ)
  useEffect(() => {
    if (program === null) return
    let current = true
    void client.call("tendies.picks", { kind: "tendy", tendy }).then((called) => {
      const picks = picksOf(called)
      if (current && picks.kind === "read") setKinds(kindsOf(picks.pickable.entries))
    })
    return () => {
      current = false
    }
  }, [client, tendy, program])
  return kinds
}
