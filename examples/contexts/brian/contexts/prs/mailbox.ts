// mailbox.ts — the reports workers filed, on disk beside the state until the tick that settles them. Imports memory.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Report } from "./memory";

type FiledReport = { session: string; report: Report };
/** The reports workers filed, kept on disk beside the state until the tick that settles them, so a reload of the context loses none; one at a time, so a filing and a taking never read the same page. */
export type Mailbox = ReturnType<typeof mailboxOf>;
export const mailboxOf = (path: string) => {
	let chain: Promise<unknown> = Promise.resolve();
	const serially = <T>(work: () => Promise<T>): Promise<T> => {
		const next = chain.then(work, work);
		chain = next;
		return next;
	};
	const readAll = async (): Promise<FiledReport[]> => {
		try { return JSON.parse(await readFile(path, "utf8")) as FiledReport[]; } catch { return []; }
	};
	const writeAll = async (filed: FiledReport[]) => {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, JSON.stringify(filed, null, 2));
	};
	return {
		file: (session: string, report: Report) => serially(async () => { await writeAll([...(await readAll()), { session, report }]); }),
		take: (session: string) => serially(async (): Promise<Report | null> => {
			const filed = await readAll();
			const index = filed.findIndex((entry) => entry.session === session);
			if (index === -1) return null;
			await writeAll(filed.filter((_, at) => at !== index));
			return filed[index]!.report;
		}),
	};
};
