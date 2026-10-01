/**
 * A session for whoever needs one, by id — Rails' find-or-create, for
 * sessions: the remembered one when it is still on the board, the same one
 * back from the archive when it went there, and a new one only when the
 * daemon has neither. The caller keeps the id and says how to create; the
 * daemon is asked, never the caller's memory of it.
 *
 * Restoring an archived session runs the owner's restore hook (a Worker's
 * clone is reprovisioned), so what comes back is what the caller
 * remembered, ready to be spoken to. Sending to it is the caller's next
 * step, not this one's. A caller that keeps its conversations (`isKept`)
 * hears a refused restore as the start's refusal; only a session the daemon
 * no longer holds at all is replaced.
 */
import type { SessionAwaitAnswer, SessionAwaitInput } from "tend"

export type SessionSource = {
	await(input: SessionAwaitInput): Promise<SessionAwaitAnswer>
	restore(id: string): Promise<void>
}

export type ProvidedSession = { id: string; how: "found" | "restored" | "created" }

/* `await … until gone` answers at once when the session is off the board,
   and times out as soon as it may when it is on it: the one read that asks
   the daemon where a session stands right now. */
const isOnBoard = async (sessions: SessionSource, id: string): Promise<boolean> =>
	(await sessions.await({ session: { id, until: "gone" }, timeoutMs: 1 })).kind === "timeout"

/* The daemon's word when it holds no archived record of the session: there is nothing left to restore. */
const isNotArchived = (error: unknown): boolean => error instanceof Error && error.message.includes("is not in the archive")

/* A kept conversation is never replaced behind a refused restore: the refusal is the start's. */
const isRestored = async (sessions: SessionSource, id: string, isKept: boolean): Promise<boolean> => {
	try { await sessions.restore(id) }
	catch (error) {
		if (isKept && !isNotArchived(error)) throw error
		return false
	}
	return true
}

export const findOrCreateSession = async (
	sessions: SessionSource,
	remembered: string | null,
	create: () => Promise<{ id: string }>,
	{ isKept = false }: { isKept?: boolean } = {},
): Promise<ProvidedSession> => {
	if (remembered !== null && (await isOnBoard(sessions, remembered))) return { id: remembered, how: "found" }
	if (remembered !== null && (await isRestored(sessions, remembered, isKept))) return { id: remembered, how: "restored" }
	return { ...(await create()), how: "created" }
}
