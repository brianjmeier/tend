import type { SessionAwaitAnswer, SessionAwaitInput } from "tend"

export type SessionSource = {
	await(input: SessionAwaitInput): Promise<SessionAwaitAnswer>
	restore(id: string): Promise<void>
}

export type ProvidedSession = { id: string; how: "found" | "restored" | "created" }

export const isOnBoard = async (sessions: SessionSource, id: string): Promise<boolean> =>
	(await sessions.await({ session: { id, until: "gone" }, timeoutMs: 1 })).kind === "timeout"

export const isNotArchived = (error: unknown): boolean => error instanceof Error && error.message.includes("is not in the archive")

export class SessionGone extends Error {
	constructor(readonly sessionId: string) { super(`The session "${sessionId}" is neither on the board nor in the archive.`) }
}

const isRestored = async (sessions: SessionSource, id: string, isKept: boolean): Promise<boolean> => {
	try { await sessions.restore(id) }
	catch (error) {
		if (isKept && !isNotArchived(error) && !(error instanceof SessionGone)) throw error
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
