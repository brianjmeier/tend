// A Slack conversation as a monitor (watchSlack). The Worker names the
// conversation; this writes the check. Every run the station reads the
// person's own Slack login from where Pi keeps it and hands the token to the
// check as the run's input; the check sends it only to slack.com, and it never
// enters the monitor's source, a command, summary, data or log.

import { join } from "node:path";
import { isRecord, opt } from "../lib/decode";
import { slackThreadOf } from "../lib/slack-link";

export type SlackWatch = {
	/** Channel id, e.g. C0123456789. */
	channel: string;
	/** Root ts of a thread; the channel after it is read too. */
	thread?: string;
	/** Minutes between Slack reads; the monitor ticks faster and skips. */
	everyMinutes: number;
	/** The head of every summary. */
	label: string;
};

export const SLACK_EVERY_DEFAULT = 15;
export const SLACK_EVERY_MAX = 24 * 60;

/** Where Pi keeps the person's Slack MCP login: their own user token. */
export const SLACK_LOGIN = { file: ".pi/agent/mcp-auth.json", key: "mcp__slack|https://mcp.slack.com/mcp" } as const;

/** The station's own reach to the login: the person's home and a file read. */
export type SlackLogin = { home: string | undefined; read(path: string): Promise<string> };

export type SlackRunInput = { token: string };

const tokenIn = (text: string): unknown => {
	try {
		const login: unknown = JSON.parse(text);
		if (!isRecord(login)) return undefined;
		const held = login[SLACK_LOGIN.key];
		return isRecord(held) && isRecord(held.tokens) ? held.tokens.access_token : undefined;
	} catch {
		return undefined;
	}
};

export const slackTokenOf = async (login: SlackLogin): Promise<string> => {
	const path = login.home === undefined ? `~/${SLACK_LOGIN.file}` : join(login.home, SLACK_LOGIN.file);
	const missing = new Error(`Slack login not found where Pi keeps it (${path})`);
	if (login.home === undefined) throw missing;
	const token = tokenIn(await login.read(path).catch(() => ""));
	if (typeof token !== "string" || token === "") throw missing;
	return token;
};

const CHANNEL = /^[CDG][A-Z0-9]{6,}$/;
const TS = /^\d{10}\.\d{6}$/;

export const slackWatchOf = (input: { channel: string; thread?: string; everyMinutes?: number; label?: string }): SlackWatch => {
	if (!CHANNEL.test(input.channel)) throw new Error("channel is a Slack channel id such as C0123456789 (from …/archives/C0123456789/…).");
	if (input.thread !== undefined && !TS.test(input.thread)) {
		throw new Error("thread is the root message ts, such as 1700000000.123456 (p1700000000123456 in its link).");
	}
	const everyMinutes = input.everyMinutes ?? SLACK_EVERY_DEFAULT;
	if (!Number.isSafeInteger(everyMinutes) || everyMinutes < 1 || everyMinutes > SLACK_EVERY_MAX) {
		throw new Error(`everyMinutes is a whole number from 1 to ${SLACK_EVERY_MAX}.`);
	}
	const label = (input.label ?? `Slack ${input.channel}`).replace(/\s+/g, " ").trim().slice(0, 80);
	return { channel: input.channel, ...(input.thread === undefined ? {} : { thread: input.thread }), everyMinutes, label };
};

const watchedBy = (found: { channel: string; thread: string | null }, input: { everyMinutes?: number; label?: string }) => ({
	channel: found.channel,
	...(found.thread === null ? {} : { thread: found.thread }),
	...opt("everyMinutes", input.everyMinutes),
	...opt("label", input.label),
});

export const slackWatchOfLink = (input: { link: string; everyMinutes?: number; label?: string }): SlackWatch =>
	slackWatchOf(watchedBy(slackThreadOf(input.link), input));

// The check, as monitor source. `W` is the watch; everything else is the
// monitor api. Between reads it repeats the last read as ok, so one change
// mails once under when "every-alert".
const CHECK = String.raw`
const last = api.previous?.data;
if (last?.checkedAt !== undefined && api.now() - last.checkedAt < W.everyMinutes * 60000) {
  return { status: "ok", summary: api.previous.summary.replace(" changed: ", " changed (already reported): "), data: { checkedAt: last.checkedAt, seen: last.seen } };
}
const token = api.input?.token;
if (typeof token !== "string" || token === "") throw new Error("the station handed this run no Slack login");
const slack = async (method, params) => {
  const query = Object.entries(params).map(([key, value]) => encodeURIComponent(key) + "=" + encodeURIComponent(value)).join("&");
  const res = await api.fetch("https://slack.com/api/" + method + "?" + query, { headers: { Authorization: "Bearer " + token } });
  const body = await res.json();
  if (!body.ok) throw new Error("Slack " + method + ": " + body.error);
  return body;
};
const me = (await slack("auth.test", {})).user_id;
const raw = new Map();
if (W.thread) for (const m of (await slack("conversations.replies", { channel: W.channel, ts: W.thread, limit: "200" })).messages ?? []) raw.set(m.ts, { ...m, where: "thread" });
const history = await slack("conversations.history", { channel: W.channel, limit: "100", ...(W.thread ? { oldest: W.thread } : {}) });
for (const m of history.messages ?? []) if (!raw.has(m.ts)) raw.set(m.ts, { ...m, where: "channel" });
const names = new Map();
for (const id of new Set([...raw.values()].map((m) => m.user).filter(Boolean))) {
  try { const u = (await slack("users.info", { user: id })).user; names.set(id, u.profile?.display_name || u.real_name || u.name || id); } catch { names.set(id, id); }
}
const messages = [...raw.values()].sort((a, b) => Number(a.ts) - Number(b.ts)).map((m) => ({
  ts: m.ts, where: m.where, who: names.get(m.user) ?? m.bot_id ?? "someone", mine: m.user === me,
  edited: m.edited?.ts ?? "", reactions: (m.reactions ?? []).map((r) => r.name + ":" + r.count).sort().join(","),
  text: String(m.text ?? "").replace(/\s+/g, " ").slice(0, 200) || "(no text)",
}));
const seen = messages.map((m) => m.ts + "|" + m.edited + "|" + m.reactions).slice(-120);
const data = { checkedAt: api.now(), seen };
if (!Array.isArray(last?.seen)) return { status: "ok", summary: W.label + ": watching, " + messages.length + " messages so far.", data };
const was = new Map(last.seen.map((line) => { const [ts, edited, reactions] = line.split("|"); return [ts, { edited, reactions }]; }));
const oldest = Number(last.seen[0]?.split("|")[0] ?? 0);
const changes = [];
for (const m of messages) {
  const before = was.get(m.ts);
  if (before === undefined) { if (!m.mine && Number(m.ts) >= oldest) changes.push("new in " + m.where + " · " + m.who + ": " + m.text); continue; }
  if (before.edited !== m.edited) changes.push("edited · " + m.who + ": " + m.text);
  if (before.reactions !== m.reactions) changes.push("reactions on " + m.who + "'s message: " + (m.reactions || "none"));
}
const now = new Set(messages.map((m) => m.ts));
const deleted = [...was.keys()].filter((ts) => !now.has(ts)).length;
if (deleted > 0) changes.push(deleted + " message(s) deleted");
if (changes.length === 0) return { status: "ok", summary: W.label + ": no change.", data };
return { status: "alert", summary: W.label + " changed: " + changes.join(" · "), data: { ...data, changes: changes.slice(0, 6).map((c) => c.slice(0, 240)) } };
`;

/** The body of `async function check(api)` that watches `watch`. */
export const slackWatchSource = (watch: SlackWatch): string => `const W = ${JSON.stringify(watch)};\n${CHECK}`;

const HEADER = /^const W = (\{[^\n]*\});\n/;

const watchIn = (header: Record<string, unknown>): SlackWatch | undefined => {
	try {
		return slackWatchOf(header as Parameters<typeof slackWatchOf>[0]);
	} catch {
		return undefined;
	}
};

const isLegacyHeader = (header: Record<string, unknown>): boolean => header.file === SLACK_LOGIN.file && header.key === SLACK_LOGIN.key;

/** The watch a stored watchSlack source was written for, so a watch from
 *  before the station read the login runs today's check. */
export const slackWatchOfSource = (source: string): SlackWatch | undefined => {
	const json = HEADER.exec(source)?.[1];
	if (json === undefined) return undefined;
	let header: unknown;
	try {
		header = JSON.parse(json);
	} catch {
		return undefined;
	}
	if (!isRecord(header)) return undefined;
	const watch = watchIn({ channel: header.channel, thread: header.thread, everyMinutes: header.everyMinutes, label: header.label });
	if (watch === undefined) return undefined;
	return isLegacyHeader(header) || source === slackWatchSource(watch) ? watch : undefined;
};

export const slackWatchDescription = (watch: SlackWatch): string =>
	`${watch.label}: Slack ${watch.channel}${watch.thread === undefined ? "" : ` thread ${watch.thread} and the channel after it`}, read every ${watch.everyMinutes} min; alerts on replies, edits, deletions and reactions.`;
