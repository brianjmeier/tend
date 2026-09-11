import { linkSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { loadDurableFileSync, saveDurableFileSync } from "./durable-file";
import { messageOf } from "./errors";

export type Babysitter = { sessionId: string; slot: string; checkout: string; checkoutOwner?: "workers" };
type Handoff = Babysitter & { id: string; pr: number; source: string; phase: "compact" | "move" | "watch" | "done"; error?: string };
type Sessions = readonly { id: string; alive: boolean; conversation?: { status: string } }[];
const decode = (raw: unknown): Handoff => {
	if (typeof raw !== "object" || raw === null) throw new Error("Invalid PR babysitting handoff.");
	const item = raw as Record<string, unknown>;
	if (!Number.isSafeInteger(item.pr) || (item.pr as number) < 1 ||
		["id", "sessionId", "slot", "checkout", "source"].some((key) => typeof item[key] !== "string" || item[key] === "") ||
		!["compact", "move", "watch", "done"].includes(item.phase as string) ||
		!(item.checkoutOwner === undefined || item.checkoutOwner === "workers") ||
		!(item.error === undefined || typeof item.error === "string")) throw new Error("Invalid PR babysitting handoff.");
	return item as Handoff;
};

/** The source owns compaction/move; only the destination binds the watch.
 * Read individual records fresh across context activations. Persist the move
 * intent before sending it, and never write after a move reply: the destination
 * may already have taken ownership even when that reply was lost. */
const tails = new Map<string, Promise<unknown>>();
export const createPrBabysitting = (directory: string) => {
	let tail: Promise<unknown> = Promise.resolve();
	const preparing = new Set<number>();
	const file = (pr: number) => join(directory, `${pr}.json`);
	const read = (pr: number): Handoff | undefined => {
		const loaded = loadDurableFileSync<Handoff | undefined>(file(pr), { decode, missing: () => undefined });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	const entries = (): Handoff[] => {
		mkdirSync(directory, { recursive: true });
		return readdirSync(directory).filter((name) => /^\d+\.json$/.test(name)).flatMap((name) => {
			const item = read(Number(name.slice(0, -5))); return item ? [item] : [];
		});
	};
	const save = (item: Handoff) => { if (read(item.pr)?.id === item.id) saveDurableFileSync(file(item.pr), item); };
	const serial = <T>(run: () => Promise<T>): Promise<T> => {
		const next = tail.then(run, run); tail = next.catch(() => {}); return next;
	};
	const accept = <T>(run: () => Promise<T>): Promise<T> => {
		const next = (tails.get(directory) ?? Promise.resolve()).then(run, run);
		tails.set(directory, next.catch(() => {})); return next;
	};
	return {
		reserved: (pr: number): boolean => {
			const item = read(pr);
			return preparing.has(pr) || (item !== undefined && item.phase !== "done");
		},
		cancel: (pr: number) => serial(async () => { if (read(pr)) unlinkSync(file(pr)); }),
		request: (input: { pr: number; sessionId: string; source: string; prepare(): Promise<Babysitter> }) => accept(async () => {
			if (!Number.isSafeInteger(input.pr) || input.pr < 1) throw new Error("Supply a positive PR number.");
			let item = read(input.pr);
			if (item && item.sessionId !== input.sessionId) throw new Error("This PR already has another babysitting session.");
			if (entries().some((entry) => entry.sessionId === input.sessionId && entry.pr !== input.pr)) throw new Error("This session already babysits another PR.");
			if (!item) {
				preparing.add(input.pr);
				try {
					const worker = await input.prepare();
					if (worker.sessionId !== input.sessionId) throw new Error("The babysitter must be the calling session.");
					item = { ...worker, id: randomUUID(), pr: input.pr, source: input.source, phase: "compact" };
					const temporary = join(directory, `.new-${randomUUID()}`);
					writeFileSync(temporary, JSON.stringify(item));
					try { linkSync(temporary, file(item.pr)); } finally { unlinkSync(temporary); }
				} finally { preparing.delete(input.pr); }
			}
			return { pr: item.pr, sessionId: item.sessionId, status: item.phase === "done" ? "watching" : "accepted",
				message: item.phase === "done" ? "This session is already babysitting the PR." : "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop." };
		}),
		advance: (input: {
			contextId: string; destination: string; sessions: Sessions;
			move(sessionId: string): Promise<void>; compact(sessionId: string): Promise<void>; revive(sessionId: string): Promise<void>;
			watch(item: Babysitter & { pr: number }): Promise<void>;
		}) => serial(async () => {
			const errors: { pr: number; error: string }[] = [];
			for (const item of entries()) {
				if (item.phase === "done") continue;
				const destination = input.contextId === input.destination;
				const session = input.sessions.find((candidate) => candidate.id === item.sessionId);
				if (!session || (!destination && input.contextId !== item.source)) continue;
				let moving = false;
				try {
					if (!session.alive) { await input.revive(item.sessionId); continue; }
					if (session.conversation?.status !== "idle") continue;
					if (item.phase === "compact") {
						await input.compact(item.sessionId);
						item.phase = destination ? "watch" : "move";
						delete item.error; save(item);
					}
					if (read(item.pr)?.id !== item.id) continue;
					if (!destination) {
						if (item.phase !== "move") continue;
						moving = true;
						await input.move(item.sessionId);
						continue;
					}
					item.phase = "watch"; save(item);
					await input.watch(item);
					item.phase = "done"; delete item.error; save(item);
				} catch (error) {
					const reason = messageOf(error);
					// Once moving, even a failure may mean the destination owns it.
					if (!moving) { item.error = reason; save(item); }
					errors.push({ pr: item.pr, error: reason });
				}
			}
			return [...new Map([...entries().filter((item) => item.error !== undefined).map((item) => ({ pr: item.pr, error: item.error! })), ...errors].map((item) => [item.pr, item])).values()];
		}),
	};
};
