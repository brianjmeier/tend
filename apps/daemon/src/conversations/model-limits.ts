import type { AgentChoice, AgentModelCatalog, AgentModelCatalogRow, ModelPrice } from "../../../../packages/tend/src/index"
import { modelOfValue, modelValueOf } from "../../../../packages/tend/src/agent-model"
import { isHomeProgram, SUBSCRIPTION_PROVIDERS } from "../../../../packages/tend/src/program-accounts"

export type StationModelGate = {
  readonly title: string
  readonly maxInputPerMillion: number
  readonly defaults: readonly AgentChoice[]
  readonly prices: Readonly<Record<string, ModelPrice>>
  readonly catalogOf: (program: string) => Pick<AgentModelCatalog, "rows"> | undefined
}

export type ModelVerdict = { readonly allowed: true } | { readonly allowed: false; readonly reason: string }

type PricedRow = { readonly name?: string; readonly cost?: { readonly input: number } }

const ALLOWED: ModelVerdict = Object.freeze({ allowed: true })

const dollars = (amount: number): string => {
  const fixed = amount.toFixed(2)
  return `$${Number(fixed) === amount ? fixed : String(amount)}`
}

const isSubscriptionModel = (model: string): boolean =>
  SUBSCRIPTION_PROVIDERS.some((provider) => model.startsWith(`${provider}/`))

export const catalogRowOf = (catalog: Pick<AgentModelCatalog, "rows"> | undefined, model: string): AgentModelCatalogRow | undefined =>
  catalog?.rows.find(candidate => candidate.value === model || candidate.resolves === model || candidate.value === undefined && `${candidate.provider}/${candidate.id}` === model)

export const modelAllowedFor = (
  station: Pick<StationModelGate, "title" | "maxInputPerMillion" | "prices">,
  model: string,
  row: PricedRow | undefined,
): ModelVerdict => {
  if (isSubscriptionModel(model)) return ALLOWED
  const name = row?.name ?? model
  const cap = dollars(station.maxInputPerMillion)
  const input = row?.cost?.input ?? station.prices[model]?.input
  if (input === undefined) return { allowed: false, reason: `${name} reports no price per 1M input tokens; ${station.title} allows only priced models up to ${cap}.` }
  if (input > station.maxInputPerMillion) return { allowed: false, reason: `${name} costs ${dollars(input)} per 1M input tokens; ${station.title} allows at most ${cap}.` }
  return ALLOWED
}

const namesNoModel = (gate: StationModelGate): string =>
  `${gate.title} runs only a named model priced at most ${dollars(gate.maxInputPerMillion)} per 1M input tokens; this choice names none.`

/** A home program (Claude Code, Codex) runs only on a person's sign-in, never
 *  on a key a station's budget pays per token, so the price ceiling has nothing to cap. */
export const choiceRefusal = (gate: StationModelGate, choice: AgentChoice): string | undefined => {
  if (choice.model === undefined) return namesNoModel(gate)
  if (isHomeProgram(choice.program)) return undefined
  const value = modelValueOf(choice.model)
  const verdict = modelAllowedFor(gate, value, catalogRowOf(gate.catalogOf(choice.program), value))
  return verdict.allowed ? undefined : verdict.reason
}

export const isDeclaredDefaultUsable = (gate: StationModelGate, choice: AgentChoice): boolean =>
  gate.catalogOf(choice.program) === undefined || choiceRefusal(gate, choice) === undefined

export const switchModelWithin = (gate: StationModelGate, program: string, target: string | undefined): string | { readonly refusal: string } => {
  if (target !== undefined) {
    const refusal = choiceRefusal(gate, { program, model: modelOfValue(target) })
    return refusal === undefined ? target : { refusal }
  }
  const fallback = gate.defaults.find(candidate => candidate.program === program && isDeclaredDefaultUsable(gate, candidate))
  if (fallback?.model === undefined) return { refusal: namesNoModel(gate) }
  return modelValueOf(fallback.model)
}

type WireModelRow = { readonly value?: string; readonly provider?: string; readonly id?: string; readonly name?: string; readonly label?: string; readonly cost?: { readonly input: number } }

export const markRefusedModels = <Row extends WireModelRow>(
  gate: Pick<StationModelGate, "title" | "maxInputPerMillion" | "prices"> | undefined,
  program: string,
  rows: readonly Row[],
): readonly (Row | Row & { readonly refusal: string })[] => {
  if (gate === undefined || isHomeProgram(program)) return rows
  return rows.map(row => {
    const value = row.value ?? `${row.provider}/${row.id}`
    const verdict = modelAllowedFor(gate, value, { ...row, name: row.label ?? row.name ?? value })
    return verdict.allowed ? row : { ...row, refusal: verdict.reason }
  })
}
