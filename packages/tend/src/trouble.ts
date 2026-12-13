import type { AskOption, RaisedQuestion, Raising } from "../../protocol/src/index"
import type { OfferedCall } from "./offer"

export type CodeRaising = Omit<Raising, "argument">

export type TroubleOption = AskOption & { readonly call?: OfferedCall | null }

export type TroubleQuestion = Omit<RaisedQuestion, "options"> & { readonly options: readonly TroubleOption[] }

export type Trouble = Omit<CodeRaising, "questions"> & { readonly questions: readonly TroubleQuestion[] }

export type HeldOption = AskOption & { readonly call: OfferedCall | null }

export type HeldQuestion = Omit<RaisedQuestion, "options"> & { readonly options: readonly HeldOption[] }

export type HeldTrouble = Omit<CodeRaising, "questions"> & { readonly questions: readonly HeldQuestion[] }

export const heldTrouble = (trouble: Trouble): HeldTrouble => ({ ...trouble, questions: trouble.questions.map((one) => ({ ...one, options: one.options.map((option) => ({ ...option, call: option.call ?? null })) })) })

export const callsOfTrouble = (trouble: HeldTrouble): readonly OfferedCall[] => trouble.questions.flatMap((one) => one.options.flatMap((option) => (option.call === null ? [] : [option.call])))

export const raisingOf = (trouble: HeldTrouble): CodeRaising => ({ ...trouble, questions: trouble.questions.map((one) => ({ ...one, options: one.options.map(({ call: _call, ...option }) => option) })) })

export const RUNS_ONE_TOOL = "trouble whose options name tools asks one question, of one pick, so the person's answer runs one tool or none: split it, or name the tools on one question"

export const runsOneTool = (trouble: HeldTrouble): boolean => callsOfTrouble(trouble).length === 0 || (trouble.questions.length === 1 && !trouble.questions[0]!.several)

export const labelsOfTrouble = (trouble: HeldTrouble): readonly (readonly string[])[] => trouble.questions.map((one) => one.options.map((option) => option.label))

export const ANSWER_UNDER_WAY = "an answer to this question is being carried out now: wait for it, and the card shows what became of it"

export const callsOfOptions = (trouble: HeldTrouble): readonly (OfferedCall | null)[] => trouble.questions[0]?.options.map((option) => option.call) ?? []
