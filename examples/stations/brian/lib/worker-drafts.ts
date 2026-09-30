/**
 * New worker drafts: a Worker started the moment the person asks for one,
 * before a word is typed. Its session is spawned unlisted and interactive —
 * no brief, the program waiting — and its roster entry is `provisional`, off
 * the rows. The person's first message locks it into an ordinary Worker;
 * closing the draft, or starting it over on another workspace, lets the
 * session and its clone go: archived, then deleted, through the one
 * lifecycle path.
 */
import { boundedDisplayName } from "./display-name";
import { validGoal } from "./delegation-admission";
import { goalTitle } from "./text";
import { slotFromDisplayName, workerIdentity } from "./worker-identity";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { WorkerStation } from "./worker-tend";

export const DRAFT_GOAL = "New worker";
/** A draft nobody has sent a word into for this long was left open and forgotten. */
export const DRAFT_TTL_MS = 60 * 60 * 1000;

export interface DraftTend {
	sessions: {
		archive(id: string): Promise<void>;
		delete(id: string): Promise<void>;
		show(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		draft(input: { id: string; draft: string }): Promise<void>;
	};
}

const quietly = async (work: Promise<unknown>): Promise<void> => {
	await work.catch(() => undefined);
};

export const createWorkerDrafts = ({
	roster,
	discardPending,
	now = () => Date.now(),
}: {
	roster: WorkerRoster;
	now?: () => number;
	/** The lifecycle's disposal of an entry that never became a session. */
	discardPending(tend: DraftTend, slot: string): Promise<void>;
}) => {
	const draftOf = async (sessionId: string): Promise<RosterEntry | undefined> =>
		(await roster.entries()).find((entry) => entry.provisional === true && entry.sessionId === sessionId);

	/** A session let go: archived through the lifecycle hook, then deleted,
	 *  clone and all — the two ends a session has. */
	const letGo = async (tend: DraftTend, sessionId: string): Promise<void> => {
		await tend.sessions.archive(sessionId);
		await tend.sessions.delete(sessionId);
	};

	/** Session and clone go through the lifecycle hook; the entry leaves
	 *  whole, so a draft nobody sent leaves nothing behind. */
	const discard = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry?.provisional !== true) return;
		const isOnBoard = entry.sessionId !== undefined && ctx.sessions.some((session) => session.id === entry.sessionId);
		if (isOnBoard) await letGo(tend, entry.sessionId!);
		else if (entry.sessionId === undefined) await quietly(discardPending(tend, slot));
		await roster.mutate((entries) => ({ entries: entries.filter((candidate) => candidate.slot !== slot), result: undefined }));
	};

	/** The person's first word: the draft becomes the Worker that word asks
	 *  for, listed under it, and every other draft is let go in the
	 *  background. Answers false when the session is no draft. */
	const lock = async (tend: DraftTend, ctx: WorkerStation, sessionId: string, words: string): Promise<boolean> => {
		const entry = await draftOf(sessionId);
		if (entry === undefined) return false;
		const goal = validGoal(words.trim() === "" ? DRAFT_GOAL : words.trim());
		await tend.sessions.rename(sessionId, { displayName: boundedDisplayName(workerIdentity(entry.slot), goalTitle(goal)), subtitle: goal });
		/* Shown before the entry stops being a draft, so no reap ever sees a
		   listed-less session without its draft. */
		await tend.sessions.show(sessionId);
		await roster.patch(entry.slot, (held) => {
			const { provisional: _, ...locked } = held;
			return { ...locked, goal };
		});
		const others = (await roster.entries()).filter((candidate) => candidate.provisional === true && candidate.slot !== entry.slot);
		void Promise.all(others.map((other) => quietly(discard(tend, ctx, other.slot))));
		return true;
	};

	/** Once per activation every draft is let go: nobody is holding one a
	 *  restart or a replacement left behind, and a draft still open starts
	 *  itself again. On every pass a draft older than `DRAFT_TTL_MS` goes the
	 *  same way, and an unlisted session no draft owns — a spawn that landed
	 *  after its draft was discarded — is let go. */
	let hasReapedDrafts = false;
	const isForgotten = (entry: RosterEntry): boolean =>
		entry.createdAt !== undefined && now() - Date.parse(entry.createdAt) > DRAFT_TTL_MS;
	const reap = async (tend: DraftTend, ctx: WorkerStation): Promise<void> => {
		const discarded = new Set<string>();
		const isFirstPass = !hasReapedDrafts;
		hasReapedDrafts = true;
		for (const entry of (await roster.entries()).filter((candidate) => candidate.provisional === true && (isFirstPass || isForgotten(candidate)))) {
			await quietly(discard(tend, ctx, entry.slot));
			if (entry.sessionId !== undefined) discarded.add(entry.sessionId);
		}
		const entries = await roster.entries();
		const drafted = new Set(entries.flatMap((entry) => (entry.provisional === true && entry.sessionId !== undefined ? [entry.sessionId] : [])));
		const pending = new Set(entries.flatMap((entry) => (entry.provisional === true && entry.sessionId === undefined ? [entry.slot] : [])));
		for (const session of ctx.sessions) {
			if (session.unlisted !== true || drafted.has(session.id) || discarded.has(session.id)) continue;
			const slot = slotFromDisplayName(session.displayName);
			if (slot !== undefined && pending.has(slot)) continue;
			await quietly(letGo(tend, session.id));
		}
	};

	/** Words typed before the draft's session stood: its composer's draft. */
	const hold = async (tend: DraftTend, sessionId: string, words: string): Promise<void> => {
		if ((await draftOf(sessionId)) === undefined) throw new Error("That session is no New worker draft.");
		await tend.sessions.draft({ id: sessionId, draft: words });
	};

	return { discard, hold, lock, reap };
};

export type WorkerDrafts = ReturnType<typeof createWorkerDrafts>;
