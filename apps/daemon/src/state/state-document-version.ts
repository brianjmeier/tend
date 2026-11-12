
import { relateBuilds } from "../../../../packages/protocol/src/build-version"
import {
  GLANCE_LINE_MAX,
  isBuildIdentity,
  isRecord,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeBoard, type BoardRecord } from "../../../../packages/boards/src/board-geometry"
import { decodeStateDocument, type StateDocument } from "./state-document"
import { callsignOf } from "./callsign"
import { renameKey } from "./pre-rename-spelling"
import { isHomeProgram, OWN_ACCOUNT } from "../../../../packages/tend/src/program-accounts"
import { STARTER_BOARDS, type StarterBoardName } from "../../../../packages/protocol/src/garden-starter-boards"

export const STATE_DOCUMENT_ENVELOPE_KEYS = Object.freeze(["schemaVersion", "buildId"] as const)

export class StateDocumentNewerError extends Error {
  constructor(
    readonly fileVersion: number,
    readonly understoodVersion: number,
    readonly writtenBy: string,
    readonly thisBuild: string,
  ) {
    super(
      (fileVersion > understoodVersion
        ? `The state document is schema version ${fileVersion}, written by build ${writtenBy}; ` +
          `this build (${thisBuild}) understands schema version ${understoodVersion} at most. `
        : `The state document was last written by build ${writtenBy}; ` +
          `this build (${thisBuild}) is older and refuses to write it. `) +
        "It was left in place: a newer build wrote it, it is not corrupt. " +
        `Run Tend ${writtenBy} or newer, or restore state written by Tend ${thisBuild}.`,
    )
    this.name = "StateDocumentNewerError"
  }
}

export type StateDocumentClock = { now: number }

export type LiftedClosedBoard<Board = unknown> = { sessionId: string; boardId: string; board: Board }

/** The account each home program runs on when a choice names none: its
 *  first added, signed-in account on this machine. */
export type HomeAccountsOnMachine = Readonly<Partial<Record<string, readonly string[]>>>

export const NO_ADDED_ACCOUNTS: HomeAccountsOnMachine = Object.freeze({})

export type StateDocumentRungContext = StateDocumentClock & {
  readonly homeAccounts: HomeAccountsOnMachine
  liftClosedBoard(lifted: LiftedClosedBoard): void
}

export type StateDocumentRung = {
  readonly summary: string
  apply(raw: Record<string, unknown>, context: StateDocumentRungContext): Record<string, unknown>
}

export type StateDocumentMigration = StateDocumentRung & { readonly from: number }

const bumpOnly = (summary: string): StateDocumentRung => ({ summary, apply: (raw) => raw })

const mapArray = (value: unknown, map: (entry: unknown) => unknown): unknown =>
  Array.isArray(value) ? value.map(map) : value

const isLegacyOptionLabels = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((label) => typeof label === "string" && label.length <= GLANCE_LINE_MAX)

const WRITER_BUILD_KEY = "writerBuild"

const recencyAndEnvelope: StateDocumentRung = {
  summary: "context recency stamps, session clocks, writer build into the envelope",
  apply: (raw, clock) => {
    const stamp = new Date(clock.now).toISOString()
    const stampSession = (session: unknown): unknown => {
      if (!isRecord(session)) return session
      if (session.createdAt !== undefined && session.lastActiveAt !== undefined) return session
      return {
        ...session,
        createdAt: session.createdAt ?? stamp,
        lastActiveAt: session.lastActiveAt ?? session.createdAt ?? stamp,
      }
    }
    const contexts = mapArray(raw.contexts, (context) => {
      if (!isRecord(context)) return context
      return {
        ...context,
        ...(context.updatedRevision === undefined ? { updatedRevision: 0 } : {}),
        sessions: mapArray(context.sessions, stampSession),
      }
    })
    const archived = mapArray(raw.archived, (entry) =>
      isRecord(entry) ? { ...entry, session: stampSession(entry.session) } : entry,
    )
    const { [WRITER_BUILD_KEY]: _stamp, ...rest } = raw
    return {
      ...rest,
      ...(raw.contexts === undefined ? {} : { contexts }),
      ...(raw.archived === undefined ? {} : { archived }),
    }
  },
}

const failedLaunchHands: StateDocumentRung = {
  summary: "failed launches name their caller",
  apply: (raw) => {
    if (!isRecord(raw.invocations)) return raw
    const invocations: Record<string, unknown> = {}
    for (const [id, answer] of Object.entries(raw.invocations)) {
      invocations[id] =
        isRecord(answer) && isRecord(answer.failed) && answer.failed.caller === undefined
          ? { ...answer, failed: { ...answer.failed, caller: "user" } }
          : answer
    }
    return { ...raw, invocations }
  },
}

const isReplayableKey = (key: string): boolean => {
  try { return Array.isArray(JSON.parse(key)) }
  catch { return false }
}

const inboxFeedRetired: StateDocumentRung = {
  summary: "the retired Inbox feed and its failed-launch records leave the document",
  apply: (raw) => {
    const { inbox: _inbox, ...rest } = raw
    const contexts = mapArray(raw.contexts, (context) => {
      if (!isRecord(context)) return context
      const { inboxItems: _items, ...kept } = context
      return kept
    })
    let invocations: unknown = raw.invocations
    if (isRecord(raw.invocations)) {
      const retained = new Set(Array.isArray(raw.retainedInvocations) ? raw.retainedInvocations : [])
      const kept: Record<string, unknown> = {}
      for (const [id, answer] of Object.entries(raw.invocations)) {
        if (!isRecord(answer) || !Object.hasOwn(answer, "failed")) {
          kept[id] = answer
        } else if (isReplayableKey(id) || retained.has(id)) {
          const { failed: _failed, ...refusal } = answer
          kept[id] = refusal
        }
      }
      invocations = kept
    }
    return {
      ...rest,
      ...(raw.contexts === undefined ? {} : { contexts }),
      ...(raw.invocations === undefined ? {} : { invocations }),
    }
  },
}

const requestsArrive: StateDocumentRung = {
  summary: "requests arrive: none standing",
  apply: (raw) => (Object.hasOwn(raw, "requests") ? raw : { ...raw, requests: [] }),
}

const askLabelsDropped: StateDocumentRung = {
  summary: "legacy ask option labels dropped, the desk re-asks until replay",
  apply: (raw) => {
    const withoutLegacyOptions = (session: unknown): unknown => {
      if (!isRecord(session)) return session
      if (!isRecord(session.run)) return session
      const run = session.run
      if (run.kind !== "conversation") return session
      if (!isRecord(run.summary)) return session
      const summary = run.summary
      if (!isRecord(summary.ask)) return session
      const ask = summary.ask
      if (ask.kind !== "select" && ask.kind !== "permission") return session
      if (!isLegacyOptionLabels(ask.options)) return session
      const { options: _labels, ...askWithoutOptions } = ask
      return { ...session, run: { ...run, summary: { ...summary, ask: askWithoutOptions } } }
    }
    const contexts = mapArray(raw.contexts, (context) => {
      if (!isRecord(context)) return context
      return { ...context, sessions: mapArray(context.sessions, withoutLegacyOptions) }
    })
    const archived = mapArray(raw.archived, (entry) =>
      isRecord(entry) ? { ...entry, session: withoutLegacyOptions(entry.session) } : entry,
    )
    return {
      ...raw,
      ...(raw.contexts === undefined ? {} : { contexts }),
      ...(raw.archived === undefined ? {} : { archived }),
    }
  },
}

const authoredLaunchOverrides = bumpOnly("conversation launches record only authored overrides")

const capturedReadRoots = bumpOnly("conversations record the read roots captured at spawn or revive")

const portableHandoffPrefix = bumpOnly("switched conversations record their portable handoff prefix and retired directories")

const mapped = (record: Record<string, unknown>, key: string, map: (value: unknown) => unknown): Record<string, unknown> =>
  record[key] === undefined ? {} : { [key]: map(record[key]) }

const ifRecord = (map: (record: Record<string, unknown>) => unknown) => (value: unknown): unknown =>
  isRecord(value) ? map(value) : value

const stationAuthor = ifRecord((author) =>
  author.kind === "context" ? renameKey({ ...author, kind: "station" }, "contextId", "stationId") : author)

const stationHand = ifRecord((hand) => renameKey(hand, "context", "station"))

const stationComment = ifRecord((comment) => ({
  ...comment,
  author: stationHand(comment.author),
  ...mapped(comment, "resolvedBy", stationHand),
  ...mapped(comment, "replies", (replies) => mapArray(replies, ifRecord((reply) => ({ ...reply, author: stationHand(reply.author) })))),
}))

const stationBoards = ifRecord((boards) => Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, ifRecord((held) => ({
  ...held,
  ...mapped(held, "selectedBy", stationHand),
  ...mapped(held, "comments", (comments) => mapArray(comments, stationComment)),
}))(board)])))

const stationSession = ifRecord((session) => ({
  ...session,
  ...mapped(session, "card", stationHand),
  ...mapped(session, "refs", (refs) => mapArray(refs, ifRecord((ref) => ({ ...ref, ...mapped(ref, "target", stationHand) })))),
  ...mapped(session, "mail", ifRecord((mail) => ({
    ...mail,
    messages: mapArray(mail.messages, ifRecord((message) => ({ ...message, from: stationAuthor(message.from) }))),
  }))),
  ...mapped(session, "lifecycleOwner", ifRecord((owner) => renameKey(owner, "contextId", "stationId"))),
  ...mapped(session, "run", ifRecord((run) => ({
    ...run,
    ...mapped(run, "boards", stationBoards),
    ...mapped(run, "archivedBoards", stationBoards),
  }))),
}))

const STATION_PROCEDURE_NAMES: Readonly<Record<string, string>> = {
  "contexts.configure": "stations.configureDefaults",
  "contexts.programs": "stations.programs",
  "contexts.start": "stations.start",
  "contexts.load": "stations.load",
  "contexts.source": "stations.source",
  "contexts.history": "stations.history",
  "context-source-replacement": "station-source-replacement",
}

const stationInvocationKey = (key: string): string => {
  let parsed: unknown
  try { parsed = JSON.parse(key) } catch { return key }
  if (!Array.isArray(parsed)) return key
  return JSON.stringify(parsed.map((part) =>
    typeof part === "string" && Object.hasOwn(STATION_PROCEDURE_NAMES, part) ? STATION_PROCEDURE_NAMES[part] : part))
}

const stationRename: StateDocumentRung = {
  summary: "the station rename: every field naming the Tend unit takes the station spelling",
  apply: (raw) => {
    const stations = mapArray(raw.contexts, ifRecord((station) => ({
      ...station,
      ...mapped(station, "boards", stationBoards),
      conditions: mapArray(station.conditions, ifRecord((condition) =>
        condition.kind === "context-unavailable" ? { ...condition, kind: "station-unavailable" } : condition)),
      sessions: mapArray(station.sessions, stationSession),
    })))
    const document = renameKey(raw, "contexts", "stations")
    return {
      ...document,
      ...(document === raw ? {} : { stations }),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) =>
        ({ ...renameKey(entry, "contextId", "stationId"), session: stationSession(entry.session) })))),
      ...mapped(raw, "requests", (requests) => mapArray(requests, ifRecord((request) => ({
        ...request,
        from: stationAuthor(request.from),
        outcome: ifRecord((outcome) => ({ ...outcome, ...mapped(outcome, "by", stationAuthor) }))(request.outcome),
      })))),
      ...mapped(raw, "invocations", ifRecord((invocations) =>
        Object.fromEntries(Object.entries(invocations).map(([key, answer]) => [stationInvocationKey(key), answer])))),
      ...mapped(raw, "retainedInvocations", (keys) => mapArray(keys, (key) => (typeof key === "string" ? stationInvocationKey(key) : key))),
    }
  },
}

const sentWords = bumpOnly("conversations keep the person's sent words")

const agentPolicy: StateDocumentRung = {
  summary: "the agent policy, station agent overrides and worn accounts arrive",
  apply: (raw) => {
    const withAgentOverride = ifRecord((station) => {
      if (!isRecord(station.defaults) || !Object.hasOwn(station.defaults, "model")) return station
      const { model, ...defaults } = station.defaults
      const program = typeof station.agent === "string" ? { program: station.agent } : {}
      return { ...station, defaults: { ...defaults, agent: { ...program, model } } }
    })
    return { ...raw, ...mapped(raw, "stations", (stations) => mapArray(stations, withAgentOverride)) }
  },
}
const unlistedSessions = bumpOnly("sessions spawned unlisted stay off every list until shown")
const sessionReveals = bumpOnly("a session remembers the last thing it revealed on its desk")
const sessionMoves = bumpOnly("a session remembers the stations it moved away from")

const KIMI_K3 = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }

const refusalFallback: StateDocumentRung = {
  summary: "a ladder names who takes a turn its provider refused, seeded once with Kimi K3",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "agents", ifRecord((agents) => ({
      ...agents,
      ...mapped(agents, "fallback", ifRecord((fallback) => ({ onRefusal: KIMI_K3, ...fallback }))),
    }))),
  }),
}

const piOnOwn = ifRecord((choice) => choice.program === "pi" && !Object.hasOwn(choice, "account") ? { ...choice, account: "own" } : choice)

const piCredentials: StateDocumentRung = {
  summary: "a Pi pick names its credential; one that named none ran on Pi's own sign-in",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
      ...station,
      ...mapped(station, "defaults", ifRecord((defaults) => ({ ...defaults, ...mapped(defaults, "agent", piOnOwn) }))),
    })))),
    ...mapped(raw, "agents", ifRecord((agents) => ({
      ...agents,
      ...mapped(agents, "default", piOnOwn),
      ...mapped(agents, "fallback", ifRecord((fallback) => ({
        ...fallback,
        ...mapped(fallback, "rungs", (rungs) => mapArray(rungs, piOnOwn)),
        ...mapped(fallback, "onRefusal", piOnOwn),
        ...mapped(fallback, "rules", ifRecord((rules) => ({ ...rules, ...mapped(rules, "probes", (probes) => mapArray(probes, piOnOwn)) }))),
      }))),
    }))),
  }),
}

const closedBoardRecency: StateDocumentRung = {
  summary: "closed boards record when they closed",
  apply: (raw, clock) => {
    const stamped = ifRecord((history) => {
      const ids = Object.keys(history)
      return Object.fromEntries(ids.map((id, at) => [
        id,
        { board: history[id], closedAt: new Date(clock.now - (ids.length - 1 - at)).toISOString() },
      ]))
    })
    const stampSession = ifRecord((session) => ({
      ...session,
      ...mapped(session, "run", ifRecord((run) => ({ ...run, ...mapped(run, "archivedBoards", stamped) }))),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, stampSession)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", stampSession),
      })))),
    }
  },
}

const bareModel = ifRecord((model) => {
  if (model.provider !== "") return model
  const { provider: _empty, ...bare } = model
  return bare
})

const choiceWithBareModel = ifRecord((choice) => ({ ...choice, ...mapped(choice, "model", bareModel) }))

const sessionWithBareModels = ifRecord((session) => ({
  ...session,
  ...mapped(session, "run", ifRecord((run) => ({
    ...run,
    ...mapped(run, "configured", choiceWithBareModel),
    ...mapped(run, "fallbackFrom", ifRecord((from) => ({ ...from, ...mapped(from, "choice", choiceWithBareModel) }))),
  }))),
}))

const RULES_BEFORE_RULES = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true }

const fallbackWithRules = ifRecord((agents) => {
  if (!Array.isArray(agents.fallback)) return agents
  const { fallback, ...rest } = agents
  return fallback.length === 0
    ? rest
    : { ...rest, fallback: { rungs: mapArray(fallback, choiceWithBareModel), rules: { ...RULES_BEFORE_RULES } } }
})

const bareModels: StateDocumentRung = {
  summary: "a model named by its bare id carries no empty provider; a ladder carries its rules",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
      ...station,
      ...mapped(station, "defaults", ifRecord((defaults) => ({ ...defaults, ...mapped(defaults, "agent", choiceWithBareModel) }))),
      ...mapped(station, "sessions", (sessions) => mapArray(sessions, sessionWithBareModels)),
    })))),
    ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
      ...entry,
      ...mapped(entry, "session", sessionWithBareModels),
    })))),
    ...mapped(raw, "agents", (agents) => fallbackWithRules(ifRecord((policy) => ({
      ...policy,
      ...mapped(policy, "default", choiceWithBareModel),
    }))(agents))),
    ...mapped(raw, "composer", ifRecord((composer) => ({
      ...composer,
      ...mapped(composer, "recents", (recents) => mapArray(recents, bareModel)),
    }))),
  }),
}

const stoppingStatus = bumpOnly("a conversation's glance may say stopping")
const mailMeta: StateDocumentRung = {
  summary: "mail carries stamped metadata beside its body",
  apply: (raw) => {
    const withMeta = ifRecord((message) => {
      const { delivery, ...rest } = message
      return { ...rest, meta: { delivery: delivery ?? "queue" } }
    })
    const metaSession = ifRecord((session) => ({
      ...session,
      ...mapped(session, "mail", ifRecord((mail) => ({ ...mail, ...mapped(mail, "messages", (messages) => mapArray(messages, withMeta)) }))),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, metaSession)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", metaSession),
      })))),
    }
  },
}

const sessionCallsigns: StateDocumentRung = {
  summary: "every session is called by a word pair",
  apply: (raw) => {
    const sessionsIn = (document: Record<string, unknown>): unknown[] => [
      ...(Array.isArray(document.stations) ? document.stations : []).flatMap((station: unknown) =>
        isRecord(station) && Array.isArray(station.sessions) ? station.sessions : []),
      ...(Array.isArray(document.archived) ? document.archived : []).map((entry: unknown) => isRecord(entry) ? entry.session : undefined),
    ]
    const taken = new Set(sessionsIn(raw).flatMap((session) =>
      isRecord(session) && typeof session.callsign === "string" ? [session.callsign] : []))
    const called = ifRecord((session) => {
      if (typeof session.callsign === "string") return session
      const callsign = callsignOf(String(session.id), taken)
      taken.add(callsign)
      return { ...session, callsign }
    })
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, called)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", called),
      })))),
    }
  },
}

const fallbackProbes: StateDocumentRung = {
  summary: "a ladder's rules name the probes that watch its spent accounts, and a glance may say it waits for an agent",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "agents", ifRecord((agents) => ({
      ...agents,
      ...mapped(agents, "fallback", ifRecord((fallback) => ({
        ...fallback,
        ...mapped(fallback, "rules", ifRecord((rules) => ({ probes: [], ...rules }))),
      }))),
    }))),
  }),
}

const closedBoardFiles: StateDocumentRung = {
  summary: "closed boards leave the document for a file each, and the document keeps their index",
  apply: (raw, context) => {
    const indexed = ifRecord((session) => ({
      ...session,
      ...mapped(session, "run", ifRecord((run) => ({
        ...run,
        ...mapped(run, "archivedBoards", ifRecord((history) => Object.fromEntries(Object.entries(history).map(([boardId, closed]) => {
          if (!isRecord(closed) || !Object.hasOwn(closed, "board")) return [boardId, closed]
          const { board, ...entry } = closed
          context.liftClosedBoard({ sessionId: String(session.id), boardId, board })
          const name = isRecord(board) && typeof board.name === "string" ? { name: board.name } : {}
          return [boardId, { ...name, ...entry }]
        })))),
      }))),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, indexed)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", indexed),
      })))),
    }
  },
}

const readyVersionsActivate: StateDocumentRung = {
  summary: "a version that builds activates on its own, so no station waits with a pending version",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => {
      const { pendingVersion: _pending, ...rest } = station
      return rest
    }))),
  }),
}

const mailSpoken: StateDocumentRung = {
  summary: "a mailbox remembers how far its mail was spoken into the session",
  apply: (raw) => {
    const spokenSession = ifRecord((session) => ({
      ...session,
      ...mapped(session, "mail", ifRecord((mail) => ({ ...mail, spoken: mail.revision }))),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, spokenSession)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", spokenSession),
      })))),
    }
  },
}

const mailPressedBy: StateDocumentRung = {
  summary: "mail an action sent names who pressed it; before, the presser was the mail's author",
  apply: (raw) => {
    const stamped = ifRecord((message) => ({
      ...message,
      ...mapped(message, "meta", ifRecord((meta) => ({
        ...meta,
        ...mapped(meta, "via", ifRecord((via) =>
          Object.hasOwn(via, "action") && !Object.hasOwn(via, "pressedBy") && isRecord(message.from) && message.from.kind !== "station"
            ? { ...via, pressedBy: message.from }
            : via)),
      }))),
    }))
    const pressedSession = ifRecord((session) => ({
      ...session,
      ...mapped(session, "mail", ifRecord((mail) => ({
        ...mail,
        ...mapped(mail, "messages", (messages) => mapArray(messages, stamped)),
      }))),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, pressedSession)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", pressedSession),
      })))),
    }
  },
}

const conversationKeepAlive: StateDocumentRung = {
  summary: "a conversation says whether it stays alive past the idle release; none before it does",
  apply: (raw) => {
    const releasable = ifRecord((session) => ({
      ...session,
      ...mapped(session, "run", ifRecord((run) =>
        run.kind === "conversation" && !Object.hasOwn(run, "keepAlive") ? { ...run, keepAlive: false } : run)),
    }))
    return {
      ...raw,
      ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "sessions", (sessions) => mapArray(sessions, releasable)),
      })))),
      ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
        ...entry,
        ...mapped(entry, "session", releasable),
      })))),
    }
  },
}

const everySession = (raw: Record<string, unknown>, session: (value: unknown) => unknown): Record<string, unknown> => ({
  ...raw,
  ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
    ...station,
    ...mapped(station, "sessions", (sessions) => mapArray(sessions, session)),
  })))),
  ...mapped(raw, "archived", (archived) => mapArray(archived, ifRecord((entry) => ({
    ...entry,
    ...mapped(entry, "session", session),
  })))),
})

const sessionIdentityRevisions: StateDocumentRung = {
  summary: "a session's identity carries the revision every rename advances",
  apply: (raw) => everySession(raw, ifRecord((session) => ({ identityRevision: 0, ...session }))),
}

const mailWhen: StateDocumentRung = {
  summary: "every message names when it may be spoken; mail that named none was sent now",
  apply: (raw) => {
    const named = ifRecord((message) => ({ when: "now", ...message }))
    return everySession(raw, ifRecord((session) => ({
      ...session,
      ...mapped(session, "mail", ifRecord((mail) => ({ ...mail, ...mapped(mail, "messages", (messages) => mapArray(messages, named)) }))),
    })))
  },
}

const conversationRest: StateDocumentRung = {
  summary: "a conversation names why it rests; one the daemon released said so in a flag, and one that said nothing was not resting",
  apply: (raw) => everySession(raw, ifRecord((session) => ({
    ...session,
    ...mapped(session, "run", ifRecord((run) => {
      if (run.kind !== "conversation" || Object.hasOwn(run, "rest")) return run
      if (!Object.hasOwn(run, "restedByDaemon")) return { ...run, rest: { kind: "none" } }
      if (run.restedByDaemon !== true) return run
      const { restedByDaemon: _restedByDaemon, ...named } = run
      return { ...named, rest: { kind: "released" } }
    })),
  }))),
}

const sessionAsks: StateDocumentRung = {
  summary: "a session keeps the questions it asked the person; sessions from before asked none",
  apply: (raw) => everySession(raw, ifRecord((session) => ({ asks: [], ...session }))),
}

const conversationHome: StateDocumentRung = {
  summary: "a conversation a limit moved walks its ladder back up to the best free rung; where it left from stays for the lane, and a refusal's way back keeps its route",
  apply: (raw) => everySession(raw, ifRecord((session) => ({
    ...session,
    ...mapped(session, "run", ifRecord((run) => {
      if (!isRecord(run.fallbackFrom)) return run
      const { fallbackFrom, ...rest } = run
      return Object.hasOwn(fallbackFrom, "refusal") ? { ...rest, leftFrom: fallbackFrom } : { ...rest, home: { kind: "ladder" }, leftFrom: fallbackFrom }
    })),
  }))),
}

const namedLadders: StateDocumentRung = {
  summary: "the one fallback becomes the ladder named default, serving every station; a station no ladder names has none",
  apply: (raw) => {
    const stationIds = Array.isArray(raw.stations) ? raw.stations.flatMap((station: unknown) => isRecord(station) && typeof station.id === "string" ? [station.id] : []) : []
    return {
      ...raw,
      ...mapped(raw, "agents", ifRecord((agents) => {
        if (!Object.hasOwn(agents, "fallback")) return agents
        const { fallback, ...rest } = agents
        return isRecord(fallback) ? { ...rest, ladders: { default: { ...fallback, stations: stationIds } } } : agents
      })),
    }
  },
}

const defaultServesTheRest: StateDocumentRung = {
  summary: "the ladder named default serves every station no other ladder names, so a station that appears later has it without being listed",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "agents", ifRecord((agents) => ({
      ...agents,
      ...mapped(agents, "ladders", ifRecord((ladders) => ({
        ...ladders,
        ...mapped(ladders, "default", ifRecord((ladder) => Array.isArray(ladder.stations) && ladder.stations.length > 0 ? { ...ladder, stations: "rest" } : ladder)),
      }))),
    }))),
  }),
}

const isOwnerlessShell = (station: Record<string, unknown>): boolean =>
  !Object.hasOwn(station, "ownerSessionId") &&
  Array.isArray(station.sessions) && station.sessions.length > 0 &&
  Array.isArray(station.conditions) && station.conditions.some((condition) => isRecord(condition) && condition.kind === "station-unavailable")

const shellsGoHome: StateDocumentRung = {
  summary: "a station left standing only for the sessions in it remembers it outlived its owner, so they go home",
  apply: (raw) => ({
    ...raw,
    ...mapped(raw, "stations", (stations) => mapArray(stations, ifRecord((station) =>
      isOwnerlessShell(station) ? { ...station, formerOwner: { stationId: null } } : station))),
  }),
}

export const withoutAnswerDrafts = ifRecord((board) => {
  if (!Array.isArray(board.comments)) return board
  const comments = board.comments.filter((comment: unknown) => !(isRecord(comment) && comment.state === "draft" && Object.hasOwn(comment, "answer")))
  if (comments.length === board.comments.length) return board
  const { comments: _all, ...rest } = board
  return comments.length === 0 ? rest : { ...rest, comments }
})

const answerDraftsLeave: StateDocumentRung = {
  summary: "answers drafted on a board leave it: Answer now answers at once, so a question answered only in a draft is open again; comment drafts stay",
  apply: (raw) => everySession(raw, ifRecord((session) => ({
    ...session,
    ...mapped(session, "run", ifRecord((run) => ({
      ...run,
      ...mapped(run, "boards", ifRecord((boards) => Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, withoutAnswerDrafts(board)])))),
    }))),
  }))),
}

const isOwnHomeChoice = (program: unknown, choice: Record<string, unknown>): program is string =>
  typeof program === "string" && isHomeProgram(program) && (choice.account === undefined || choice.account === OWN_ACCOUNT)

const namedHomeAccount = (homeAccounts: HomeAccountsOnMachine, program: unknown, choice: Record<string, unknown>): Record<string, unknown> => {
  if (!isOwnHomeChoice(program, choice)) return choice
  const named = homeAccounts[program]?.[0]
  return named === undefined ? choice : { ...choice, account: named }
}

const ladderOnAddedAccounts = (homeAccounts: HomeAccountsOnMachine, ladder: Record<string, unknown>): Record<string, unknown> => {
  const rungs = Array.isArray(ladder.rungs) ? ladder.rungs : []
  const keyOf = (choice: Record<string, unknown>): string => `${String(choice.program)}/${String(choice.account)}`
  const taken = new Set(rungs.filter(isRecord).filter((rung) => !isOwnHomeChoice(rung.program, rung)).map(keyOf))
  const resolved = new Map<string, string | null>()
  for (const rung of rungs) {
    if (!isRecord(rung) || !isOwnHomeChoice(rung.program, rung) || resolved.has(rung.program)) continue
    const signedIn = homeAccounts[rung.program] ?? []
    if (signedIn.length === 0) continue
    resolved.set(rung.program, signedIn.find((name) => !taken.has(`${rung.program}/${name}`)) ?? null)
  }
  const onAdded = (choice: unknown): unknown => {
    if (!isRecord(choice) || !isOwnHomeChoice(choice.program, choice)) return choice
    if (!resolved.has(choice.program)) return namedHomeAccount(homeAccounts, choice.program, choice)
    const named = resolved.get(choice.program)
    return named === null ? null : { ...choice, account: named }
  }
  const kept = (entries: unknown): unknown => Array.isArray(entries) ? entries.map(onAdded).filter((entry) => entry !== null) : entries
  const placed = new Set<string>()
  const ownRungs = rungs.flatMap((rung) => {
    const next = onAdded(rung)
    if (next === null) return []
    if (!isRecord(rung) || !isRecord(next) || !isOwnHomeChoice(rung.program, rung)) return [next]
    if (placed.has(keyOf(next))) return []
    placed.add(keyOf(next))
    return [next]
  })
  const refusal = ladder.onRefusal === undefined ? undefined : onAdded(ladder.onRefusal)
  const { onRefusal: _onRefusal, ...rest } = ladder
  return {
    ...rest,
    ...mapped(ladder, "rungs", () => ownRungs),
    ...(refusal === undefined || refusal === null ? {} : { onRefusal: refusal }),
    ...mapped(ladder, "rules", ifRecord((rules) => ({ ...rules, ...mapped(rules, "probes", kept) }))),
  }
}

const oneByOneMail = bumpOnly("mail may be sent to land one by one")

const addedAccounts: StateDocumentRung = {
  summary: "Claude Code and Codex run only on accounts Tend added: a choice on the machine's own sign-in, or on none, names the machine's added account, and a ladder's own rung names one the ladder does not already climb",
  apply: (raw, { homeAccounts }) => {
    const choice = ifRecord((picked) => namedHomeAccount(homeAccounts, picked.program, picked))
    const wornBy = (run: Record<string, unknown>): Record<string, unknown> => {
      if (run.kind !== "conversation" || (run.configured !== undefined && !isRecord(run.configured))) return run
      const configured = namedHomeAccount(homeAccounts, run.program, isRecord(run.configured) ? run.configured : {})
      return Object.keys(configured).length === 0 ? run : { ...run, configured }
    }
    const withSessions = everySession(raw, ifRecord((session) => ({ ...session, ...mapped(session, "run", ifRecord(wornBy)) })))
    return {
      ...withSessions,
      ...mapped(withSessions, "stations", (stations) => mapArray(stations, ifRecord((station) => ({
        ...station,
        ...mapped(station, "defaults", ifRecord((defaults) => ({ ...defaults, ...mapped(defaults, "agent", choice) }))),
      })))),
      ...mapped(withSessions, "agents", ifRecord((agents) => ({
        ...agents,
        ...mapped(agents, "default", choice),
        ...mapped(agents, "ladders", ifRecord((ladders) => Object.fromEntries(Object.entries(ladders).map(([name, ladder]) => [name, ifRecord((each) => ladderOnAddedAccounts(homeAccounts, each))(ladder)])))),
      }))),
    }
  },
}

const starterBoard = (starter: StarterBoardName) => ({ template: structuredClone(STARTER_BOARDS[starter]), proposals: [] })

const tendiesHaveGardens: StateDocumentRung = {
  summary: "every Tendy has a garden: each session, archived ones too, carries a board from the garden starter, and Home its board as Tend ships it with no Tendy",
  apply: (raw) => ({
    ...everySession(raw, ifRecord((session) => ({ ...session, board: starterBoard("garden") }))),
    homeGarden: { board: starterBoard("home"), tendy: { kind: "none" } },
  }),
}

const liftedSessions = (station: unknown): readonly Record<string, unknown>[] =>
  isRecord(station) && Array.isArray(station.sessions)
    ? station.sessions.map((session: unknown) => ({ stationId: station.id, session }))
    : []

const flatTendies: StateDocumentRung = {
  summary: "a Tendy is saved once, in one list, naming the role that holds it; a station no longer nests its sessions",
  apply: (raw) => {
    const stations: readonly unknown[] = Array.isArray(raw.stations) ? raw.stations : []
    const listed: readonly unknown[] = Array.isArray(raw.tendies) ? raw.tendies : []
    return {
      ...raw,
      ...mapped(raw, "stations", (value) => mapArray(value, ifRecord((station) => {
        if (!Array.isArray(station.sessions)) return station
        const { sessions: _sessions, ...rest } = station
        return rest
      }))),
      tendies: [...listed, ...stations.flatMap(liftedSessions)],
    }
  },
}

const LADDER: readonly StateDocumentRung[] = [
  recencyAndEnvelope,
  failedLaunchHands,
  inboxFeedRetired,
  requestsArrive,
  askLabelsDropped,
  authoredLaunchOverrides,
  capturedReadRoots,
  portableHandoffPrefix,
  stationRename,
  sentWords,
  agentPolicy,
  unlistedSessions,
  closedBoardRecency,
  bareModels,
  stoppingStatus,
  mailMeta,
  sessionCallsigns,
  fallbackProbes,
  closedBoardFiles,
  readyVersionsActivate,
  mailSpoken,
  sessionReveals,
  mailPressedBy,
  conversationKeepAlive,
  sessionIdentityRevisions,
  mailWhen,
  conversationRest,
  sessionAsks,
  sessionMoves,
  refusalFallback,
  piCredentials,
  conversationHome,
  namedLadders,
  defaultServesTheRest,
  shellsGoHome,
  answerDraftsLeave,
  addedAccounts,
  oneByOneMail,
  tendiesHaveGardens,
  flatTendies,
]

export const STATE_DOCUMENT_MIGRATIONS: readonly StateDocumentMigration[] = Object.freeze(
  LADDER.map((rung, from) => Object.freeze({ ...rung, from })),
)

export const STATE_DOCUMENT_SCHEMA_VERSION = STATE_DOCUMENT_MIGRATIONS.length

export type RestoredStateDocument = {
  document: StateDocument
  schemaVersion: number
  writtenBy: string | undefined
  migrations: readonly StateDocumentMigration[]
  closedBoards: readonly LiftedClosedBoard<BoardRecord>[]
}

const refuse: (detail: string) => never = (detail) => {
  throw new Error(`The state document is invalid: ${detail}.`)
}

export const restoreStateDocument = (
  raw: unknown,
  options: StateDocumentClock & { buildId: string; homeAccounts: HomeAccountsOnMachine },
): RestoredStateDocument => {
  if (!isRecord(raw)) refuse("the state document must be an object")
  const { schemaVersion, buildId: envelopeBuild, ...document } = raw
  let writtenBy: unknown = envelopeBuild
  if (schemaVersion === undefined) {
    if (envelopeBuild !== undefined) refuse('the state document carries "buildId" without "schemaVersion"')
    if (Object.hasOwn(document, WRITER_BUILD_KEY)) {
      if (!isBuildIdentity(document[WRITER_BUILD_KEY])) refuse(`${WRITER_BUILD_KEY} must be a build identity`)
      writtenBy = document[WRITER_BUILD_KEY]
    }
  } else {
    if (typeof schemaVersion !== "number" || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
      refuse("schemaVersion must be a positive integer")
    }
    if (!isBuildIdentity(writtenBy)) {
      refuse('a versioned state document must name the build that wrote it in "buildId"')
    }
  }
  const fileVersion = schemaVersion === undefined ? 0 : (schemaVersion as number)
  if (
    fileVersion > STATE_DOCUMENT_SCHEMA_VERSION ||
    (typeof writtenBy === "string" && relateBuilds(options.buildId, writtenBy) === "remote-newer")
  ) {
    throw new StateDocumentNewerError(
      fileVersion,
      STATE_DOCUMENT_SCHEMA_VERSION,
      writtenBy as string,
      options.buildId,
    )
  }
  const migrations = STATE_DOCUMENT_MIGRATIONS.slice(fileVersion)
  const closed: LiftedClosedBoard[] = []
  const context: StateDocumentRungContext = {
    now: options.now,
    homeAccounts: options.homeAccounts,
    liftClosedBoard: (lifted) => {
      closed.push(lifted)
    },
  }
  let lifted: Record<string, unknown> = document
  for (const step of migrations) {
    lifted = step.apply(lifted, context)
  }
  const restored = decodeStateDocument(lifted)
  return {
    document: restored,
    schemaVersion: fileVersion,
    writtenBy: typeof writtenBy === "string" ? writtenBy : undefined,
    migrations,
    closedBoards: closed.map(({ sessionId, boardId, board }) => ({
      sessionId,
      boardId,
      board: decodeBoard(board, `the closed board ${JSON.stringify(boardId)} of ${JSON.stringify(sessionId)}`, refuse),
    })),
  }
}

export const migrationNote = (
  path: string,
  restored: Pick<RestoredStateDocument, "schemaVersion" | "writtenBy" | "migrations">,
): string =>
  `Migrated the state document at ${path} from schema version ${restored.schemaVersion} ` +
  `to ${restored.schemaVersion + restored.migrations.length}` +
  (restored.writtenBy === undefined ? "" : ` (written by build ${restored.writtenBy})`) +
  `: ${restored.migrations.map((step) => `${step.from} → ${step.from + 1}: ${step.summary}`).join("; ")}.`

export const encodeStateDocumentFile = (document: StateDocument, buildId: string): string =>
  `${JSON.stringify(
    { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId, ...document },
    null,
    2,
  )}\n`
