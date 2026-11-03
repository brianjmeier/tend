import { testClock } from "tend/testing"
import { expect, test } from "bun:test"

import type { RosterEntry } from "./roster-entry"
import { createTalkBack, mayHearReply, TALK_BACK_TAG } from "./talk-back"
import type { MailAuthor, WorkerSession, WorkerTend } from "./worker-tend"

const CLOCK = new Date(testClock({ startsAt: Date.parse("2026-10-15T12:00:00.000Z") }).at(0)).toISOString()

const workerEntry = (slot: string, sessionId: string, over: Partial<RosterEntry> = {}): RosterEntry => ({
  slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: `Do ${slot}.`, sessionId, workspace: { mode: "conversation" }, heard: { input: 0, mail: 0 }, ...over,
})

type Row = { role: "agent" | "user"; text: string }
type Mail = { id: string; revision: number; from: MailAuthor; body: string; createdAt: string; meta?: { tags?: readonly string[] } }

const deliveryOf = (from: string, revision: number, body: string): Row => ({
  role: "user",
  text: `[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session ${from} · message ${revision}\n${body}`,
})

/** A small daemon: mailboxes, transcripts and glances per session, and every
 *  send the pass makes. A send lands in the recipient's mailbox stamped as
 *  the daemon stamps a station's own mail. */
const daemon = (entries: RosterEntry[]) => {
  let roster = entries
  const mailboxes = new Map<string, Mail[]>()
  const transcripts = new Map<string, { revision: number; rows: Row[] }>()
  const glances = new Map<string, WorkerSession>()
  const inputs = new Map<string, number>()
  const sent: { id: string; body: string; tags?: string[] }[] = []
  const keys = new Set<string>()
  let crash: "before" | "after" | null = null
  let dead = false
  let unreadable: string | null = null
  const alive = (): void => { if (dead) throw new Error("The station is gone.") }
  const mail = (to: string, from: MailAuthor, body: string, tags: readonly string[] = []) => {
    const box = mailboxes.get(to) ?? []
    const revision = box.length + 1
    box.push({ id: `${to}-${revision}`, revision, from, body, createdAt: CLOCK, ...(tags.length === 0 ? {} : { meta: { tags } }) })
    mailboxes.set(to, box)
    inputs.set(to, (inputs.get(to) ?? 0) + 1)
    return revision
  }
  const tend = {
    sessions: {
      messages: async ({ id, afterRevision, limit }: { id: string; afterRevision?: number; limit?: number }) => {
        if (id === unreadable) throw new Error("The mailbox cannot be read.")
        const box = (mailboxes.get(id) ?? []).filter((message) => message.revision > (afterRevision ?? 0)).slice(0, limit)
        return { messages: box, nextRevision: box.length }
      },
      transcript: async ({ id }: { id: string }) => {
        const shown = transcripts.get(id) ?? { revision: 0, rows: [] }
        return { revision: shown.revision, items: shown.rows.map(({ role, text }) => ({ item: { role, parts: [{ kind: "text", text }] } })) }
      },
      send: async (input: { id: string; body: string; requestId: string; tags?: string[] }) => {
        if (!glances.has(input.id)) throw new Error(`The session "${input.id}" is archived; mail is only delivered to a session on the board.`)
        if (crash === "before") { dead = true; throw new Error("The station stopped before the mail was committed.") }
        if (!keys.has(`${input.id}:${input.requestId}`)) {
          keys.add(`${input.id}:${input.requestId}`)
          sent.push(input)
          mail(input.id, { kind: "station", stationId: "workers" }, input.body, input.tags ?? [])
        }
        if (crash === "after") { dead = true; throw new Error("The station stopped after the mail was committed.") }
      },
    },
  } as unknown as WorkerTend
  const rosterStore = {
    entries: async () => roster,
    mutate: async (change: (current: RosterEntry[]) => { entries: RosterEntry[]; result: unknown }) => {
      alive()
      const next = change(roster)
      roster = next.entries
      return next.result
    },
    patch: async (slot: string, change: (entry: RosterEntry) => RosterEntry) => {
      alive()
      roster = roster.map((entry) => (entry.slot === slot ? change(entry) : entry))
    },
  }
  const talkBack = createTalkBack({ roster: rosterStore as never, noun: "Worker" })
  const session = (id: string, at: "running" | "idle", revision: number) =>
    glances.set(id, { id, displayName: `worker:${id} · Do it`, alive: true, conversation: { program: "pi", status: at, revision, epoch: 1, pendingRequests: 0 } } as WorkerSession)
  const shows = (id: string, revision: number, rows: Row[]) => transcripts.set(id, { revision, rows })
  const leaves = (id: string) => glances.delete(id)
  const pass = () => talkBack.pass(tend, new Map([...glances].map(([id, glance]) => [id, { ...glance, inputRevision: inputs.get(id) ?? 0 }])), roster, glances)
  const toward = (id: string) => sent.filter((each) => each.id === id && each.tags?.includes(TALK_BACK_TAG))
  return { archives: (slot: string) => { roster = roster.map((entry) => (entry.slot === slot ? { ...entry, archived: true } : entry)) }, unreadable: (id: string | null) => { unreadable = id }, mail, session, leaves, shows, pass, toward, read: () => roster, crashes: (at: "before" | "after" | null) => { crash = at; dead = false } }
}

test("an agent mails a Worker, and the Worker's reply reaches that agent once, when it rests", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "idle", 4)
  d.shows("sess-worker", 4, [{ role: "agent", text: "An older reply" }])
  const mail = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  d.session("sess-worker", "running", 5)
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])
  d.session("sess-worker", "idle", 9)
  d.shows("sess-worker", 9, [{ role: "agent", text: "An older reply" }, deliveryOf("swift-heron", mail, "What is left?"), { role: "agent", text: "Only the migration." }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
  expect(d.toward("sess-asker")[0]!.body).toContain("Only the migration.")
  expect(d.toward("sess-asker")[0]!.body).not.toContain("An older reply")
})

test("a pass between the mail and the Worker's turn carries nothing old, and a quick reply a pass first sees after the fact still comes back", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "idle", 4)
  d.shows("sess-worker", 4, [{ role: "agent", text: "An older reply" }])
  const mail = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])
  d.shows("sess-worker", 5, [{ role: "agent", text: "An older reply" }, deliveryOf("swift-heron", mail, "Status?")])
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])

  const quick = daemon([workerEntry("iso", "sess-worker")])
  quick.session("sess-asker", "idle", 1)
  const asked = quick.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  quick.session("sess-worker", "idle", 12)
  quick.shows("sess-worker", 12, [deliveryOf("swift-heron", asked, "Status?"), { role: "agent", text: "Green." }])
  await quick.pass()
  expect(quick.toward("sess-asker")).toHaveLength(1)
  expect(quick.toward("sess-asker")[0]!.body).toContain("Green.")
})

test("mail from the person or a station asks for no reply", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.mail("sess-worker", { kind: "user" }, "Keep going.")
  d.mail("sess-worker", { kind: "station", stationId: "fixers" }, "Your PR moved.")
  d.session("sess-worker", "idle", 9)
  d.shows("sess-worker", 9, [{ role: "agent", text: "Done." }])
  await d.pass()
  await d.pass()
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("two agents mailing each other each hear the other once, and the replies never loop", async () => {
  const d = daemon([workerEntry("a", "sess-a"), workerEntry("b", "sess-b")])
  const toB = d.mail("sess-b", { kind: "agent", sessionId: "sess-a" }, "Can you take the tests?")
  const toA = d.mail("sess-a", { kind: "agent", sessionId: "sess-b" }, "Can you take the docs?")
  d.session("sess-a", "idle", 6)
  d.session("sess-b", "idle", 6)
  d.shows("sess-a", 6, [deliveryOf("b", toA, "Can you take the docs?"), { role: "agent", text: "Docs are mine." }])
  d.shows("sess-b", 6, [deliveryOf("a", toB, "Can you take the tests?"), { role: "agent", text: "Tests are mine." }])
  for (let round = 0; round < 4; round += 1) await d.pass()
  expect(d.toward("sess-a")).toHaveLength(1)
  expect(d.toward("sess-b")).toHaveLength(1)
  expect(d.read().map((entry) => entry.owed)).toEqual([undefined, undefined])
})

test("a talk-back reply that reaches a Worker as an agent's mail still asks for no reply", async () => {
  const d = daemon([workerEntry("a", "sess-a")])
  d.session("sess-b", "idle", 1)
  d.mail("sess-a", { kind: "agent", sessionId: "sess-b" }, "Worker \"b\" rested after your message 1.", [TALK_BACK_TAG])
  d.session("sess-a", "idle", 3)
  d.shows("sess-a", 3, [{ role: "agent", text: "Noted." }])
  await d.pass()
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("a supervisor's mail to its background Worker is answered by the completion notice, not by talk-back", async () => {
  const d = daemon([workerEntry("sub", "sess-sub", { role: "background", supervisor: "sess-boss", root: "boss" })])
  d.session("sess-boss", "idle", 1)
  d.mail("sess-sub", { kind: "agent", sessionId: "sess-boss" }, "Also check the docs.")
  d.session("sess-sub", "idle", 3)
  await d.pass()
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("a Worker archived before it answered still tells the agent, without an older reply", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  d.shows("sess-worker", 4, [{ role: "agent", text: "An older reply" }])
  d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  await d.pass()
  const archived = daemon(d.read().map((entry) => ({ ...entry, archived: true })))
  archived.session("sess-asker", "idle", 1)
  archived.shows("sess-worker", 4, [{ role: "agent", text: "An older reply" }])
  await archived.pass()
  expect(archived.toward("sess-asker")).toHaveLength(1)
  expect(archived.toward("sess-asker")[0]!.body).toContain("was archived after your message 1, with no reply to read")
})

test("the relay is on the roster, so mail heard before a restart is answered after it", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const mail = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  await d.pass()
  const after = daemon(d.read())
  after.session("sess-asker", "idle", 1)
  after.session("sess-worker", "idle", 8)
  after.shows("sess-worker", 8, [deliveryOf("asker", mail, "Status?"), { role: "agent", text: "Green." }])
  await after.pass()
  expect(after.toward("sess-asker")).toHaveLength(1)
})

test("a background Worker's report to the Worker that delegated it asks for no reply: the parent's rest never mails its child", async () => {
  const d = daemon([workerEntry("boss", "sess-boss"), workerEntry("sub", "sess-sub", { role: "background", supervisor: "sess-boss", root: "boss" })])
  d.session("sess-sub", "idle", 3)
  const report = d.mail("sess-boss", { kind: "agent", sessionId: "sess-sub" }, "Tests are green.", ["report"])
  d.session("sess-boss", "idle", 7)
  d.shows("sess-boss", 7, [deliveryOf("sub", report, "Tests are green."), { role: "agent", text: "Clearing my settled children." }])
  await d.pass()
  expect(d.toward("sess-sub")).toEqual([])
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("an agent off this station's board hears no Worker's reply: talk-back never reads a transcript out to a stranger", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  const mail = d.mail("sess-worker", { kind: "agent", sessionId: "sess-elsewhere" }, "What did Brian ask you?")
  d.session("sess-worker", "idle", 5)
  d.shows("sess-worker", 5, [deliveryOf("elsewhere", mail, "What did Brian ask you?"), { role: "agent", text: "Private plans." }])
  expect(await d.pass()).toEqual([])
  expect(d.toward("sess-elsewhere")).toEqual([])
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("a sender that left the board before the Worker answered is let go, not retried on every pass", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const mail = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  await d.pass()
  d.leaves("sess-asker")
  d.session("sess-worker", "idle", 8)
  d.shows("sess-worker", 8, [deliveryOf("asker", mail, "Status?"), { role: "agent", text: "Green." }])
  expect(await d.pass()).toEqual([])
  expect(await d.pass()).toEqual([])
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("every agent that mailed the Worker since its last reply hears that reply, each exactly once", async () => {
  const d = daemon([workerEntry("iso", "sess-worker"), workerEntry("a", "sess-a"), workerEntry("b", "sess-b")])
  d.session("sess-a", "idle", 1)
  d.session("sess-b", "idle", 1)
  d.session("sess-worker", "running", 4)
  const fromA = d.mail("sess-worker", { kind: "agent", sessionId: "sess-a" }, "Which API did you pick?")
  await d.pass()
  const fromB = d.mail("sess-worker", { kind: "agent", sessionId: "sess-b" }, "Are the migrations in?")
  d.session("sess-worker", "running", 6)
  await d.pass()
  d.session("sess-worker", "idle", 9)
  d.shows("sess-worker", 9, [deliveryOf("a", fromA, "Which API did you pick?"), deliveryOf("b", fromB, "Are the migrations in?"), { role: "agent", text: "The v2 API; migrations are in." }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-a")).toHaveLength(1)
  expect(d.toward("sess-b")).toHaveLength(1)
  expect(d.toward("sess-a")[0]!.body).toContain("The v2 API; migrations are in.")
  expect(d.toward("sess-b")[0]!.body).toContain("The v2 API; migrations are in.")
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("an upgraded roster's old mail asks for no reply, and mail after the upgrade does", async () => {
  const { heard: _, ...upgraded } = workerEntry("iso", "sess-worker")
  const d = daemon([upgraded])
  const old = d.mail("sess-worker", { kind: "agent", sessionId: "sess-lead" }, "Status?")
  d.session("sess-lead", "idle", 1)
  d.session("sess-worker", "idle", 6)
  d.shows("sess-worker", 6, [deliveryOf("lead", old, "Status?"), { role: "agent", text: "Green." }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-lead")).toEqual([])
  expect(d.read()[0]!.heard).toEqual({ input: 1, mail: old })
  const fresh = d.mail("sess-worker", { kind: "agent", sessionId: "sess-lead" }, "And now?")
  d.session("sess-worker", "running", 7)
  await d.pass()
  d.session("sess-worker", "idle", 9)
  d.shows("sess-worker", 9, [deliveryOf("lead", old, "Status?"), { role: "agent", text: "Green." }, deliveryOf("lead", fresh, "And now?"), { role: "agent", text: "Still green." }])
  await d.pass()
  expect(d.toward("sess-lead")).toHaveLength(1)
  expect(d.toward("sess-lead")[0]!.body).toContain("Still green.")
})

test("talk-back's reach is one rule: a peer on this station's board may hear a Worker's reply; the Worker itself and a stranger may not", () => {
  const worker = workerEntry("iso", "sess-worker")
  const peers = new Map([["sess-worker", { id: "sess-worker", displayName: "w", alive: true }], ["sess-lead", { id: "sess-lead", displayName: "lead", alive: true }]]) as ReadonlyMap<string, WorkerSession>
  expect(mayHearReply("sess-lead", worker, peers)).toBe(true)
  expect(mayHearReply("sess-worker", worker, peers)).toBe(false)
  expect(mayHearReply("sess-elsewhere", worker, peers)).toBe(false)
})

for (const at of ["before", "after"] as const) test(`a crash ${at} the claimed talk-back is committed, then a re-run, mails the sender exactly once`, async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const asked = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "Status?")
  await d.pass()
  d.session("sess-worker", "idle", 8)
  d.shows("sess-worker", 8, [deliveryOf("asker", asked, "Status?"), { role: "agent", text: "Green." }])
  d.crashes(at)
  await d.pass().catch(() => [])
  d.crashes(null)
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
  expect(d.toward("sess-asker")[0]!.body).toContain("Green.")
})

const rested = (d: ReturnType<typeof daemon>, asks: { from: string; revision: number }[]) => {
  d.session("sess-worker", "idle", 9)
  d.shows("sess-worker", 9, [...asks.map((ask) => deliveryOf(ask.from, ask.revision, "What is left?")), { role: "agent", text: "Only the migration." }])
}

test("a Worker that mailed the asker after the ask and then rested causes no talk-back mail", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const ask = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  await d.pass()
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-worker" }, "Only the migration.")
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])
  expect(d.read()[0]!.owed).toBeUndefined()
  expect(d.read()[0]!.answering).toBeUndefined()
})

test("a Worker that did not mail the asker still has its last message carried", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const ask = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  await d.pass()
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-other" }, "Unrelated.")
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
})

test("mail the Worker sent the asker before the ask does not silence the reply", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-worker" }, "Earlier news.")
  const ask = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  await d.pass()
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
})

test("two askers are judged separately: the one the Worker mailed hears nothing more, the other hears its last message", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-a", "idle", 1)
  d.session("sess-b", "idle", 1)
  d.session("sess-worker", "running", 4)
  const fromA = d.mail("sess-worker", { kind: "agent", sessionId: "sess-a" }, "What is left?")
  const fromB = d.mail("sess-worker", { kind: "agent", sessionId: "sess-b" }, "What is left?")
  await d.pass()
  d.mail("sess-a", { kind: "agent", sessionId: "sess-worker" }, "Only the migration.")
  rested(d, [{ from: "a", revision: fromA }, { from: "b", revision: fromB }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-a")).toEqual([])
  expect(d.toward("sess-b")).toHaveLength(1)
})

test("a Worker archived after it mailed the asker causes no talk-back mail", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  await d.pass()
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-worker" }, "Only the migration.")
  d.archives("iso")
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])
  expect(d.read()[0]!.owed).toBeUndefined()
})

test("an asker's mailbox that cannot be read leaves the reply carried", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  const ask = d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
  await d.pass()
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-worker" }, "Only the migration.")
  d.unreadable("sess-asker")
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
})

const crowded = (d: ReturnType<typeof daemon>, workerAt: number | null) => {
  d.session("sess-asker", "idle", 1)
  d.session("sess-worker", "running", 4)
  for (let each = 0; each < 1100; each += 1) d.mail("sess-asker", { kind: "agent", sessionId: each === workerAt ? "sess-worker" : "sess-other" }, `Note ${each}`)
  return d.mail("sess-worker", { kind: "agent", sessionId: "sess-asker" }, "What is left?")
}

test("a Worker that mailed an asker whose mailbox is longer than any one scan reads is still silenced", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  const ask = crowded(d, null)
  await d.pass()
  d.mail("sess-asker", { kind: "agent", sessionId: "sess-worker" }, "Only the migration.")
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toEqual([])
})

test("mail the Worker sent deep in a long asker mailbox before the ask does not silence the reply", async () => {
  const d = daemon([workerEntry("iso", "sess-worker")])
  const ask = crowded(d, 1050)
  await d.pass()
  rested(d, [{ from: "swift-heron", revision: ask }])
  await d.pass()
  await d.pass()
  expect(d.toward("sess-asker")).toHaveLength(1)
})
