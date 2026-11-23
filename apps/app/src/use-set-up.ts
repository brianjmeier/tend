import { useCallback, useEffect, useState } from "react"

import type { Client } from "../../../packages/client/src/index"
import { SettingId, type Json, type ListedSetting, type MachineLink } from "../../../packages/protocol/src/index"
import { setUpMachinesOf, setUpOf, type HostsRead, type ProgramsRead, type SetUp } from "../../../packages/view/src/set-up"
import type { Data } from "../../../packages/view/src/index"
import type { Every } from "./conversation/transcript"
import { outcomeOf } from "./outcome"

export const LINKS_EVERY_MS = 1_000

export const PROGRAMS = SettingId.spelled("programs")

export const valueIn = (listed: readonly ListedSetting[], id: SettingId): Json => listed.find((one) => one.setting.id === id)?.setting.value ?? null

export const hostsOf = async (client: Client): Promise<HostsRead> => {
  const outcome = outcomeOf(await client.call("machines.hosts", {}))
  return outcome.kind === "answer" ? { kind: "read", hosts: outcome.answer } : { kind: "refused", why: outcome.why }
}

const programsOn = async (client: Client, machine: string): Promise<ProgramsRead> => {
  const outcome = outcomeOf(await client.call("machines.programs", { machine }))
  return outcome.kind === "answer" ? { kind: "read", found: outcome.answer } : { kind: "refused", why: outcome.why }
}

export type SetUpRead = { readonly shown: SetUp; readonly listed: Json; readonly readLinks: () => Promise<void>; readonly readListed: () => Promise<void> }

export const useSetUp = (client: Client, data: Data, now: number, every: Every, chosen: string | null): SetUpRead => {
  const [hosts, setHosts] = useState<HostsRead>({ kind: "reading" })
  const [links, setLinks] = useState<readonly MachineLink[]>([])
  const [programs, setPrograms] = useState<ReadonlyMap<string, ProgramsRead>>(new Map())
  const [listed, setListed] = useState<Json>([])
  const shown = setUpOf(data, now, { hosts, links, chosen, programs, listed })
  const home = shown.kind === "programs" ? shown.home : null
  const homeId = home?.id ?? null
  const reading = home === null ? null : setUpMachinesOf(data, home).join(" ")

  const readLinks = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("machines.links", {}))
    if (outcome.kind === "answer") setLinks(outcome.answer)
  }, [client])

  const readListed = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("settings.list", {}))
    if (outcome.kind === "answer") setListed(valueIn(outcome.answer, PROGRAMS))
  }, [client])

  useEffect(() => {
    void hostsOf(client).then(setHosts)
  }, [client])

  useEffect(() => {
    void readLinks()
  }, [readLinks, data])

  const connecting = shown.kind === "place" && shown.rows.some((row) => row.kind === "linked" && row.stage.kind !== "connected")
  useEffect(() => (connecting ? every(LINKS_EVERY_MS, () => void readLinks()) : () => {}), [connecting, every, readLinks])

  useEffect(() => {
    if (reading === null || homeId === null) return
    void readListed()
    for (const machine of reading.split(" ")) void programsOn(client, machine).then((read) => setPrograms((held) => new Map(held).set(machine, read)))
  }, [client, reading, homeId, readListed])
  return { shown, listed, readLinks, readListed }
}
