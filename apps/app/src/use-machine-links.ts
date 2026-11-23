import { useCallback, useEffect, useState } from "react"

import type { Client } from "../../../packages/client/src/index"
import type { MachineLink } from "../../../packages/protocol/src/index"
import type { Every } from "./conversation/transcript"
import { outcomeOf } from "./outcome"

export const LINKS_EVERY_MS = 1_000

export type MachineLinks = {
  readonly links: readonly MachineLink[]
  readonly read: () => Promise<void>
}

export const linkOn = (links: MachineLinks, machine: string): MachineLink | null => links.links.find((one) => one.machine === machine) ?? null

export const useMachineLinks = (client: Client, every: Every, fresh: unknown, beats: (links: readonly MachineLink[]) => boolean): MachineLinks => {
  const [links, setLinks] = useState<readonly MachineLink[]>([])
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("machines.links", {}))
    if (outcome.kind === "answer") setLinks(outcome.answer)
  }, [client])
  useEffect(() => {
    void read()
  }, [read, fresh])
  const beating = beats(links)
  useEffect(() => (beating ? every(LINKS_EVERY_MS, () => void read()) : () => {}), [beating, every, read])
  return { links, read }
}
