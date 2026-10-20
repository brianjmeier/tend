import type { MailAuthor, WorkerTend } from "./worker-tend";

export type MailSummary = {
	revision: number;
	count: number;
	last?: { from: MailAuthor; at: string };
};

const MAIL_PAGE = 32;
const MAX_MAIL_PAGES = 32;

type Mail = Awaited<ReturnType<WorkerTend["sessions"]["messages"]>>["messages"][number];

export const mailboxAfter = async (
	tend: WorkerTend,
	sessionId: string,
	afterRevision: number,
): Promise<{ messages: Mail[]; revision: number }> => {
	const messages: Mail[] = [];
	let revision = afterRevision;
	for (let page = 0; page < MAX_MAIL_PAGES; page += 1) {
		const answer = await tend.sessions.messages({ id: sessionId, afterRevision: revision, limit: MAIL_PAGE });
		const read = answer.messages.filter((message) => message.revision > afterRevision);
		const highest = read.reduce((top, message) => Math.max(top, message.revision), revision);
		messages.push(...read);
		const moved = highest > revision;
		revision = highest;
		if (answer.messages.length < MAIL_PAGE || !moved) break;
	}
	return { messages, revision };
};

const newestAfter = async (tend: WorkerTend, sessionId: string, afterRevision: number): Promise<number | null> => {
	const answer = await tend.sessions.messages({ id: sessionId, afterRevision, limit: 1 });
	return answer.messages[0]?.revision ?? null;
};

export const mailHeadOf = async (tend: WorkerTend, sessionId: string): Promise<number> => {
	let known = (await newestAfter(tend, sessionId, 0)) ?? 0;
	let step = 1;
	let ceiling = -1;
	while (ceiling < 0) {
		const found = await newestAfter(tend, sessionId, known + step);
		if (found === null) ceiling = known + step;
		else known = found;
		step *= 2;
	}
	while (known < ceiling) {
		const found = await newestAfter(tend, sessionId, Math.floor((known + ceiling) / 2));
		if (found === null) ceiling = Math.floor((known + ceiling) / 2);
		else known = found;
	}
	return known;
};

export const mailSummary = async (tend: WorkerTend, sessionId: string): Promise<MailSummary> => {
	const mailbox = await mailboxAfter(tend, sessionId, 0);
	const tail = mailbox.messages[mailbox.messages.length - 1];
	return {
		revision: mailbox.revision,
		count: mailbox.messages.length,
		...(tail === undefined ? {} : { last: { from: tail.from, at: tail.createdAt } }),
	};
};
