/**
 * The state document's version and its migration ladder (CS-05).
 *
 * The persisted file is the document wearing two envelope keys:
 * `schemaVersion`, the shape this build wrote, and `buildId`, the build
 * that wrote it. Neither lives on the in-memory document — versioning is
 * a fact about the file, not the value the writer serializes updates over.
 *
 * Reading walks the ladder: a file at an older version passes through each
 * step from its version up to `STATE_DOCUMENT_SCHEMA_VERSION`, on the raw
 * parsed JSON, and only then meets the strict decoder for the current shape.
 * The decoder therefore never backfills — every "written before X existed"
 * rule is one rung, placed by the version it lifts, and a document that
 * skips a rung is refused for what it is. A file a newer build wrote —
 * a newer `schemaVersion`, or the same schema under a build that orders
 * after this one (CS-04's SemVer, prerelease-aware order, shared through
 * `packages/protocol/src/build-version.ts`) — is refused by name (both
 * versions, both builds) and never mistaken for corruption: an older build
 * must not rewrite what a newer one recorded.
 *
 * Version 0 is the unversioned document every build before this one wrote:
 * no envelope keys at all. The last of those builds (CS-04, PR #101)
 * stamped the writing build on the document itself as `writerBuild`; that
 * is the same fact as the envelope's `buildId`, and the 0 → 1 rung moves it
 * there.
 */

import { relateBuilds } from "../../../../packages/protocol/src/build-version"
import {
  GLANCE_LINE_MAX,
  isBuildIdentity,
  isRecord,
} from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeStateDocument, type StateDocument } from "./state-document"
import { renameKey } from "./pre-rename-spelling"

/** The envelope keys the file carries beside the document. */
export const STATE_DOCUMENT_ENVELOPE_KEYS = Object.freeze(["schemaVersion", "buildId"] as const)

/** A file written by a newer build — a schema this build does not
 *  understand, or the same schema under a build that orders after this
 *  one. Not corruption: the file is left exactly where it is. */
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

/** One rung: lifts a raw document one version. Raw means the parsed JSON
 *  before any decoding — a step that meets a shape it does not recognize
 *  leaves it alone for the decoder to refuse. */
export type StateDocumentRung = {
  /** What the rung does, for the log line. */
  readonly summary: string
  apply(raw: Record<string, unknown>, clock: StateDocumentClock): Record<string, unknown>
}

/** A rung at its place on the ladder: it lifts `from` to `from + 1`. */
export type StateDocumentMigration = StateDocumentRung & { readonly from: number }

/** A rung that rewrites nothing: an older document is already the new shape
 *  with an optional key absent. The bump alone is what makes a build that
 *  predates the key refuse a newer document by name, not as corruption. */
const bumpOnly = (summary: string): StateDocumentRung => ({ summary, apply: (raw) => raw })

const mapArray = (value: unknown, map: (entry: unknown) => unknown): unknown =>
  Array.isArray(value) ? value.map(map) : value

/** Whether a value is the old options shape the last decoder accepted: a
 *  nonempty list of bare labels, each a string the glance could hold. The
 *  old decoder read every label with `expectString` and refused one past
 *  `GLANCE_LINE_MAX`, so an array outside that is corruption the rung does
 *  not touch: the strict decoder meets it and refuses. */
const isLegacyOptionLabels = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((label) => typeof label === "string" && label.length <= GLANCE_LINE_MAX)

/** The key the last unversioned build (CS-04, #101) stamped its build on. */
const WRITER_BUILD_KEY = "writerBuild"

/** Version 0 → 1: the facts older daemons backfilled at the decoder or at
 *  boot, moved here so they happen once, by version, and the one fact that
 *  moved off the document.
 *  - a context written before recency existed carries `updatedRevision` 0;
 *  - a session written before the clocks (ledger 18 a) is stamped with its
 *    first sighting — the honest instant this daemon can vouch for — and a
 *    creation without activity takes its creation as its last move;
 *  - the `writerBuild` stamp (#101) leaves the document: it is the
 *    envelope's `buildId`, read by `restoreStateDocument` before the rung
 *    runs, so the strict decoder never meets it.
 *  This rung also lifted a kept Inbox copy's attention (CFG-04); the 2 → 3
 *  rung now drops the whole Inbox record, so that lift has nothing left to
 *  feed and is gone. */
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
    /* A key the file did not carry stays absent, so the decoder names it
       as missing rather than as the wrong shape. */
    const { [WRITER_BUILD_KEY]: _stamp, ...rest } = raw
    return {
      ...rest,
      ...(raw.contexts === undefined ? {} : { contexts }),
      ...(raw.archived === undefined ? {} : { archived }),
    }
  },
}

/** Version 1 → 2: a failed launch names whose hand it was (PR-03). A record
 *  written before the caller was stored is the user's — every such hand was
 *  treated as one then, so old data keeps reading as it did. Only the
 *  `failed` records of refused actions carry it; a rung that meets any
 *  other shape leaves it for the decoder. Kept as history: the 2 → 3 rung
 *  drops every such record with the feed that read them. */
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

/** Whether a stored answer's key is one a caller can replay under: the
 *  daemon namespaces every stamped invocation as a JSON array (its caller's
 *  kind first). A key that is not one was minted for an unstamped call. */
const isReplayableKey = (key: string): boolean => {
  try { return Array.isArray(JSON.parse(key)) }
  catch { return false }
}

/** Version 2 → 3: the Inbox feed is gone (its page went in #173, its
 *  daemon feed after). A document written while it existed carries the one
 *  user's Inbox record — first sightings, read marks, kept copies — as
 *  `inbox`, and each context's projected rows as `inboxItems`. It also
 *  carries the feed's fourth source: every refused action's `failed` record
 *  (verb, input, moment, hand) on its stored answer, and — for a caller that
 *  stamped no invocation — a whole answer kept under a minted key only so
 *  the feed could list it. Nothing reads any of it any more, so the rung
 *  drops the record, the rows, every `failed` record, and every answer kept
 *  under a minted key; a replayable answer keeps its outcome and message
 *  exactly, and everything else is left as it was. A shape the rung does not
 *  know is left for the decoder to refuse. */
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
      /* A retained answer is someone's to collect, whatever its key. */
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

/** Version 3 → 4: requests between contexts arrive (SDK-08). A document
 *  written before them has none standing, so the rung adds the empty list —
 *  the strict decoder requires the key and never backfills it. A file that
 *  somehow already carries the key is left for the decoder to judge. */
const requestsArrive: StateDocumentRung = {
  summary: "requests arrive: none standing",
  apply: (raw) => (Object.hasOwn(raw, "requests") ? raw : { ...raw, requests: [] }),
}

/** Version 4 → 5: the glance's ask options became exact `{ value, label }`
 *  records (R10). A document written before that carries the bare labels the
 *  program showed, which the current decoder refuses; the rung drops the
 *  options from that one ask and leaves everything else — the request id,
 *  the kind, freeform or open, the question, and every session, history,
 *  resume and draft fact — exactly as it found it. An ask with no options
 *  opens the desk until the program's next replay reconstructs exact
 *  identities. No value is invented and no verdict guessed: options already
 *  shaped as records, an empty list, and an ask with none are left for the
 *  decoder to read, and every malformed shape — a mixed list, a non-list,
 *  a label past the glance's line, options on a kind that never carried
 *  them — is left for it to refuse. */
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

/** Version 5 → 6: a conversation records its launch as a program id plus
 *  the author's explicit `cwd`/`env`, and derives the executable, argv and
 *  environment again at each launch (SDK-03). A record written before that
 *  keeps its raw launch — executable, argv and recorded environment — byte
 *  for byte: this rung manufactures no authored provenance, strips no
 *  recorded environment, and rewrites nothing. The strict decoder reads
 *  both shapes, and the bump is what tells a build that predates the
 *  configured shape to refuse a newer document by name rather than mistake
 *  it for corruption. */
const authoredLaunchOverrides = bumpOnly("conversation launches record only authored overrides")

/** Version 6 → 7: a conversation records the read roots its program declared
 *  at its last trusted spawn or revive, bound to that incarnation's epoch
 *  (transcript authority). A document written before that carries no grant,
 *  which is exactly the state directory alone: this rung manufactures no
 *  root, widens no read scope, and rewrites nothing. The strict decoder reads
 *  the optional key; the bump is what tells a build that predates the
 *  authority to refuse a newer document by name rather than mistake it for
 *  corruption. */
const capturedReadRoots = bumpOnly("conversations record the read roots captured at spawn or revive")

/** Version 7 → 8: a switched or forked conversation records the portable
 *  context a program handoff carried forward — the source program id, the
 *  file in its state directory that holds the canonical source history (by
 *  name, SHA-256, row count and size; the rows themselves never ride the
 *  document), and the pending/sending/sent lifecycle — and the Tend-owned
 *  directories its earlier programs kept (`retired`), removed with the
 *  conversation. A document written before that carries neither, which is
 *  exactly a conversation that never switched: this rung manufactures no
 *  prefix, drops no record and rewrites nothing. The strict decoder reads the optional key; the bump is what tells
 *  a build that predates the handoff to refuse a newer document by name
 *  rather than mistake it for corruption.
 *
 *  Amended in place (2026-09-23): the rung's first draft carried the rows
 *  inline, bounded at 4000 rows / 8 MiB. No build that wrote it was ever
 *  released, so the shape is changed here rather than laddered, and an
 *  inline prefix is refused as the shape of no build. The branch's rungs were
 *  numbered 3 → 7 before SDK-08 took the 3 → 4 rung; they now follow it,
 *  4 → 8, so a document main wrote at 4 walks every one of them. */
const portableHandoffPrefix = bumpOnly("switched conversations record their portable handoff prefix and retired directories")

/** A record's field mapped, and absent when the record has none — so a
 *  shape the rung does not know reaches the strict decoder as it was. */
const mapped = (record: Record<string, unknown>, key: string, map: (value: unknown) => unknown): Record<string, unknown> =>
  record[key] === undefined ? {} : { [key]: map(record[key]) }

/** A record mapped; anything else left for the decoder to refuse. */
const ifRecord = (map: (record: Record<string, unknown>) => unknown) => (value: unknown): unknown =>
  isRecord(value) ? map(value) : value

/** `{ kind: "context", contextId }` — a message's, a request's or an
 *  answer's author — becomes `{ kind: "station", stationId }`. */
const stationAuthor = ifRecord((author) =>
  author.kind === "context" ? renameKey({ ...author, kind: "station" }, "contextId", "stationId") : author)

/** `{ context: id }` — a board's selector, a comment's hand, a card's slot,
 *  a ref's desk target — becomes `{ station: id }`. */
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

/** The procedure names an agent's retained answer is keyed by. */
const STATION_PROCEDURE_NAMES: Readonly<Record<string, string>> = {
  "contexts.configure": "stations.configureDefaults",
  "contexts.programs": "stations.programs",
  "contexts.start": "stations.start",
  "contexts.load": "stations.load",
  "contexts.source": "stations.source",
  "contexts.history": "stations.history",
  "context-source-replacement": "station-source-replacement",
}

/** A stored answer's key is a JSON array; the names inside it follow the
 *  procedures they name, so a caller replaying after the upgrade still
 *  collects its answer. A key that is not such an array is left alone. */
const stationInvocationKey = (key: string): string => {
  let parsed: unknown
  try { parsed = JSON.parse(key) } catch { return key }
  if (!Array.isArray(parsed)) return key
  return JSON.stringify(parsed.map((part) =>
    typeof part === "string" && Object.hasOwn(STATION_PROCEDURE_NAMES, part) ? STATION_PROCEDURE_NAMES[part] : part))
}

/** Version 8 → 9: the station rename. Every field that names the Tend unit
 *  takes the station spelling — the list itself (`contexts` → `stations`),
 *  a session's card slot, its lifecycle owner, its refs' desk targets and
 *  its mail's authors, the archive's owner, every request author and
 *  answerer, board selectors and comment hands, the unavailable condition,
 *  and the procedure names inside stored answers' keys. Nothing else is
 *  touched: draws, card slots' contents and board shapes are the authors'
 *  own and keep every byte, and every id, revision and transcript reference
 *  stays exactly as it was. A document that already carries a station key
 *  beside its old one is left for the strict decoder to refuse, never
 *  resolved by a silent winner. */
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

/** Conversations keep the person's sent words (`run.sent`) for the
 *  composer's ↑ / ↓; an older document has none. */
const sentWords = bumpOnly("conversations keep the person's sent words")

/** The agent policy (docs/adr/2026-09-30-agent-policy.md). The document
 *  gains the daemon's `agents` record, a station's defaults gain an `agent`
 *  override, a conversation's worn configuration gains its `account`, and a
 *  conversation a fallback moved gains `fallbackFrom`. A document written
 *  before carries none of them, which is exactly no policy: the station's
 *  declared agent, its own account, no move. The one thing rewritten is a
 *  station's default model, which becomes its agent override on the
 *  declared agent it was set against. */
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
/** A session may be spawned `unlisted` and keep it until it is shown; an
 *  older document has none. */
const unlistedSessions = bumpOnly("sessions spawned unlisted stay off every list until shown")

/** A closed board records when it closed (`{ board, closedAt }`), and a
 *  conversation keeps the newest by that instant, never by id. A document
 *  written before has no instants: its closed boards are stamped in the
 *  order it holds them, a millisecond apart and the last at the migration's
 *  instant, so the order they had is the order they keep. */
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

/** A model a program names by a bare id was written with an empty provider;
 *  it now names none. Any other shape is left for the decoder. */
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

/** The rules a ladder written before rules existed was walked by: a warning
 *  left the conversation where it was, the target compacted from 20% of its
 *  window, and a moved conversation went back at reset. The rung writes them
 *  into the document beside that ladder; nothing reads them from here. */
const RULES_BEFORE_RULES = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true }

/** A stored ladder becomes a fallback carrying its rules; an empty one was
 *  no fallback, and is dropped. Any other shape is left for the decoder. */
const fallbackWithRules = ifRecord((agents) => {
  if (!Array.isArray(agents.fallback)) return agents
  const { fallback, ...rest } = agents
  return fallback.length === 0
    ? rest
    : { ...rest, fallback: { rungs: mapArray(fallback, choiceWithBareModel), rules: { ...RULES_BEFORE_RULES } } }
})

/** A model a program names by its bare id (Claude Code, Codex) is
 *  `{ modelId }`, no longer `{ provider: "", modelId }`: in a conversation's
 *  worn configuration and the choice a fallback moved it off, a station's
 *  agent override, the agent policy's default and ladder, and the composer's
 *  recents. A model with a provider, and every other byte, stays as it was.
 *  The policy's ladder becomes a fallback carrying the rules it was walked
 *  by, written into the document. */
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

/** A conversation's glance may say `stopping` while a stop the person asked
 *  for has not landed; an older document never does. */
const stoppingStatus = bumpOnly("a conversation's glance may say stopping")
/** Mail carries stamped metadata beside its body (docs/adr/
 *  2026-10-01-mail-metadata.md). A message's top-level `delivery` moves into
 *  `meta`, and a message that named none was queued, so it reads `queue`.
 *  Nothing older was sent through a station the daemon recorded, so no
 *  message gains `via` or tags. */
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

/** The ladder, oldest first. A rung's place is the version it lifts, and the
 *  ladder's length is the version this build writes: adding a migration is
 *  appending its rung here. */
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
]

export const STATE_DOCUMENT_MIGRATIONS: readonly StateDocumentMigration[] = Object.freeze(
  LADDER.map((rung, from) => Object.freeze({ ...rung, from })),
)

/** The shape this build writes and reads without migration. */
export const STATE_DOCUMENT_SCHEMA_VERSION = STATE_DOCUMENT_MIGRATIONS.length

export type RestoredStateDocument = {
  document: StateDocument
  /** The version the file was at before the ladder ran. */
  schemaVersion: number
  /** The build that wrote the file; `undefined` for an unversioned one. */
  writtenBy: string | undefined
  /** The rungs applied, oldest first — empty when the file was current. */
  migrations: readonly StateDocumentMigration[]
}

const refuse: (detail: string) => never = (detail) => {
  throw new Error(`The state document is invalid: ${detail}.`)
}

/** The parsed file, through the ladder and the strict decoder. */
export const restoreStateDocument = (
  raw: unknown,
  options: StateDocumentClock & { buildId: string },
): RestoredStateDocument => {
  if (!isRecord(raw)) refuse("the state document must be an object")
  const { schemaVersion, buildId: envelopeBuild, ...document } = raw
  let writtenBy: unknown = envelopeBuild
  if (schemaVersion === undefined) {
    if (envelopeBuild !== undefined) refuse('the state document carries "buildId" without "schemaVersion"')
    /* The unversioned file's own stamp (#101) is the build that wrote it. */
    if (Object.hasOwn(document, WRITER_BUILD_KEY)) {
      if (!isBuildIdentity(document[WRITER_BUILD_KEY])) refuse(`${WRITER_BUILD_KEY} must be a build identity`)
      writtenBy = document[WRITER_BUILD_KEY]
    }
  } else {
    if (typeof schemaVersion !== "number" || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
      refuse("schemaVersion must be a positive integer")
    }
    if (typeof writtenBy !== "string" || writtenBy.length === 0) {
      refuse('a versioned state document must name the build that wrote it in "buildId"')
    }
  }
  const fileVersion = schemaVersion === undefined ? 0 : (schemaVersion as number)
  if (
    fileVersion > STATE_DOCUMENT_SCHEMA_VERSION ||
    (typeof writtenBy === "string" && relateBuilds(options.buildId, writtenBy) === "remote-newer")
  ) {
    /* Newer by schema, or by build at a schema this build knows: either
       way a build after this one recorded it, and this one must not
       rewrite it. A build id that is not a version orders nothing. */
    throw new StateDocumentNewerError(
      fileVersion,
      STATE_DOCUMENT_SCHEMA_VERSION,
      writtenBy as string,
      options.buildId,
    )
  }
  const migrations = STATE_DOCUMENT_MIGRATIONS.slice(fileVersion)
  let lifted: Record<string, unknown> = document
  for (const step of migrations) {
    lifted = step.apply(lifted, options)
  }
  return {
    document: decodeStateDocument(lifted),
    schemaVersion: fileVersion,
    writtenBy: typeof writtenBy === "string" ? writtenBy : undefined,
    migrations,
  }
}

/** The boot log's line for a file the ladder lifted: where, from and to
 *  which version, the build that wrote it, and every rung in order. */
export const migrationNote = (
  path: string,
  restored: Pick<RestoredStateDocument, "schemaVersion" | "writtenBy" | "migrations">,
): string =>
  `Migrated the state document at ${path} from schema version ${restored.schemaVersion} ` +
  `to ${restored.schemaVersion + restored.migrations.length}` +
  (restored.writtenBy === undefined ? "" : ` (written by build ${restored.writtenBy})`) +
  `: ${restored.migrations.map((step) => `${step.from} → ${step.from + 1}: ${step.summary}`).join("; ")}.`

/** The file's text: the envelope first, then the document, pretty-printed
 *  with a trailing newline like every file the daemon writes. */
export const encodeStateDocumentFile = (document: StateDocument, buildId: string): string =>
  `${JSON.stringify(
    { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId, ...document },
    null,
    2,
  )}\n`
