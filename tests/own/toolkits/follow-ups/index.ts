import { decodeWith, defineToolkit, isRecord, json, list, nullable, outcomeOf, own, refusal, struct, text, valueOf, whole, type Answer, type Ending, type Json, type Outcome, type Tend, type TendyId } from "tend"

export const LOOK_MS = 15 * 60_000

export const START_AT = 10

export const QUIET_MS = 24 * 60 * 60_000

export const MOST = 30

const SHOWN_EVERY_MS = 60_000

type Pull = { readonly owner: string; readonly repo: string; readonly number: number; readonly link: string }

type Debt = { readonly owes: string; readonly to: string; readonly id: string; readonly why: string }

type Ticket = { readonly id: string; readonly pull: string; readonly why: string }

type Claim = { readonly number: number; readonly tickets: readonly Ticket[]; readonly by: string }

type Batch = { readonly number: number; readonly tickets: readonly Ticket[]; readonly builder: string }

type Queue = { readonly open: readonly Ticket[]; readonly filed: readonly string[]; readonly last: number; readonly batches: number; readonly starting: Claim | null; readonly building: readonly Batch[] }

const pull = struct<Pull>({ owner: text, repo: text, number: whole, link: text })

const debt = struct<Debt>({ owes: text, to: text, id: text, why: text })

const ticket = struct<Ticket>({ id: text, pull: text, why: text })

const queue = struct<Queue>({
  open: list(ticket),
  filed: list(text),
  last: whole,
  batches: whole,
  starting: nullable(struct<Claim>({ number: whole, tickets: list(ticket), by: text })),
  building: list(struct<Batch>({ number: whole, tickets: list(ticket), builder: text })),
})

const EMPTY: Queue = { open: [], filed: [], last: 0, batches: 0, starting: null, building: [] }

const SETTLED: Outcome = { kind: "settled" }

const UNKEPT: Outcome = { kind: "failed", refusal: refusal("unreachable", "follow-ups could not keep what it filed, so it files again on its next look") }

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

type Filed = { readonly kind: "filed"; readonly claim: Claim | null } | { readonly kind: "unkept" }

const file = async (tend: Tend, tickets: readonly Ticket[], me: TendyId): Promise<Filed> => {
  const now = tend.world.clock.now()
  const claimed: { claim: Claim | null } = { claim: null }
  const written = await tend.store.update(keyOf(tend.caller.garden), (raw) => {
    const was = queueIn(raw) ?? EMPTY
    const fresh = tickets.filter((one) => !was.filed.includes(one.id))
    const filed = { open: [...was.open, ...fresh], filed: [...was.filed, ...fresh.map((one) => one.id)], last: fresh.length > 0 ? now : was.last }
    if (was.starting !== null) {
      claimed.claim = was.starting.by === me ? was.starting : null
      return { ...was, ...filed }
    }
    if (!due(filed.open.length, filed.last, now)) return { ...was, ...filed }
    const starting = { number: was.batches + 1, tickets: filed.open.slice(0, MOST), by: me }
    claimed.claim = starting
    return { ...was, ...filed, open: filed.open.slice(MOST), batches: starting.number, starting }
  })
  return written.kind === "written" ? { kind: "filed", claim: claimed.claim } : { kind: "unkept" }
}

const startOn = async (tend: Tend, claim: Claim): Promise<Outcome> => {
  const started = valueOf(await tend.start({ role: "builder", parent: tend.caller.garden, name: null, brief: briefOf(claim.tickets), machine: null, route: null, repository: null, once: `follow-ups #${claim.number} in ${tend.caller.garden}`, reads: { kind: "tip" }, tells: "nobody" }), "started", text)
  if (started.kind !== "value") return outcomeOf(started)
  const kept = await tend.store.update(keyOf(tend.caller.garden), (raw) => {
    const was = queueIn(raw)
    return was === null || was.starting?.number !== claim.number ? raw : { ...was, starting: null, building: [...was.building, { number: claim.number, tickets: claim.tickets, builder: started.value }] }
  })
  return kept.kind === "written" ? SETTLED : UNKEPT
}

const looking = async (tend: Tend): Promise<readonly Pull[] | null> => {
  if (whoOf(tend) === null) return null
  const tended = valueOf(await tend.call("pr.tended", {}), "tended", list(pull))
  const pulls = tended.kind === "value" ? tended.value : []
  const kept = await queueOf(tend)
  return pulls.length > 0 || kept.open.length > 0 || kept.starting !== null ? pulls : null
}

const fileThen = async (tend: Tend, pulls: readonly Pull[]): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null) return SETTLED
  const read = await Promise.all(pulls.map((one) => reported(tend, one)))
  const filed = await file(tend, read.flatMap((one) => (one.kind === "tickets" ? one.tickets : [])), me)
  if (filed.kind === "unkept") return UNKEPT
  const started = filed.claim === null ? SETTLED : await startOn(tend, filed.claim)
  const fault = read.find((one) => one.kind === "fault")
  if (started.kind !== "settled" || fault === undefined) return started
  return outcomeOf(fault.answer)
}

const fixedBy = async (tend: Tend, builder: TendyId): Promise<boolean> => {
  const read = valueOf(await tend.call("build.handedIn", { of: builder }), "result", json)
  return read.kind === "value" && isRecord(read.value) && read.value["kind"] === "handedIn"
}

const endedIn = (was: Queue, tendy: TendyId, fixed: boolean): Queue => {
  const given = was.starting?.by === tendy ? was.starting.tickets : []
  const built = was.building.filter((one) => one.builder === tendy)
  const back = fixed ? [] : built.flatMap((one) => one.tickets)
  return { ...was, open: [...given, ...back, ...was.open], starting: given.length > 0 ? null : was.starting, building: was.building.filter((one) => one.builder !== tendy) }
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const fixed = await fixedBy(tend, tendy)
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(QUEUE))
  await Promise.all(
    keys.map((key) =>
      key === keyOf(tendy)
        ? tend.store.remove(key)
        : tend.store.update(key, (raw) => {
            const was = queueIn(raw)
            return was === null ? raw : endedIn(was, tendy, fixed)
          }),
    ),
  )
}

const openList = async (tend: Tend): Promise<Json> => ({ from: "follow-ups", groups: [{ name: "follow-ups", waits: false }], items: (await queueOf(tend)).open.map((one) => ({ id: one.id, title: one.why, end: one.pull, word: null, tone: "plain", group: "follow-ups", tags: [], progress: null })) })

export default defineToolkit({
  id: "follow-ups",
  name: "Follow-ups",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {},
  listens: [{ id: "file", every: LOOK_MS, when: looking, then: fileThen }],
  words: {}, publishes: { open: { shape: "list", every: SHOWN_EVERY_MS, params: [], read: openList } },
  base: false,
  supervises: null,
  skills: [],
  components: {
    queue: [{ id: "open", title: "Follow-ups waiting for a Builder", component: "bound-list", source: own("follow-ups.open") }],
  },
  results: [],
  ended,
})
