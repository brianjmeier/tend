// mailbox.ts — the reports workers filed, on disk beside the state until the tick that settles them. Imports nothing.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

type FiledReport<R> = { session: string; report: R };
/** The reports workers filed, kept on disk beside the state until the tick that settles them, so a reload of the context loses none; one at a time, so a filing and a taking never read the same page. */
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
		file: (session: string, report: R) => serially(async () => { await writeAll([...(await readAll()), { session, report }]); }),
		take: (session: string) => serially(async (): Promise<R | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			await writeAll(filed.filter((_, at) => at !== index));
			return filed[index]!.report;
		}),
	};
};
