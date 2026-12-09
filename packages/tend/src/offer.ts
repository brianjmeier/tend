import { sameJson, type Json } from "../../protocol/src/index"

export type OfferedCall = { readonly tool: string; readonly input: Json }

export type OfferedOption = { readonly label: string; readonly consequence: string; readonly call: OfferedCall | null }

export type Offered = { readonly question: string; readonly yes: OfferedOption; readonly no: OfferedOption }

export const OFFERED_BY_ITS_TOOLKIT = "choices are offered to the person by a toolkit's code, as the Tendy that code acts as: a Tendy's agent asks the person itself, and the person and a supervisor offer none"

export const offersOnlyItsOwn = (toolkit: string, tool: string): string => `${toolkit} offers only its own tools to the person, and ${tool} is not one of them`

export const foreignTool = (toolkit: string, choices: readonly Offered[]): string | null =>
  choices.flatMap((choice) => [choice.yes.call, choice.no.call]).find((call) => call !== null && !call.tool.startsWith(`${toolkit}.`))?.tool ?? null

export const sameOffered = (one: readonly Offered[], other: readonly Offered[]): boolean => sameJson(one as unknown as Json, other as unknown as Json)
