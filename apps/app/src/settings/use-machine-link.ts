import { useCallback, useEffect, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { MachineLink } from "../../../../packages/protocol/src/index"
import { useTimers } from "../kit/timers"
import { outcomeOf } from "../outcome"

export const LINK_EVERY_MS = 1_000

export const useMachineLink = (client: Client, machine: string, shown: string): { readonly link: MachineLink | null; readonly readLink: () => Promise<void> } => {
  const timers = useTimers()
  const [link, setLink] = useState<MachineLink | null>(null)
  const readLink = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("machines.links", {}))
    if (outcome.kind === "answer") setLink(outcome.answer.find((one) => one.machine === machine) ?? null)
  }, [client, machine])
  useEffect(() => {
    let live = true
    let timer: unknown = null
    const beat = async (): Promise<void> => {
      await readLink()
      if (live) timer = timers.setTimeout(() => void beat(), LINK_EVERY_MS)
    }
    void beat()
    return () => {
      live = false
      timers.clearTimeout(timer)
    }
  }, [readLink, timers, shown])
  return { link, readLink }
}
