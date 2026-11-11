
import { decodeProxiedServerRow, decodeProxiedSignInStarted } from "../../../protocol/src/proxied-servers"

import { decodeOpenAsksListing, OPEN_ASKS_PROCEDURE } from "../../../protocol/src/open-asks-wire"
import { decodeDeleteArchivedReceipt } from "../../../protocol/src/archive-delete-wire"
import { decodeAskOpened } from "../../../protocol/src/session-ask"
import { decodePageCaptureAsk, type TendBoardCapturesPort } from "../../../protocol/src/page-capture-wire"
import { decodeCredentialListing } from "../../../protocol/src/credentials-wire"
import { uploadMachineFile } from "../../../protocol/src/machine-file-upload"
import { encodeBase64 } from "../../../protocol/src/frames"
import {
  decodeAgentAccountListing,
  decodeAgentAccountRow,
  decodeAgentPolicyConfigured,
  decodeAgentPolicyListing,
  decodeAgentSignInStarted,
  decodeAgentSignInStatus,
} from "../../../protocol/src/agents-wire"
import type { BoardCommentDraftInput, BoardCommentsKept, BoardCommentsSendAnswer, BoardCommentsSendInput, BoardPatchInput, ConversationForkAnswer, ConversationProgramsAnswer, ConversationPromptAnswer } from "../../../tend/src/index"
import { isSettingsSchema } from "../../../tend/src/settings"
import { decodeGatewayStatus } from "../../../protocol/src/phone-gateway-wire"
import { SustainedAway, type RideOut } from "../../../protocol/src/ride-out"
import { isCommentAlreadySent } from "../../../protocol/src/board-comment-letters"
import { decodeSessionRefs } from "../../../protocol/src/decode"
import { decodeGardenBoard, type GardenBoard } from "../../../protocol/src/garden-board"
import { decodeSessionFileReading, decodeSessionFolderListing } from "../../../protocol/src/session-files"
import { decodeConversationProgramsAnswer, decodeConversationRecallAnswer, decodeConversationWithdrawAnswer } from "../../../protocol/src/conversation-wire"
import { isRequestProgressNote, SEND_DELIVERIES } from "../../../tend/src/catalogue"
import { decodePageFilterAnswer } from "../../../protocol/src/page-filters"
import { decodePaletteHistoryAnswer } from "../../../protocol/src/palette-history"
import { DOWNLOADS_AGAIN_PROCEDURE, DOWNLOADS_LIST_PROCEDURE, DOWNLOADS_RETRY_PROCEDURE, decodeDownloadListing, decodeDownloadRecordAnswer } from "../../../protocol/src/given-files"
import type {
  TendBoardViewerFace,
  TendArchiveListing,
  TendArchivedSince,
  TendStationChange,
  TendStationLoadReceipt,
  TendStationRequest,
  TendRequestOutcome,
  TendArchivedBy,
  TendArchivedSession,
  TendArchivedBoard,
  TendBoardCommentsPort,
  TendBoardPresencePort,
  TendChatPort,
  TendUploadedFile,
  TendClientPort,
  TendGatewayPort,
  TendGatewayStatus,
  TendMailboxPage,
  TendMessageAuthor,
  TendMessageMeta,
  TendStation,
  TendStationCatalog,
} from "../../../protocol/src/client"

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

const refuseFilesAnswer = (detail: string): never => {
  throw new Error(`The daemon answered with a malformed file listing: ${detail}.`)
}

export type ProcedureCall = (name: string, body: object, signal?: AbortSignal) => Promise<unknown>

const decodeDraftAnswer = (answer: unknown): { readonly comment: string } => {
  const comment = typeof answer === "object" && answer !== null ? (answer as { comment?: unknown }).comment : undefined
  if (typeof comment !== "string") throw new Error("The daemon answered board.comments.draft with an unknown shape.")
  return { comment }
}

const isKept = (entry: unknown): entry is BoardCommentsKept => {
  if (typeof entry !== "object" || entry === null) return false
  const { to, comments, detail } = entry as { to?: unknown; comments?: unknown; detail?: unknown }
  return typeof to === "string" && typeof detail === "string" && Array.isArray(comments) && comments.every((id) => typeof id === "string")
}

const decodeSentAnswer = (answer: unknown): BoardCommentsSendAnswer => {
  const { sent, kept = [] } = typeof answer === "object" && answer !== null ? (answer as { sent?: unknown; kept?: unknown }) : {}
  if (!Array.isArray(sent) || !sent.every((id) => typeof id === "string") || !Array.isArray(kept) || !kept.every(isKept)) {
    throw new Error("The daemon answered board.comments.send with an unknown shape.")
  }
  return { sent: [...sent] as string[], kept: kept.map((entry) => ({ to: entry.to, comments: [...entry.comments], detail: entry.detail })) }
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
  unreachable: isObject(value) ? decodeUnreachable(value.unreachable) : [],
})

const decodeStationLoadReceipt = (value: unknown): TendStationLoadReceipt => {
  if (
    !isObject(value) ||
    typeof value.requestId !== "string" ||
    typeof value.stationId !== "string" ||
    typeof value.destinationName !== "string" ||
    !isObject(value.activation) ||
    typeof value.activation.machine !== "string" ||
    typeof value.activation.fingerprint !== "string" ||
    typeof value.activation.revision !== "number" ||
    (value.viewStatus !== "absent" && value.viewStatus !== "built" && value.viewStatus !== "failed")
  ) {
    throw new Error("The daemon answered a malformed station load receipt.")
  }
  return {
    requestId: value.requestId,
    stationId: value.stationId,
    destinationName: value.destinationName,
    activation: { machine: value.activation.machine, fingerprint: value.activation.fingerprint, revision: value.activation.revision },
    viewStatus: value.viewStatus,
  }
}

const isStringList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === "string")
const isChangeAuthor = (value: unknown): value is TendStationChange["author"] =>
  isObject(value) && ((value.kind === "user") || (value.kind === "session" && typeof value.id === "string" && typeof value.machine === "string") || (value.kind === "station" && typeof value.id === "string"))
const decodeStationChange = (value: unknown): TendStationChange => {
  if (
    !isObject(value) ||
    typeof value.at !== "string" ||
    typeof value.requestId !== "string" ||
    typeof value.stationId !== "string" ||
    (value.from !== null && typeof value.from !== "string") ||
    (value.to !== null && typeof value.to !== "string") ||
    !isObject(value.files) ||
    !isStringList(value.files.added) ||
    !isStringList(value.files.changed) ||
    !isStringList(value.files.removed) ||
    typeof value.files.omitted !== "number" ||
    !isChangeAuthor(value.author) ||
    typeof value.subject !== "string" ||
    typeof value.body !== "string" ||
    (value.carried !== undefined && !(isObject(value.carried) && typeof value.carried.slot === "string" && typeof value.carried.path === "string" && typeof value.carried.from === "string"))
  ) {
    throw new Error("The daemon answered a malformed station change.")
  }
  return {
    at: value.at, requestId: value.requestId, stationId: value.stationId, from: value.from, to: value.to,
    files: { added: value.files.added, changed: value.files.changed, removed: value.files.removed, omitted: value.files.omitted },
    author: value.author, subject: value.subject, body: value.body,
    ...(isObject(value.carried) ? { carried: { slot: value.carried.slot as string, path: value.carried.path as string, from: value.carried.from as string } } : {}),
  }
}
const decodeStationHistory = (value: unknown): readonly TendStationChange[] => {
  if (!isObject(value) || !Array.isArray(value.changes)) throw new Error("The daemon answered a malformed station history.")
  return value.changes.map(decodeStationChange)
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
      typeof entry.stationId !== "string" ||
      typeof entry.id !== "string" ||
      typeof entry.callsign !== "string" ||
      typeof entry.displayName !== "string" ||
      (entry.subtitle !== undefined && typeof entry.subtitle !== "string") ||
      (entry.machine !== undefined && typeof entry.machine !== "string") ||
      (entry.archivedAt !== undefined && typeof entry.archivedAt !== "string")
    ) {
      throw new Error("The daemon answered a malformed archived-sessions list.")
    }
    const archivedBy = entry.archivedBy === undefined ? undefined : decodeArchivedBy(entry.archivedBy)
    return {
      stationId: entry.stationId,
      id: entry.id,
      callsign: entry.callsign,
      displayName: entry.displayName,
      ...(entry.subtitle === undefined ? {} : { subtitle: entry.subtitle }),
      ...(entry.refs === undefined ? {} : { refs: decodeSessionRefs(entry.refs, "sessions.archived.refs", malformedArchive) }),
      ...(entry.machine === undefined ? {} : { machine: entry.machine }),
      ...(entry.archivedAt === undefined ? {} : { archivedAt: entry.archivedAt }),
      ...(archivedBy === undefined ? {} : { archivedBy }),
    }
  })
}

const decodeArchivedBy = (value: unknown): TendArchivedBy | undefined => {
  if (!isObject(value)) return undefined
  if (value.kind === "person" || value.kind === "itself") return { kind: value.kind }
  if (value.kind === "station" && typeof value.stationId === "string") return { kind: "station", stationId: value.stationId }
  return undefined
}

const decodeArchivedSince = (value: unknown): TendArchivedSince => {
  if (isObject(value) && value.unchanged === true && typeof value.revision === "string") return { unchanged: true, revision: value.revision }
  const sessions = decodeArchivedSessions(value)
  return isObject(value) && typeof value.revision === "string" ? { sessions, revision: value.revision } : { sessions }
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
    if (value.kind === "station" && typeof value.stationId === "string") {
      return { kind: "station", stationId: value.stationId }
    }
  }
  return malformed()
}

const malformedRequests = (): never => {
  throw new Error("The daemon answered a malformed request list.")
}

const decodeRequestOutcome = (value: unknown): TendRequestOutcome => {
  if (!isObject(value)) return malformedRequests()
  if (value.state === "pending") {
    if (value.progress === undefined) return { state: "pending" }
    if (!isRequestProgressNote(value.progress)) return malformedRequests()
    return { state: "pending", progress: value.progress }
  }
  if (typeof value.at !== "string") return malformedRequests()
  const by = Object.hasOwn(value, "by") ? { by: decodeMessageAuthor(value.by, malformedRequests) } : {}
  if (value.state === "settled" && Object.hasOwn(value, "result")) return { state: "settled", result: value.result, at: value.at, ...by }
  if (value.state === "refused" && typeof value.refusal === "string") return { state: "refused", refusal: value.refusal, at: value.at, ...by }
  return malformedRequests()
}

const decodeRequestList = (value: unknown): readonly TendStationRequest[] => {
  if (!isObject(value) || !Array.isArray(value.requests)) return malformedRequests()
  return value.requests.map((entry): TendStationRequest => {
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

const isMessageTag = (tag: unknown): tag is string => typeof tag === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(tag)

const decodeMessageVia = (via: unknown): NonNullable<TendMessageMeta["via"]> => {
  if (!isObject(via) || typeof via.stationId !== "string") return malformedMailbox()
  if (via.action === undefined) return { stationId: via.stationId }
  if (typeof via.action !== "string") return malformedMailbox()
  const pressedBy = decodeMessageAuthor(via.pressedBy)
  if (pressedBy.kind === "station") return malformedMailbox()
  return { stationId: via.stationId, action: via.action, pressedBy }
}

const decodeMessageMeta = (value: unknown): TendMessageMeta => {
  if (!isObject(value)) return malformedMailbox()
  const delivery = SEND_DELIVERIES.find((candidate) => candidate === value.delivery)
  if (delivery === undefined) return malformedMailbox()
  const tags = value.tags
  if (tags !== undefined && (!Array.isArray(tags) || !tags.every(isMessageTag))) return malformedMailbox()
  return {
    delivery,
    ...(value.via === undefined ? {} : { via: decodeMessageVia(value.via) }),
    ...(tags === undefined ? {} : { tags: [...tags] }),
  }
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
        typeof entry.createdAt !== "string" ||
        (entry.requestId !== undefined && typeof entry.requestId !== "string")
      ) {
        throw new Error("The daemon answered a malformed mailbox page.")
      }
      return {
        id: entry.id,
        revision: entry.revision,
        from: decodeMessageAuthor(entry.from),
        body: entry.body,
        createdAt: entry.createdAt,
        ...(entry.requestId === undefined ? {} : { requestId: entry.requestId as string }),
        meta: decodeMessageMeta(entry.meta),
      }
    }),
    nextRevision: value.nextRevision,
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const decodeUploadToken = (value: unknown): string => {
  if (!isObject(value) || typeof value.upload !== "string") {
    throw new Error("The daemon answered a malformed upload.")
  }
  return value.upload
}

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
type TendStationSettings = NonNullable<TendStation["settings"]>
const decodeStationSettings = (
  value: unknown,
): TendStationSettings | undefined => {
  if (value === undefined) return undefined
  if (
    !isObject(value) ||
    !isSettingsSchema(value.schema) ||
    !isObject(value.values) ||
    typeof value.file !== "string"
  ) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  return { schema: value.schema, values: value.values, file: value.file }
}
const decodeStation = (value: unknown): TendStation => {
  if (
    !isObject(value) ||
    typeof value.name !== "string" ||
    !isStationOrigin(value.origin) ||
    (value.stationId !== undefined && typeof value.stationId !== "string") ||
    (value.title !== undefined && typeof value.title !== "string") ||
    (value.needsSetup !== undefined && typeof value.needsSetup !== "string")
  ) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  const settings = decodeStationSettings(value.settings)
  return {
    name: value.name,
    origin: value.origin,
    ...(value.stationId === undefined ? {} : { stationId: value.stationId }),
    ...(value.title === undefined ? {} : { title: value.title }),
    ...(settings === undefined ? {} : { settings }),
    ...(value.needsSetup === undefined ? {} : { needsSetup: value.needsSetup }),
  }
}
const decodeStations = (value: unknown): TendStationCatalog => {
  if (!isObject(value) || typeof value.directory !== "string" || !Array.isArray(value.stations)) {
    throw new Error("The daemon answered stations.list with an unknown shape.")
  }
  return { directory: value.directory, stations: value.stations.map(decodeStation) }
}

const decodeConversationPromptAnswer = (value: unknown): ConversationPromptAnswer => {
  if (
    !isObject(value) ||
    (value.turn !== "started" &&
      value.turn !== "queued" &&
      value.turn !== "held" &&
      value.turn !== "handled" &&
      value.turn !== "repeated" &&
      value.turn !== "recalled")
  ) {
    throw new Error("The daemon answered sessions.prompt with an unknown shape.")
  }
  return { turn: value.turn }
}

const decodeMinted = (name: string) => (value: unknown): { readonly id: string } => {
  if (typeof value !== "object" || value === null || typeof (value as { id?: unknown }).id !== "string") {
    throw new Error(`The daemon answered ${name} with an unknown shape.`)
  }
  return { id: (value as { id: string }).id }
}

const decodePlanted = decodeMinted("gardens.plant")
const decodeProposed = decodeMinted("gardens.board.propose")

const decodeBoardAnswer = (value: unknown): GardenBoard =>
  decodeGardenBoard(value, "gardens.board.read", (detail) => {
    throw new Error(`The daemon answered gardens.board.read with an unknown shape: ${detail}.`)
  })

export type ChatVerbs = Omit<TendChatPort, "subscribe">

export interface ProcedurePorts {
  readonly releaseStation: TendClientPort["releaseStation"]
  readonly restartStation: TendClientPort["restartStation"]
  readonly switchChecks: TendClientPort["switchChecks"]
  readonly sendStationHome: TendClientPort["sendStationHome"]
  readonly listStations: TendClientPort["listStations"]
  readonly customizeStation: TendClientPort["customizeStation"]
  readonly configureStation: TendClientPort["configureStation"]
  readonly listCredentials: TendClientPort["listCredentials"]
  readonly enterCredential: TendClientPort["enterCredential"]
  readonly loadStation: TendClientPort["loadStation"]
  readonly stationHistory: TendClientPort["stationHistory"]
  readonly redialMachines: NonNullable<TendClientPort["redialMachines"]>
  readonly listRequests: TendClientPort["listRequests"]
  readonly refuseRequest: TendClientPort["refuseRequest"]
  readonly configureStationDefaults: TendClientPort["configureStationDefaults"]
  readonly patchBoard: TendClientPort["patchBoard"]
  readonly boardArchive: TendClientPort["boardArchive"]
  readonly boardComments: TendBoardCommentsPort
  readonly presence: TendBoardPresencePort
  readonly boardCaptures: TendBoardCapturesPort
  readonly sessions: TendClientPort["sessions"]
  readonly machineFiles: TendClientPort["machineFiles"]
  readonly downloads: TendClientPort["downloads"]
  readonly chatVerbs: ChatVerbs
  readonly dispatchAction: TendClientPort["dispatchAction"]
  readonly pressAction: TendClientPort["pressAction"]
  readonly stationPrograms: TendClientPort["stationPrograms"]
  readonly gateway: TendGatewayPort
  readonly composer: TendClientPort["composer"]
  readonly pageFilters: TendClientPort["pageFilters"]
  readonly paletteHistory: TendClientPort["paletteHistory"]
  readonly agents: TendClientPort["agents"]
  readonly gardens: TendClientPort["gardens"]
}

class Superseded extends Error {
  override readonly name = "Superseded"
}

type Waiting<T> = { readonly resolve: (answer: T) => void; readonly reject: (error: unknown) => void }

const latestWins = <I, T>(rideOut: RideOut, save: (input: I) => Promise<T>): ((key: string, input: I) => Promise<T>) => {
  type Held = { readonly input: I; readonly waiting: Waiting<T>[] }
  const queued = new Map<string, Held | undefined>()
  const start = (key: string, held: Held): void => {
    queued.set(key, undefined)
    void rideOut(() => {
      if (queued.get(key) !== undefined) throw new Superseded()
      return save(held.input)
    }).then(
      (answer) => { for (const waiting of held.waiting) waiting.resolve(answer) },
      (error: unknown) => {
        const next = queued.get(key)
        if (next === undefined) for (const waiting of held.waiting) waiting.reject(error)
        else next.waiting.push(...held.waiting)
      },
    ).finally(() => {
      const next = queued.get(key)
      if (next === undefined) queued.delete(key)
      else start(key, next)
    })
  }
  return (key, input) =>
    new Promise<T>((resolve, reject) => {
      if (!queued.has(key)) {
        start(key, { input, waiting: [{ resolve, reject }] })
        return
      }
      queued.set(key, { input, waiting: [...(queued.get(key)?.waiting ?? []), { resolve, reject }] })
    })
}

const refuseProxiedAnswer = (detail: string): never => {
  throw new Error(`The proxied sign-in answer was refused: ${detail}.`)
}

export const wireVerbs = (call: ProcedureCall, rideOut: RideOut): ProcedurePorts => {
  const act = (name: string, body: object): Promise<unknown> =>
    rideOut((invocationId) => call(name, { ...body, invocationId }))
  const actAs = (name: string, body: object, invocationId: string): Promise<unknown> =>
    rideOut(() => call(name, { ...body, invocationId }))
  const saveCommentDraft = latestWins(rideOut, async ({ input, invocationId }: { readonly input: BoardCommentDraftInput; readonly invocationId: string }) =>
    decodeDraftAnswer(await call("board.comments.draft", { ...input, invocationId })))
  const saveSessionDraft = latestWins(rideOut, async ({ id, draft }: { readonly id: string; readonly draft: string }) => {
    await call("sessions.draft", { id, draft })
  })
  const sendComments = async (input: BoardCommentsSendInput, invocationId: string): Promise<BoardCommentsSendAnswer> => {
    for (;;) {
      try {
        return decodeSentAnswer(await actAs("board.comments.send", input, invocationId))
      } catch (error) {
        if (isCommentAlreadySent(error)) return { sent: [...(input.comments ?? [])], kept: [] }
        if (!(error instanceof SustainedAway)) throw error
      }
    }
  }
  const gatewayStatus = async (name: string, body: object): Promise<TendGatewayStatus> =>
    decodeGatewayStatus(await call(name, body))
  return {
    releaseStation: async (stationId) => {
      await act("host.release", { stationId })
    },
    restartStation: async (stationId) => {
      await act("host.restart", { stationId })
    },
    switchChecks: async (stationId, checks) => {
      await act("permissions.switch", { stationId, checks })
    },
    sendStationHome: async (stationId) => {
      await act("host.sendHome", { stationId })
    },
    listStations: async () => decodeStations(await call("stations.list", {})),
    customizeStation: async (name) => {
      await call("stations.customize", { name })
    },
    configureStation: async (name, values) => {
      await call("stations.configure", { name, values })
    },
    listCredentials: async () => decodeCredentialListing(await call("credentials.list", {})),
    enterCredential: async (name, value) => {
      await call("credentials.enter", { name, value })
    },
    loadStation: async (request) => decodeStationLoadReceipt(await call("stations.load", request)),
    stationHistory: async (stationId) => decodeStationHistory(await call("stations.history", { stationId })),
    redialMachines: async () => {
      await call("connections.rearm", { reason: "manual" })
    },
    listRequests: async (stationId) => decodeRequestList(await call("requests.list", { stationId })),
    refuseRequest: async (stationId, id, refusal) => {
      await act("requests.settle", { id, stationId, refusal })
    },
    configureStationDefaults: async (stationId, change) => {
      await call("stations.configureDefaults", { stationId, ...change })
    },
    gardens: {
      plant: async (name, parent, starter, roles) => decodePlanted(await act("gardens.plant", { name, parent, starter, roles })),
      rename: async (id, name) => {
        await act("gardens.rename", { id, name })
      },
      remove: async (id) => {
        await act("gardens.remove", { id })
      },
      transplant: async (sessionId, gardenId) => {
        await act("sessions.transplant", { id: sessionId, gardenId })
      },
      setRoles: async (id, roles) => {
        await act("gardens.roles.set", { id, roles })
      },
      board: {
        read: async (garden) => decodeBoardAnswer(await call("gardens.board.read", { garden })),
        propose: async (garden, edit) => decodeProposed(await act("gardens.board.propose", { garden, edit })),
        drop: async (garden, proposal) => {
          await act("gardens.board.drop", { garden, proposal })
        },
        discard: async (garden) => {
          await act("gardens.board.discard", { garden })
        },
        lock: async (garden) => {
          await act("gardens.board.lock", { garden })
        },
      },
    },
    agents: {
      policy: async () => decodeAgentPolicyListing(await call("agents.policy", {})),
      configure: async (change) => decodeAgentPolicyConfigured(await call("agents.configure", change)),
      listAccounts: async () => decodeAgentAccountListing(await call("accounts.list", {})),
      addAccount: async (machine, program, name) =>
        decodeAgentAccountRow(await call("accounts.add", { machine, program, name })),
      scheduleAccount: async (machine, program, name, availability) =>
        decodeAgentAccountRow(await call("accounts.schedule", { machine, program, name, availability })),
      probeAccount: async (machine, program, name) =>
        decodeAgentAccountRow(await call("accounts.probe", { machine, program, name })),
      removeAccount: async (machine, program, name) => {
        await call("accounts.remove", { machine, program, name })
      },
      beginSignIn: async (machine, program, name) =>
        decodeAgentSignInStarted(await call("accounts.signIn.begin", { machine, program, name })),
      completeSignIn: async (machine, key, code) =>
        decodeAgentSignInStatus(await call("accounts.signIn.complete", { machine, key, code })),
      signInStatus: async (machine, key) =>
        decodeAgentSignInStatus(await call("accounts.signIn.status", { machine, key })),
      beginProxiedSignIn: async (machine, server) =>
        decodeProxiedSignInStarted(await call("proxied.signIn.begin", { machine, server }), refuseProxiedAnswer),
      completeProxiedSignIn: async (machine, key, landing) =>
        decodeProxiedServerRow(await call("proxied.signIn.complete", { machine, key, landing }), "server", refuseProxiedAnswer),
      signOutProxied: async (machine, server) => {
        await call("proxied.signOut", { machine, server })
      },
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
      delete: async (sessionId, boardId) => {
        await call("boards.delete", { session: sessionId, board: boardId })
      },
    },
    boardComments: {
      draft: (input, invocationId) =>
        saveCommentDraft(JSON.stringify([input.session ?? null, input.station ?? null, input.board, "id" in input ? input.id : input.comment]), { input, invocationId }),
      send: sendComments,
      reply: async (input, invocationId) => {
        await actAs("board.comments.reply", input, invocationId)
      },
      resolve: async (input, invocationId) => {
        await actAs("board.comments.resolve", input, invocationId)
      },
      clearResolved: async (input, invocationId) => {
        await actAs("board.comments.clearResolved", input, invocationId)
      },
      delete: async (input, invocationId) => {
        await actAs("board.comments.delete", input, invocationId)
      },
    },
    presence: {
      present: async (input) => decodeViewerFace(await call("boards.present", input), input.viewer),
      absent: async (input) => {
        await call("boards.absent", input)
      },
    },
    boardCaptures: {
      listen: async ({ holder, board }, signal) => decodePageCaptureAsk(await call("boards.capture.listen", { ...holder, board }, signal)),
      answer: async ({ holder, ask, pages }) => {
        await call("boards.capture.answer", { ...holder, ask, pages })
      },
    },
    sessions: {
      revive: async (id, then) => {
        await act("sessions.revive", { id, then })
      },
      restart: async (id) => {
        await call("sessions.restart", { id })
      },
      move: async (id, stationId) => {
        await act("sessions.move", { id, stationId })
      },
      archive: async (id) => {
        await act("sessions.archive", { id })
      },
      restore: async (id) => {
        await act("sessions.restore", { id })
      },
      delete: async (id) => {
        await act("sessions.delete", { id })
      },
      deleteArchived: async () =>
        decodeDeleteArchivedReceipt(await call("sessions.deleteArchived", {})),
      desk: async (id, desk) => {
        await call("sessions.desk", { id, desk })
      },
      pin: async (id, ladder) => {
        await call("sessions.pin", { id, ladder })
      },
      unpin: async (id) => {
        await call("sessions.unpin", { id })
      },
      answerAsk: async (id, input) => {
        await call("sessions.answerAsk", { id, ...input })
      },
      reveal: async (id, what) => {
        await call("sessions.reveal", { id, ...what })
      },
      askOpen: async (id, ask, field) => decodeAskOpened(await call("sessions.askOpen", { id, ask, ...(field === null ? {} : { field }) })),
      openAsks: async () => decodeOpenAsksListing(await call(OPEN_ASKS_PROCEDURE, {})),
      files: {
        list: async (id, path) =>
          decodeSessionFolderListing(await call("sessions.files.list", { id, path }), "sessions.files.list", refuseFilesAnswer),
        read: async (id, path, known) =>
          decodeSessionFileReading(await call("sessions.files.read", { id, path, known }), "sessions.files.read", refuseFilesAnswer),
      },
      rename: async (id, identity) => {
        await act("sessions.rename", { id, ...identity })
      },
      send: async (id, body, delivery) => {
        await rideOut((invocationId) => call("sessions.send", { id, body, delivery, when: "now", invocationId, requestId: invocationId }))
      },
      messages: async (id, afterRevision) =>
        decodeMailboxPage(await call("sessions.messages", { id, afterRevision })),
      archived: async () =>
        decodeArchivedSessions(await call("sessions.archived", {})),
      archivedSince: async (revision) =>
        decodeArchivedSince(await call("sessions.archived", revision === undefined ? {} : { revision })),
      archiveListing: async () =>
        decodeArchiveListing(await call("sessions.archived", {})),
    },
    composer: {
      recent: async (model) => {
        await call("composer.recent", { model })
      },
    },
    pageFilters: {
      read: async (page) => decodePageFilterAnswer(await call("filters.read", { page })),
      write: async (page, stored) => {
        await call("filters.write", { page, stored })
      },
    },
    paletteHistory: {
      read: async () => decodePaletteHistoryAnswer(await call("palette.history", {})),
      record: async (row, query) => {
        await call("palette.record", { row, query })
      },
    },
    machineFiles: {
      upload: (machine, input) => rideOut(() =>
        uploadMachineFile({
          begin: async (start) => decodeUploadToken(await call("machines.upload.begin", start)),
          append: async ({ bytes, ...piece }) => {
            await call("machines.upload.append", { ...piece, data: encodeBase64(bytes) })
          },
          complete: async (end) => decodeUploadedFile(await call("machines.upload.complete", end)),
        }, machine, input)),
      discard: async (file) => {
        await act("machines.discard", file)
      },
    },
    downloads: {
      list: async () => decodeDownloadListing(await call(DOWNLOADS_LIST_PROCEDURE, {})),
      retry: async (id) => decodeDownloadRecordAnswer(await call(DOWNLOADS_RETRY_PROCEDURE, { id })),
      again: async (id) => decodeDownloadRecordAnswer(await call(DOWNLOADS_AGAIN_PROCEDURE, { id })),
    },
    chatVerbs: {
      transcript: (sessionId, query, signal) => call("sessions.transcript", { id: sessionId, ...query }, signal),
      agentInfo: (sessionId, program, signal) => call("sessions.agentInfo", { id: sessionId, ...(program === undefined ? {} : { program }) }, signal),
      programs: async (sessionId, signal): Promise<ConversationProgramsAnswer> =>
        decodeConversationProgramsAnswer(await call("sessions.programs", { id: sessionId }, signal), "sessions.programs", (message) => {
          throw new Error(`The daemon answered sessions.programs with a malformed list: ${message}.`)
        }),
      prompt: async (sessionId, input) =>
        decodeConversationPromptAnswer(await call("sessions.prompt", { id: sessionId, ...input })),
      draft: (sessionId, draft) => saveSessionDraft(sessionId, { id: sessionId, draft }),
      fork: async (sessionId, entryId) =>
        (await call("sessions.fork", { id: sessionId, entryId })) as ConversationForkAnswer,
      abort: async (sessionId) => {
        await call("sessions.abort", { id: sessionId })
      },
      withdraw: async (sessionId, message) =>
        decodeConversationWithdrawAnswer(await call("sessions.withdraw", { id: sessionId, message }), "sessions.withdraw", (detail) => {
          throw new Error(`The daemon answered sessions.withdraw with a malformed list: ${detail}.`)
        }),
      recall: async (sessionId) =>
        decodeConversationRecallAnswer(await call("sessions.recall", { id: sessionId }), "sessions.recall", (detail) => {
          throw new Error(`The daemon answered sessions.recall with a malformed list: ${detail}.`)
        }),
      steer: async (sessionId, message) => {
        await call("sessions.steer", { id: sessionId, message })
      },
      respond: async (sessionId, requestId, answer) => {
        await call("sessions.respond", { id: sessionId, requestId, answer })
      },
      configure: async (sessionId, change) => {
        await call("sessions.configure", { id: sessionId, ...change })
      },
    },
    dispatchAction: async (stationId, action, input, start) =>
      (start === undefined
        ? await act(`actions.${stationId}.${action}`, input)
        : await act("stations.start", { stationId, action, input, ...start })) as object,
    pressAction: async (stationId, action, input, page) =>
      (await act("stations.press", { stationId, action, input, page })) as object,
    stationPrograms: async (stationId, signal): Promise<ConversationProgramsAnswer> =>
      decodeConversationProgramsAnswer(await call("stations.programs", { stationId }, signal), "stations.programs", (message) => {
        throw new Error(`The daemon answered stations.programs with a malformed list: ${message}.`)
      }),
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
