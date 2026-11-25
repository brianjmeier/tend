import { decodeWith, defineToolkit, doneAll, isRecord, json, list, nullable, outcomeOf, refusal, struct, text, valueOf, whole, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

export const LOOK_MS = 15 * 60_000

export const START_AT = 10

export const QUIET_MS = 24 * 60 * 60_000

export const MOST = 30

type Pull = { readonly owner: string; readonly repo: string; readonly number: number; readonly link: string }

type Debt = { readonly owes: string; readonly to: string; readonly id: string; readonly why: string }

type Ticket = { readonly id: string; readonly pull: string; readonly why: string }

type Batch = { readonly number: number; readonly tickets: readonly Ticket[]; readonly by: string }

type Queue = { readonly open: readonly Ticket[]; readonly filed: readonly string[]; readonly last: number; readonly batches: number; readonly starting: Batch | null }

const pull = struct<Pull>({ owner: text, repo: text, number: whole, link: text })

const debt = struct<Debt>({ owes: text, to: text, id: text, why: text })

const ticket = struct<Ticket>({ id: text, pull: text, why: text })

const queue = struct<Queue>({ open: list(ticket), filed: list(text), last: whole, batches: whole, starting: nullable(struct<Batch>({ number: whole, tickets: list(ticket), by: text })) })

const EMPTY: Queue = { open: [], filed: [], last: 0, batches: 0, starting: null }

const SETTLED: Outcome = { kind: "settled" }

const QUEUE = "queue "

const keyOf = (garden: string): string => `${QUEUE}${garden}`

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const queueIn = (raw: Json | null): Queue | null => {
  const read = decodeWith(queue, raw)
  return read.kind === "decoded" ? read.value : null
}

const queueOf = async (tend: Tend): Promise<Queue> => queueIn(await tend.store.get(keyOf(tend.caller.garden))) ?? EMPTY

const briefOf = (tickets: readonly Ticket[]): string =>
  [`Fix these ${tickets.length} follow-ups, each left on a pull request after it was approved. Open one pull request for them all, as a draft.`, "", ...tickets.map((one) => `- ${one.pull}: ${one.why}`)].join("\n")

const due = (open: number, last: number, now: number): boolean => open > 0 && (open >= START_AT || now - last >= QUIET_MS)

const followUpsOf = (owed: Json): readonly Debt[] => {
  const read = decodeWith(list(debt), isRecord(owed) ? owed["followUps"] : null)
  return read.kind === "decoded" ? read.value : []
}

type Reported = { readonly kind: "tickets"; readonly tickets: readonly Ticket[] } | { readonly kind: "fault"; readonly answer: Answer }

const reported = async (tend: Tend, held: Pull): Promise<Reported> => {
  const owed = valueOf(await tend.call("pr.owes", { owner: held.owner, repo: held.repo, number: held.number }), "owed", json)
  if (owed.kind !== "value") return { kind: "fault", answer: owed }
  return { kind: "tickets", tickets: followUpsOf(owed.value).map((one) => ({ id: `${held.link} ${one.id}`, pull: held.link, why: `${one.why} (${one.id})` })) }
}

type Filed = { readonly kind: "filed"; readonly batch: Batch | null } | { readonly kind: "unkept" }

const file = async (tend: Tend, tickets: readonly Ticket[], me: TendyId): Promise<Filed> => {
  const now = tend.world.clock.now()
  const claimed: { batch: Batch | null } = { batch: null }
  const written = await tend.store.update(keyOf(tend.caller.garden), (raw) => {
    const was = queueIn(raw) ?? EMPTY
    const fresh = tickets.filter((one) => !was.filed.includes(one.id))
    const filed = { open: [...was.open, ...fresh], filed: [...was.filed, ...fresh.map((one) => one.id)], last: fresh.length > 0 ? now : was.last }
    if (was.starting !== null) {
      claimed.batch = was.starting.by === me ? was.starting : null
      return { ...was, ...filed }
    }
    if (!due(filed.open.length, filed.last, now)) return { ...was, ...filed }
    const starting = { number: was.batches + 1, tickets: filed.open.slice(0, MOST), by: me }
    claimed.batch = starting
    return { ...filed, open: filed.open.slice(MOST), batches: starting.number, starting }
  })
  return written.kind === "written" ? { kind: "filed", batch: claimed.batch } : { kind: "unkept" }
}

const UNKEPT: Outcome = { kind: "failed", refusal: refusal("unreachable", "follow-ups could not keep what it filed, so it files again on its next look") }

const startOn = async (tend: Tend, batch: Batch): Promise<Outcome> => {
  const key = keyOf(tend.caller.garden)
  const started = await tend.startOnce(`follow-ups #${batch.number} in ${tend.caller.garden}`, "builder", briefOf(batch.tickets), "beside")
  if (started.kind !== "done") return outcomeOf(started)
  const cleared = await tend.store.update(key, (raw) => {
    const was = queueIn(raw)
    return was !== null && was.starting?.number === batch.number ? { ...was, starting: null } : raw
  })
  return cleared.kind === "written" ? SETTLED : UNKEPT
}

const looking = async (tend: Tend): Promise<readonly Pull[] | null> => {
  if (whoOf(tend) === null) return null
  const held = valueOf(await tend.call("pr.held", {}), "held", list(pull))
  const pulls = held.kind === "value" ? held.value : []
  const kept = await queueOf(tend)
  return pulls.length > 0 || kept.open.length > 0 || kept.starting !== null ? pulls : null
}

const fileThen = async (tend: Tend, pulls: readonly Pull[]): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null) return SETTLED
  const read = await Promise.all(pulls.map((one) => reported(tend, one)))
  const filed = await file(tend, read.flatMap((one) => (one.kind === "tickets" ? one.tickets : [])), me)
  if (filed.kind === "unkept") return UNKEPT
  const started = filed.batch === null ? SETTLED : await startOn(tend, filed.batch)
  const fault = read.find((one) => one.kind === "fault")
  if (started.kind !== "settled" || fault === undefined) return started
  return outcomeOf(fault.answer)
}

const ended = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(QUEUE))
  await Promise.all(
    keys.map((key) =>
      key === keyOf(tendy)
        ? tend.store.remove(key)
        : tend.store.update(key, (raw) => {
            const was = queueIn(raw)
            return was === null || was.starting?.by !== tendy ? raw : { ...was, open: [...was.starting.tickets, ...was.open], starting: null }
          }),
    ),
  )
}

export default defineToolkit({
  id: "follow-ups",
  name: "Follow-ups",
  settings: [],
  secrets: [],
  tools: {
    open: {
      says: "The follow-ups filed in your garden that no Builder was started on yet: each with its pull request and why it is owed.",
      input: {},
      onlyReads: true,
      call: async (tend) => doneAll({ open: (await queueOf(tend)).open.map((one) => ({ pull: one.pull, why: one.why })) }),
    },
  },
  listens: [{ id: "file", every: LOOK_MS, when: looking, then: fileThen }],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended,
})
