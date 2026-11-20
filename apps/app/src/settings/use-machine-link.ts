import { useCallback, useEffect, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { MachineLink } from "../../../../packages/protocol/src/index"
import { outcomeOf } from "../outcome"

export const useMachineLink = (client: Client, machine: string, shown: string): { readonly link: MachineLink | null; readonly readLink: () => Promise<void> } => {
  const [link, setLink] = useState<MachineLink | null>(null)
  const readLink = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("machines.links", {}))
    if (outcome.kind === "answer") setLink(outcome.answer.find((one) => one.machine === machine) ?? null)
  }, [client, machine])
  useEffect(() => {
    void readLink()
  }, [readLink, shown])
  return { link, readLink }
}
