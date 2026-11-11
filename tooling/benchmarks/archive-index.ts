import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"

import { archiveIndexOf } from "../../apps/daemon/src/state/archive-index"
import { createStatePartEncoder } from "../../apps/daemon/src/state/state-document-parts"
import { emptyStateDocument, type ArchivedSessionRecord, type StateDocument } from "../../apps/daemon/src/state/state-document"

const DEV_BRIAN_SESSIONS = 747

const synthesized = (count: number): ArchivedSessionRecord[] =>
  Array.from({ length: count }, (_, at) => ({
    stationId: "workers",
    session: {
      id: `sess-${at}`,
      callsign: `called-${at}`,
      identityRevision: 0,
      displayName: `Session ${at}`,
      subtitle: "s".repeat(2_800),
      alive: false,
      machine: "local",
      terminal: "rpc",
      terminalSessionId: null,
      token: "t".repeat(32),
      launch: { executable: "pi" },
      run: { kind: "terminal", detail: "r".repeat(2_400) },
      card: { station: null, agent: null },
      mail: { revision: 1, bytes: 9_500, spoken: 1, messages: [{ id: "m", revision: 1, from: { kind: "user" }, body: "m".repeat(9_500), createdAt: "2026-10-28T00:00:00.000Z", meta: { delivery: "queue" }, when: "now" }] },
      asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      createdAt: "2026-10-28T00:00:00.000Z",
      lastActiveAt: "2026-10-28T01:00:00.000Z",
    },
  }) as unknown as ArchivedSessionRecord)

const timed = (work: () => void): number => {
  const started = performance.now()
  work()
  return performance.now() - started
}

const median = (samples: readonly number[]): number => [...samples].sort((left, right) => left - right)[Math.floor(samples.length / 2)]!

const kilobytes = (text: string): string => `${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`

const measure = (label: string, archived: ArchivedSessionRecord[]): void => {
  const document: StateDocument = { ...emptyStateDocument(), archived }
  const whole = JSON.stringify(archived)
  const before = timed(() => createHash("sha256").update(JSON.stringify(archived)).digest("hex"))
  const listedBefore = JSON.stringify({ sessions: archived.map(({ stationId, session }) => ({ stationId, id: session.id, callsign: session.callsign, displayName: session.displayName, subtitle: session.subtitle, refs: session.refs })) })

  const encoder = createStatePartEncoder()
  const first = encoder.split(document)
  const indexHash = first.spine.archived as string
  const index = first.parts.get(indexHash)!
  const listed = JSON.stringify({ sessions: archiveIndexOf(archived).entries, revision: archiveIndexOf(archived).revision })
  const [, extra] = synthesized(2)
  const archiveOneMore = Array.from({ length: 9 }, (_, round) => {
    const grown = [...archived, { ...extra!, session: { ...extra!.session, id: `extra-${round}`, callsign: `extra-${round}` } }]
    return timed(() => {
      encoder.split({ ...document, archived: grown })
      archiveIndexOf(grown)
    })
  })

  console.log(`${label}: ${archived.length} archived sessions`)
  console.log(`  archive part     before ${kilobytes(whole)}  after (index) ${kilobytes(index)}`)
  console.log(`  sessions.archived before ${kilobytes(listedBefore)}  after ${kilobytes(listed)}  unchanged ${kilobytes(JSON.stringify({ unchanged: true, revision: archiveIndexOf(archived).revision }))}`)
  console.log(`  archive one more  before ${before.toFixed(1)} ms (encode + hash whole part)  after ${median(archiveOneMore).toFixed(1)} ms median of 9`)
}

const path = process.argv[2]
if (path !== undefined) measure(`copy of ${path}`, JSON.parse(await readFile(path, "utf8")) as ArchivedSessionRecord[])
measure("dev-brian shape (synthesized)", synthesized(DEV_BRIAN_SESSIONS))
