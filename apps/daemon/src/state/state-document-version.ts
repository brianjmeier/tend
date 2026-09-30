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
 * rule is one rung, named by the version it lifts, and a document that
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

/** The shape this build writes and reads without migration. */
export const STATE_DOCUMENT_SCHEMA_VERSION = 9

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

/** One rung: lifts a raw document from `from` to `from + 1`. Raw means the
 *  parsed JSON before any decoding — a step that meets a shape it does not
 *  recognize leaves it alone for the decoder to refuse. */
export type StateDocumentMigration = {
  readonly from: number
  /** What the rung does, for the log line. */
  readonly summary: string
  apply(raw: Record<string, unknown>, clock: StateDocumentClock): Record<string, unknown>
}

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
const migrateV0ToV1: StateDocumentMigration = {
  from: 0,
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
const migrateV1ToV2: StateDocumentMigration = {
  from: 1,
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
const migrateV2ToV3: StateDocumentMigration = {
  from: 2,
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
const migrateV3ToV4: StateDocumentMigration = {
  from: 3,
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
const migrateV4ToV5: StateDocumentMigration = {
  from: 4,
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
const migrateV5ToV6: StateDocumentMigration = {
  from: 5,
  summary: "conversation launches record only authored overrides",
  apply: (raw) => raw,
}

/** Version 6 → 7: a conversation records the read roots its program declared
 *  at its last trusted spawn or revive, bound to that incarnation's epoch
 *  (transcript authority). A document written before that carries no grant,
 *  which is exactly the state directory alone: this rung manufactures no
 *  root, widens no read scope, and rewrites nothing. The strict decoder reads
 *  the optional key; the bump is what tells a build that predates the
 *  authority to refuse a newer document by name rather than mistake it for
 *  corruption. */
const migrateV6ToV7: StateDocumentMigration = {
  from: 6,
  summary: "conversations record the read roots captured at spawn or revive",
  apply: (raw) => raw,
}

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
const migrateV7ToV8: StateDocumentMigration = {
  from: 7,
  summary: "switched conversations record their portable handoff prefix and retired directories",
  apply: (raw) => raw,
}

/** One key renamed where it stands, every other key kept in its place. */
const renameKey = (record: Record<string, unknown>, from: string, to: string): Record<string, unknown> =>
  !Object.hasOwn(record, from) || Object.hasOwn(record, to)
    ? record
    : Object.fromEntries(Object.entries(record).map(([key, value]) => [key === from ? to : key, value]))

/** `{ kind: "context", contextId }` — a message's, a request's or an
 *  answer's author — becomes `{ kind: "station", stationId }`. */
const stationAuthor = (author: unknown): unknown =>
  isRecord(author) && author.kind === "context"
    ? renameKey({ ...author, kind: "station" }, "contextId", "stationId")
    : author

/** `{ context: id }` — a board's selector or a comment's hand — becomes
 *  `{ station: id }`; "user" and `{ session }` stay as they are. */
const stationHand = (hand: unknown): unknown => (isRecord(hand) ? renameKey(hand, "context", "station") : hand)

const stationBoards = (boards: unknown): unknown => {
  if (!isRecord(boards)) return boards
  return Object.fromEntries(Object.entries(boards).map(([id, board]) => {
    if (!isRecord(board)) return [id, board]
    const comments = mapArray(board.comments, (comment) => {
      if (!isRecord(comment)) return comment
      return {
        ...comment,
        author: stationHand(comment.author),
        ...(comment.resolvedBy === undefined ? {} : { resolvedBy: stationHand(comment.resolvedBy) }),
        ...(comment.replies === undefined
          ? {}
          : { replies: mapArray(comment.replies, (reply) => (isRecord(reply) ? { ...reply, author: stationHand(reply.author) } : reply)) }),
      }
    })
    return [id, {
      ...board,
      ...(board.selectedBy === undefined ? {} : { selectedBy: stationHand(board.selectedBy) }),
      ...(board.comments === undefined ? {} : { comments }),
    }]
  }))
}

const stationSession = (session: unknown): unknown => {
  if (!isRecord(session)) return session
  const card = isRecord(session.card) ? renameKey(session.card, "context", "station") : session.card
  const refs = mapArray(session.refs, (ref) =>
    isRecord(ref) && isRecord(ref.target) ? { ...ref, target: renameKey(ref.target, "context", "station") } : ref)
  const mail = isRecord(session.mail)
    ? { ...session.mail, messages: mapArray(session.mail.messages, (message) =>
        isRecord(message) ? { ...message, from: stationAuthor(message.from) } : message) }
    : session.mail
  const lifecycleOwner = isRecord(session.lifecycleOwner)
    ? renameKey(session.lifecycleOwner, "contextId", "stationId")
    : session.lifecycleOwner
  const run = isRecord(session.run)
    ? {
        ...session.run,
        ...(session.run.boards === undefined ? {} : { boards: stationBoards(session.run.boards) }),
        ...(session.run.archivedBoards === undefined ? {} : { archivedBoards: stationBoards(session.run.archivedBoards) }),
      }
    : session.run
  return {
    ...session,
    ...(session.card === undefined ? {} : { card }),
    ...(session.refs === undefined ? {} : { refs }),
    ...(session.mail === undefined ? {} : { mail }),
    ...(session.lifecycleOwner === undefined ? {} : { lifecycleOwner }),
    ...(session.run === undefined ? {} : { run }),
  }
}

/** The procedure names an agent's retained answer is keyed by. */
const STATION_PROCEDURE_NAMES: Readonly<Record<string, string>> = {
  "contexts.configure": "stations.configureDefaults",
  "contexts.programs": "stations.programs",
  "contexts.start": "stations.start",
  "contexts.load": "stations.load",
  "contexts.source": "stations.source",
  "contexts.history": "stations.history",
  "contexts.models": "stations.models",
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
const migrateV8ToV9: StateDocumentMigration = {
  from: 8,
  summary: "the station rename: every field naming the Tend unit takes the station spelling",
  apply: (raw) => {
    const stations = mapArray(raw.contexts, (station) => {
      if (!isRecord(station)) return station
      return {
        ...station,
        ...(station.boards === undefined ? {} : { boards: stationBoards(station.boards) }),
        conditions: mapArray(station.conditions, (condition) =>
          isRecord(condition) && condition.kind === "context-unavailable" ? { ...condition, kind: "station-unavailable" } : condition),
        sessions: mapArray(station.sessions, stationSession),
      }
    })
    const archived = mapArray(raw.archived, (entry) =>
      isRecord(entry) ? { ...renameKey(entry, "contextId", "stationId"), session: stationSession(entry.session) } : entry)
    const requests = mapArray(raw.requests, (request) => {
      if (!isRecord(request)) return request
      const outcome = isRecord(request.outcome) && request.outcome.by !== undefined
        ? { ...request.outcome, by: stationAuthor(request.outcome.by) }
        : request.outcome
      return { ...request, from: stationAuthor(request.from), outcome }
    })
    const invocations = isRecord(raw.invocations)
      ? Object.fromEntries(Object.entries(raw.invocations).map(([key, answer]) => [stationInvocationKey(key), answer]))
      : raw.invocations
    const retainedInvocations = mapArray(raw.retainedInvocations, (key) =>
      typeof key === "string" ? stationInvocationKey(key) : key)
    const document = raw.contexts === undefined || Object.hasOwn(raw, "stations") ? raw : renameKey(raw, "contexts", "stations")
    return {
      ...document,
      ...(raw.contexts === undefined || Object.hasOwn(raw, "stations") ? {} : { stations }),
      ...(raw.archived === undefined ? {} : { archived }),
      ...(raw.requests === undefined ? {} : { requests }),
      ...(raw.invocations === undefined ? {} : { invocations }),
      ...(raw.retainedInvocations === undefined ? {} : { retainedInvocations }),
    }
  },
}

/** The ladder, one rung per version, in order; `STATE_DOCUMENT_SCHEMA_VERSION`
 *  is its length. */
export const STATE_DOCUMENT_MIGRATIONS: readonly StateDocumentMigration[] = Object.freeze([
  migrateV0ToV1,
  migrateV1ToV2,
  migrateV2ToV3,
  migrateV3ToV4,
  migrateV4ToV5,
  migrateV5ToV6,
  migrateV6ToV7,
  migrateV7ToV8,
  migrateV8ToV9,
])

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
  const migrations = STATE_DOCUMENT_MIGRATIONS.filter((step) => step.from >= fileVersion)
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

/** The file's text: the envelope first, then the document, pretty-printed
 *  with a trailing newline like every file the daemon writes. */
export const encodeStateDocumentFile = (document: StateDocument, buildId: string): string =>
  `${JSON.stringify(
    { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId, ...document },
    null,
    2,
  )}\n`
