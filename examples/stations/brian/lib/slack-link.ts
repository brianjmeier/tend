const PERMALINK = /^\/archives\/([CDG][A-Z0-9]{6,})(?:\/p(\d{10})(\d{6}))?\/?$/;
const THREAD_TS = /^\d{10}\.\d{6}$/;

const REFUSAL = "Pass the link as Slack copies it: https://…slack.com/archives/C0123456789/p1700000000123456 for a message, or …/archives/C0123456789 for a channel.";

export type SlackThread = { channel: string; thread: string | null };

export const slackThreadOf = (link: string): SlackThread => {
	const url = URL.canParse(link) ? new URL(link) : null;
	if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) throw new Error(REFUSAL);
	const parts = PERMALINK.exec(url.pathname);
	if (parts === null) throw new Error(REFUSAL);
	const [, channel, seconds, micros] = parts;
	const threadTs = url.searchParams.get("thread_ts");
	if (threadTs !== null && !THREAD_TS.test(threadTs)) throw new Error(`The link's thread_ts is not a Slack timestamp such as 1700000000.123456: ${threadTs}.`);
	const rooted = seconds === undefined ? null : `${seconds}.${micros}`;
	return { channel: channel!, thread: threadTs ?? rooted };
};
