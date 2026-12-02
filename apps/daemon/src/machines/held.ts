import { placeWordsOf, type Answer, type Json, type MachineEntry, type MachineReach } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"

export type HeldOn = (machine: string) => Promise<Answer>

type Row =
  | { readonly kind: "answers"; readonly name: string; readonly machine: string; readonly yours: boolean; readonly held: readonly string[] }
  | { readonly kind: "silent"; readonly name: string; readonly machine: string; readonly yours: boolean; readonly why: string }

const reachWords = (reach: MachineReach): string => {
  if (reach.kind === "trying") return "Tend is still reaching it"
  if (reach.kind === "down") return `it has not answered since ${reach.since}: ${reach.cause}`
  if (reach.kind === "signedOut") return `it waits for the person to sign in to it again: ${reach.cause}`
  return `Tend on it was stopped at ${reach.at}`
}

const heldIn = (read: Answer): readonly string[] | string => {
  if (read.kind === "refused") return read.refusal.why
  if (read.kind !== "done") return "it did not answer what it holds"
  const held = read.done["held"]
  return Array.isArray(held) ? held.map(String) : "it did not answer what it holds"
}

const rowOf = async (entry: MachineEntry, heldOn: HeldOn): Promise<Row> => {
  const shown = { name: placeWordsOf(entry.machine), machine: entry.machine, yours: entry.kind === "here" }
  if (entry.kind === "notConnected") return { kind: "silent", ...shown, why: reachWords(entry.reach) }
  const held = heldIn(await heldOn(entry.machine))
  return typeof held === "string" ? { kind: "silent", ...shown, why: held } : { kind: "answers", ...shown, held }
}

export const machinesHeld = async (entries: readonly MachineEntry[], heldOn: HeldOn): Promise<Answer> => done("machines", (await Promise.all(entries.map((entry) => rowOf(entry, heldOn)))) as unknown as Json)
