import type { Tend } from "tend"

import type { Asker } from "./store"

type BoardAsk = { readonly id: string; readonly answer: { readonly values: readonly string[]; readonly by: { readonly kind: string } } | null }
export type BoardAsks = { readonly id: string; readonly refs?: readonly { kind: string }[]; readonly asks?: readonly BoardAsk[] }

type Withdraw = (id: string, input: { ask: string; why: string }) => Promise<void>

/** The ladder asks from the PRs lead's board, reads Brian's answer there, and withdraws its own question once it is not needed: on a Tend without the verb, the question stays open. */
export const askerOfLead = (isLead: (session: BoardAsks) => boolean) => (tend: Pick<Tend, "sessions">, sessions: readonly BoardAsks[]): Asker => {
  const verb: unknown = (tend.sessions as { withdrawAsk?: unknown }).withdrawAsk
  const withdrawAsk = typeof verb === "function" ? (verb as Withdraw).bind(tend.sessions) : null
  const holderOf = (ask: string) => sessions.find((session) => session.asks?.some((each) => each.id === ask) ?? false)
  return {
    ask: async (request) => {
      const lead = sessions.find(isLead)
      return lead === undefined ? null : tend.sessions.ask(lead.id, request)
    },
    answerOf: (ask) => {
      const answer = sessions.flatMap((session) => session.asks ?? []).find((each) => each.id === ask)?.answer ?? null
      return answer === null || answer.by.kind === "asker" || answer.by.kind === "closed" ? null : answer.values[0] ?? null
    },
    withdraw: withdrawAsk === null ? null : async (ask, why) => {
      const holder = holderOf(ask)
      if (holder !== undefined) await withdrawAsk(holder.id, { ask, why })
    },
  }
}
