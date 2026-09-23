/**
 * `tend/testing` — the one way to test code that drives conversations.
 *
 * A context that spawns chat lanes is tested against this kit, not against a
 * hand-rolled fake per suite: `sessions` is a drop-in for the conversation
 * half of the `Tend` handle, every call is recorded on the lane it touched,
 * and the test scripts lane life with `settle`/`rest` while `props()`
 * answers exactly the `ContextProps.sessions` shape a loop receives — glance
 * and all.
 *
 * This module serves tests in your own repository. A running context must
 * not import it: the daemon refuses it at activation, the way views refuse
 * the daemon SDK.
 */

import type {
  ContextRequest,
  ConversationConfigureInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationGlance,
  ConversationPromptInput,
  ConversationSpawnDetails,
  RequestForgetInput,
  RequestListAnswer,
  RequestListInput,
  RequestOpenInput,
  RequestSettleInput,
  SessionIdentity,
  SessionRef,
} from "./index"

const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

export type TestConversationConfigure = Omit<ConversationConfigureInput, "id">

/** One lane, with everything the code under test did to it. */
export type TestConversation = {
  id: string
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  alive: boolean
  /** What the spawn asked for, verbatim. */
  details: ConversationSpawnDetails
  /** The glance the props answer — the test scripts it via settle/rest. */
  glance: ConversationGlance
  prompts: Omit<ConversationPromptInput, "id">[]
  sends: { body: string; to?: "user" }[]
  configures: TestConversationConfigure[]
  responses: { requestId: string; response: unknown }[]
  forks: { entryId: string }[]
  aborts: number
  revives: number
}

export type ConversationTestKit = {
  /** Drop-in for the conversation half of `Tend["sessions"]` — spread it
   *  into whatever wider fake your harness already keeps. */
  sessions: {
    spawn(input: {
      displayName: string
      subtitle?: string
      refs?: SessionRef[]
      conversation: ConversationSpawnDetails
    }): Promise<{ id: string }>
    /** The daemon's rename, on the lane: an omitted subtitle or refs is
     *  preserved, `null` clears, a value replaces. */
    rename(id: string, identity: SessionIdentity): Promise<void>
    /** The daemon's mail: recorded on the lane, and a resting one is
     *  revived to hear it, exactly as `revive` would. */
    send(input: { id: string; body: string; to?: "user" }): Promise<void>
    prompt(input: ConversationPromptInput): Promise<void>
    fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
    abort(id: string): Promise<void>
    respond(input: { id: string; requestId: string; response: unknown }): Promise<void>
    configure(input: ConversationConfigureInput): Promise<void>
    revive(id: string): Promise<void>
    kill(id: string): Promise<void>
  }
  /** Every lane spawned, in order, killed ones included. */
  conversations: TestConversation[]
  /** The lane, or a speakable miss. */
  get(id: string): TestConversation
  /** Scripts a turn's end: status idle, revision moved, patch applied. */
  settle(id: string, patch?: Partial<ConversationGlance>): void
  /** Scripts the lane to rest: alive false, status exited. */
  rest(id: string): void
  /** Exactly `ContextProps.sessions` for the lanes still on the board. */
  props(): {
    id: string
    machine: string
    displayName: string
    subtitle?: string
    refs?: SessionRef[]
    alive: boolean
    conversation: ConversationGlance
  }[]
}

/** A fresh kit per test — deterministic ids, no time, no child processes. */
export const conversationTestKit = (): ConversationTestKit => {
  const lanes: TestConversation[] = []
  const onBoard = new Set<string>()
  let spawned = 0

  const get = (id: string): TestConversation => {
    const lane = lanes.find((candidate) => candidate.id === id)
    if (lane === undefined || !onBoard.has(id)) {
      speakably(`The conversation "${id}" is not on the board.`)
    }
    return lane
  }

  const identityOf = (lane: { subtitle?: string; refs?: SessionRef[] }) => ({
    ...(lane.subtitle === undefined ? {} : { subtitle: lane.subtitle }),
    ...(lane.refs === undefined ? {} : { refs: lane.refs.map((ref) => ({ ...ref })) }),
  })

  const reviveLane = (lane: TestConversation): void => {
    if (lane.alive) return
    lane.revives += 1
    lane.alive = true
    lane.glance.epoch += 1
    lane.glance.status = "idle"
  }

  const routeOf = (details: ConversationSpawnDetails): string | undefined =>
    details.model === undefined
      ? undefined
      : `${details.model.provider}/${details.model.modelId}`

  return {
    sessions: {
      spawn: async (input) => {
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
        const route = routeOf(input.conversation)
        lanes.push({
          id,
          displayName: input.displayName,
          ...identityOf(input),
          alive: true,
          details: input.conversation,
          glance: {
            program: "test",
            status: input.conversation.prompt === undefined ? "idle" : "running",
            revision: input.conversation.prompt === undefined ? 0 : 1,
            epoch: 1,
            pendingRequests: 0,
            ...(route === undefined ? {} : { model: route }),
          },
          prompts:
            input.conversation.prompt === undefined
              ? []
              : [{ message: input.conversation.prompt }],
          sends: [],
          configures: [],
          responses: [],
          forks: [],
          aborts: 0,
          revives: 0,
        })
        onBoard.add(id)
        return { id }
      },
      rename: async (id, identity) => {
        const lane = get(id)
        lane.displayName = identity.displayName
        if (identity.subtitle === null) delete lane.subtitle
        if (typeof identity.subtitle === "string") lane.subtitle = identity.subtitle
        if (identity.refs === undefined) return
        const refs = identity.refs === null ? [] : identity.refs
        if (refs.length === 0) delete lane.refs
        else lane.refs = refs.map((ref) => ({ ...ref }))
      },
      prompt: async ({ id, ...rest }) => {
        const lane = get(id)
        if (!lane.alive) speakably(`The conversation "${id}" is resting.`)
        lane.prompts.push(rest)
        lane.glance.status = "running"
        lane.glance.revision += 1
      },
      send: async ({ id, ...message }) => {
        const lane = get(id)
        lane.sends.push(message)
        reviveLane(lane)
      },
      fork: async ({ id, entryId }) => {
        const lane = get(id)
        if (!lane.alive) speakably(`The conversation "${id}" is resting.`)
        lane.forks.push({ entryId })
        lane.glance.epoch += 1
        lane.glance.revision = 0
        lane.glance.status = "idle"
        return { cancelled: false, text: "" }
      },
      abort: async (id) => {
        const lane = get(id)
        lane.aborts += 1
        lane.glance.status = "idle"
      },
      respond: async ({ id, requestId, response }) => {
        const lane = get(id)
        lane.responses.push({ requestId, response })
        lane.glance.pendingRequests = Math.max(
          0,
          lane.glance.pendingRequests - 1,
        )
        if (lane.glance.pendingRequests === 0) lane.glance.status = "running"
      },
      configure: async ({ id, ...change }) => {
        const lane = get(id)
        lane.configures.push(change)
        if (change.model !== undefined) {
          lane.glance.model = `${change.model.provider}/${change.model.modelId}`
        }
      },
      revive: async (id) => {
        reviveLane(get(id))
      },
      kill: async (id) => {
        get(id)
        onBoard.delete(id)
      },
    },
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
          machine: "local",
          displayName: lane.displayName,
          ...identityOf(lane),
          alive: lane.alive,
          conversation: { ...lane.glance },
        })),
  }
}

// ---------------------------------------------------------------------------
// Requests between contexts (SDK-08)
// ---------------------------------------------------------------------------

/** `tend.requests`, as one context holds it. */
export type TestRequestVerbs = {
  open(input: RequestOpenInput): Promise<{ id: string }>
  settle(input: RequestSettleInput): Promise<void>
  forget(input: RequestForgetInput): Promise<void>
  list(input?: RequestListInput): Promise<RequestListAnswer>
}

export type RequestTestKit = {
  /** `tend.requests` in one context's voice: every open is stamped as that
   *  context, exactly as the daemon stamps a context's handle. */
  handle(contextId: string): TestRequestVerbs
  /** Exactly the `ctx.requests` and `ctx.asked` hosting hands that context:
   *  what still waits for it, and what it opened, oldest first. */
  props(contextId: string): { requests: ContextRequest[]; asked: ContextRequest[] }
  /** Every request standing, in commit order. */
  readonly standing: readonly ContextRequest[]
}

/** A fresh request kit per test — the daemon's rules for requests, in
 *  memory: the caller's key answers what stands, only the receiver settles
 *  and only once, only the sender forgets and only once answered, and
 *  (given `contexts`) a request reaches only a context the kit holds. */
export const requestTestKit = (options: {
  readonly contexts?: readonly string[]
  readonly now?: () => string
} = {}): RequestTestKit => {
  const standing: ContextRequest[] = []
  const now = options.now ?? (() => new Date(0).toISOString())
  let minted = 0
  const copy = (request: ContextRequest): ContextRequest => structuredClone(request)
  const find = (id: string) => standing.find((request) => request.id === id)
  const isSender = (request: ContextRequest, contextId: string) =>
    request.from.kind === "context" && request.from.contextId === contextId

  const handle = (contextId: string): TestRequestVerbs => ({
    open: async ({ to, kind, input, id }) => {
      const key = id ?? `req-test-${++minted}`
      const held = find(key)
      if (held !== undefined) {
        if (!isSender(held, contextId)) speakably(`The request id "${key}" is already taken by another sender; choose another id.`)
        if (held.to !== to || held.kind !== kind) speakably(`Request "${key}" is a ${held.kind} request to ${held.to}, not a ${kind} request to ${to}.`)
        return { id: key }
      }
      if (options.contexts !== undefined && !options.contexts.includes(to)) {
        speakably(`No context ${to} on this daemon; a request reaches only contexts this daemon holds.`)
      }
      standing.push({ id: key, from: { kind: "context", contextId }, to, kind, input: structuredClone(input), openedAt: now(), outcome: { state: "pending" } })
      return { id: key }
    },
    settle: async (input) => {
      const held = find(input.id)
      if (held === undefined) speakably(`No request "${input.id}" stands on this daemon.`)
      if (held.to !== contextId) speakably(`A request is settled by the context it is addressed to, or by a session that context holds. Request "${input.id}" is addressed to ${held.to}.`)
      if (held.outcome.state !== "pending") speakably(`Request "${input.id}" is already ${held.outcome.state}; a request is answered once.`)
      held.outcome = "refusal" in input && input.refusal !== undefined
        ? { state: "refused", refusal: input.refusal, at: now() }
        : { state: "settled", result: structuredClone(input.result), at: now() }
    },
    forget: async ({ id }) => {
      const held = find(id)
      if (held === undefined) return
      if (!isSender(held, contextId)) speakably(`Request "${id}" was opened by another sender; only its sender forgets it.`)
      if (held.outcome.state === "pending") speakably(`Request "${id}" is still pending; forget it once it is settled or refused.`)
      standing.splice(standing.indexOf(held), 1)
    },
    list: async (input = {}) => {
      const of = input.contextId ?? contextId
      return {
        requests: standing
          .filter((request) => (request.to === of || isSender(request, of)) && (input.id === undefined || request.id === input.id))
          .map(copy),
      }
    },
  })

  return {
    handle,
    props: (contextId) => ({
      requests: standing.filter((request) => request.to === contextId && request.outcome.state === "pending").map(copy),
      asked: standing.filter((request) => isSender(request, contextId)).map(copy),
    }),
    get standing() {
      return standing.map(copy)
    },
  }
}
