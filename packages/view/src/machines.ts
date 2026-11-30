import { HOME_MACHINE_WORDS, machineWordsOf, versionOfBuild, type At, type BuildId, type MachineEntry } from "../../protocol/src/index"
import { homeOf, type Choice, type Data } from "./index"
import { ageOf } from "./age"

const rootMachine = (data: Data): string | null => homeOf(data)?.machine ?? null

export const machineWords = (data: Data, machine: string): string => machineWordsOf(rootMachine(data), machine)

export const buildWords = (runs: BuildId, here: BuildId | null): string => {
  const version = versionOfBuild(runs)
  if (here === null || here === runs) return version
  const ours = versionOfBuild(here)
  if (ours === version) return `${version}, the same version as this computer but another build`
  return `${version}, another build than this computer (${ours})`
}

type NotConnected = Extract<MachineEntry, { readonly kind: "notConnected" }>

const lastHeardOf = (data: Data, machine: string): NotConnected | null => data.machines.find((one): one is NotConnected => one.machine === machine && one.kind === "notConnected") ?? null

export const heardSince = (lastConnected: At | null, now: number): string => (lastConnected === null ? "not heard from yet" : `last heard ${ageOf(lastConnected, now)} ago`)

export const heardWords = (data: Data, machine: string, now: number): string | null => {
  const entry = lastHeardOf(data, machine)
  return entry === null ? null : heardSince(entry.lastConnected, now)
}

export const machineChoices = (data: Data, now: number): readonly Choice<string>[] =>
  data.machines.map((one) => ({ value: one.machine, label: [machineWords(data, one.machine), one.kind === "here" ? "this machine" : "", heardWords(data, one.machine, now) ?? ""].filter((said) => said !== "").join(" · ") }))

export type SecretWords = { readonly given: string; readonly notGiven: string }

export const secretWords = (data: Data): SecretWords => {
  const here = data.machines.find((one) => one.kind === "here") ?? null
  if (here === null || data.machines.length < 2) return { given: "given", notGiven: "not given" }
  const on = machineWords(data, here.machine)
  return { given: `given on ${on}`, notGiven: `not given on ${on}` }
}

export const homeSettingsWords = (data: Data, now: number): string | null => {
  const machine = rootMachine(data)
  const entry = machine === null ? null : lastHeardOf(data, machine)
  if (entry === null) return null
  return entry.lastConnected === null ? `${HOME_MACHINE_WORDS} has not been heard from yet.` : `Home's settings as ${heardSince(entry.lastConnected, now)}.`
}
