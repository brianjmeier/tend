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

export const mailSummary = async (tend: WorkerTend, sessionId: string): Promise<MailSummary> => {
	const mailbox = await mailboxAfter(tend, sessionId, 0);
	const tail = mailbox.messages[mailbox.messages.length - 1];
	return {
		revision: mailbox.revision,
		count: mailbox.messages.length,
		...(tail === undefined ? {} : { last: { from: tail.from, at: tail.createdAt } }),
	};
};
