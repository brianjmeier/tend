import { CardId, type Effort, type LadderName, type ModelId, type ProgramName, type RoleId } from "./ids"

export type RouteOf<C> = { readonly program: ProgramName; readonly credential: C; readonly model: ModelId | null; readonly effort: Effort | null }

export type Place = { readonly x: number; readonly y: number }

export type Card<C> = { readonly id: CardId; readonly route: RouteOf<C>; readonly at: Place }

export const CONDITIONS = ["spent", "spend-limit", "rate-limited", "overloaded", "server-error", "signed-out", "content-refused", "any-refusal", "warned"] as const

export type FallbackCondition = (typeof CONDITIONS)[number]

export const BACKS = ["whenFree", "nextMessage", "stays"] as const

export type Back = (typeof BACKS)[number]

export type Line = { readonly from: CardId; readonly on: FallbackCondition; readonly to: CardId; readonly back: Back }

export type FallbackMap<C> = {
  readonly name: LadderName
  readonly serves: readonly RoleId[]
  readonly start: CardId | null
  readonly cards: readonly Card<C>[]
  readonly lines: readonly Line[]
}

export type KeptRefusal<C> = { readonly program: ProgramName; readonly credential: C | null; readonly model: ModelId | null; readonly effort: Effort | null; readonly back: "nextMessage" | "stay" }

export type KeptLadder<C> = {
  readonly name: LadderName
  readonly rungs: readonly RouteOf<C>[]
  readonly onWarning: "stay" | "handOff"
  readonly returnOnReset: boolean
  readonly onRefusal: KeptRefusal<C> | null
  readonly serves: readonly RoleId[]
}

export const CARD_STEP_X = 192
export const CARD_STEP_Y = 128

const rungId = (at: number): CardId => CardId.spelled(`rung-${at + 1}`)

const refusalId = (at: number): CardId => CardId.spelled(`refusal-${at + 1}`)

const placed = (column: number, row: number): Place => ({ x: column * CARD_STEP_X, y: row * CARD_STEP_Y })

export const mapOfLadder = <C>(ladder: KeptLadder<C>, same: (a: RouteOf<C>, b: RouteOf<C>) => boolean): FallbackMap<C> => {
  const rungs: readonly Card<C>[] = ladder.rungs.map((route, at) => ({ id: rungId(at), route, at: placed(0, at) }))
  const back: Back = ladder.returnOnReset ? "whenFree" : "stays"
  const chain: readonly Line[] = rungs.slice(1).map((to, at) => ({ from: rungs[at]!.id, on: "any-refusal", to: to.id, back }))
  const warnings: readonly Line[] =
    ladder.onWarning === "handOff" && rungs.length > 1 ? rungs.map((from, at) => ({ from: from.id, on: "warned", to: rungs[(at + 1) % rungs.length]!.id, back })) : []
  const refusal = ladder.onRefusal
  const refusals: Card<C>[] = []
  const refused: Line[] = []
  const handBack: Line[] = []
  if (refusal !== null) {
    const refusedBack: Back = refusal.back === "nextMessage" ? "nextMessage" : "stays"
    for (const rung of rungs) {
      const route: RouteOf<C> = { program: refusal.program, credential: refusal.credential ?? rung.route.credential, model: refusal.model, effort: refusal.effort }
      const known = rungs.find((one) => same(one.route, route)) ?? refusals.find((one) => same(one.route, route)) ?? null
      const target = known ?? { id: refusalId(refusals.length), route, at: { x: CARD_STEP_X, y: rung.at.y } }
      if (known === null) refusals.push(target)
      if (known === null && ladder.onWarning === "handOff") handBack.push({ from: target.id, on: "warned", to: rung.id, back: "whenFree" })
      refused.push({ from: rung.id, on: "content-refused", to: target.id, back: refusedBack })
    }
  }
  return {
    name: ladder.name,
    serves: ladder.serves,
    start: rungs[0]?.id ?? null,
    cards: [...rungs, ...refusals],
    lines: [...chain, ...warnings, ...refused, ...handBack],
  }
}
