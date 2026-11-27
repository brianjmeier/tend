import type { Refused, Waits } from "../../../../packages/client/src/index"
import type { FolderListing, Json, TendyId } from "../../../../packages/protocol/src/index"
import type { Act as GardenAct, OpenFields, PressedOn, PressShown } from "../../../../packages/view/src/index"
import type { Notice } from "../kit/refusal"

export type PressAnswer = { readonly kind: "ran" } | { readonly kind: "waits"; readonly waitsFor: string } | { readonly kind: "refused"; readonly words: string }

export type TellAnswer = { readonly kind: "sent"; readonly words: string } | { readonly kind: "waiting"; readonly words: string; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

export type Answers = {
  readonly pressBoard: PressAnswer
  readonly readFields: OpenFields
  readonly tellBoard: TellAnswer
  readonly setRepository: Notice | null
  readonly browseFolders: FolderListing | Refused | Waits
}

type Asks = {
  readonly pressBoard: { readonly on: PressedOn; readonly press: PressShown; readonly input: Json }
  readonly readFields: { readonly on: PressedOn; readonly press: PressShown }
  readonly tellBoard: { readonly on: PressedOn; readonly words: string }
  readonly setRepository: { readonly garden: TendyId; readonly value: string | null }
  readonly browseFolders: { readonly garden: TendyId; readonly at: string | null }
}

export type AskOf<K extends keyof Answers> = { readonly kind: K } & Asks[K]

export type Asked = { readonly [K in keyof Answers]: AskOf<K> & { readonly answer: (answer: Answers[K]) => void } }[keyof Answers]

export type Act = GardenAct | Asked

export type Acts = (act: Act) => Promise<void> | void

export type Answering = { readonly [K in keyof Answers]: (asked: AskOf<K>) => Promise<Answers[K]> }

const ASKED: Readonly<Record<keyof Answers, true>> = { pressBoard: true, readFields: true, tellBoard: true, setRepository: true, browseFolders: true }

export const isAsked = (act: Act): act is Asked => Object.hasOwn(ASKED, act.kind)

export const asking = <K extends keyof Answers>(act: Acts, asked: AskOf<K>): Promise<Answers[K]> =>
  new Promise((answer, fail) => {
    const one: AskOf<K> & { readonly answer: (answer: Answers[K]) => void } = { ...asked, answer }
    Promise.resolve((act as (one: unknown) => Promise<void> | void)(one)).catch(fail)
  })

export const unreadWords = (tool: string, why: string): string => `The daemon that hosts this board could not say what ${tool}'s fields take, so this press cannot be filled in: ${why}`

export const failedWhy = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const answeredBy = (answering: Answering, asked: Asked): Promise<void> =>
  (answering[asked.kind] as (one: Asked) => Promise<Answers[keyof Answers]>)(asked).then(asked.answer as (answer: Answers[keyof Answers]) => void)

export const actsOf =
  (doing: (act: GardenAct) => Promise<void> | void, answering: Answering): Acts =>
  (act) =>
    isAsked(act) ? answeredBy(answering, act) : doing(act)
