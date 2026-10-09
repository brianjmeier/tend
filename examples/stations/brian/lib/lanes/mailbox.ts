
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

type FiledReport<R> = { id?: string; session: string; report: R };
export type MailboxFile = { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> };
export const mailboxFiles: MailboxFile = {
	read: async (path) => {
		try { return await readFile(path, "utf8"); }
		catch (error) {
			if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
			throw error;
		}
	},
	write: async (path, text) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, text); },
};
export type Mailbox<R> = ReturnType<typeof mailboxOf<R>>;
export const mailboxOf = <R>(path: string, io: { next: () => string; file: MailboxFile }) => {
	let chain: Promise<unknown> = Promise.resolve();
	const serially = <T>(work: () => Promise<T>): Promise<T> => {
		const next = chain.then(work, work);
		chain = next;
		return next;
	};
	const readAll = async (): Promise<FiledReport<R>[]> => {
		const text = await io.file.read(path);
		if (text === null) return [];
		const entries: unknown = JSON.parse(text);
		if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === "object" && entry !== null && typeof entry.session === "string" && entry.session.length > 0 && "report" in entry && (entry.id === undefined || (typeof entry.id === "string" && entry.id.length > 0)))) throw new Error("Invalid report mailbox");
		return entries as FiledReport<R>[];
	};
	const writeAll = async (filed: FiledReport<R>[]) => io.file.write(path, JSON.stringify(filed, null, 2));
	const nextId = (filed: FiledReport<R>[]) => {
		const id = io.next();
		if (id.length === 0 || filed.some((entry) => entry.id === id)) throw new Error("A report needs a unique ID");
		return id;
	};
	return {
		file: (session: string, report: R) => serially(async () => {
			const filed = await readAll();
			await writeAll([...filed, { id: nextId(filed), session, report }]);
		}),
		peek: (session: string) => serially(async (): Promise<{ id: string; report: R } | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			const found = filed[index]!;
			if (found.id !== undefined) return { id: found.id, report: found.report };
			const id = nextId(filed);
			filed[index] = { ...found, id };
			await writeAll(filed);
			return { id, report: found.report };
		}),
		ack: (id: string) => serially(async () => {
			const filed = await readAll();
			if (!filed.some((entry) => entry.id === id)) throw new Error("The report to acknowledge is no longer in the mailbox.");
			await writeAll(filed.filter((entry) => entry.id !== id));
		}),
		take: (session: string) => serially(async (): Promise<R | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			await writeAll(filed.filter((_, at) => at !== index));
			return filed[index]!.report;
		}),
	};
};
