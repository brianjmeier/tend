
import { isRecord } from "./decode";
import { loadDurableFileSync, saveDurableFileSync } from "./durable-file";
import { stateRoot } from "./private-state";
import { answerText, byAsking, decodeAsk, isAbout, isAskId, isFromSession, isOpen, isTo, type Ask, type AskAnswer, type Party, type Ref } from "./asks";

const VERSION = 2;

type File = { version: number; asks: Ask[] };

const EMPTY: File = { version: VERSION, asks: [] };

export const asksPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "asks.json");

const decode = (path: string) => (raw: unknown): File => {
	if (!isRecord(raw) || (raw.version !== VERSION && raw.version !== 1) || !Array.isArray(raw.asks)) throw new Error(`The asks at ${path} do not read as a record.`);
	const version = raw.version === 1 ? 1 : VERSION;
	return { version: VERSION, asks: raw.asks.map((entry) => decodeAsk(entry, version)) };
};

const isSameAnswer = (standing: AskAnswer, offered: Pick<AskAnswer, "value" | "confirmed">): boolean => answerText(standing) === answerText(offered);

export type AsksRecord = ReturnType<typeof asksRecord>;

export const asksRecord = ({ path, now }: { path: string; now: () => string }) => {
	const decoder = { decode: decode(path), missing: () => EMPTY };
	const read = (): File => {
		const loaded = loadDurableFileSync<File>(path, decoder);
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	const write = (change: (asks: Ask[]) => Ask[]): void => {
		saveDurableFileSync(path, { version: VERSION, asks: change(read().asks) });
	};
	const standing = (id: string): Ask | null => read().asks.find((candidate) => candidate.id === id) ?? null;
	const held = (id: string): Ask => {
		if (!isAskId(id)) throw new Error(`"${id}" is not an ask id.`);
		const ask = standing(id);
		if (ask === null) throw new Error(`No ask "${id}" stands.`);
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
		open: (ask: Omit<Ask, "askedAt" | "answer" | "movedTo"> & Partial<Pick<Ask, "askedAt" | "answer">>): Ask => {
			const found = standing(ask.id);
			if (found !== null) return found;
			const opened: Ask = { ...ask, askedAt: ask.askedAt ?? now(), answer: ask.answer ?? null, movedTo: null };
			write((asks) => [...asks, opened]);
			return opened;
		},
		settle: (id: string, answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed">): Ask => {
			const standing = held(id);
			if (standing.answer !== null && isSameAnswer(standing.answer, answer)) return standing;
			if (standing.answer !== null) throw new Error(`Ask "${id}" was already answered: ${answerText(standing.answer)}.`);
			return replace(id, (ask) => ({ ...ask, answer: { by: answer.by, at: now(), value: answer.value, confirmed: answer.confirmed, deliveredAt: null, deliveryError: null } }));
		},
		delivered: (id: string, outcome: { at: string } | { error: string }): Ask =>
			replace(id, (ask) => {
				if (ask.answer === null) throw new Error(`Ask "${id}" has no answer to deliver.`);
				return { ...ask, answer: "at" in outcome ? { ...ask.answer, deliveredAt: outcome.at, deliveryError: null } : { ...ask.answer, deliveredAt: null, deliveryError: outcome.error } };
			}),
		moved: (id: string, coreId: string): Ask => replace(id, (ask) => ({ ...ask, movedTo: coreId })),
		movedFrom: (coreId: string): Ask | null => read().asks.find((candidate) => candidate.movedTo === coreId) ?? null,
		find: (id: string): Ask | null => (isAskId(id) ? standing(id) : null),
		all: (): Ask[] => [...read().asks].sort(byAsking),
		openAsks: (): Ask[] => read().asks.filter(isOpen).sort(byAsking),
		asksAbout: (ref: Pick<Ref, "kind" | "id">): Ask[] => read().asks.filter(isAbout(ref)).sort(byAsking),
		asksOn: (sessionId: string): Ask[] => read().asks.filter(isFromSession(sessionId)).sort(byAsking),
		openTo: (kind: Party["kind"]): Ask[] => read().asks.filter(isOpen).filter(isTo(kind)).sort(byAsking),
	};
};
