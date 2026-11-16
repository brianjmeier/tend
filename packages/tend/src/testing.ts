export { testClock, SECOND, MINUTE, HOUR, DAY, WEEK, type TestClock } from "../../protocol/src/test-clock"


import type {
  ActionCaller,
  AgentChoice,
  StationLadder,
  UsageLimit,
  StationRequest,
  ConversationConfigureInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationPromptAnswer,
  ConversationSteerInput,
  ConversationRecallAnswer,
  ConversationWithdrawAnswer,
  ConversationWithdrawInput,
  ConversationRecallInput,
  AgentProgram,
  ChildTransport,
  ProgramEffort,
  ConversationAnswer,
  ConversationAskRequest,
  ConversationEvent,
  ConversationGlance,
  ConversationItem,
  ConversationPart,
  ConversationRequest,
  ConversationSettingChange,
  ConversationSpawnDetails,
  RestingConversationSpawnDetails,
  SessionLanding,
  SessionLandingInput,
  MessageAuthor,
  MessageDelivery,
  SendDelivery,
  RelayedSpeaker,
  SendWhen,
  MessageTag,
  ReviveThen,
  SessionSendAnswer,
  RequestForgetInput,
  RequestListAnswer,
  RequestListInput,
  RequestOpenInput,
  RequestProgressInput,
  RequestSettleInput,
  SessionAsk,
  SessionDoubleAnswerInput,
  SessionPeerRef,
  SessionRef,
  SessionIdentityAt,
  SessionRename,
  UploadedFile,
} from "./index"
import { IdentityRevisionMoved } from "./identity-revision"
import { RunningNeedsSteer, TurnNotRunning } from "./turn-running"
import { modelValueOf } from "./agent-model"
import { MODEL_MISSING_WINDOW } from "./handle"
import { OWN_ACCOUNT } from "./program-accounts"
import { REQUEST_ID_PATTERN } from "./catalogue"
import {
  askedBy,
  decodeRequestForget,
  decodeRequestList,
  decodeRequestOpen,
  decodeRequestProgress,
  decodeRequestSettle,
  forgetRequest,
  openRequest,
  pendingFor,
  progressRequest,
  readableRequests,
  settleRequest,
  type RequestWorld,
} from "./request-rules"

/** An agent's call as the daemon stamps it, named by the callsign a test session is given. */
export const agentCaller = (
  sessionId: string,
  { stationId, refs }: { stationId: string; refs: readonly SessionPeerRef[] } = { stationId: "workers", refs: [] },
): Extract<ActionCaller, { kind: "agent" }> =>
  ({ kind: "agent", sessionId, callsign: `called-${sessionId}`, stationId, refs })

const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

/** One setting change as the code under test asked for it. */
export type TestConversationConfigure = ConversationSettingChange

/** One lane, with everything the code under test did to it. */
export type TestConversation = {
  id: string
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  /** Advanced by every rename that lands, as the daemon does. */
  identityRevision: number
  alive: boolean
  /** Spawned unlisted and not shown yet. */
  unlisted?: true
  /** Whether the daemon's idle release passes it over: what the spawn
   *  asked, until `keepAlive` changes it. */
  keepAlive: boolean
  /** The named ladder it walks, as `pin` set it and `unpin` cleared it. */
  pinned?: string
  /** The composer's unsent words, as the daemon keeps them. */
  draft?: string
  /** What the spawn asked for, verbatim. */
  details: ConversationSpawnDetails
  /** How the spawn began it: its program started, or recorded resting. */
  begins: "running" | "resting"
  /** The questions on the lane's board, as `StationProps` shows them. */
  asks: SessionAsk[]
  /** The glance the props answer — the test scripts it via settle/rest. */
  glance: ConversationGlance
  /** The spawn's first prompt carries no delivery; every sessions.prompt does. */
  prompts: (
    | { message: string; recall: null }
    | { message: string; attachments?: UploadedFile[]; delivery: MessageDelivery; recall: string | null }
  )[]
  sends: { body: string; to?: "user"; delivery: SendDelivery; when: SendWhen; requestId: string; tags?: MessageTag[]; said?: RelayedSpeaker }[]
  configures: TestConversationConfigure[]
  responses: { requestId: string; answer: ConversationAnswer }[]
  forks: { entryId: string }[]
  /** How many times the conversation started over. */
  restarts: number
  aborts: number
  /** What followed each revive that woke the lane, in order: a revive
   *  handing the turn to words sent next reads `words`; mail wakes it with
   *  `continue`, as the daemon does. */
  revives: ReviveThen[]
  /** The daemon's input admission counter: every prompt, response,
   *  session-directed send and revive advances it. */
  inputRevision: number
  /** Request ids a prompt was admitted under, with the words they carried. */
  promptRequests: Map<string, string>
}

/** A mark in the fake ledger keeping a rung out; one carrying a model
 *  keeps out only that model on its account. */
export type TestLadderMark = {
  program: string
  account: string
  window: string
  until: string | null
  reason: string | null
  model?: string
}

export type ConversationTestKitOptions = {
  /** The station's agent ladder, walked as the daemon walks it. */
  ladder?: { name: string; rungs: readonly AgentChoice[] }
}

export type ConversationTestKit = {
  /** Drop-in for the conversation half of `Tend["sessions"]` — spread it
   *  into whatever wider fake your harness already keeps. */
  sessions: {
    /** A `resting` spawn is recorded resting, its program not started:
     *  no prompt, no turn, until a revive. */
    spawn(input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; conversation: ConversationSpawnDetails; resting?: never; unlisted?: true }
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; resting: RestingConversationSpawnDetails; conversation?: never; unlisted?: true },
    ): Promise<{ id: string }>
    /** Where a spawn would start: the fake ladder never moves it, so the
     *  choice comes back as asked. */
    landing(input: SessionLandingInput): Promise<SessionLanding>
    /** The daemon's rename, on the lane: an omitted subtitle or refs is
     *  preserved, `null` clears, a value replaces; a moved
     *  `expectedIdentityRevision` is refused with `IdentityRevisionMoved`. */
    rename(id: string, rename: SessionRename): Promise<void>
    /** The lane's identity as it stands, with its identity revision. */
    identity(id: string): Promise<SessionIdentityAt>
    /** Lists a lane spawned unlisted. */
    show(id: string): Promise<void>
    /** Changes whether the daemon's idle release passes the lane over. */
    keepAlive(id: string, keepAlive: boolean): Promise<void>
    /** Records the ladder the lane is pinned to. */
    pin(input: { id: string; ladder: string }): Promise<void>
    /** Clears the lane's pin. */
    unpin(id: string): Promise<void>
    /** Rests the lane: its program stops, the lane stays, revivable. */
    rest(id: string): Promise<void>
    /** Replaces the lane's unsent composer words. */
    draft(input: { id: string; draft: string }): Promise<void>
    /** The daemon's mail: recorded on the lane, and a resting one is
     *  revived to hear it, exactly as `revive` would. Delivery and when are
     *  named every time, as the daemon requires; `when: "running"` queued
     *  is refused with `RunningNeedsSteer`, and to a lane whose turn is not
     *  running with `TurnNotRunning`; neither records anything. The answer is the delivery asked, since the fake
     *  program steers. */
    send(input: { id: string; body: string; to?: "user"; delivery: SendDelivery; when: SendWhen; requestId: string; tags?: MessageTag[] }): Promise<SessionSendAnswer>
    /** The daemon's relay: recorded on the lane as a send, with whose words
     *  they are beside it. */
    relay(input: { id: string; body: string; to?: "user"; delivery: SendDelivery; when: SendWhen; requestId: string; tags?: MessageTag[]; said: RelayedSpeaker }): Promise<SessionSendAnswer>
    /** The daemon's prompt: an exact `requestId` retry is a no-op, a changed
     *  one refused; `expectedInputRevision` refuses a moved revision. Answers
     *  what the daemon answers: a turn starts, or the words already went. */
    prompt(input: {
      id: string
      message: string
      attachments?: UploadedFile[]
      delivery: MessageDelivery
      recall: string | null
      requestId?: string
      expectedInputRevision?: number
    }): Promise<ConversationPromptAnswer>
    fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
    /** The daemon's start-over: the same lane stands on a fresh epoch,
     *  idle, its turn and questions dropped. */
    restart(id: string): Promise<void>
    abort(id: string): Promise<void>
    /** The daemon's withdraw: the fake lane delivers every prompt at once,
     *  so nothing is ever queued to take back. */
    withdraw(input: ConversationWithdrawInput): Promise<ConversationWithdrawAnswer>
    /** The daemon's recall: the fake lane answers every prompt at once, so
     *  it is a plain stop that takes nothing back. */
    recall(input: ConversationRecallInput): Promise<ConversationRecallAnswer>
    /** The daemon's steer: the fake lane delivers every prompt at once, so
     *  no message waits to be steered. */
    steer(input: ConversationSteerInput): Promise<void>
    respond(input: { id: string; requestId: string; answer: ConversationAnswer }): Promise<void>
    /** The daemon's answer to an ask for the person's double: only an ask
     *  an agent raised, answered `by` the session named. */
    answerAsk(id: string, input: SessionDoubleAnswerInput): Promise<void>
    configure(input: { id: string } & TestConversationConfigure): Promise<void>
    /** The daemon's revive: `then` is recorded in `revives`;
     *  `expectedInputRevision` refuses a moved revision. */
    revive(id: string, options: { then: ReviveThen; expectedInputRevision?: number }): Promise<void>
    archive(id: string): Promise<void>
    delete(id: string): Promise<void>
  }
  stations: {
    /** The ladder with the fake ledger's mark on each spent rung; `null`
     *  without a ladder. */
    ladder(input: { stationId: string }): Promise<StationLadder | null>
  }
  ladder: {
    /** Marks a rung spent in the fake ledger. */
    mark(mark: TestLadderMark): void
    /** The rung the lane runs on, or `null` off the ladder. */
    rungOf(id: string): AgentChoice | null
  }
  /** Scripts the lane's turn ending in a limit. An exhausted one marks the
   *  lane's rung (a model-missing one only its model) and moves the lane
   *  to the first free rung, which replays the failed prompt; with no rung
   *  free the lane holds, waiting for an agent. */
  limit(id: string, limit: UsageLimit): void
  /** Every lane spawned, in order, archived ones included. */
  conversations: TestConversation[]
  /** The lane, or a speakable miss. */
  get(id: string): TestConversation
  /** Scripts a turn's end: status idle, revision moved, patch applied. */
  settle(id: string, patch?: Partial<ConversationGlance>): void
  /** Scripts the lane to rest: alive false, status exited. */
  rest(id: string): void
  /** Exactly `StationProps.sessions` for the lanes still on the board. */
  props(): {
    id: string
    callsign: string
    machine: string
    displayName: string
    subtitle?: string
    refs?: SessionRef[]
    alive: boolean
    asks: readonly SessionAsk[]
    inputRevision: number
    identityRevision: number
    conversation: ConversationGlance
    unlisted?: true
  }[]
}

/** A fresh kit per test — deterministic ids, no time, no child processes. */
export const conversationTestKit = (options: ConversationTestKitOptions = {}): ConversationTestKit => {
  const lanes: TestConversation[] = []
  const onBoard = new Set<string>()
  const marks: TestLadderMark[] = []
  const rungs = options.ladder?.rungs ?? []
  const laneRungs = new Map<string, AgentChoice | null>()
  let spawned = 0

  const get = (id: string): TestConversation => {
    const lane = lanes.find((candidate) => candidate.id === id)
    if (lane === undefined || !onBoard.has(id)) {
      speakably(`The conversation "${id}" is not on the board.`)
    }
    return lane
  }

  const identityAtOf = (lane: TestConversation): SessionIdentityAt => ({
    identityRevision: lane.identityRevision,
    displayName: lane.displayName,
    subtitle: lane.subtitle ?? null,
    refs: (lane.refs ?? []).map((ref) => ({ ...ref })),
  })
  const identityOf = (lane: { subtitle?: string; refs?: SessionRef[] }) => ({
    ...(lane.subtitle === undefined ? {} : { subtitle: lane.subtitle }),
    ...(lane.refs === undefined ? {} : { refs: lane.refs.map((ref) => ({ ...ref })) }),
  })

  const requireLaneRevision = (id: string, lane: TestConversation, expectedInputRevision: number | undefined): void => {
    if (expectedInputRevision !== undefined && expectedInputRevision !== lane.inputRevision) {
      speakably(`The session "${id}" input revision changed; expected ${expectedInputRevision}, current ${lane.inputRevision}.`)
    }
  }
  const reviveLane = (lane: TestConversation, then: ReviveThen): void => {
    if (lane.alive) return
    lane.revives.push(then)
    lane.inputRevision += 1
    lane.alive = true
    lane.glance.epoch += 1
    lane.glance.status = "idle"
  }

  const mail = (id: string, message: TestConversation["sends"][number]): SessionSendAnswer => {
    if ((message as { delivery?: unknown }).delivery === undefined) {
      speakably('sessions.send needs delivery: "queue" or "steer"; there is no default.')
    }
    if ((message as { when?: unknown }).when === undefined) {
      speakably('sessions.send needs when: "now" or "running"; there is no default.')
    }
    if (!REQUEST_ID_PATTERN.test(message.requestId)) {
      speakably("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.")
    }
    const lane = get(id)
    if (lane.sends.some((sent) => sent.requestId === message.requestId)) return { delivery: message.delivery }
    if (message.when === "running" && message.delivery !== "steer") throw new RunningNeedsSteer(id, "queued")
    if (message.when === "running" && !(lane.alive && lane.glance.status === "running")) throw new TurnNotRunning(id)
    lane.sends.push(message)
    if (message.to === undefined) lane.inputRevision += 1
    reviveLane(lane, "continue")
    return { delivery: message.delivery }
  }

  const laneStatusOf = (isResting: boolean, prompt: string | undefined): ConversationGlance["status"] => {
    if (isResting) return "exited"
    return prompt === undefined ? "idle" : "running"
  }

  const routeOf = (details: ConversationSpawnDetails): string | undefined =>
    details.model === undefined
      ? undefined
      : modelValueOf(details.model)

  const markOf = (rung: AgentChoice, ledger: readonly TestLadderMark[]): TestLadderMark | undefined =>
    ledger.find((mark) => mark.program === rung.program && mark.account === (rung.account ?? OWN_ACCOUNT) &&
      (mark.model === undefined || (rung.model !== undefined && modelValueOf(rung.model) === mark.model)))

  const freeRung = (): AgentChoice | undefined => rungs.find((rung) => markOf(rung, marks) === undefined)

  const rungOf = (id: string): AgentChoice | null => {
    get(id)
    return laneRungs.get(id) ?? null
  }

  const holdUntilOf = (): string | null =>
    rungs.flatMap((rung) => markOf(rung, marks)?.until ?? []).sort()[0] ?? null

  const wear = (lane: TestConversation, rung: AgentChoice): void => {
    laneRungs.set(lane.id, rung)
    lane.glance.program = rung.program
    if (rung.model !== undefined) lane.glance.model = modelValueOf(rung.model)
    delete lane.glance.waitingForAgent
  }

  const hold = (lane: TestConversation): void => {
    lane.glance.status = "idle"
    lane.glance.waitingForAgent = { until: holdUntilOf() }
  }

  const landOnLadder = (lane: TestConversation): void => {
    if (options.ladder === undefined || lane.details.account !== undefined) return
    const rung = freeRung()
    if (rung === undefined) {
      hold(lane)
      return
    }
    lane.details = { ...lane.details, ...(rung.account === undefined ? {} : { account: rung.account }) }
    wear(lane, rung)
  }

  const limit = (id: string, usage: UsageLimit): void => {
    const lane = get(id)
    if (options.ladder === undefined) speakably("A scripted limit walks a ladder: give conversationTestKit({ ladder }).")
    lane.glance.revision += 1
    lane.glance.status = "idle"
    if (!usage.exhausted) return
    const current = rungOf(id)
    if (current !== null) {
      marks.push({
        program: current.program,
        account: current.account ?? OWN_ACCOUNT,
        window: usage.window,
        until: usage.resetsAt ?? null,
        reason: usage.reason ?? null,
        ...(usage.window === MODEL_MISSING_WINDOW && current.model !== undefined ? { model: modelValueOf(current.model) } : {}),
      })
    }
    const next = freeRung()
    if (next === undefined) {
      hold(lane)
      return
    }
    wear(lane, next)
    const failed = lane.prompts.at(-1)
    if (failed === undefined) return
    lane.prompts.push({ message: failed.message, recall: null })
    lane.glance.status = "running"
    lane.glance.revision += 1
  }

  const stationLadder = async (): Promise<StationLadder | null> => {
    if (options.ladder === undefined) return null
    return {
      name: options.ladder.name,
      rungs: rungs.map((rung) => {
        const mark = markOf(rung, marks)
        return {
          program: rung.program,
          account: rung.account ?? OWN_ACCOUNT,
          model: rung.model ?? null,
          spent: mark === undefined ? null : { window: mark.window, until: mark.until, reason: mark.reason },
        }
      }),
    }
  }

  const spawn = async (input: Parameters<ConversationTestKit["sessions"]["spawn"]>[0]) => {
    if (typeof input.displayName !== "string" || input.displayName === "") {
      speakably("A conversation needs a display name.")
    }
    if (input.subtitle !== undefined && typeof input.subtitle !== "string") {
      speakably("A conversation subtitle must be a string.")
    }
    if (input.refs !== undefined && !Array.isArray(input.refs)) {
      speakably("A conversation's refs must be an array.")
    }
    spawned += 1
    const id = `sess-test-${spawned}`
    const isResting = input.resting !== undefined
    const details: ConversationSpawnDetails = input.resting ?? input.conversation
    const route = routeOf(details)
    lanes.push({
      id,
      displayName: input.displayName,
      ...identityOf(input),
      alive: !isResting,
      ...(input.unlisted === undefined ? {} : { unlisted: input.unlisted }),
      keepAlive: details.keepAlive,
      details,
      begins: isResting ? "resting" : "running",
      asks: [],
      glance: {
        program: "test",
        status: laneStatusOf(isResting, details.prompt),
        revision: details.prompt === undefined ? 0 : 1,
        epoch: 1,
        pendingRequests: 0,
        asks: { waiting: 0, open: 0 },
        ...(route === undefined ? {} : { model: route }),
      },
      prompts:
        details.prompt === undefined
          ? []
          : [{ message: details.prompt, recall: null }],
      sends: [],
      configures: [],
      responses: [],
      forks: [],
      restarts: 0,
      aborts: 0,
      revives: [],
      inputRevision: 0,
      identityRevision: 0,
      promptRequests: new Map(),
    })
    onBoard.add(id)
    if (!isResting) landOnLadder(get(id))
    return { id }
  }

  return {
    sessions: {
      spawn,
      landing: async ({ program, model, thinkingLevel }) => ({
        program,
        ...(model === undefined ? {} : { model }),
        ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
      }),
      identity: async (id) => identityAtOf(get(id)),
      rename: async (id, identity) => {
        const lane = get(id)
        if (identity.expectedIdentityRevision !== lane.identityRevision) {
          throw new IdentityRevisionMoved(id, identity.expectedIdentityRevision, identityAtOf(lane))
        }
        lane.identityRevision += 1
        lane.displayName = identity.displayName
        if (identity.subtitle === null) delete lane.subtitle
        if (typeof identity.subtitle === "string") lane.subtitle = identity.subtitle
        if (identity.refs === undefined) return
        const refs = identity.refs === null ? [] : identity.refs
        if (refs.length === 0) delete lane.refs
        else lane.refs = refs.map((ref) => ({ ...ref }))
      },
      prompt: async ({ id, requestId, expectedInputRevision, ...rest }) => {
        const lane = get(id)
        if ((rest as { delivery?: unknown }).delivery === undefined) {
          speakably('sessions.prompt needs delivery: "queue" or "steer"; there is no default.')
        }
        if (!lane.alive) speakably(`The conversation "${id}" is resting.`)
        const words = JSON.stringify(rest)
        const previous = requestId === undefined ? undefined : lane.promptRequests.get(requestId)
        if (previous !== undefined) {
          if (previous !== words) speakably("The sessions.prompt request changed on retry.")
          return { turn: "repeated" }
        }
        requireLaneRevision(id, lane, expectedInputRevision)
        if (requestId !== undefined) lane.promptRequests.set(requestId, words)
        lane.inputRevision += 1
        lane.prompts.push(rest)
        lane.glance.status = "running"
        lane.glance.revision += 1
        return { turn: "started" }
      },
      send: async ({ id, ...message }) => mail(id, message),
      relay: async ({ id, ...message }) => mail(id, message),
      fork: async ({ id, entryId }) => {
        const lane = get(id)
        if (!lane.alive) speakably(`The conversation "${id}" is resting.`)
        lane.forks.push({ entryId })
        const { prompt: _initialPrompt, ...details } = lane.details
        const branch = await spawn({ displayName: lane.displayName, ...identityOf(lane),
          ...(lane.unlisted === undefined ? {} : { unlisted: lane.unlisted }), conversation: details })
        get(branch.id).glance = { ...lane.glance, epoch: 1, revision: 0, status: "idle", pendingRequests: 0 }
        return { cancelled: false, text: "", id: branch.id }
      },
      restart: async (id) => {
        const lane = get(id)
        lane.restarts += 1
        lane.inputRevision += 1
        lane.alive = true
        lane.glance = { ...lane.glance, epoch: lane.glance.epoch + 1, status: "idle", pendingRequests: 0 }
      },
      abort: async (id) => {
        const lane = get(id)
        lane.aborts += 1
        lane.glance.status = "idle"
      },
      withdraw: async ({ id }) => {
        get(id)
        return { withdrawn: [] }
      },
      recall: async ({ id }) => {
        const lane = get(id)
        lane.aborts += 1
        lane.glance.status = "idle"
        return { stopping: true, withdrawn: [] }
      },
      steer: async ({ id }) => {
        get(id)
        throw new Error("That message is no longer waiting; it may have been sent already.")
      },
      respond: async ({ id, requestId, answer }) => {
        const lane = get(id)
        lane.responses.push({ requestId, answer })
        lane.inputRevision += 1
        lane.glance.pendingRequests = Math.max(
          0,
          lane.glance.pendingRequests - 1,
        )
        if (lane.glance.pendingRequests === 0) lane.glance.status = "running"
      },
      answerAsk: async (id, input) => {
        const lane = get(id)
        const index = lane.asks.findIndex((candidate) => candidate.id === input.ask)
        if (index === -1) speakably("That question is no longer open.")
        const ask = lane.asks[index]!
        if (ask.raisedBy.kind !== "agent") speakably("Only the person answers this question.")
        lane.asks.splice(index, 1, { ...ask, answer: { at: "2026-01-01T00:00:00.000Z", by: { ...input.by, name: input.by.sessionId }, values: input.values, delivery: { kind: "delivered", at: "2026-01-01T00:00:00.000Z" } } })
      },
      configure: async ({ id, ...change }) => {
        const lane = get(id)
        lane.configures.push(change)
        if (change.setting === "model" && typeof change.value === "string") {
          lane.glance.model = change.value
        }
      },
      revive: async (id, options) => {
        const lane = get(id)
        requireLaneRevision(id, lane, options.expectedInputRevision)
        reviveLane(lane, options.then)
      },
      archive: async (id) => {
        get(id)
        onBoard.delete(id)
      },
      delete: async (id) => {
        const lane = lanes.find((candidate) => candidate.id === id)
        if (lane === undefined) speakably(`No conversation "${id}" was spawned.`)
        lane.alive = false
        lane.glance.status = "exited"
        onBoard.delete(id)
      },
      show: async (id) => {
        delete get(id).unlisted
      },
      keepAlive: async (id, keepAlive) => {
        get(id).keepAlive = keepAlive
      },
      pin: async ({ id, ladder }) => {
        get(id).pinned = ladder
      },
      unpin: async (id) => {
        delete get(id).pinned
      },
      rest: async (id) => {
        const lane = get(id)
        lane.alive = false
        lane.glance.status = "exited"
      },
      draft: async ({ id, draft }) => {
        get(id).draft = draft
      },
    },
    stations: { ladder: stationLadder },
    ladder: {
      mark: (mark) => { marks.push(mark) },
      rungOf,
    },
    limit,
    conversations: lanes,
    get,
    settle: (id, patch = {}) => {
      const lane = get(id)
      lane.glance = {
        ...lane.glance,
        status: "idle",
        revision: lane.glance.revision + 1,
        pendingRequests: 0,
        ...patch,
      }
    },
    rest: (id) => {
      const lane = get(id)
      lane.alive = false
      lane.glance.status = "exited"
      lane.glance.pendingRequests = 0
    },
    props: () =>
      lanes
        .filter((lane) => onBoard.has(lane.id))
        .map((lane) => ({
          id: lane.id,
          callsign: `called-${lane.id}`,
          machine: "local",
          displayName: lane.displayName,
          ...identityOf(lane),
          alive: lane.alive,
          asks: lane.asks,
          inputRevision: lane.inputRevision,
          identityRevision: lane.identityRevision,
          conversation: { ...lane.glance, asks: { waiting: lane.asks.filter((ask) => ask.answer === null && ask.wait.waits).length, open: lane.asks.filter((ask) => ask.answer === null).length } },
          ...(lane.unlisted === undefined ? {} : { unlisted: lane.unlisted }),
        })),
  }
}


/** `tend.requests`, as one station holds it. */
export type TestRequestVerbs = {
  open(input: RequestOpenInput): Promise<{ id: string }>
  progress(input: RequestProgressInput): Promise<void>
  settle(input: RequestSettleInput): Promise<void>
  forget(input: RequestForgetInput): Promise<void>
  list(input?: RequestListInput): Promise<RequestListAnswer>
}

export type RequestTestKit = {
  /** `tend.requests` in one station's voice: every open is stamped as that
   *  station, exactly as the daemon stamps a station's handle. */
  handle(stationId: string): TestRequestVerbs
  /** `tend.requests` in the person's hand — the app, or `tend call`. */
  person(): TestRequestVerbs
  /** Exactly the `ctx.requests` and `ctx.asked` hosting hands that station:
   *  what still waits for it, and what it opened, oldest first. */
  props(stationId: string): { requests: StationRequest[]; asked: StationRequest[] }
  /** Every request standing, in commit order. */
  readonly standing: readonly StationRequest[]
}

/** A fresh request kit per test — the daemon's own rules for requests
 *  (`request-rules.ts`, the functions the daemon applies at its commit),
 *  over an array: the same key and body answer what stands, only the
 *  receiver or the person settles and only once, only the sender forgets
 *  an answer and the person forgets any, every bound, pattern and JSON
 *  check, and (given `stations`) a request reaches only a station the kit
 *  holds. */
export const requestTestKit = (options: {
  readonly stations?: readonly string[]
  readonly now?: () => string
} = {}): RequestTestKit => {
  let standing: StationRequest[] = []
  const now = options.now ?? (() => new Date(0).toISOString())
  let minted = 0
  const copy = (request: StationRequest): StationRequest => structuredClone(request)
  const held = (stationId: string) => options.stations === undefined || options.stations.includes(stationId)
  const world: RequestWorld = {
    holdsStation: held,
    holdingStationOf: () => undefined,
    senderGone: (from) => from.kind === "station" && !held(from.stationId),
  }
  const verbsOf = (author: MessageAuthor): TestRequestVerbs => ({
    open: async (input) => {
      const call = decodeRequestOpen(input)
      const id = call.id ?? `req-test-${++minted}`
      standing = openRequest(standing, { ...call, id }, author, world, (request) => request, now()) ?? standing
      return { id }
    },
    progress: async (input) => {
      standing = progressRequest(standing, decodeRequestProgress(input), author, world) ?? standing
    },
    settle: async (input) => {
      standing = settleRequest(standing, decodeRequestSettle(input), author, world, now())
    },
    forget: async (input) => {
      standing = forgetRequest(standing, decodeRequestForget(input).id, author) ?? standing
    },
    list: async (input) => ({
      requests: readableRequests(standing, decodeRequestList(input), author, world).map(copy),
    }),
  })

  return {
    handle: (stationId) => verbsOf({ kind: "station", stationId }),
    person: () => verbsOf({ kind: "user" }),
    props: (stationId) => ({
      requests: pendingFor(standing, stationId).map(copy),
      asked: askedBy(standing, stationId).map(copy),
    }),
    get standing() {
      return standing.map(copy)
    },
  }
}


const FAKE_AGENT_SCRIPT = `// The fake agent: a deterministic child that speaks a wire deliberately
// unlike pi's, far enough for Tend's conversation machinery to be proven
// against a second program. Argv: --session <file> [--old] [--mute] [--deaf] [--quiet-boot] [--refuse-compact] [--compact-later]
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { createInterface } from "node:readline"

const argv = process.argv.slice(2)
const flag = (name) => { const at = argv.indexOf(name); return at === -1 ? undefined : argv[at + 1] }
let session = flag("--session")
const incarnation = flag("--incarnation")
if (session === undefined || incarnation === undefined) { process.stderr.write("fake-agent: --session <file> and --incarnation <id> are required\\n"); process.exit(64) }
const old = argv.includes("--old")
const mute = argv.includes("--mute")
const deaf = argv.includes("--deaf")
const emit = (frame) => process.stdout.write(JSON.stringify(frame) + "\\n")

let lines = existsSync(session)
  ? readFileSync(session, "utf8").split("\\n").filter((line) => line !== "").map((line) => JSON.parse(line))
  : []
// Cursors only ever grow, across forks and revives alike: the next is one
// past the largest on file, never the count.
let counter = lines.reduce((largest, entry) => Math.max(largest, entry.n), 0)
let forks = 0
let model = "fake-1"
let permissionMode = "ask"
let busy = false
let pending = null
const queued = []
const options = [{ value: "fake-1", label: "Fake 1" }, { value: "fake-2", label: "Fake 2" }]
const permissionModes = [{ value: "ask", label: "Ask first" }, { value: "careful", label: "Ask, and explain" }]
// The verdicts, refusal first, two of them past a glance row and sharing
// their clipped head — so their labels read alike and only the distinct
// value tells them apart, and an answer must name a verdict.
const verdicts = [
  { value: "refuse", label: "Refuse" },
  { value: "permit", label: "Permit this request, and every request like it for the rest of this conversation, without asking again — the fake agent remembers this decision for one." },
  { value: "permit-always", label: "Permit this request, and every request like it for the rest of this conversation, without asking again — the fake agent remembers this decision for always." },
]
const chips = () => [{ label: "wearing", value: model }]
const leafWords = (leaf) => {
  if (leaf === null || typeof leaf !== "object") return ""
  if (leaf.kind === "text") return leaf.text
  if (leaf.kind === "choices") return leaf.values.join("+")
  return String(leaf.value)
}
const record = (who, parts) => {
  counter += 1
  const entry = { n: counter, who, parts }
  lines.push(entry)
  appendFileSync(session, JSON.stringify(entry) + "\\n")
  emit({ line: { who, parts }, at: String(counter) })
  return String(counter)
}
const describe = (id) => emit({
  me: {
    label: "fake agent",
    settings: [{ id: "model", label: "Model", kind: "choice", value: model, worn: true, options },
      { id: "permissionMode", label: "Permissions", kind: "choice", value: permissionMode, worn: true, options: permissionModes },
      { id: "compact", label: "Compact", kind: "action" },
      { id: "fork", label: "Branch before a line", kind: "action" }],
    commands: [{ id: "compact", label: "Compact the conversation" }],
    chips: chips(),
  },
  ...(id === undefined ? {} : { id }),
})
const settle = () => {
  busy = false
  emit({ hand: null })
  emit({ turn: "done", at: String(counter) })
  emit({ is: "free" })
  const next = queued.shift()
  if (next !== undefined) turn(next.message)
}
const turn = (text) => {
  /* Cues are read from the message's last line: history a message carries
     ahead of the person's words scripts nothing. The echo is the whole message. */
  const cue = text.split("\\n").at(-1) ?? ""
  busy = true
  if (cue.includes("stall-silently")) return
  emit({ is: "busy" })
  emit({ hand: "thinking" })
  record("user", [{ kind: "text", text }])
  if (cue.includes("quit")) { process.stderr.write("fake agent quit\\n"); process.exit(3) }
  if (cue.includes("sleep") || cue.includes("ponder")) return
  const ask = (shape) => {
    pending = "q" + String(counter)
    emit({ ask: { id: pending, message: text, detail: { text }, ...shape } })
  }
  if (cue.includes("ask me")) return ask({ kind: "permission", title: "May I?", options: verdicts, lean: "permit" })
  if (cue.includes("ask both")) return ask({ kind: "questions", title: "Two things", questions: [
    { id: "scope", kind: "select", title: "Which scope?", options: [{ value: "dashboard", label: "Dashboard" }, { value: "shared", label: "Shared" }] },
    { id: "why", kind: "text", title: "Why?", placeholder: "Because" },
  ] })
  if (cue.includes("choose many")) return ask({ kind: "select", title: "Which lanes?", multiple: true, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] })
  if (cue.includes("choose")) return ask({ kind: "select", title: "Which?", options: [{ value: "a", label: "Apples" }, { value: "b", label: "Bananas" }], allowFreeform: true })
  if (cue.includes("write")) return ask({ kind: "text", title: "Say it", placeholder: "Your words" })
  if (cue.includes("whisper")) return ask({ kind: "secret", title: "The code", open: "https://example.test/sign-in" })
  if (cue.includes("mumble")) return emit({ paint: { part: 0, open: { kind: "text", text: "Starting" } } })
  emit({ paint: { part: 0, open: { kind: "thinking", text: "" } } })
  emit({ paint: { part: 0, add: "hm" } })
  emit({ paint: { part: 0, close: true } })
  emit({ paint: { part: 1, open: { kind: "text", text: "" } } })
  emit({ paint: { part: 1, add: "You said: " } })
  emit({ paint: { part: 1, add: text } })
  emit({ paint: { part: 1, close: true } })
  emit({ paint: { part: 7, add: "never opened" } })
  record("agent", [{ kind: "thinking", text: "hm" }, { kind: "text", text: "You said: " + text }])
  settle()
}
const answered = (verdict) => {
  const question = pending
  pending = null
  emit({ asked: question })
  record("agent", [{ kind: "text", text: verdict }])
  settle()
}

const handle = (frame) => {
  if (typeof frame !== "object" || frame === null || typeof frame.id !== "string") return
  const id = frame.id
  if (mute || (deaf && frame.do !== "who")) return
  const ok = () => emit({ ok: id })
  const no = (why) => emit({ no: id, why })
  switch (frame.do) {
    case "who":
      if (old) return no("This fake agent predates who.")
      describe(id)
      return ok()
    case "say":
      if (typeof frame.text !== "string") return no("say needs text.")
      if (busy && frame.mode !== "later" && frame.mode !== "now") return no("The fake agent is mid-turn; wait for it to settle or send it later.")
      ok()
      if (busy) { queued.push({ mode: frame.mode, message: frame.text }); emit({ queue: queued }); return }
      return turn(frame.text)
    case "withdraw": {
      const taken = queued.splice(0)
      emit({ queue: queued })
      return emit({ withdrawn: id, messages: taken.map((entry) => entry.message) })
    }
    case "stop":
      ok()
      if (pending !== null) return answered("(cancelled)")
      if (busy) { record("agent", [{ kind: "text", text: "(stopped)" }]); settle() }
      return
    case "answer":
      if (pending === null || frame.ask !== pending) return no("No question " + JSON.stringify(frame.ask) + " is pending.")
      ok()
      if (frame.cancel === true) return answered("(cancelled)")
      if (Array.isArray(frame.choices)) return answered("You chose: " + frame.choices.join(", ") + " about " + String(frame.about?.text))
      if (Array.isArray(frame.answers)) return answered("You answered: " + frame.answers.map((entry) => String(entry.questionId) + "=" + leafWords(entry.answer)).join("; "))
      if (typeof frame.text === "string") return answered("You wrote: " + frame.text)
      return answered("You chose: " + String(frame.choice) + " about " + String(frame.about?.text))
    case "set":
      if (frame.key === "model") {
        if (!options.some((option) => option.value === frame.value)) return no("The fake agent has no model " + JSON.stringify(frame.value) + ".")
        model = frame.value
        ok()
        emit({ facts: chips() })
        return describe()
      }
      if (frame.key === "permissionMode") {
        if (!permissionModes.some((option) => option.value === frame.value)) return no("The fake agent has no permission mode " + JSON.stringify(frame.value) + ".")
        permissionMode = frame.value
        ok()
        return describe()
      }
      if (frame.key === "compact") {
        if (argv.includes("--refuse-compact")) return no("Nothing to compact (session too small)")
        ok()
        if (argv.includes("--compact-later")) {
          busy = true
          emit({ is: "busy" })
          setTimeout(() => {
            record("note", [{ kind: "note", text: "compacted", note: "compaction" }])
            settle()
          }, 300)
          return
        }
        emit({ is: "free", doing: "compacting" })
        record("note", [{ kind: "note", text: "compacted", note: "compaction" }])
        emit({ turn: "done", at: String(counter) })
        return emit({ is: "free" })
      }
      if (frame.key === "fork") {
        // The reserved fork action: its value is the cursor of a user line;
        // the conversation continues in a new file holding what came before
        // it, and the file is spoken as the thing to remember.
        if (busy) return no("The fake agent is mid-turn; it branches only at rest.")
        const at = Number(frame.value)
        if (!lines.some((entry) => entry.n === at && entry.who === "user")) return no("The fake agent has no user line " + JSON.stringify(frame.value) + " to branch before.")
        forks += 1
        const next = session.replace(/(-fork-[^/]+)?\\.jsonl$/, "") + "-fork-" + encodeURIComponent(incarnation) + "-" + String(forks) + ".jsonl"
        lines = lines.filter((entry) => entry.n < at)
        writeFileSync(next, lines.map((entry) => JSON.stringify(entry) + "\\n").join(""))
        session = next
        emit({ remember: { session } })
        return ok()
      }
      return no("The fake agent has no setting " + JSON.stringify(frame.key) + ".")
    case "log": {
      const from = typeof frame.from === "string" ? Number(frame.from) : 0
      const page = lines.filter((entry) => entry.n > from).slice(0, 2)
      ok()
      return emit({ log: page.map((entry) => ({ line: { who: entry.who, parts: entry.parts }, at: String(entry.n) })),
        ...(lines.some((entry) => entry.n > (page.at(-1)?.n ?? from)) ? { more: String(page.at(-1)?.n ?? from) } : {}), id })
    }
    default:
      return no("The fake agent does not do " + JSON.stringify(frame.do) + ".")
  }
}

if (!argv.includes("--quiet-boot")) {
  emit({ weather: "fine" })
  emit({ remember: { session } })
  emit({ is: "free" })
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on("line", (line) => {
  let frame
  try { frame = JSON.parse(line) } catch { return }
  handle(frame)
})
input.on("close", () => process.exit(0))
`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The file the fake agent opens: the one it last asked Tend to remember,
 *  by its NAME inside the state directory (a fork moved it to a file beside
 *  the first; the directory itself is Tend's and may have moved), else the
 *  directory's own `fake-agent.jsonl`. */
export const fakeSessionFileOf = (stateDir: string, resume?: unknown): string => {
  const named = isRecord(resume) && typeof resume.session === "string" ? resume.session : undefined
  const name = named?.slice(named.lastIndexOf("/") + 1)
  const usable = name !== undefined && name !== "" && name !== "." && name !== ".."
  return usable ? `${stateDir}/${name}` : `${stateDir}/fake-agent.jsonl`
}

const FAKE_ITEM_ROLES = new Set(["user", "agent", "tool", "note"])
const FAKE_ASK_KINDS = new Set(["select", "permission", "text", "secret", "questions"])

const itemOf = (value: unknown): ConversationItem | undefined => {
  if (!isRecord(value) || typeof value.who !== "string" || !FAKE_ITEM_ROLES.has(value.who) || !Array.isArray(value.parts)) return undefined
  return { role: value.who as ConversationItem["role"], parts: value.parts as ConversationPart[] }
}

type FakeMemo = { readonly open: readonly number[] }

const fakeDecode: ChildTransport["decode"] = (frame, memo) => {
  const open = isRecord(memo) && Array.isArray(memo.open) ? (memo as FakeMemo).open : []
  const keep = { events: [] as ConversationEvent[], memo: { open } }
  if (!isRecord(frame)) return keep
  const one = (event: ConversationEvent, nextOpen: readonly number[] = open) => ({ events: [event], memo: { open: nextOpen } })
  if (typeof frame.ok === "string") return one({ kind: "accepted", commandId: frame.ok })
  if (typeof frame.no === "string") return one({ kind: "refused", commandId: frame.no, message: typeof frame.why === "string" ? frame.why : "refused" })
  if (typeof frame.withdrawn === "string" && Array.isArray(frame.messages)) {
    return one({ kind: "withdrawn", commandId: frame.withdrawn, messages: frame.messages.filter((message): message is string => typeof message === "string") })
  }
  if (frame.is === "busy") return one({ kind: "status", status: "running" })
  if (frame.is === "free") return one({ kind: "status", status: "idle", ...(typeof frame.doing === "string" ? { busy: frame.doing } : {}) })
  if (frame.turn === "done") return one({ kind: "settled", ...(typeof frame.at === "string" ? { cursor: frame.at } : {}) })
  if ("line" in frame) {
    const item = itemOf(frame.line)
    return item === undefined ? keep : one({ kind: "item", item, ...(typeof frame.at === "string" ? { cursor: frame.at } : {}) })
  }
  if (isRecord(frame.paint) && typeof frame.paint.part === "number") {
    const part = frame.paint.part
    if (isRecord(frame.paint.open)) {
      return one({ kind: "delta", delta: { part, op: "open", body: frame.paint.open as ConversationPart } }, [...open.filter(index => index !== part), part])
    }
    if (!open.includes(part)) return keep
    if (typeof frame.paint.add === "string") return one({ kind: "delta", delta: { part, op: "append", text: frame.paint.add } })
    if (frame.paint.close === true) return one({ kind: "delta", delta: { part, op: "close" } }, open.filter(index => index !== part))
    return keep
  }
  if (isRecord(frame.ask) && typeof frame.ask.id === "string") {
    const { id, kind, ...rest } = frame.ask
    if (typeof kind !== "string" || !FAKE_ASK_KINDS.has(kind)) return keep
    return one({ kind: "request", ask: { requestId: id, kind: kind as ConversationAskRequest["kind"], ...(rest as object) } })
  }
  if (typeof frame.asked === "string") return one({ kind: "answered", requestId: frame.asked })
  if ("hand" in frame) return one({ kind: "statusLine", text: typeof frame.hand === "string" ? frame.hand : null })
  if (Array.isArray(frame.facts)) return one({ kind: "chips", chips: frame.facts as { label: string; value: string }[] })
  if (Array.isArray(frame.queue)) {
    return one({ kind: "queue", queued: (frame.queue as { mode: string; message: string }[]).map(entry => ({ delivery: entry.mode === "now" ? "steer" : "queue", message: entry.message })) })
  }
  if (isRecord(frame.me)) return one({ kind: "described", program: frame.me, ...(typeof frame.id === "string" ? { commandId: frame.id } : {}) })
  if (Array.isArray(frame.log) && typeof frame.id === "string") {
    const items = frame.log.flatMap((entry: unknown) => {
      if (!isRecord(entry) || typeof entry.at !== "string") return []
      const item = itemOf(entry.line)
      return item === undefined ? [] : [{ item, cursor: entry.at }]
    })
    return one({ kind: "history", items, commandId: frame.id, ...(typeof frame.more === "string" ? { next: frame.more } : {}) })
  }
  if ("remember" in frame) return one({ kind: "resume", resume: frame.remember })
  return keep
}

const fakeAnswerFrame = (answer: ConversationAnswer): Record<string, unknown> => {
  if (answer.kind === "choice") return { choice: answer.value }
  if (answer.kind === "choices") return { choices: [...answer.values] }
  if (answer.kind === "text") return { text: answer.text }
  if (answer.kind === "answers") return { answers: answer.answers.map(entry => ({ questionId: entry.questionId, answer: entry.answer })) }
  return { cancel: true }
}

const FAKE_MODE_OF: Readonly<Record<MessageDelivery, string>> = { queue: "later", steer: "now" }

const fakeEncode: ChildTransport["encode"] = (request, { commandId }) => {
  switch (request.kind) {
    case "prompt": {
      const attachments = (request.attachments ?? []).map(file => file.name).join(", ")
      return [{ do: "say", id: commandId, text: attachments === "" ? request.message : `${request.message} [${attachments}]`,
        ...(request.delivery === "start" ? {} : { mode: FAKE_MODE_OF[request.delivery] }) }]
    }
    case "abort": return [{ do: "stop", id: commandId }]
    case "withdraw": return [{ do: "withdraw", id: commandId }]
    case "respond":
      return [{ do: "answer", id: commandId, ask: request.requestId, about: request.detail, ...fakeAnswerFrame(request.answer) }]
    case "configure": return [{ do: "set", id: commandId, key: request.setting, value: request.value }]
    case "describe": return [{ do: "who", id: commandId }]
    case "history": return [{ do: "log", id: commandId, ...(request.cursor === undefined ? {} : { from: request.cursor }) }]
    case "probe": return fakeEncode(request.probe, { commandId })
  }
}

/** The fake agent's transport alone — for a test that drives `encode` and
 *  `decode` by hand. Pure: the same frame and memo always answer the same
 *  events and memo. */
export const fakeAgentTransport = (deliveries: readonly MessageDelivery[] = ["queue"]): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  deliveries,
  promptLimits: { attachments: 8, images: 4 },
  probe: [{ kind: "describe" as const }] as const,
  memo0: { open: [] },
  transcript: {
    file: fakeSessionFileOf,
    select: (lines: readonly unknown[], page: { readonly cursor?: string; readonly limit: number }) => {
      const from = page.cursor === undefined ? 0 : Number(page.cursor)
      const rows = lines.flatMap(line => {
        if (!isRecord(line) || typeof line.n !== "number" || line.n <= from) return []
        const item = itemOf(line)
        return item === undefined ? [] : [{ item, cursor: String(line.n) }]
      })
      const items = rows.slice(0, page.limit)
      return { items, ...(rows.length > items.length ? { next: items.at(-1)!.cursor } : {}) }
    },
  },
  encode: fakeEncode,
  decode: fakeDecode,
})

/**
 * A second agent program, written from the published interface alone: a
 * real child whose wire shares no word with pi's. Options:
 * - `executable`: what runs the script (default `"bun"`, on PATH).
 * - `args`: extra argv for the script — `"--old"` plays a program that
 *   refuses the probe, `"--mute"` one that never acknowledges a request,
 *   `"--deaf"` one that answers the probe and then nothing else.
 * - `deliveries`: what it performs itself mid-turn (default `["queue"]`).
 */
export const fakeAgent = (options?: { executable?: string; args?: string[]; deliveries?: readonly MessageDelivery[] }): AgentProgram => {
  const executable = options?.executable ?? "bun"
  const extra = options?.args ?? []
  if (typeof executable !== "string" || executable === "" || !Array.isArray(extra) || extra.some(arg => typeof arg !== "string")) {
    speakably("fakeAgent(...) takes an executable and an array of string args.")
  }
  const files = Object.freeze({ "fake-agent.mjs": FAKE_AGENT_SCRIPT })
  const transport = fakeAgentTransport(options?.deliveries)
  return Object.freeze({
    id: "fake-agent",
    effort: { kind: "none" } satisfies ProgramEffort,
    files,
    command: ({ stateDir, files: prepared, resume, newId }: Parameters<AgentProgram["command"]>[0]) => {
      const script = prepared?.["fake-agent.mjs"]
      if (script === undefined) speakably("fakeAgent() needs its prepared program files; launch it through the daemon's launch-file custody.")
      return { executable, args: [script!, "--session", transport.transcript!.file(stateDir, resume), "--incarnation", newId(), ...extra] }
    },
    transport,
  })
}
