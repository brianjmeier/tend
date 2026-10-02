/**
 * The daemon's implementation of the `tend` handle — the one SDK (§5),
 * bound to a caller.
 *
 * The handle is made per station (and, later, per caller identity: agents
 * and the app reach these same verbs over the wire, scoped by who they
 * are). `draw` goes through the one writer like every write in Tend; the
 * session verbs are a seam — an implementation object handed in when
 * sessions land, so this module never grows a second way of doing them.
 *
 * Draw payloads are taken as *paint*: checked to be JSON-carriable and
 * copied in one walk, so the document owns a value nobody else holds and
 * the author's object is never frozen under them. The check refuses — with
 * the path, speakably — anything JSON would silently drop or mangle:
 * functions, undefined, symbols, BigInt, cycles. Refusal over silent
 * repair, the same posture as the wire's decoders.
 */

import { sameJsonPaint, toJsonPaint } from "../../../../packages/tend/src/json-paint"

import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type {
  SessionReviveOptions,
  BoardPatchAnswer,
  BoardPatchInput,
  BoardReadAnswer,
  BoardReadInput,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationProgramsAnswer,
  ConversationPromptInput,
  ConversationRespondInput,
  ConversationSpawnDetails,
  ConversationTranscriptReader,
  GrantMintInput,
  GrantMintAnswer,
  GrantRevokeInput,
  GrantCallsInput,
  StationCallSummary,
  GrantCallsAnswer,
  RequestForgetInput,
  RequestListAnswer,
  RequestListInput,
  RequestOpenInput,
  RequestSettleInput,
  SessionSendAnswer,
  SessionSendInput,
  StationHostInput,
  StationHostReceipt,
  StationLoadInput,
  StationLoadReceipt,
  StationReleaseInput,
  StationActionListing,
  StationChangeAuthor,
  StationHistoryInput,
  StationHistoryReceipt,
  StationSourceInput,
  StationSourceReceipt,
  Launch,
  SessionAwaitAnswer,
  SessionAwaitInput,
  SessionMessagesAnswer,
  SessionIdentity,
  SessionMessagesInput,
  SessionRef,
  Tend,
} from "../../../../packages/tend/src/index"
import type { ManagedWorkScope } from "../stations/managed-work"
import type { StationMailRun } from "./session-mail"

/* The walk lives beside the SDK, so the request test kit refuses what the
   daemon refuses with the same words (SDK-08). */
export { sameJsonPaint, toJsonPaint }

/** Refuse cycles before the walk would recurse into them forever. */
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

/** The session verbs and the two mail reads, as a seam: sessions land as an
 *  implementation of this. `await` takes the caller's cancellation so a
 *  retired activation's parked wait ends with the activation. */
export type SessionVerbs = {
  spawn(
    input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; conversation?: never; unlisted?: true }
      | {
          displayName: string
          subtitle?: string
          refs?: SessionRef[]
          conversation: ConversationSpawnDetails
          launch?: never
          unlisted?: true
        },
  ): Promise<{ id: string }>
  revive(id: string, options?: SessionReviveOptions): Promise<void>
  move(id: string, stationId: string): Promise<void>
  draw(id: string, card: unknown): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<{ deleted: number; skipped: number }>
  rename(id: string, identity: SessionIdentity): Promise<void>
  show(id: string): Promise<void>
  rest(id: string): Promise<void>
  /** `running` is what this handle runs for — the station's own closure or
   *  an invoked action — from which session-mail stamps author and meta. */
  send(input: SessionSendInput, running: StationMailRun): Promise<SessionSendAnswer>
  messages(input?: SessionMessagesInput): Promise<SessionMessagesAnswer>
  await(
    input: SessionAwaitInput,
    options?: { signal?: AbortSignal },
  ): Promise<SessionAwaitAnswer>
  /** The request verbs and read, in the station's voice (§5). */
  openRequest(input: RequestOpenInput): Promise<{ id: string }>
  settleRequest(input: RequestSettleInput): Promise<void>
  forgetRequest(input: RequestForgetInput): Promise<void>
  listRequests(input?: RequestListInput): Promise<RequestListAnswer>
  /** Trusted station grant verbs; absent only from hosts without a grant store. */
  mintGrant?(input: GrantMintInput): Promise<GrantMintAnswer>
  revokeGrant?(input: GrantRevokeInput): Promise<void>
  grantCalls?(input?: GrantCallsInput): Promise<GrantCallsAnswer>
  prompt(input: ConversationPromptInput): Promise<void>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  abort(id: string): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  transcript: ConversationTranscriptReader
  agentInfo(input: { id: string; program?: string }): Promise<ConversationAgentInfoAnswer>
  programs(input: { id: string }): Promise<ConversationProgramsAnswer>
  models(input: { stationId: string; program: string }): Promise<ConversationAgentInfoAnswer>
  /** `board.patch` in the station's voice — the session is named, never
   *  implied, since station code holds no conversation of its own. Answers
   *  what it drew about the file cards in it (DK-12). */
  patchBoard(input: BoardPatchInput): Promise<BoardPatchAnswer>
  /** `board.read` in the station's voice — the session named, as above. */
  readBoard(input: BoardReadInput): Promise<BoardReadAnswer>
  /** `board.comments.*` in the station's voice: it lists, replies and
   *  resolves like any hand that may draw there; the person's own verbs
   *  (draft, send, delete) refuse it. */
  boardComments: Tend["board"]["comments"]
}

/** A station activation's commit authority. Async session work carries this
 *  through to the writer instead of checking only before it starts. */
export type MutationLease = {
  assertLive(): void
}

export const retiredActivationError = (stationId: string): Error =>
  new Error(
    `The station "${stationId}" was reloaded; this handle belongs to a retired activation.`,
  )

const notBuilt = (verb: string): Promise<never> =>
  Promise.reject(new Error(`The verb sessions.${verb} is not built yet.`))

const credentialsRefusing = (reason: string): Tend["credentials"] => {
  const refuse = (): never => { throw new Error(reason) }
  return { read: refuse, write: refuse }
}

const sessionVerbsNotBuilt: SessionVerbs = {
  spawn: () => notBuilt("spawn"),
  revive: () => notBuilt("revive"),
  move: () => notBuilt("move"),
  draw: () => notBuilt("draw"),
  archive: () => notBuilt("archive"),
  restore: () => notBuilt("restore"),
  delete: () => notBuilt("delete"),
  deleteArchived: () => notBuilt("deleteArchived"),
  rename: () => notBuilt("rename"),
  show: () => notBuilt("show"),
  rest: () => notBuilt("rest"),
  send: () => notBuilt("send"),
  messages: () => notBuilt("messages"),
  await: () => notBuilt("await"),
  openRequest: () => Promise.reject(new Error("The verb requests.open is not built yet.")),
  settleRequest: () => Promise.reject(new Error("The verb requests.settle is not built yet.")),
  forgetRequest: () => Promise.reject(new Error("The verb requests.forget is not built yet.")),
  listRequests: () => Promise.reject(new Error("The read requests.list is not built yet.")),
  prompt: () => notBuilt("prompt"),
  draft: () => notBuilt("draft"),
  fork: () => notBuilt("fork"),
  abort: () => notBuilt("abort"),
  respond: () => notBuilt("respond"),
  configure: () => notBuilt("configure"),
  transcript: () => notBuilt("transcript"),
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
    delete: () => Promise.reject(new Error("The verb board.comments.delete is not built yet.")),
  },
}

/** What `stations.start` binds an action's dispatch to (AG-03). */
export type SessionStart = { readonly program: string }

/** The spawn as the action wrote it, wearing the start's program when it is
 *  a conversation that names none — never a terminal launch, never a named
 *  program. */
export const startOn = <Input extends Parameters<SessionVerbs["spawn"]>[0]>(
  input: Input,
  start: SessionStart | undefined,
): Input =>
  start === undefined || input.conversation === undefined || input.conversation.program !== undefined
    ? input
    : { ...input, conversation: { ...input.conversation, program: start.program } }

export const makeTendHandle = (options: {
  stationId: string
  writer: StateWriter
  sessionVerbs?: SessionVerbs | ((lease: MutationLease) => SessionVerbs)
  /** Answers true once this handle's activation was superseded (§6): a
   *  reloaded station's old closure may wake mid-await, and its writes must
   *  refuse rather than paint over the version that replaced it. */
  revoked?: () => boolean
  managedWork?: ManagedWorkScope
  /** The station's admitted settings; an undeclared station reads `{}`. */
  settings?: Readonly<Record<string, unknown>>
  /** The station's hand on its host's credential store; absent, both calls
   *  refuse as unavailable. */
  credentials?: Tend["credentials"]
  /** `actor` is who this handle runs for when an action invoked it (§6): the
   *  caller the daemon authenticated, never anything the input said. */
  loadStation?: (input: StationLoadInput, lease: MutationLease, actor?: StationChangeAuthor) => Promise<StationLoadReceipt>
  readStationSource?: (input: StationSourceInput) => Promise<StationSourceReceipt>
  readStationHistory?: (input: StationHistoryInput) => Promise<StationHistoryReceipt>
  actor?: StationChangeAuthor
  /** What this handle runs for: the station's own closure (loop, arrival,
   *  lifecycle), whose mail is the station's, or an action, with its caller
   *  and declared mail tags. */
  running: StationMailRun
  /** `tend.stations.host` for trusted station code; absent on an owned
   *  handle, so an owned station hosts nothing of its own. */
  hostStation?: (input: StationHostInput, lease: MutationLease) => Promise<StationHostReceipt>
  /** `tend.stations.release`: the same reach, letting a hosted station go. */
  releaseStation?: (input: StationReleaseInput, lease: MutationLease) => Promise<void>
  /** `tend.stations.actions`: every running station's agent-callable
   *  declarations, a reached machine's read across the link; absent on an
   *  owned handle. */
  listStationActions?: () => Promise<StationActionListing[]>
  /** `tend.stations.calls`: the journal of calls made to this station's own
   *  actions; absent on an owned handle. */
  readStationCalls?: (input: GrantCallsInput) => Promise<{ calls: StationCallSummary[]; next: string | null }>
  /** A session-owned station's handle: its reach is a Worker's, so every
   *  `stations.*` verb refuses with that reason rather than as a daemon gap. */
  owned?: boolean
  /** The program the person picked when they started a session through
   *  this handle's action (AG-03, `stations.start`): a conversation the
   *  action spawns without naming a program starts on it. A spawn that
   *  names one keeps its word. */
  start?: SessionStart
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
    load: async input => {
      assertLive()
      assertReach()
      if (!options.loadStation) throw new Error("Station loading is unavailable on this daemon.")
      return options.loadStation(input, lease, options.actor)
    },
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
    history: async input => {
      assertLive()
      assertReach()
      if (!options.readStationHistory) throw new Error("Station history is unavailable on this daemon.")
      return options.readStationHistory(input)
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

  return {
    manage,
    draw: drawRegion,
    settings: Object.freeze({ ...(options.settings ?? {}) }),
    credentials,
    stations,
    contexts: stations,
    requests: {
      open: async (input) => {
        assertLive()
        return sessionVerbs.openRequest(input)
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
        delete: async (input) => {
          assertLive()
          return sessionVerbs.boardComments.delete(input)
        },
      },
    },
    /* Guarded wrappers, not a bare copy: every verb checks the activation
       is still the living one before it delegates. */
    sessions: {
      spawn: async (input) => {
        assertLive()
        return sessionVerbs.spawn(startOn(input, options.start))
      },
      revive: async (id, options) => {
        assertLive()
        return sessionVerbs.revive(id, options)
      },
      move: async (id, stationId) => {
        assertLive()
        return sessionVerbs.move(id, stationId)
      },
      draw: async (id, card) => {
        assertLive()
        return sessionVerbs.draw(id, card)
      },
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
      show: async (id) => {
        assertLive()
        return sessionVerbs.show(id)
      },
      rest: async (id) => {
        assertLive()
        return sessionVerbs.rest(id)
      },
      send: async (input) => {
        assertLive()
        return sessionVerbs.send(input, options.running)
      },
      messages: async (input) => {
        assertLive()
        return sessionVerbs.messages(input)
      },
      prompt: async (input) => {
        assertLive()
        return sessionVerbs.prompt(input)
      },
      draft: async (input) => {
        assertLive()
        return sessionVerbs.draft(input)
      },
      fork: async (input) => {
        assertLive()
        return sessionVerbs.fork(input)
      },
      abort: async (id) => {
        assertLive()
        return sessionVerbs.abort(id)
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
      agentInfo: async (input) => {
        assertLive()
        return sessionVerbs.agentInfo(input)
      },
      programs: async (input) => {
        assertLive()
        return sessionVerbs.programs(input)
      },
      /* A wait can outlive the closure that started it, so it is managed
         work: retirement claims it and its teardown cancels the wait
         instead of leaving a waiter parked for a version that is gone. */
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
