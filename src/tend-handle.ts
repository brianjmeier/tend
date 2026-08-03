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

import type { StateDocument } from "./state-document"
import type { StateWriter } from "./state-writer"
import type { Launch, Tend } from "./tend/index"

/**
 * Copy `value` as the JSON it will travel as, or refuse naming the path.
 * `Date` and friends serialize through their own `toJSON`, faithfully to
 * what the wire will carry.
 */
/* Exported again the moment it grew a second caller: command results cross
   the wire as JSON too, and hosting refuses what JSON cannot carry with the
   same walk and the same path-naming voice. */
export const toJsonPaint = (value: unknown, path: string): unknown => {
  if (value === null) return null
  switch (typeof value) {
    case "string":
    case "boolean":
      return value
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error(`${path} is ${value}, which JSON cannot carry.`)
      }
      return value
    case "object":
      break
    default:
      throw new Error(`${path} is a ${typeof value}, which JSON cannot carry.`)
  }
  const asJson = (value as { toJSON?: () => unknown }).toJSON
  if (typeof asJson === "function") {
    return toJsonPaint(asJson.call(value), path)
  }
  if (Array.isArray(value)) {
    return value.map((entry, index) => toJsonPaint(entry, `${path}[${index}]`))
  }
  const copy: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = toJsonPaint(entry, `${path}.${key}`)
  }
  return copy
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

/** The session verbs, as a seam: sessions land as an implementation of this. */
export type SessionVerbs = {
  spawn(input: { displayName: string; launch: Launch }): Promise<{ id: string }>
  kill(id: string): Promise<void>
  revive(id: string): Promise<void>
  move(id: string, contextId: string): Promise<void>
  draw(id: string, card: unknown): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  rename(id: string, displayName: string): Promise<void>
}

/** A context activation's commit authority. Async session work carries this
 *  through to the writer instead of checking only before it starts. */
export type MutationLease = {
  assertLive(): void
}

const notBuilt = (verb: string): Promise<never> =>
  Promise.reject(new Error(`The verb sessions.${verb} is not built yet.`))

const sessionVerbsNotBuilt: SessionVerbs = {
  spawn: () => notBuilt("spawn"),
  kill: () => notBuilt("kill"),
  revive: () => notBuilt("revive"),
  move: () => notBuilt("move"),
  draw: () => notBuilt("draw"),
  archive: () => notBuilt("archive"),
  restore: () => notBuilt("restore"),
  rename: () => notBuilt("rename"),
}

export const makeTendHandle = (options: {
  contextId: string
  writer: StateWriter
  sessionVerbs?: SessionVerbs | ((lease: MutationLease) => SessionVerbs)
  /** Answers true once this handle's activation was superseded (§6): a
   *  reloaded context's old closure may wake mid-await, and its writes must
   *  refuse rather than paint over the version that replaced it. */
  revoked?: () => boolean
}): Tend => {
  const { contextId, writer } = options

  const assertLive = () => {
    if (options.revoked?.() === true) {
      throw new Error(
        `The context "${contextId}" was reloaded; this handle belongs to a retired activation.`,
      )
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
    await writer.write((document: StateDocument) => {
      lease.assertLive()
      if (!document.contexts.some((context) => context.id === contextId)) {
        throw new Error(`The context "${contextId}" is not on the canvas.`)
      }
      return {
        ...document,
        contexts: document.contexts.map((context) =>
          context.id === contextId ? { ...context, draw: carried } : context,
        ),
      }
    })
  }

  return {
    draw: drawRegion,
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
      rename: async (id, displayName) => {
        assertLive()
        return sessionVerbs.rename(id, displayName)
      },
    },
  }
}
