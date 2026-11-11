import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

const READS: ReadonlySet<string> = new Set([
  "board.read", "board.comments.list", "boards.archived", "boards.capture.listen",
  "sessions.messages", "sessions.transcript", "sessions.peers", "sessions.mailAmong", "sessions.agentInfo", "sessions.programs", "sessions.archived", "sessions.openAsks",
  "requests.list", "reports.list", "stations.programs", "stations.models", "stations.ladder", "stations.source", "stations.history",
  "credentials.list", "accounts.list", "accounts.signIn.status", "agents.policy", "memory.machines", "tools", "gardens.board.read",
])
const IDEMPOTENT_WRITES: ReadonlySet<string> = new Set(["boards.present", "sessions.recall"])
const REQUEST_ID_WRITES: ReadonlySet<string> = new Set(["sessions.send"])

const namesItsRequest = (name: string, input: unknown): boolean =>
  REQUEST_ID_WRITES.has(name) && isRecord(input) && typeof input.requestId === "string" && input.requestId !== ""

const isSessionStateWait = (name: string, input: unknown): boolean =>
  name === "sessions.await" && isRecord(input) && input.session !== undefined

export const isReadRpc = (name: string, input: unknown): boolean =>
  READS.has(name) || isSessionStateWait(name, input)

export const retriesAcrossReconnect = (name: string, input: unknown): boolean =>
  READS.has(name) || IDEMPOTENT_WRITES.has(name) || namesItsRequest(name, input)

export const retriesAcrossDeadline = namesItsRequest
