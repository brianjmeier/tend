// asks-record.ts — the one durable file every context's asks stand in. Imports asks,
// durable-file, private-state. Node only: never import it from a view.

import { isRecord } from "./decode";
import { loadDurableFileSync, saveDurableFileSync } from "./durable-file";
import { stateRoot } from "./private-state";
import { answerText, byAsking, decodeAsk, isAbout, isAskId, isFromSession, isOpen, isTo, type Ask, type AskAnswer, type Party, type Ref } from "./asks";

const VERSION = 1;

type File = { version: number; asks: Ask[] };

const EMPTY: File = { version: VERSION, asks: [] };

/** `$XDG_STATE_HOME/tend/asks.json` — one record, shared by every context that mounts asks. */
export const asksPath = (environment: Readonly<Record<string, string | undefined>> = process.env): string => stateRoot(environment, "asks.json");

const decode = (path: string) => (raw: unknown): File => {
	if (!isRecord(raw) || raw.version !== VERSION || !Array.isArray(raw.asks)) throw new Error(`The asks at ${path} do not read as a record.`);
	return { version: VERSION, asks: raw.asks.map(decodeAsk) };
};

const isSameAnswer = (standing: AskAnswer, offered: Pick<AskAnswer, "value" | "confirmed">): boolean => answerText(standing) === answerText(offered);

export type AsksRecord = ReturnType<typeof asksRecord>;

/** Every read is the file as it stands; every write re-reads first and changes one ask by id, so two contexts saving cannot un-settle an answer. Synchronous: a check and its write never interleave. */
export const asksRecord = (options: { path?: string; now?: () => string } = {}) => {
	const path = options.path ?? asksPath();
	const now = options.now ?? (() => new Date().toISOString());
	const read = (): File => {
		const loaded = loadDurableFileSync<File>(path, { decode: decode(path), missing: () => EMPTY });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	const write = (change: (asks: Ask[]) => Ask[]): void => {
		saveDurableFileSync(path, { version: VERSION, asks: change(read().asks) });
	};
	const held = (id: string): Ask => {
		if (!isAskId(id)) throw new Error(`"${id}" is not an ask id.`);
		const ask = read().asks.find((candidate) => candidate.id === id);
		if (ask === undefined) throw new Error(`No ask "${id}" stands.`);
		return ask;
	};
	const replace = (id: string, change: (ask: Ask) => Ask): Ask => {
		let changed: Ask | undefined;
		write((asks) => asks.map((ask) => {
			if (ask.id !== id) return ask;
			changed = change(ask);
			return changed;
		}));
		if (changed === undefined) throw new Error(`No ask "${id}" stands.`);
		return changed;
	};
	return {
		path,
		/** Open an ask; the same id opened again answers the one that stands, unchanged. */
		open: (ask: Omit<Ask, "askedAt" | "answer"> & Partial<Pick<Ask, "askedAt" | "answer">>): Ask => {
			const standing = read().asks.find((candidate) => candidate.id === ask.id);
			if (standing !== undefined) return standing;
			const opened: Ask = { ...ask, askedAt: ask.askedAt ?? now(), answer: ask.answer ?? null };
			write((asks) => [...asks, opened]);
			return opened;
		},
		/** Answer an open ask, once. The same answer again is the standing one; a different one is refused with what was accepted. */
		settle: (id: string, answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed">): Ask => {
			const standing = held(id);
			if (standing.answer !== null && isSameAnswer(standing.answer, answer)) return standing;
			if (standing.answer !== null) throw new Error(`Ask "${id}" was already answered: ${answerText(standing.answer)}.`);
			return replace(id, (ask) => ({ ...ask, answer: { by: answer.by, at: now(), value: answer.value, confirmed: answer.confirmed, deliveredAt: null, deliveryError: null } }));
		},
		/** The asker heard the answer — or could not, and the record says why until the next try. */
		delivered: (id: string, outcome: { at: string } | { error: string }): Ask =>
			replace(id, (ask) => {
				if (ask.answer === null) throw new Error(`Ask "${id}" has no answer to deliver.`);
				return { ...ask, answer: "at" in outcome ? { ...ask.answer, deliveredAt: outcome.at, deliveryError: null } : { ...ask.answer, deliveredAt: null, deliveryError: outcome.error } };
			}),
		/** The ask as it stands, or null when none does. */
		find: (id: string): Ask | null => (isAskId(id) ? (read().asks.find((candidate) => candidate.id === id) ?? null) : null),
		all: (): Ask[] => [...read().asks].sort(byAsking),
		/** Every ask still waiting for an answer, oldest first. */
		openAsks: (): Ask[] => read().asks.filter(isOpen).sort(byAsking),
		/** Every ask about a subject, open or answered, oldest first. */
		asksAbout: (ref: Pick<Ref, "kind" | "id">): Ask[] => read().asks.filter(isAbout(ref)).sort(byAsking),
		/** Every ask a session raised, open or answered, oldest first. */
		asksOn: (sessionId: string): Ask[] => read().asks.filter(isFromSession(sessionId)).sort(byAsking),
		/** Every ask addressed one way — `openAsks().filter(isTo("ticket"))` said once. */
		openTo: (kind: Party["kind"]): Ask[] => read().asks.filter(isOpen).filter(isTo(kind)).sort(byAsking),
	};
};
