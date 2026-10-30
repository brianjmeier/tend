import { createStreamEnvelopeWriter } from "../../../../packages/protocol/src/stream-envelope"
import { encodeStreamObject, platformGzip, STREAM_BOARD_MAX_BYTES } from "../../../../packages/protocol/src/stream-objects"
import { decodeConversationItem } from "../../../../packages/protocol/src/conversation-wire"
import type { ConversationSnapshot } from "../../../../packages/protocol/src/conversation-wire"
import type { WireSession, WireSnapshot, WireStation } from "../../../../packages/protocol/src/board-snapshot"
import { decodeBoards, type BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import healthCases from "../../../../packages/protocol/src/daemon-health-cases.json"
import buildIdentityCases from "../../../../packages/protocol/src/build-identity-cases.json"

const refuse = (detail: string): never => { throw new Error(detail) }
const here = Bun.argv[2] ?? refuse("usage: bun write-fixtures.ts <out-dir>")

const boards: BoardsRecord = decodeBoards({
  "b-poc": {
    name: "Every shape",
    revision: 3,
    selection: ["rect"],
    shapes: [
      { id: "rect", kind: "rect", x: 40, y: 40, w: 160, h: 56, text: "parse", corners: "round", fill: "wash" },
      { id: "ellipse", kind: "ellipse", x: 240, y: 40, w: 120, h: 56, text: "plan" },
      { id: "diamond", kind: "diamond", x: 400, y: 40, w: 100, h: 80, text: "ok?" },
      { id: "text", kind: "text", x: 40, y: 140, text: "notes", size: "l", bold: true },
      { id: "arrow", kind: "arrow", from: "rect", to: { x: 240, y: 68 }, points: [{ x: 220, y: 68 }], text: "then" },
      { id: "line", kind: "line", from: "ellipse", to: "diamond", dash: true },
      { id: "path", kind: "path", points: [{ x: 0, y: 0 }, { x: 10, y: 12 }], width: 2 },
      { id: "html", kind: "html", x: 40, y: 200, w: 300, h: 200, html: "<p>page</p>" },
      { id: "mermaid", kind: "mermaid", x: 400, y: 200, w: 200, h: 120, source: "graph TD; A-->B" },
      { id: "file", kind: "file", x: 40, y: 420, w: 300, h: 160, source: { machine: "local", root: "/repo", path: "README.md" }, range: { from: 1, to: 9 } },
    ],
  },
}, "boards", refuse, 8)

const session = (id: string, withBoards: boolean): WireSession => ({
  id,
  callsign: `amber-${id}`,
  identityRevision: 1,
  displayName: `Session ${id}`,
  subtitle: "fixture",
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: {
    status: "idle",
    revision: 4,
    epoch: 1,
    pendingRequests: 0,
    statusLine: "ready",
    program: "pi",
    asks: { waiting: 0, open: 0 },
    ...(withBoards ? { boards } : {}),
  },
})

const station = (id: string, sessions: WireSession[]): WireStation => ({
  id,
  title: id.toUpperCase(),
  updatedRevision: 2,
  actions: [],
  agent: "pi",
  agentLabel: "Pi",
  draw: { opaque: [1, 2, 3] },
  view: null,
  sessions,
  frame: null,
})

const small: WireSnapshot = { revision: 2, stations: [station("chats", [session("s1", true)])], machinePins: [] }
const large: WireSnapshot = {
  revision: 9,
  stations: [station("chats", Array.from({ length: 400 }, (_, index) => session(`s${index}`, index % 2 === 0)))],
}

const writer = createStreamEnvelopeWriter({ daemonInstanceId: "daemon-fixture", streamId: "stream-fixture", buildId: "0.0.1-fixture" })
let transfer = 0
const options = { transferId: () => `transfer-${transfer++}`, gzip: platformGzip, maxObjectBytes: STREAM_BOARD_MAX_BYTES }
const chunks: Uint8Array[] = []
const line = (value: unknown) => chunks.push(new TextEncoder().encode(JSON.stringify(value) + "\n"))
line(writer.hello())
line(writer.status("ready"))
for await (const chunk of encodeStreamObject(writer.wrap({ type: "snapshot", snapshot: small }), options)) chunks.push(chunk)
chunks.push(new Uint8Array([0x0a]))
for await (const chunk of encodeStreamObject(writer.wrap({ type: "snapshot", snapshot: large }), options)) chunks.push(chunk)
await Bun.write(`${here}/board-stream.ndjson`, Buffer.concat(chunks))

const items = [
  { role: "user", parts: [{ kind: "text", text: "hello wire" }], at: "2026-10-27T12:00:00.000Z" },
  { role: "agent", parts: [{ kind: "thinking", text: "hmm" }, { kind: "text", text: "You said: hello wire" }] },
  { role: "tool", parts: [{ kind: "tool", callId: "c1", name: "bash", input: { command: "ls" }, state: "done", output: "a\nb" }] },
  { role: "note", parts: [{ kind: "note", text: "compacted", note: "compaction" }] },
  { role: "user", parts: [{ kind: "image", mimeType: "image/png" }] },
].map((item, index) => decodeConversationItem(item, `items[${index}]`, refuse))

const transcript: ConversationSnapshot = {
  epoch: 1,
  revision: 7,
  draft: "",
  sent: ["hello wire"],
  status: "idle",
  busy: null,
  items: items.map((item, index) => ({ item, cursor: `cursor-${index}` })),
  pendingRequests: [],
  statusLine: null,
  chips: [],
  widgets: [],
  queue: [],
  deliveries: ["steer", "queue"],
  program: { label: "Pi", settings: [], commands: [], chips: [] },
  exit: null,
}
await Bun.write(`${here}/transcript-answer.json`, JSON.stringify(transcript, null, 2) + "\n")
await Bun.write(`${here}/health-cases.json`, JSON.stringify(healthCases, null, 2) + "\n")
await Bun.write(`${here}/build-identity-cases.json`, JSON.stringify({ cases: buildIdentityCases.cases }, null, 2) + "\n")
