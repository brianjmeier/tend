/**
 * The verbs every transport speaks the same way: one procedure name, one
 * JSON body, one answer — decoded here once, so the native bridge and the
 * phone's `fetch` never carry two copies of the same map. What differs by
 * transport (how a call travels, the streams, take-over, the reload's
 * replay craft) stays in each client; what is only "call this procedure"
 * lives here.
 */

import { decodeCredentialListing } from "../../../protocol/src/credentials-wire"
import type { BoardPatchInput, ConversationProgramsAnswer } from "../../../tend/src/index"
import { decodeGatewayStatus } from "../../../protocol/src/phone-gateway-wire"
import { decodeSessionRefs } from "../../../protocol/src/decode"
import { decodeConversationProgramsAnswer } from "../../../protocol/src/conversation-wire"
import type {
  TendBoardViewerFace,
  TendArchiveListing,
  TendStationChange,
  TendContextLoadReceipt,
  TendContextRequest,
  TendRequestOutcome,
  TendArchivedSession,
  TendArchivedBoard,
  TendBoardPresencePort,
  TendChatPort,
  TendUploadedFile,
  TendClientPort,
  TendDeleteArchivedResult,
  TendGatewayPort,
  TendGatewayStatus,
  TendMailboxPage,
  TendMessageAuthor,
  TendStation,
} from "../../../protocol/src/client"

/** How a transport calls one procedure: the name and its JSON body. */
/** The daemon answers the heartbeat with the face it recorded; a daemon
 *  that predates the answer (an empty object) leaves the renderer with the
 *  face it announced. */
const decodeViewerFace = (
  answer: unknown,
  announced: { readonly kind: TendBoardViewerFace["kind"]; readonly name?: string },
): TendBoardViewerFace => {
  const viewer =
    typeof answer === "object" && answer !== null && "viewer" in answer
      ? (answer as { viewer?: unknown }).viewer
      : undefined
  if (
    typeof viewer === "object" &&
    viewer !== null &&
    typeof (viewer as { name?: unknown }).name === "string" &&
    (viewer as { kind?: unknown }).kind === announced.kind
  ) {
    return { kind: announced.kind, name: (viewer as { name: string }).name }
  }
  return { kind: announced.kind, name: announced.name ?? announced.kind }
}

export type ProcedureCall = (name: string, body: object, signal?: AbortSignal) => Promise<unknown>

const decodeDraftAnswer = (answer: unknown): { readonly comment: string } => {
  const comment = typeof answer === "object" && answer !== null ? (answer as { comment?: unknown }).comment : undefined
  if (typeof comment !== "string") throw new Error("The daemon answered board.comments.draft with an unknown shape.")
  return { comment }
}

const decodeSentAnswer = (answer: unknown): { readonly sent: readonly string[] } => {
  const sent = typeof answer === "object" && answer !== null ? (answer as { sent?: unknown }).sent : undefined
  if (!Array.isArray(sent) || !sent.every((id) => typeof id === "string")) {
    throw new Error("The daemon answered board.comments.send with an unknown shape.")
  }
  return { sent: [...sent] as string[] }
}

const decodeUnreachable = (
  value: unknown,
): readonly { readonly machineId: string; readonly detail: string }[] =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        isObject(entry) && typeof entry.machineId === "string" && typeof entry.detail === "string"
          ? [{ machineId: entry.machineId, detail: entry.detail }]
          : [],
      )
    : []

const decodeArchiveListing = (value: unknown): TendArchiveListing => ({
  sessions: decodeArchivedSessions(value),
  /* Older daemons answer no `unreachable`; a malformed entry is skipped,
     never a refused listing. */
  unreachable: isObject(value) ? decodeUnreachable(value.unreachable) : [],
})

const decodeContextLoadReceipt = (value: unknown): TendContextLoadReceipt => {
  if (
    !isObject(value) ||
    typeof value.requestId !== "string" ||
    typeof value.contextId !== "string" ||
    typeof value.destinationName !== "string" ||
    !isObject(value.activation) ||
    typeof value.activation.machine !== "string" ||
    typeof value.activation.fingerprint !== "string" ||
    typeof value.activation.revision !== "number" ||
    (value.viewStatus !== "absent" && value.viewStatus !== "built" && value.viewStatus !== "failed")
  ) {
    throw new Error("The daemon answered a malformed context load receipt.")
  }
  return {
    requestId: value.requestId,
    contextId: value.contextId,
    destinationName: value.destinationName,
    activation: { machine: value.activation.machine, fingerprint: value.activation.fingerprint, revision: value.activation.revision },
    viewStatus: value.viewStatus,
  }
}

const isStringList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === "string")
const isChangeAuthor = (value: unknown): value is TendStationChange["author"] =>
  isObject(value) && ((value.kind === "user") || (value.kind === "session" && typeof value.id === "string" && typeof value.machine === "string") || (value.kind === "context" && typeof value.id === "string"))
const decodeContextChange = (value: unknown): TendStationChange => {
  if (
    !isObject(value) ||
    typeof value.at !== "string" ||
    typeof value.requestId !== "string" ||
    typeof value.contextId !== "string" ||
    (value.from !== null && typeof value.from !== "string") ||
    (value.to !== null && typeof value.to !== "string") ||
    !isObject(value.files) ||
    !isStringList(value.files.added) ||
    !isStringList(value.files.changed) ||
    !isStringList(value.files.removed) ||
    typeof value.files.omitted !== "number" ||
    !isChangeAuthor(value.author) ||
    typeof value.subject !== "string" ||
    typeof value.body !== "string"
  ) {
    throw new Error("The daemon answered a malformed context change.")
  }
  return {
    at: value.at, requestId: value.requestId, contextId: value.contextId, from: value.from, to: value.to,
    files: { added: value.files.added, changed: value.files.changed, removed: value.files.removed, omitted: value.files.omitted },
    author: value.author, subject: value.subject, body: value.body,
  }
}
const decodeContextHistory = (value: unknown): readonly TendStationChange[] => {
  if (!isObject(value) || !Array.isArray(value.changes)) throw new Error("The daemon answered a malformed context history.")
  return value.changes.map(decodeContextChange)
}

const decodeDeleteArchivedResult = (value: unknown): TendDeleteArchivedResult => {
  if (!isObject(value) || typeof value.deleted !== "number" || typeof value.skipped !== "number") {
    throw new Error("The daemon answered a malformed archived-session delete receipt.")
  }
  return {
    deleted: value.deleted,
    skipped: value.skipped,
    ...(value.unreachable === undefined
      ? {}
      : { unreachable: decodeUnreachable(value.unreachable) }),
  }
}

const malformedArchive = (): never => {
  throw new Error("The daemon answered a malformed archived-sessions list.")
}

const decodeArchivedSessions = (
  value: unknown,
): readonly TendArchivedSession[] => {
  if (!isObject(value) || !Array.isArray(value.sessions)) {
    throw new Error("The daemon answered a malformed archived-sessions list.")
  }
  return value.sessions.map((entry) => {
    if (
      !isObject(entry) ||
      typeof entry.contextId !== "string" ||
      typeof entry.id !== "string" ||
      typeof entry.displayName !== "string" ||
      (entry.subtitle !== undefined && typeof entry.subtitle !== "string")
    ) {
      throw new Error("The daemon answered a malformed archived-sessions list.")
    }
    return {
      contextId: entry.contextId,
      id: entry.id,
      displayName: entry.displayName,
      ...(entry.subtitle === undefined ? {} : { subtitle: entry.subtitle }),
      ...(entry.refs === undefined ? {} : { refs: decodeSessionRefs(entry.refs, "sessions.archived.refs", malformedArchive) }),
    }
  })
}

const decodeArchivedBoards = (value: unknown): readonly TendArchivedBoard[] => {
  if (!isObject(value) || !Array.isArray(value.boards)) {
    throw new Error("The daemon answered a malformed archived-boards list.")
  }
  return value.boards.map((entry) => {
    if (
      !isObject(entry) ||
      typeof entry.sessionId !== "string" ||
      typeof entry.boardId !== "string" ||
      (entry.name !== undefined && typeof entry.name !== "string")
    ) {
      throw new Error("The daemon answered a malformed archived-boards list.")
    }
    return {
      sessionId: entry.sessionId,
      boardId: entry.boardId,
      ...(entry.name === undefined ? {} : { name: entry.name }),
    }
  })
}

const malformedMailbox = (): never => {
  throw new Error("The daemon answered a malformed mailbox page.")
}

const decodeMessageAuthor = (value: unknown, malformed: () => never = malformedMailbox): TendMessageAuthor => {
  if (isObject(value)) {
    if (value.kind === "user") return { kind: "user" }
    if (value.kind === "agent" && typeof value.sessionId === "string") {
      return { kind: "agent", sessionId: value.sessionId }
    }
    if (value.kind === "context" && typeof value.contextId === "string") {
      return { kind: "context", contextId: value.contextId }
    }
  }
  return malformed()
}

const malformedRequests = (): never => {
  throw new Error("The daemon answered a malformed request list.")
}

const decodeRequestOutcome = (value: unknown): TendRequestOutcome => {
  if (!isObject(value)) return malformedRequests()
  if (value.state === "pending") return { state: "pending" }
  if (typeof value.at !== "string") return malformedRequests()
  const by = Object.hasOwn(value, "by") ? { by: decodeMessageAuthor(value.by, malformedRequests) } : {}
  if (value.state === "settled" && Object.hasOwn(value, "result")) return { state: "settled", result: value.result, at: value.at, ...by }
  if (value.state === "refused" && typeof value.refusal === "string") return { state: "refused", refusal: value.refusal, at: value.at, ...by }
  return malformedRequests()
}

/** The rows `requests.list` answers — every field checked, `kind`, `input`
 *  and `result` carried verbatim. */
const decodeRequestList = (value: unknown): readonly TendContextRequest[] => {
  if (!isObject(value) || !Array.isArray(value.requests)) return malformedRequests()
  return value.requests.map((entry): TendContextRequest => {
    if (
      !isObject(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.to !== "string" ||
      typeof entry.kind !== "string" ||
      typeof entry.openedAt !== "string" ||
      !Object.hasOwn(entry, "input")
    ) {
      return malformedRequests()
    }
    return { id: entry.id, from: decodeMessageAuthor(entry.from, malformedRequests), to: entry.to, kind: entry.kind, input: entry.input, openedAt: entry.openedAt, outcome: decodeRequestOutcome(entry.outcome) }
  })
}

const decodeMailboxPage = (value: unknown): TendMailboxPage => {
  if (
    !isObject(value) ||
    !Array.isArray(value.messages) ||
    typeof value.nextRevision !== "number"
  ) {
    throw new Error("The daemon answered a malformed mailbox page.")
  }
  return {
    messages: value.messages.map((entry) => {
      if (
        !isObject(entry) ||
        typeof entry.id !== "string" ||
        typeof entry.revision !== "number" ||
        typeof entry.body !== "string" ||
        typeof entry.createdAt !== "string"
      ) {
        throw new Error("The daemon answered a malformed mailbox page.")
      }
      return {
        id: entry.id,
        revision: entry.revision,
        from: decodeMessageAuthor(entry.from),
        body: entry.body,
        createdAt: entry.createdAt,
      }
    }),
    nextRevision: value.nextRevision,
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const decodeUploadedFile = (value: unknown): TendUploadedFile => {
  if (
    !isObject(value) ||
    value.type !== "file" ||
    typeof value.machine !== "string" ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.mimeType !== "string" ||
    typeof value.sizeBytes !== "number"
  ) {
    throw new Error("The daemon answered a malformed attachment reference.")
  }
  return {
    type: "file",
    machine: value.machine,
    id: value.id,
    name: value.name,
    mimeType: value.mimeType,
    sizeBytes: value.sizeBytes,
  }
}

const stationOrigins = ["native", "written"] as const
const isStationOrigin = (value: unknown): value is TendStation["origin"] =>
  stationOrigins.some((origin) => origin === value)
type TendSettingField = NonNullable<TendStation["settings"]>["schema"][string]
/* Every kind the SDK declares, checked against its union: a kind added to
   `setting` without its admission here fails to compile, rather than
   failing the whole station list at runtime (Workers declares switches). */
const settingKinds = Object.keys({
  text: true,
  list: true,
  machine: true,
  switch: true,
} satisfies Record<TendSettingField["kind"], true>)
type TendStationSettings = NonNullable<TendStation["settings"]>
const decodeSettingField = (value: unknown): TendSettingField => {
  if (
    !isObject(value) ||
    !settingKinds.some((kind) => kind === value.kind) ||
    typeof value.title !== "string"
  ) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  return value as TendSettingField
}
const decodeStationSettings = (
  value: unknown,
): TendStationSettings | undefined => {
  if (value === undefined) return undefined
  if (
    !isObject(value) ||
    !isObject(value.schema) ||
    !isObject(value.values) ||
    typeof value.file !== "string"
  ) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  const schema = Object.fromEntries(
    Object.entries(value.schema).map(([key, field]) => [key, decodeSettingField(field)]),
  )
  return { schema, values: value.values, file: value.file }
}
const decodeStation = (value: unknown): TendStation => {
  if (
    !isObject(value) ||
    typeof value.name !== "string" ||
    !isStationOrigin(value.origin) ||
    (value.contextId !== undefined && typeof value.contextId !== "string") ||
    (value.title !== undefined && typeof value.title !== "string") ||
    (value.needsSetup !== undefined && typeof value.needsSetup !== "string")
  ) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  const settings = decodeStationSettings(value.settings)
  return {
    name: value.name,
    origin: value.origin,
    ...(value.contextId === undefined ? {} : { contextId: value.contextId }),
    ...(value.title === undefined ? {} : { title: value.title }),
    ...(settings === undefined ? {} : { settings }),
    ...(value.needsSetup === undefined ? {} : { needsSetup: value.needsSetup }),
  }
}
const decodeStations = (value: unknown): readonly TendStation[] => {
  if (!isObject(value) || !Array.isArray(value.stations)) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  return value.stations.map(decodeStation)
}

const decodeRepairReceipt = (value: unknown): { readonly sessionId: string } => {
  if (!isObject(value) || typeof value.sessionId !== "string") {
    throw new Error("The daemon answered a malformed repair receipt.")
  }
  return { sessionId: value.sessionId }
}

/** The chat verbs beside the stream: `subscribe` is the transport's own. */
export type ChatVerbs = Omit<TendChatPort, "subscribe">

export interface ProcedurePorts {
  readonly releaseContext: TendClientPort["releaseStation"]
  readonly listStations: TendClientPort["listStations"]
  readonly customizeStation: TendClientPort["customizeStation"]
  readonly configureStation: TendClientPort["configureStation"]
  readonly repairStation: TendClientPort["repairStation"]
  readonly listCredentials: TendClientPort["listCredentials"]
  readonly enterCredential: TendClientPort["enterCredential"]
  readonly loadContext: TendClientPort["loadContext"]
  readonly stationHistory: TendClientPort["stationHistory"]
  readonly listRequests: TendClientPort["listRequests"]
  readonly refuseRequest: TendClientPort["refuseRequest"]
  readonly configureContext: TendClientPort["configureContext"]
  readonly patchBoard: TendClientPort["patchBoard"]
  readonly boardArchive: TendClientPort["boardArchive"]
  readonly boardComments: TendClientPort["boardComments"]
  readonly presence: TendBoardPresencePort
  readonly sessions: TendClientPort["sessions"]
  readonly machineFiles: TendClientPort["machineFiles"]
  readonly chatVerbs: ChatVerbs
  readonly dispatchAction: TendClientPort["dispatchAction"]
  readonly contextPrograms: TendClientPort["contextPrograms"]
  readonly gateway: TendGatewayPort
  readonly composer: TendClientPort["composer"]
}

export const wireVerbs = (call: ProcedureCall): ProcedurePorts => {
  const gatewayStatus = async (name: string, body: object): Promise<TendGatewayStatus> =>
    decodeGatewayStatus(await call(name, body))
  return {
    /* One shot, no invocation id: the pin is a durable fact the next
       snapshot reports, so an answer lost in flight is read off the board
       rather than replayed from a receipt. */
    releaseContext: async (contextId) => {
      await call("host.release", { contextId })
    },
    listStations: async () => decodeStations(await call("stations.list", {})),
    customizeStation: async (name) => {
      await call("stations.customize", { name })
    },
    configureStation: async (name, values) => {
      await call("stations.configure", { name, values })
    },
    repairStation: async (name) =>
      decodeRepairReceipt(await call("stations.repair", { name })),
    listCredentials: async () => decodeCredentialListing(await call("credentials.list", {})),
    enterCredential: async (name, value) => {
      await call("credentials.enter", { name, value })
    },
    /* The request rides whole — the daemon's schema is the arbiter — and
       only the facts the page acts on come back decoded (CB-01). */
    loadContext: async (request) => decodeContextLoadReceipt(await call("stations.load", request)),
    stationHistory: async (contextId) => decodeContextHistory(await call("stations.history", { contextId })),
    listRequests: async (contextId) => decodeRequestList(await call("requests.list", { contextId })),
    /* The person's Refuse: the one settle the app offers, stamped by the
       daemon as the person on either shell. */
    refuseRequest: async (contextId, id, refusal) => {
      await call("requests.settle", { id, contextId, refusal })
    },
    configureContext: async (contextId, change) => {
      await call("contexts.configure", { contextId, model: change.model })
    },
    patchBoard: async (input: BoardPatchInput) => {
      await call("board.patch", input)
    },
    boardArchive: {
      archived: async (sessionId) =>
        decodeArchivedBoards(
          await call("boards.archived", { session: sessionId }),
        ),
      restore: async (sessionId, boardId) => {
        await call("board.patch", {
          session: sessionId,
          board: boardId,
          ops: [{ op: "restore" }],
        })
      },
    },
    /* The person's comments: the board record is the answer (it rides the
       next snapshot), so only the new draft's id and the ids sent are read
       back. */
    boardComments: {
      draft: async (input) => decodeDraftAnswer(await call("board.comments.draft", input)),
      send: async (input) => decodeSentAnswer(await call("board.comments.send", input)),
      reply: async (input) => {
        await call("board.comments.reply", input)
      },
      resolve: async (input) => {
        await call("board.comments.resolve", input)
      },
      delete: async (input) => {
        await call("board.comments.delete", input)
      },
    },
    presence: {
      present: async (input) => decodeViewerFace(await call("boards.present", input), input.viewer),
      absent: async (input) => {
        await call("boards.absent", input)
      },
    },
    sessions: {
      kill: async (id) => {
        await call("sessions.kill", { id })
      },
      revive: async (id) => {
        await call("sessions.revive", { id })
      },
      move: async (id, contextId) => {
        await call("sessions.move", { id, contextId })
      },
      archive: async (id) => {
        await call("sessions.archive", { id })
      },
      restore: async (id) => {
        await call("sessions.restore", { id })
      },
      delete: async (id) => {
        await call("sessions.delete", { id })
      },
      deleteArchived: async () =>
        decodeDeleteArchivedResult(await call("sessions.deleteArchived", {})),
      /* The desk's own bytes, straight to the daemon (DK-08): the shell
         stores what the desk settled on and never reads it. */
      desk: async (id, desk) => {
        await call("sessions.desk", { id, desk })
      },
      rename: async (id, identity) => {
        await call("sessions.rename", { id, ...identity })
      },
      send: async (id, body) => {
        await call("sessions.send", { id, body })
      },
      messages: async (id, afterRevision) =>
        decodeMailboxPage(await call("sessions.messages", { id, afterRevision })),
      archived: async () =>
        decodeArchivedSessions(await call("sessions.archived", {})),
      archiveListing: async () =>
        decodeArchiveListing(await call("sessions.archived", {})),
    },
    composer: {
      recent: async (model) => {
        await call("composer.recent", { model })
      },
    },
    machineFiles: {
      upload: async (machine, input) =>
        decodeUploadedFile(
          await call("machines.upload", { machine, ...input }),
        ),
      discard: async (file) => {
        await call("machines.discard", file)
      },
    },
    chatVerbs: {
      transcript: (sessionId, query, signal) => call("sessions.transcript", { id: sessionId, ...query }, signal),
      programs: async (sessionId, signal): Promise<ConversationProgramsAnswer> =>
        decodeConversationProgramsAnswer(await call("sessions.programs", { id: sessionId }, signal), "sessions.programs", (message) => {
          throw new Error(`The daemon answered sessions.programs with a malformed list: ${message}.`)
        }),
      prompt: async (sessionId, input) => {
        await call("sessions.prompt", { id: sessionId, ...input })
      },
      draft: async (sessionId, draft) => {
        await call("sessions.draft", { id: sessionId, draft })
      },
      fork: async (sessionId, entryId) =>
        (await call("sessions.fork", { id: sessionId, entryId })) as {
          readonly cancelled: boolean
          readonly text: string
          readonly id?: string
        },
      abort: async (sessionId) => {
        await call("sessions.abort", { id: sessionId })
      },
      respond: async (sessionId, requestId, answer) => {
        await call("sessions.respond", { id: sessionId, requestId, answer })
      },
      configure: async (sessionId, change) => {
        await call("sessions.configure", { id: sessionId, ...change })
      },
    },
    /* The §8 dispatcher: the context's own action route, the answer's JSON
       as the resolution, a refusal's speakable sentence as the rejection. */
    dispatchAction: async (contextId, action, input, start) =>
      (start === undefined
        ? await call(`actions.${contextId}.${action}`, input)
        : await call("contexts.start", { contextId, action, input, program: start.program })) as object,
    /* The start picker's read (AG-03), decoded like the conversation's. */
    contextPrograms: async (contextId, signal): Promise<ConversationProgramsAnswer> =>
      decodeConversationProgramsAnswer(await call("contexts.programs", { contextId }, signal), "contexts.programs", (message) => {
        throw new Error(`The daemon answered contexts.programs with a malformed list: ${message}.`)
      }),
    /* The phone gateway's governance (mobile §1): four socket-only
       procedures, each answering the whole status. */
    gateway: {
      status: () => gatewayStatus("gateway.status", {}),
      configure: (enabled) => gatewayStatus("gateway.configure", { enabled }),
      pair: () => gatewayStatus("devices.pair", {}),
      revoke: (id) => gatewayStatus("devices.revoke", { id }),
      relay: (url) => gatewayStatus("gateway.relay", { url }),
      rekey: () => gatewayStatus("gateway.rekey", {}),
    },
  }
}
