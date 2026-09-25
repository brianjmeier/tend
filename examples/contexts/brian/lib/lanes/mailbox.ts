// mailbox.ts — the reports workers filed, on disk beside the state until the tick settles them.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

type FiledReport<R> = { id?: string; session: string; report: R };
/** The reports workers filed, kept beside state until taken or acknowledged after settlement. */
export type Mailbox<R> = ReturnType<typeof mailboxOf<R>>;
export const mailboxOf = <R>(path: string) => {
	let chain: Promise<unknown> = Promise.resolve();
	const serially = <T>(work: () => Promise<T>): Promise<T> => {
		const next = chain.then(work, work);
		chain = next;
		return next;
	};
	const readAll = async (): Promise<FiledReport<R>[]> => {
		try { return JSON.parse(await readFile(path, "utf8")) as FiledReport<R>[]; } catch { return []; }
	};
	const writeAll = async (filed: FiledReport<R>[]) => {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, JSON.stringify(filed, null, 2));
	};
	return {
		file: (session: string, report: R) => serially(async () => { await writeAll([...(await readAll()), { id: randomUUID(), session, report }]); }),
		peek: (session: string) => serially(async (): Promise<{ id: string; report: R } | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			const found = filed[index]!;
			if (found.id !== undefined) return { id: found.id, report: found.report };
			const id = randomUUID();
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
