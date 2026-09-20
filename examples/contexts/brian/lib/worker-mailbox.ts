/**
 * A session's mailbox, read whole. `ctx.sessions` carries no mail, so the
 * join is made through the same public `sessions.messages` any caller uses;
 * paging is bounded by the mailbox's own cap, so an answer is the entire
 * mailbox, never a silently truncated guess.
 */
import type { MailAuthor, WorkerTend } from "./worker-tend";

export type MailSummary = {
	revision: number;
	count: number;
	last?: { from: MailAuthor; at: string };
};

/** The mailbox's own bounds (<= 1,000 messages, <= 32 per page): reading a
 *  whole mailbox is finite, so a summary is exact rather than truncated. */
const MAIL_PAGE = 32;
const MAX_MAIL_PAGES = 32;

type Mail = Awaited<ReturnType<WorkerTend["sessions"]["messages"]>>["messages"][number];

/** A mailbox after a revision, whole: paged by the mailbox's own bounds until
 *  a page is short, empty or moves no further, so the read is finite and
 *  exact rather than truncated. `revision` is the highest one read. */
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

/** What `inspect` says of a mailbox: how far it has ticked, how much it holds and who spoke last. */
export const mailSummary = async (tend: WorkerTend, sessionId: string): Promise<MailSummary> => {
	const mailbox = await mailboxAfter(tend, sessionId, 0);
	const tail = mailbox.messages[mailbox.messages.length - 1];
	return {
		revision: mailbox.revision,
		count: mailbox.messages.length,
		...(tail === undefined ? {} : { last: { from: tail.from, at: tail.createdAt } }),
	};
};
