/**
 * The daemon's implementation of the `tend` handle — the one SDK (§5),
 * bound to a caller.
 *
 * The handle is made per context (and, later, per caller identity: agents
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

import {
  isBigIntObject,
  isBooleanObject,
  isBoxedPrimitive,
  isNumberObject,
  isStringObject,
} from "node:util/types"

import type { StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import type {
  BoardPatchAnswer,
  BoardPatchInput,
  BoardReadAnswer,
  BoardReadInput,
  ConversationAgentInfoAnswer,
  ConversationConfigureInput,
  ConversationDraftInput,
  ConversationForkAnswer,
  ConversationForkInput,
  ConversationPromptInput,
  ConversationRespondInput,
  ConversationSpawnDetails,
  ConversationTranscriptReader,
  RequestForgetInput,
  RequestListAnswer,
  RequestListInput,
  RequestOpenInput,
  RequestSettleInput,
  StationHostInput,
  StationHostReceipt,
  StationLoadInput,
  StationLoadReceipt,
  StationReleaseInput,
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
import type { ManagedWorkScope } from "../contexts/managed-work"

const notBoxedPrimitive = Symbol("not a boxed JSON primitive")
const numberValueOf = Number.prototype.valueOf
const booleanValueOf = Boolean.prototype.valueOf
const stringValueOf = String.prototype.valueOf
const bigintValueOf = BigInt.prototype.valueOf

/** JSON unwraps genuine primitive wrapper internal slots after `toJSON`.
 *  Calling the intrinsics directly works across realms and ignores a
 *  wrapper's user-overridable `valueOf` property. */
const boxedPrimitiveOf = (
  value: object,
): string | number | boolean | bigint | typeof notBoxedPrimitive => {
  if (!isBoxedPrimitive(value)) return notBoxedPrimitive
  if (isNumberObject(value)) return numberValueOf.call(value)
  if (isBooleanObject(value)) return booleanValueOf.call(value)
  if (isStringObject(value)) return stringValueOf.call(value)
  if (isBigIntObject(value)) return bigintValueOf.call(value)
  /* Boxed Symbol values are ordinary empty records to JSON. */
  return notBoxedPrimitive
}

/**
 * Copy `value` as the JSON it will travel as, or refuse naming the path.
 * `Date` and friends serialize through their own `toJSON`, faithfully to
 * what the wire will carry.
 */
/* Exported again the moment it grew a second caller: action results cross
   the wire as JSON too, and hosting refuses what JSON cannot carry with the
   same walk and the same path-naming voice. */
export const toJsonPaint = (value: unknown, path: string): unknown => {
  const ancestors = new Set<object>()
  const copy = (
    current: unknown,
    currentPath: string,
    propertyKey: string,
    invokeToJson = true,
  ): unknown => {
    if (current === null) return null
    switch (typeof current) {
      case "string":
      case "boolean":
        return current
      case "number":
        if (!Number.isFinite(current)) {
          throw new Error(
            `${currentPath} is ${current}, which JSON cannot carry.`,
          )
        }
        return current
      case "object":
        break
      default:
        throw new Error(
          `${currentPath} is a ${typeof current}, which JSON cannot carry.`,
        )
    }
    if (ancestors.has(current)) {
      throw new Error(
        `${path} cannot be carried as JSON — it contains a cycle.`,
      )
    }
    ancestors.add(current)
    try {
      let serializedItself = false
      if (invokeToJson) {
        const asJson = (current as { toJSON?: (key: string) => unknown })
          .toJSON
        if (typeof asJson === "function") {
          const replacement = asJson.call(current, propertyKey)
          if (replacement !== current) {
            return copy(replacement, currentPath, propertyKey, false)
          }
          serializedItself = true
        }
      }
      const boxedPrimitive = boxedPrimitiveOf(current)
      if (boxedPrimitive !== notBoxedPrimitive) {
        return copy(boxedPrimitive, currentPath, propertyKey, false)
      }
      if (Array.isArray(current)) {
        const length = current.length
        const copied: unknown[] = []
        copied.length = length
        for (let index = 0; index < length; index += 1) {
          const entry = current[index]
          /* A hole must remain a hole so the eventual JSON write carries
             `null`, while an explicit unsupported value is still refused.
             Reading first matches JSON and avoids a non-native `has` trap for
             every ordinary present value. */
          if (entry !== undefined || index in current) {
            copied[index] = copy(
              entry,
              `${currentPath}[${index}]`,
              String(index),
            )
          }
        }
        return copied
      }
      const copied = Object.create(null) as Record<string, unknown>
      const record = current as Record<string, unknown>
      for (const key of Object.keys(record)) {
        const entry = record[key]
        if (
          key === "toJSON" &&
          typeof entry === "function" &&
          (serializedItself || !invokeToJson)
        ) {
          continue
        }
        copied[key] = copy(entry, `${currentPath}.${key}`, key)
      }
      return copied
    } finally {
      ancestors.delete(current)
    }
  }

  return copy(value, path, "")
}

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
/** Equality of already-normalized JSON paint; key order is not meaning. */
export const sameJsonPaint = (left: unknown, right: unknown): boolean => {
  if (left === right) return true
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((value, index) => sameJsonPaint(value, right[index]))
  }
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) =>
    Object.hasOwn(right, key) && sameJsonPaint((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
  )
}

export type SessionVerbs = {
  spawn(
    input:
      | { displayName: string; subtitle?: string; refs?: SessionRef[]; launch: Launch; conversation?: never }
      | {
          displayName: string
          subtitle?: string
          refs?: SessionRef[]
          conversation: ConversationSpawnDetails
          launch?: never
        },
  ): Promise<{ id: string }>
  kill(id: string): Promise<void>
  revive(id: string): Promise<void>
  move(id: string, contextId: string): Promise<void>
  draw(id: string, card: unknown): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  delete(id: string): Promise<void>
  deleteArchived(): Promise<{ deleted: number; skipped: number }>
  rename(id: string, identity: SessionIdentity): Promise<void>
  send(input: { id: string; body: string }): Promise<void>
  messages(input?: SessionMessagesInput): Promise<SessionMessagesAnswer>
  await(
    input: SessionAwaitInput,
    options?: { signal?: AbortSignal },
  ): Promise<SessionAwaitAnswer>
  /** The request verbs and read, in the context's voice (§5). */
  openRequest(input: RequestOpenInput): Promise<{ id: string }>
  settleRequest(input: RequestSettleInput): Promise<void>
  forgetRequest(input: RequestForgetInput): Promise<void>
  listRequests(input?: RequestListInput): Promise<RequestListAnswer>
  prompt(input: ConversationPromptInput): Promise<void>
  draft(input: ConversationDraftInput): Promise<void>
  fork(input: ConversationForkInput): Promise<ConversationForkAnswer>
  abort(id: string): Promise<void>
  respond(input: ConversationRespondInput): Promise<void>
  configure(input: ConversationConfigureInput): Promise<void>
  transcript: ConversationTranscriptReader
  agentInfo(input: { id: string }): Promise<ConversationAgentInfoAnswer>
  /** `board.patch` in the context's voice — the session is named, never
   *  implied, since context code holds no conversation of its own. Answers
   *  what it drew about the file cards in it (DK-12). */
  patchBoard(input: BoardPatchInput): Promise<BoardPatchAnswer>
  /** `board.read` in the context's voice — the session named, as above. */
  readBoard(input: BoardReadInput): Promise<BoardReadAnswer>
}

/** A context activation's commit authority. Async session work carries this
 *  through to the writer instead of checking only before it starts. */
export type MutationLease = {
  assertLive(): void
}

export const retiredActivationError = (contextId: string): Error =>
  new Error(
    `The context "${contextId}" was reloaded; this handle belongs to a retired activation.`,
  )

const notBuilt = (verb: string): Promise<never> =>
  Promise.reject(new Error(`The verb sessions.${verb} is not built yet.`))

const credentialsRefusing = (reason: string): Tend["credentials"] => {
  const refuse = (): never => { throw new Error(reason) }
  return { read: refuse, write: refuse }
}

const sessionVerbsNotBuilt: SessionVerbs = {
  spawn: () => notBuilt("spawn"),
  kill: () => notBuilt("kill"),
  revive: () => notBuilt("revive"),
  move: () => notBuilt("move"),
  draw: () => notBuilt("draw"),
  archive: () => notBuilt("archive"),
  restore: () => notBuilt("restore"),
  delete: () => notBuilt("delete"),
  deleteArchived: () => notBuilt("deleteArchived"),
  rename: () => notBuilt("rename"),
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
  patchBoard: () => Promise.reject(new Error("The verb board.patch is not built yet.")),
  readBoard: () => Promise.reject(new Error("The read board.read is not built yet.")),
}

export const makeTendHandle = (options: {
  contextId: string
  writer: StateWriter
  sessionVerbs?: SessionVerbs | ((lease: MutationLease) => SessionVerbs)
  /** Answers true once this handle's activation was superseded (§6): a
   *  reloaded context's old closure may wake mid-await, and its writes must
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
  loadContext?: (input: StationLoadInput, lease: MutationLease, actor?: StationChangeAuthor) => Promise<StationLoadReceipt>
  readContextSource?: (input: StationSourceInput) => Promise<StationSourceReceipt>
  readContextHistory?: (input: StationHistoryInput) => Promise<StationHistoryReceipt>
  actor?: StationChangeAuthor
  /** `tend.stations.host` for trusted context code; absent on an owned
   *  handle, so an owned context hosts nothing of its own. */
  hostContext?: (input: StationHostInput, lease: MutationLease) => Promise<StationHostReceipt>
  /** `tend.stations.release`: the same reach, letting a hosted context go. */
  releaseContext?: (input: StationReleaseInput, lease: MutationLease) => Promise<void>
  /** A session-owned context's handle: its reach is a Worker's, so every
   *  `contexts.*` verb refuses with that reason rather than as a daemon gap. */
  owned?: boolean
}): Tend => {
  const { contextId, writer } = options
  const assertReach = () => {
    if (options.owned === true) throw new Error("A session-owned context has no contexts.* verbs; its owner hosts, loads and releases for it.")
  }
  const manage: ManagedWorkScope["manage"] = start => options.managedWork === undefined
    ? Promise.reject(new Error("This handle has no activation owner for managed work."))
    : options.managedWork.manage(start)

  const assertLive = () => {
    if (options.revoked?.() === true) {
      throw retiredActivationError(contextId)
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
      const current = document.contexts.find((context) => context.id === contextId)
      if (current === undefined) {
        throw new Error(`The context "${contextId}" is not on the board.`)
      }
      if (sameJsonPaint(current.draw, carried)) return undefined
      return {
        ...document,
        contexts: document.contexts.map((context) =>
          context.id === contextId ? { ...context, draw: carried } : context),
      }
    })
  }

  const credentialStore: Tend["credentials"] = options.owned === true
    ? credentialsRefusing("A session-owned context holds no credentials; its owner reads them.")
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
      if (!options.loadContext) throw new Error("Context loading is unavailable on this daemon.")
      return options.loadContext(input, lease, options.actor)
    },
    source: async input => {
      assertLive()
      assertReach()
      if (!options.readContextSource) throw new Error("Context source reading is unavailable on this daemon.")
      return options.readContextSource(input)
    },
    history: async input => {
      assertLive()
      assertReach()
      if (!options.readContextHistory) throw new Error("Context history is unavailable on this daemon.")
      return options.readContextHistory(input)
    },
    host: async input => {
      assertLive()
      assertReach()
      if (!options.hostContext) throw new Error("Context hosting is unavailable on this daemon.")
      return options.hostContext(input, lease)
    },
    release: async input => {
      assertLive()
      assertReach()
      if (!options.releaseContext) throw new Error("Context release is unavailable on this daemon.")
      return options.releaseContext(input, lease)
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
    board: {
      patch: async (input) => {
        assertLive()
        return sessionVerbs.patchBoard(input)
      },
      read: async (input) => {
        assertLive()
        return sessionVerbs.readBoard(input ?? {})
      },
    },
    /* Guarded wrappers, not a bare copy: every verb checks the activation
       is still the living one before it delegates. */
    sessions: {
      spawn: async (input) => {
        assertLive()
        return sessionVerbs.spawn(input)
      },
      kill: async (id) => {
        assertLive()
        return sessionVerbs.kill(id)
      },
      revive: async (id) => {
        assertLive()
        return sessionVerbs.revive(id)
      },
      move: async (id, contextId) => {
        assertLive()
        return sessionVerbs.move(id, contextId)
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
      send: async (input) => {
        assertLive()
        return sessionVerbs.send(input)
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
