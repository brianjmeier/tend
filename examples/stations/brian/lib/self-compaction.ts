import { rename } from "node:fs/promises";

import { isRecord } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { messageOf } from "./errors";

export const COMPACT_ME = "compactMe";
export const KEEP_MAX = 4096;

const WHAT_HAPPENS = "then end your turn: Workers compacts your conversation once you rest and tells you to carry on from that note.";

export const compactLine = (workers: string): string =>
	`At a natural break, such as after a commit, call \`actions.${workers}.${COMPACT_ME}\` with \`keep\` (what you have done and its commits, the branch, and what comes next), ${WHAT_HAPPENS}`;

export const batchCompactLine = (workers: string): string =>
	`After each ticket's commit, call \`actions.${workers}.${COMPACT_ME}\` with \`keep\` (the tickets done and their commits, the branch, and what the next ticket needs), ${WHAT_HAPPENS}`;

export const carryOnWords = (keep: string): string => `Tend compacted your conversation. Carry on from your note: ${keep}`;
export const couldNotWords = (reason: string, keep: string): string => `Tend could not compact: ${reason}. Carry on from your note: ${keep}`;

export const ASKED = "Workers compacts your conversation once you rest, then tells you to carry on from your note. End your turn now.";
export const COMPACTING_NOW = "Workers is compacting this conversation now; ask again once it tells you to carry on.";

export type ProgramSettings = { settings: readonly { id: string; kind: string }[] };
export const programCompacts = (program: ProgramSettings | undefined): boolean =>
	program !== undefined && program.settings.some((setting) => setting.id === "compact" && setting.kind === "action");

export type CompactingSession = {
	id: string;
	conversation?: { status: string; pendingRequests: number; asks: { waiting: number } };
};

const BUSY = new Set(["running", "compacting", "stopping", "waiting"]);
const isResting = (session: CompactingSession): boolean =>
	session.conversation !== undefined && !BUSY.has(session.conversation.status) && session.conversation.pendingRequests === 0 && session.conversation.asks.waiting === 0;

type Ask = { sessionId: string; keep: string; askedAt: string; claimedBy: string | null; words: string | null };
type Record = { version: 1; asks: Ask[] };
const EMPTY: Record = { version: 1, asks: [] };

const isAsk = (value: unknown): value is Ask =>
	isRecord(value) && typeof value.sessionId === "string" && typeof value.keep === "string" && typeof value.askedAt === "string" &&
	(value.claimedBy === null || typeof value.claimedBy === "string") && (value.words === null || typeof value.words === "string");

export type CompactionPass = {
	sessions: readonly CompactingSession[];
	configure(sessionId: string): Promise<void>;
	send(sessionId: string, body: string, requestId: string): Promise<void>;
};

const requestIdOf = (ask: Ask): string => `compacted-${ask.sessionId}-${ask.askedAt.replace(/[^0-9]/g, "")}`.slice(0, 128);

export const createSelfCompactions = ({ path, activation, now, report }: { path: string; activation: string; now: () => string; report: (line: string) => void }) => {
	let tail: Promise<unknown> = Promise.resolve();
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run);
		tail = next.catch(() => {});
		return next;
	};
	const read = async (): Promise<Record> => {
		const loaded = await loadDurableFile<Record>(path, {
			decode: (value) => {
				if (Array.isArray(value) && value.length === 0) return EMPTY;
				if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.asks) || !value.asks.every(isAsk)) throw new Error(`${path} does not read as Workers' compaction requests.`);
				return value as Record;
			},
			missing: () => EMPTY,
		});
		if (loaded.ok) return loaded.value;
		if (loaded.phase === "read") throw loaded.cause;
		const aside = `${path}.unreadable-${now().replace(/[^0-9]/g, "")}`;
		await rename(path, aside);
		report(`${path} did not read as Workers' compaction requests (${loaded.error}); moved it to ${aside} and started from no requests.`);
		return EMPTY;
	};
	const change = (sessionId: string, update: (ask: Ask | undefined) => Ask | null) => serial(async () => {
		const record = await read();
		const standing = record.asks.find((ask) => ask.sessionId === sessionId);
		const next = update(standing);
		const others = record.asks.filter((ask) => ask.sessionId !== sessionId);
		await saveDurableFile(path, { version: 1, asks: next === null ? others : [...others, next] });
		return next;
	});
	const isInFlight = (ask: Ask | undefined): boolean => ask !== undefined && (ask.claimedBy === activation || ask.words !== null);

	const tell = async (ask: Ask, words: string, pass: CompactionPass): Promise<void> => {
		await pass.send(ask.sessionId, words, requestIdOf(ask));
		await change(ask.sessionId, () => null);
	};

	const runOne = async (ask: Ask, pass: CompactionPass): Promise<void> => {
		const claimed = await change(ask.sessionId, (standing) => (standing === undefined || isInFlight(standing) ? (standing ?? null) : { ...standing, claimedBy: activation }));
		if (claimed === null || claimed.claimedBy !== activation || claimed.words !== null) return;
		const words = await pass.configure(ask.sessionId).then(
			() => carryOnWords(claimed.keep),
			(error: unknown) => {
				report(`the compaction ${ask.sessionId} asked for did not run: ${messageOf(error)}`);
				return couldNotWords(messageOf(error), claimed.keep);
			},
		);
		const told = await change(ask.sessionId, (standing) => (standing === undefined ? null : { ...standing, words }));
		if (told !== null) await tell(told, words, pass);
	};

	return {
		ask: async (sessionId: string, keep: string): Promise<void> => {
			await change(sessionId, (standing) => {
				if (isInFlight(standing)) throw new Error(COMPACTING_NOW);
				return { sessionId, keep, askedAt: now(), claimedBy: null, words: null };
			});
		},
		pending: async (): Promise<Ask[]> => (await serial(read)).asks,
		pass: async (pass: CompactionPass): Promise<void> => {
			for (const ask of await serial(read).then((record) => record.asks)) {
				const session = pass.sessions.find((candidate) => candidate.id === ask.sessionId);
				try {
					if (session === undefined) await change(ask.sessionId, () => null);
					else if (ask.words !== null) await tell(ask, ask.words, pass);
					else if (ask.claimedBy !== activation && isResting(session)) await runOne(ask, pass);
				} catch (error) {
					report(`the compaction ${ask.sessionId} asked for could not be finished: ${messageOf(error)}`);
				}
			}
		},
	};
};

export type SelfCompactions = ReturnType<typeof createSelfCompactions>;
