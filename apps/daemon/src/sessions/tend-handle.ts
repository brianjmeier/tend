
import type { PermissionAllowOnceInput, PermissionCheck, PermissionChecksAnswer, PermissionChecksInput, PermissionJudgeCommandInput, PermissionJudgment } from "../../../../packages/tend/src/permissions"
import type { IsolateRunner } from "../isolate/isolate-runner"
import { sameJsonPaint, toJsonPaint } from "../../../../packages/tend/src/json-paint"
import { decodeTendToolInput } from "../../../../packages/tend/src/catalogue"
import type { AgentOverride } from "../../../../packages/tend/src/index"

import { speakably } from "../../../../packages/protocol/src/errors"
import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { heldCodeOf, heldListingOf } from "./saved-code"
import type {
  SessionReviveOptions,
  BoardPatchAnswer,
  BoardPatchInput,
  BoardReadAnswer,
  BoardReadInput,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  SessionPinInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationSteerInput,
  ConversationRecallAnswer,
  ConversationWithdrawAnswer,
  ConversationWithdrawInput,
  ConversationRecallInput,
  ConversationProgramsAnswer,
  ConversationPromptInput,
  ConversationPromptAnswer,
  ConversationRespondInput,
  ConversationSpawnDetails,
  RestingConversationSpawnDetails,
  SessionMailWithdrawAnswer,
  SessionMailWithdrawInput,
  ConversationTranscriptReader,
  GrantMintInput,
  GrantMintAnswer,
  GrantRevokeInput,
  ActionInvokeInput,
  ActionCheckAnswer,
  GrantCallsInput,
  StationCallSummary,
  GrantCallsAnswer,
  RequestForgetInput,
  RequestListAnswer,
  RequestListInput,
  RequestOpenInput,
  RequestProgressInput,
  RequestSettleInput,
  SessionRelayInput,
  SessionSendAnswer,
  SessionSendInput,
  StationHostInput,
  StationHostReceipt,
  StationLoadInput,
  CarriedLoadInput,
  CarriedLoadReceipt,
  StationLoadReceipt,
  StationReleaseInput,
  StationActionListing,
  StationChangeAuthor,
  StationHistoryInput,
  StationHistoryReceipt,
  StationSourceInput,
  StationSourceReceipt,
  UpdateRequestInput,
  UpdateSnapshotAnswer,
  UpdateStatusAnswer,
  StationTypesAnswer,
  ReportInput,
  ReportListing,
  ReportListInput,
  LogGroupListing,
  StationHealthListing,
  ReportReceipt,
  Launch,
  SessionAwaitAnswer,
  SessionAwaitInput,
  SessionMessagesAnswer,
  SessionRename,
  SessionIdentityAt,
  SessionMessagesInput,
  SessionRef,
  SessionPeerRef,
  SessionPeersAnswer,
  SessionMailAmongAnswer,
  SessionMailAmongInput,
  SessionAdoptInput,
  Tend,
} from "../../../../packages/tend/src/index"
import type { ManagedWorkScope } from "../stations/managed-work"
import type { StationMailRun } from "./session-mail"

import type { DeleteArchivedAnswer, SessionAskRequest, StationAskRequest, SessionDoubleAnswerInput, SessionWithdrawAskInput, SessionLanding, SessionLandingInput, SessionRevealInput, SpawnAnswer, StationLadder } from "../../../../packages/tend/src/handle"
import { ASK_PERSON_ONLY, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
export { sameJsonPaint, toJsonPaint }

const SAVED_CODE_STAYS_WITH_ITS_SESSION = "Saved code belongs to the session that saved it; station code only reads, with code.held, the saved code of a session it holds."

const paint = (value: unknown, what: string): unknown => {
  if (value === undefined) {
    throw new Error(`${what} is undefined — draw null to clear a slot.`)
  }
  try {
    JSON.stringify(value)
  } catch {
    throw new Error(`${what} cannot be carried as JSON — it contains a cycle.`)
  }
  return toJsonPaint(value, what)
}

export type SessionVerbs = {
  spawn(
    input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; conversation?: never; resting?: never; unlisted?: true }
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; resting: RestingConversationSpawnDetails; launch?: never; conversation?: never; unlisted?: true }
      | {
          displayName: string
          subtitle?: string
          refs?: SessionRef[]
          conversation: ConversationSpawnDetails
          launch?: never
          resting?: never
          unlisted?: true
        },
  ): Promise<SpawnAnswer>
  revive(id: string, options: SessionReviveOptions): Promise<void>
  move(id: string, stationId: string): Promise<void>
  adopt(input: SessionAdoptInput): Promise<void>
  gardenBoards: Tend["gardens"]["board"]
  draw(id: string, card: unknown): Promise<void>
  reveal(id: string, what: SessionRevealInput): Promise<void>
  ask(id: string, input: SessionAskRequest): Promise<SessionAsk>
  askForStation(id: string, input: StationAskRequest): Promise<SessionAsk>
  answerAsk(id: string, input: SessionDoubleAnswerInput): Promise<void>
  withdrawAsk(id: string, input: SessionWithdrawAskInput): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<DeleteArchivedAnswer>
  rename(id: string, rename: SessionRename): Promise<void>
  identity(id: string): Promise<SessionIdentityAt>
  show(id: string): Promise<void>
  keepAlive(id: string, keepAlive: boolean): Promise<void>
  pin(input: SessionPinInput): Promise<void>
  unpin(id: string): Promise<void>
  rest(id: string): Promise<void>
  send(input: SessionSendInput, running: StationMailRun): Promise<SessionSendAnswer>
  relay(input: SessionRelayInput, running: StationMailRun): Promise<SessionSendAnswer>
  messages(input?: SessionMessagesInput): Promise<SessionMessagesAnswer>
  withdrawMail(input: SessionMailWithdrawInput): Promise<SessionMailWithdrawAnswer>
  await(
    input: SessionAwaitInput,
    options?: { signal?: AbortSignal },
  ): Promise<SessionAwaitAnswer>
  openRequest(input: RequestOpenInput): Promise<{ id: string }>
  progressRequest(input: RequestProgressInput): Promise<void>
  settleRequest(input: RequestSettleInput): Promise<void>
  forgetRequest(input: RequestForgetInput): Promise<void>
  listRequests(input?: RequestListInput): Promise<RequestListAnswer>
  mintGrant?(input: GrantMintInput): Promise<GrantMintAnswer>
  revokeGrant?(input: GrantRevokeInput): Promise<void>
  grantCalls?(input?: GrantCallsInput): Promise<GrantCallsAnswer>
  permissionChecks?(input?: PermissionChecksInput): Promise<PermissionChecksAnswer>
  allowOnce?(input: PermissionAllowOnceInput): Promise<PermissionCheck>
  judgeCommand?(input: PermissionJudgeCommandInput): Promise<PermissionJudgment>
  prompt(input: ConversationPromptInput, running: StationMailRun): Promise<ConversationPromptAnswer>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  restart(id: string): Promise<void>
  abort(id: string): Promise<void>
  withdraw(input: ConversationWithdrawInput): Promise<ConversationWithdrawAnswer>
  recall(input: ConversationRecallInput): Promise<ConversationRecallAnswer>
  steer(input: ConversationSteerInput): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  transcript: ConversationTranscriptReader
  peers(ref: SessionPeerRef): Promise<SessionPeersAnswer>
  mailAmong(input: SessionMailAmongInput): Promise<SessionMailAmongAnswer>
  agentInfo(input: { id: string; program?: string }): Promise<ConversationAgentInfoAnswer>
  programs(input: { id: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
  landing(input: SessionLandingInput): Promise<SessionLanding>
  ladder(input: { stationId: string }): Promise<StationLadder | null>
  patchBoard(input: BoardPatchInput): Promise<BoardPatchAnswer>
  readBoard(input: BoardReadInput): Promise<BoardReadAnswer>
  boardComments: Tend["board"]["comments"]
}

export type MutationLease = {
  assertLive(): void
}

export class RetiredActivationError extends Error {
  readonly stationId: string
  constructor(stationId: string) {
    super(`The station "${stationId}" was reloaded; this handle belongs to a retired activation.`)
    this.stationId = stationId
  }
}

export const retiredActivationError = (stationId: string): RetiredActivationError =>
  new RetiredActivationError(stationId)

const notBuilt = (verb: string): Promise<never> =>
  Promise.reject(new Error(`The verb sessions.${verb} is not built yet.`))

const credentialsRefusing = (reason: string): Tend["credentials"] => {
  const refuse = (): never => { throw new Error(reason) }
  return { read: refuse, write: refuse }
}

const sessionVerbsNotBuilt: SessionVerbs = {
  spawn: () => notBuilt("spawn"),
  landing: () => notBuilt("landing"),
  ladder: () => notBuilt("ladder"),
  revive: () => notBuilt("revive"),
  move: () => notBuilt("move"),
  adopt: () => notBuilt("adopt"),
  gardenBoards: {
    read: () => Promise.reject(new Error("The read gardens.board.read is not built yet.")),
    propose: () => Promise.reject(new Error("The verb gardens.board.propose is not built yet.")),
    drop: () => Promise.reject(new Error("The verb gardens.board.drop is not built yet.")),
  },
  draw: () => notBuilt("draw"),
  reveal: () => notBuilt("reveal"),
  ask: () => notBuilt("ask"),
  askForStation: () => notBuilt("askForStation"),
  answerAsk: () => notBuilt("answerAsk"),
  withdrawAsk: () => notBuilt("withdrawAsk"),
  archive: () => notBuilt("archive"),
  restore: () => notBuilt("restore"),
  delete: () => notBuilt("delete"),
  deleteArchived: () => notBuilt("deleteArchived"),
  rename: () => notBuilt("rename"),
  identity: () => notBuilt("identity"),
  withdrawMail: () => notBuilt("withdrawMail"),
  show: () => notBuilt("show"),
  keepAlive: () => notBuilt("keepAlive"),
  pin: () => notBuilt("pin"),
  unpin: () => notBuilt("unpin"),
  rest: () => notBuilt("rest"),
  send: () => notBuilt("send"),
  relay: () => notBuilt("relay"),
  messages: () => notBuilt("messages"),
  await: () => notBuilt("await"),
  openRequest: () => Promise.reject(new Error("The verb requests.open is not built yet.")),
  progressRequest: () => Promise.reject(new Error("The verb requests.progress is not built yet.")),
  settleRequest: () => Promise.reject(new Error("The verb requests.settle is not built yet.")),
  forgetRequest: () => Promise.reject(new Error("The verb requests.forget is not built yet.")),
  listRequests: () => Promise.reject(new Error("The read requests.list is not built yet.")),
  prompt: () => notBuilt("prompt"),
  draft: () => notBuilt("draft"),
  fork: () => notBuilt("fork"),
  restart: () => notBuilt("restart"),
  abort: () => notBuilt("abort"),
  withdraw: () => notBuilt("withdraw"),
  recall: () => notBuilt("recall"),
  steer: () => notBuilt("steer"),
  respond: () => notBuilt("respond"),
  configure: () => notBuilt("configure"),
  transcript: () => notBuilt("transcript"),
  peers: () => notBuilt("peers"),
  mailAmong: () => notBuilt("mailAmong"),
  agentInfo: () => notBuilt("agentInfo"),
  programs: () => notBuilt("programs"),
  models: () => notBuilt("models"),
  patchBoard: () => Promise.reject(new Error("The verb board.patch is not built yet.")),
  readBoard: () => Promise.reject(new Error("The read board.read is not built yet.")),
  boardComments: {
    list: () => Promise.reject(new Error("The read board.comments.list is not built yet.")),
    draft: () => Promise.reject(new Error("The verb board.comments.draft is not built yet.")),
    send: () => Promise.reject(new Error("The verb board.comments.send is not built yet.")),
    reply: () => Promise.reject(new Error("The verb board.comments.reply is not built yet.")),
    resolve: () => Promise.reject(new Error("The verb board.comments.resolve is not built yet.")),
    clearResolved: () => Promise.reject(new Error("The verb board.comments.clearResolved is not built yet.")),
    delete: () => Promise.reject(new Error("The verb board.comments.delete is not built yet.")),
  },
}

export type SessionStart = AgentOverride & { readonly program: string }

export const startOn = <Input extends Parameters<SessionVerbs["spawn"]>[0]>(
  input: Input,
  start: SessionStart | undefined,
): Input =>
  start === undefined || input.conversation === undefined || input.conversation.program !== undefined
    ? input
    : { ...input, conversation: { ...input.conversation, program: start.program, ...(start.model === undefined ? {} : { model: start.model }), ...(start.effort === undefined ? {} : { thinkingLevel: start.effort }), ...(start.account === undefined ? {} : { account: start.account }) } }

export type StationReports = {
  file(stationId: string, input: ReportInput): Promise<ReportReceipt>
  list(input: ReportListInput): Promise<ReportListing>
}

export const makeTendHandle = (options: {
  stationId: string
  writer: StateWriter
  sessionVerbs?: SessionVerbs | ((lease: MutationLease) => SessionVerbs)
  revoked?: () => boolean
  managedWork?: ManagedWorkScope
  settings?: Readonly<Record<string, unknown>>
  credentials?: Tend["credentials"]
  loadStation?: (input: StationLoadInput | CarriedLoadInput, lease: MutationLease, actor?: StationChangeAuthor) => Promise<StationLoadReceipt | CarriedLoadReceipt>
  readStationSource?: (input: StationSourceInput) => Promise<StationSourceReceipt>
  readStationHistory?: (input: StationHistoryInput) => Promise<StationHistoryReceipt>
  readUpdateStatus?: () => Promise<UpdateStatusAnswer>
  requestUpdate?: (verb: "install" | "switch", input: UpdateRequestInput) => Promise<UpdateSnapshotAnswer>
  reports?: StationReports
  readLogGroups?: () => Promise<LogGroupListing>
  readStationHealth?: () => Promise<StationHealthListing>
  readStationTypes?: () => Promise<StationTypesAnswer>
  memory?: Tend["memory"]
  actor?: StationChangeAuthor
  running: StationMailRun
  hostStation?: (input: StationHostInput, lease: MutationLease) => Promise<StationHostReceipt>
  releaseStation?: (input: StationReleaseInput, lease: MutationLease) => Promise<void>
  listStationActions?: () => Promise<StationActionListing[]>
  readStationCalls?: (input: GrantCallsInput) => Promise<{ calls: StationCallSummary[]; next: string | null }>
  invokeOnBehalf?: (input: ActionInvokeInput) => Promise<unknown>
  checkOnBehalf?: (input: ActionInvokeInput) => Promise<ActionCheckAnswer>
  owned?: boolean
  start?: SessionStart
  isolate?: IsolateRunner
}): Tend => {
  const { stationId, writer } = options
  const assertReach = () => {
    if (options.owned === true) throw new Error("A session-owned station has no stations.* verbs; its owner hosts, loads and releases for it.")
  }
  const assertGrantIssuer = () => {
    if (options.owned === true || options.actor?.kind === "session") {
      throw new Error("Only trusted station code may mint or revoke session grants.")
    }
  }
  const manage: ManagedWorkScope["manage"] = start => options.managedWork === undefined
    ? Promise.reject(new Error("This handle has no activation owner for managed work."))
    : options.managedWork.manage(start)

  const assertLive = () => {
    if (options.revoked?.() === true) {
      throw retiredActivationError(stationId)
    }
  }
  const lease: MutationLease = { assertLive }
  const sessionVerbs =
    typeof options.sessionVerbs === "function"
      ? options.sessionVerbs(lease)
      : (options.sessionVerbs ?? sessionVerbsNotBuilt)

  const drawRegion = async (view: unknown): Promise<void> => {
    assertLive()
    const carried = view === null ? null : paint(view, "draw")
    await writer.writeIfChanged((document: StateDocument) => {
      lease.assertLive()
      const current = document.stations.find((station) => station.id === stationId)
      if (current === undefined) {
        throw new Error(`The station "${stationId}" is not on the board.`)
      }
      if (sameJsonPaint(current.draw, carried)) return undefined
      return {
        ...document,
        stations: document.stations.map((station) =>
          station.id === stationId ? { ...station, draw: carried } : station),
      }
    })
  }

  const credentialStore: Tend["credentials"] = options.owned === true
    ? credentialsRefusing("A session-owned station holds no credentials; its owner reads them.")
    : (options.credentials ?? credentialsRefusing("Credentials are unavailable on this daemon."))
  const credentials: Tend["credentials"] = {
    read: async (name) => {
      assertLive()
      return credentialStore.read(name)
    },
    write: async (name, value) => {
      assertLive()
      return credentialStore.write(name, value)
    },
  }

  const stations: Tend["stations"] = {
    load: (async (input: StationLoadInput | CarriedLoadInput) => {
      assertLive()
      assertReach()
      if (!options.loadStation) throw new Error("Station loading is unavailable on this daemon.")
      return options.loadStation(input, lease, options.actor)
    }) as Tend["stations"]["load"],
    source: async input => {
      assertLive()
      assertReach()
      if (!options.readStationSource) throw new Error("Station source reading is unavailable on this daemon.")
      return options.readStationSource(input)
    },
    models: async input => {
      assertLive()
      assertReach()
      return sessionVerbs.models(input)
    },
    ladder: async input => {
      assertLive()
      assertReach()
      return sessionVerbs.ladder(input)
    },
    history: async input => {
      assertLive()
      assertReach()
      if (!options.readStationHistory) throw new Error("Station history is unavailable on this daemon.")
      return options.readStationHistory(input)
    },
    health: async () => {
      assertLive()
      assertReach()
      if (!options.readStationHealth) throw new Error("Station health is not read on this daemon.")
      return options.readStationHealth()
    },
    types: async () => {
      assertLive()
      assertReach()
      if (!options.readStationTypes) throw new Error("Only the daemon on the computer that runs the Tend app installs station types.")
      return options.readStationTypes()
    },
    host: async input => {
      assertLive()
      assertReach()
      if (!options.hostStation) throw new Error("Station hosting is unavailable on this daemon.")
      return options.hostStation(input, lease)
    },
    release: async input => {
      assertLive()
      assertReach()
      if (!options.releaseStation) throw new Error("Station release is unavailable on this daemon.")
      return options.releaseStation(input, lease)
    },
    actions: async () => {
      assertLive()
      assertReach()
      if (!options.listStationActions) throw new Error("Station action listing is unavailable on this daemon.")
      return options.listStationActions()
    },
    calls: async (input = {}) => {
      assertLive()
      assertReach()
      if (!options.readStationCalls) throw new Error("The station-call journal is unavailable on this daemon.")
      return options.readStationCalls(input)
    },
  }

  const onBehalf = <T>(port: ((input: ActionInvokeInput) => Promise<T>) | undefined, input: ActionInvokeInput): Promise<T> => {
    assertLive()
    if (port === undefined) throw new Error(options.owned === true ? "A session-owned station cannot act for a session; its owner acts." : "Acting for a session is unavailable on this daemon.")
    if (options.actor?.kind === "session" && options.actor.id !== input.as) {
      throw new Error("An action an agent called acts only as that agent.")
    }
    return port(input)
  }

  const memoryOr = (): Tend["memory"] => {
    if (options.memory === undefined) throw new Error("This daemon does not read its machine's memory.")
    return options.memory
  }

  const actions: Tend["actions"] = {
    invoke: async (input) => onBehalf(options.invokeOnBehalf, input),
    check: async (input) => onBehalf(options.checkOnBehalf, input),
  }

  return {
    manage,
    isolate: {
      run: async (input) => {
        assertLive()
        const { isolate } = options
        if (isolate === undefined) throw new Error("This daemon runs no isolates.")
        return manage(() => {
          const running = isolate.start(input)
          return { result: running.answer, teardown: running.stop }
        })
      },
    },
    draw: drawRegion,
    actions,
    settings: Object.freeze({ ...(options.settings ?? {}) }),
    credentials,
    stations,
    contexts: stations,
    updates: {
      status: async () => {
        assertLive()
        if (!options.readUpdateStatus) throw new Error("Update status is unavailable on this daemon.")
        return options.readUpdateStatus()
      },
      install: async (input = {}) => {
        assertLive()
        if (!options.requestUpdate) throw new Error("Update status is unavailable on this daemon.")
        return options.requestUpdate("install", input)
      },
      switch: async (input = {}) => {
        assertLive()
        if (!options.requestUpdate) throw new Error("Update status is unavailable on this daemon.")
        return options.requestUpdate("switch", input)
      },
    },
    logs: {
      groups: async () => {
        assertLive()
        if (!options.readLogGroups) throw new Error("The log is not read on this daemon.")
        return options.readLogGroups()
      },
    },
    memory: {
      machines: async () => {
        assertLive()
        return memoryOr().machines()
      },
      ask: async (input) => {
        assertLive()
        return memoryOr().ask(input)
      },
      settle: async (input) => {
        assertLive()
        return memoryOr().settle(input)
      },
      withdraw: async (input) => {
        assertLive()
        return memoryOr().withdraw(input)
      },
      ahead: async (input) => {
        assertLive()
        return memoryOr().ahead(input)
      },
    },
    files: {
      give: async () => speakably("A session gives the person a file with files.give; station code gives none."),
    },
    code: {
      save: async () => speakably(SAVED_CODE_STAYS_WITH_ITS_SESSION),
      list: async () => speakably(SAVED_CODE_STAYS_WITH_ITS_SESSION),
      get: async () => speakably(SAVED_CODE_STAYS_WITH_ITS_SESSION),
      remove: async () => speakably(SAVED_CODE_STAYS_WITH_ITS_SESSION),
      run: async () => speakably(SAVED_CODE_STAYS_WITH_ITS_SESSION),
      held: async (input) => {
        assertLive()
        return heldCodeOf(writer.current(), options.stationId, input)
      },
      heldList: async (input) => {
        assertLive()
        return heldListingOf(writer.current(), options.stationId, input)
      },
    },
    reports: {
      file: async (input) => {
        assertLive()
        if (!options.reports) throw new Error("Reports are unavailable on this daemon.")
        return options.reports.file(options.stationId, decodeTendToolInput("reports.file", input) as ReportInput)
      },
      list: async (input) => {
        assertLive()
        if (!options.reports) throw new Error("Reports are unavailable on this daemon.")
        return options.reports.list(input === undefined ? {} : decodeTendToolInput("reports.list", input) as ReportListInput)
      },
    },
    requests: {
      open: async (input) => {
        assertLive()
        return sessionVerbs.openRequest(input)
      },
      progress: async (input) => {
        assertLive()
        return sessionVerbs.progressRequest(input)
      },
      settle: async (input) => {
        assertLive()
        return sessionVerbs.settleRequest(input)
      },
      forget: async (input) => {
        assertLive()
        return sessionVerbs.forgetRequest(input)
      },
      list: async (input) => {
        assertLive()
        return sessionVerbs.listRequests(input)
      },
    },
    grants: {
      mint: async (input) => {
        assertLive()
        assertGrantIssuer()
        if (sessionVerbs.mintGrant === undefined) throw new Error("Session grants are unavailable on this daemon.")
        return sessionVerbs.mintGrant(input)
      },
      revoke: async (input) => {
        assertLive()
        assertGrantIssuer()
        if (sessionVerbs.revokeGrant === undefined) throw new Error("Session grants are unavailable on this daemon.")
        return sessionVerbs.revokeGrant(input)
      },
      calls: async (input) => {
        assertLive()
        assertGrantIssuer()
        if (sessionVerbs.grantCalls === undefined) throw new Error("Session grants are unavailable on this daemon.")
        return sessionVerbs.grantCalls(input)
      },
    },
    permissions: {
      checks: async (input) => {
        assertLive()
        if (sessionVerbs.permissionChecks === undefined) throw new Error("The permission gate is unavailable on this daemon.")
        return sessionVerbs.permissionChecks(input)
      },
      allowOnce: async (input) => {
        assertLive()
        if (options.actor?.kind !== "user") throw new Error("Only the person allows a refused call once.")
        if (sessionVerbs.allowOnce === undefined) throw new Error("The permission gate is unavailable on this daemon.")
        return sessionVerbs.allowOnce(input)
      },
      judgeCommand: async (input) => {
        assertLive()
        if (sessionVerbs.judgeCommand === undefined) throw new Error("The permission gate is unavailable on this daemon.")
        return sessionVerbs.judgeCommand(input)
      },
    },
    board: {
      patch: async (input) => {
        assertLive()
        return sessionVerbs.patchBoard(input)
      },
      read: async (input) => {
        assertLive()
        return sessionVerbs.readBoard(input ?? {})
      },
      comments: {
        list: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.list(input ?? {})
        },
        draft: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.draft(input)
        },
        send: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.send(input)
        },
        reply: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.reply(input)
        },
        resolve: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.resolve(input)
        },
        clearResolved: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.clearResolved(input)
        },
        delete: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.delete(input)
        },
      },
    },
    gardens: {
      board: {
        read: async (input) => {
          assertLive()
          return sessionVerbs.gardenBoards.read(input)
        },
        propose: async (input) => {
          assertLive()
          return sessionVerbs.gardenBoards.propose(input)
        },
        drop: async (input) => {
          assertLive()
          return sessionVerbs.gardenBoards.drop(input)
        },
      },
    },
    sessions: {
      spawn: async (input) => {
        assertLive()
        return sessionVerbs.spawn(startOn(input, options.start))
      },
      landing: async (input) => {
        assertLive()
        return sessionVerbs.landing(input)
      },
      revive: async (id, options) => {
        assertLive()
        return sessionVerbs.revive(id, options)
      },
      move: async (id, stationId) => {
        assertLive()
        return sessionVerbs.move(id, stationId)
      },
      adopt: async (input) => {
        assertLive()
        return sessionVerbs.adopt(input)
      },
      draw: async (id, card) => {
        assertLive()
        return sessionVerbs.draw(id, card)
      },
      reveal: async (id, what) => {
        assertLive()
        return sessionVerbs.reveal(id, what)
      },
      ask: async (id, input) => {
        assertLive()
        return sessionVerbs.ask(id, input)
      },
      askForStation: async (id, input) => {
        assertLive()
        return sessionVerbs.askForStation(id, input)
      },
      answerAsk: async (id, input) => {
        assertLive()
        if (!("by" in input)) return speakably(ASK_PERSON_ONLY)
        return sessionVerbs.answerAsk(id, input)
      },
      withdrawAsk: async (id, input) => {
        assertLive()
        return sessionVerbs.withdrawAsk(id, input)
      },
      askOpen: async () => speakably("Only the person opens a sign-in page."),
      compact: async () => speakably("Only an agent compacts itself; a station compacts a session it holds with sessions.configure \"compact\"."),
      archive: async (id) => {
        assertLive()
        return sessionVerbs.archive(id)
      },
      restore: async (id) => {
        assertLive()
        return sessionVerbs.restore(id)
      },
      delete: async (id) => {
        assertLive()
        return sessionVerbs.delete(id)
      },
      deleteArchived: async () => {
        assertLive()
        return sessionVerbs.deleteArchived()
      },
      rename: async (id, identity) => {
        assertLive()
        return sessionVerbs.rename(id, identity)
      },
      identity: async (id) => {
        assertLive()
        return sessionVerbs.identity(id)
      },
      show: async (id) => {
        assertLive()
        return sessionVerbs.show(id)
      },
      keepAlive: async (id, keepAlive) => {
        assertLive()
        return sessionVerbs.keepAlive(id, keepAlive)
      },
      pin: async (input) => {
        assertLive()
        return sessionVerbs.pin(input)
      },
      unpin: async (id) => {
        assertLive()
        return sessionVerbs.unpin(id)
      },
      rest: async (id) => {
        assertLive()
        return sessionVerbs.rest(id)
      },
      send: async (input) => {
        assertLive()
        return sessionVerbs.send(input, options.running)
      },
      relay: async (input) => {
        assertLive()
        return sessionVerbs.relay(input, options.running)
      },
      messages: async (input) => {
        assertLive()
        return sessionVerbs.messages(input)
      },
      withdrawMail: async (input) => {
        assertLive()
        return sessionVerbs.withdrawMail(input)
      },
      prompt: async (input) => {
        assertLive()
        return sessionVerbs.prompt(input, options.running)
      },
      draft: async (input) => {
        assertLive()
        return sessionVerbs.draft(input)
      },
      fork: async (input) => {
        assertLive()
        return sessionVerbs.fork(input)
      },
      restart: async (id) => {
        assertLive()
        return sessionVerbs.restart(id)
      },
      abort: async (id) => {
        assertLive()
        return sessionVerbs.abort(id)
      },
      withdraw: async (input) => {
        assertLive()
        return sessionVerbs.withdraw(input)
      },
      recall: async (input) => {
        assertLive()
        return sessionVerbs.recall(input)
      },
      steer: async (input) => {
        assertLive()
        return sessionVerbs.steer(input)
      },
      respond: async (input) => {
        assertLive()
        return sessionVerbs.respond(input)
      },
      configure: async (input) => {
        assertLive()
        return sessionVerbs.configure(input)
      },
      transcript: (async (input: Parameters<ConversationTranscriptReader>[0]) => {
        assertLive()
        return sessionVerbs.transcript(input)
      }) as ConversationTranscriptReader,
      peers: async (ref) => {
        assertLive()
        return sessionVerbs.peers(ref)
      },
      mailAmong: async (input) => {
        assertLive()
        return sessionVerbs.mailAmong(input)
      },
      agentInfo: async (input) => {
        assertLive()
        return sessionVerbs.agentInfo(input)
      },
      programs: async (input) => {
        assertLive()
        return sessionVerbs.programs(input)
      },
      await: async (input) => {
        assertLive()
        return manage(() => {
          const cancellation = new AbortController()
          return {
            result: sessionVerbs.await(input, {
              signal: cancellation.signal,
            }),
            teardown: () => cancellation.abort(),
          }
        })
      },
    },
  }
}
