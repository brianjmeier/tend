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
  ConversationGlance,
  ConversationSpawnDetails,
  SessionIdentity,
  SessionRef,
  UploadedFile,
} from "./index"

const speakably = (message: string): never => {
  throw new Error(message)
}

export type TestConversationConfigure = {
  model?: { provider: string; modelId: string }
  thinkingLevel?: string
  compact?: true
}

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
  prompts: {
    message: string
    attachments?: UploadedFile[]
    mode?: "steer" | "followUp"
  }[]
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
    prompt(input: {
      id: string
      message: string
      attachments?: UploadedFile[]
      mode?: "steer" | "followUp"
    }): Promise<void>
    fork(input: { id: string; entryId: string }): Promise<{
      cancelled: boolean
      text: string
    }>
    abort(id: string): Promise<void>
    respond(input: { id: string; requestId: string; response: unknown }): Promise<void>
    configure(input: { id: string } & TestConversationConfigure): Promise<void>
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
    return lane!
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
          ...(input.subtitle === undefined ? {} : { subtitle: input.subtitle }),
          ...(input.refs === undefined ? {} : { refs: input.refs.map((ref) => ({ ...ref })) }),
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
        const refs = identity.refs ?? []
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
        const lane = get(id)
        if (lane.alive) return
        lane.revives += 1
        lane.alive = true
        lane.glance.epoch += 1
        lane.glance.status = "idle"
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
          ...(lane.subtitle === undefined ? {} : { subtitle: lane.subtitle }),
          ...(lane.refs === undefined ? {} : { refs: lane.refs.map((ref) => ({ ...ref })) }),
          alive: lane.alive,
          conversation: { ...lane.glance },
        })),
  }
}
