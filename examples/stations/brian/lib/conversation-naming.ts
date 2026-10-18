import type { ManagedCommandRunner } from "./managed-command";
import { isRecord } from "./decode";
import { messageOf } from "./errors";
import { clip, plainTextOf } from "./text";


export type NamingInput = { goal: string; items: readonly unknown[]; branch?: string };

/** A name, and what kept it provisional when the namer could not answer:
 *  `trouble` is null for a name the namer gave. */
export type Naming = { title: string; ticket?: string; settled: boolean; trouble: string | null };

export interface ConversationNamer {
	name(input: NamingInput): Promise<Naming | undefined>;
}

type NamingExcerpt = { head: string; tail: string };

const HEAD_CHARS = 2_400;
const TAIL_CHARS = 600;
const LINE_CHARS = 400;
const MAX_NAME_CHARS = 60;
const INTERACTIVE_GOAL = "interactive";

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

const partText = (part: unknown, includeNotices: boolean): string | undefined => {
	if (typeof part !== "object" || part === null) return undefined;
	const record = part as Record<string, unknown>;
	if (record.kind === "text") return typeof record.text === "string" ? record.text : undefined;
	if (record.kind === "note")
		return includeNotices && typeof record.text === "string" ? record.text : undefined;
	if (record.kind === "tool") {
		const name = typeof record.name === "string" ? record.name : "tool";
		return record.state === "failed" ? `[${name} failed]` : `[${name}]`;
	}
	return undefined;
};

export const partsTextOf = (parts: unknown, includeNotices = false): string => {
	if (!Array.isArray(parts)) return "";
	return collapse(
		parts
			.map((part) => partText(part, includeNotices))
			.filter((part): part is string => part !== undefined)
			.join(" "),
	);
};

export const lineOf = (row: unknown): string | undefined => {
	if (typeof row !== "object" || row === null) return undefined;
	const outer = row as Record<string, unknown>;
	const item = outer.item === undefined ? outer : outer.item;
	if (typeof item !== "object" || item === null) return undefined;
	const record = item as Record<string, unknown>;
	if (typeof record.role !== "string") return undefined;
	const text = partsTextOf(record.parts);
	return text.length === 0 ? undefined : `${record.role}: ${clip(text, LINE_CHARS)}`;
};

export const excerptOf = (
	items: readonly unknown[],
	budget: { head: number; tail: number } = { head: HEAD_CHARS, tail: TAIL_CHARS },
): NamingExcerpt => {
	const lines = items.map(lineOf).filter((line): line is string => line !== undefined);
	const head: string[] = [];
	let spent = 0;
	let index = 0;
	for (; index < lines.length; index += 1) {
		const line = lines[index]!;
		if (head.length > 0 && spent + line.length > budget.head) break;
		head.push(clip(line, budget.head));
		spent += line.length;
	}
	const tail: string[] = [];
	spent = 0;
	for (let end = lines.length - 1; end >= index; end -= 1) {
		const line = lines[end]!;
		if (tail.length > 0 && spent + line.length > budget.tail) break;
		tail.unshift(clip(line, budget.tail));
		spent += line.length;
	}
	return { head: head.join("\n"), tail: tail.join("\n") };
};

const NAMING_SYSTEM_PROMPT =
	"You name conversations between a person and a coding agent for a navigation list. A conversation is about either a ticket or an action. Name its enduring goal or original ask, never its latest implementation detail. Answer with one JSON object only.";

const namingPrompt = ({
	goal,
	excerpt,
	ticket,
}: {
	goal: string;
	excerpt: NamingExcerpt;
	ticket: string | undefined;
}): string =>
	[
		'Reply with ONLY this JSON object: {"action": string, "ticket": string or null, "clear": boolean}.',
		'- action: the concrete action this whole conversation is for, as an imperative of three to eight words naming what changes and where (e.g. "Add unread index to notifications"), in the conversation\'s own language. Not the participants, current file, transient error, or latest implementation step. No ticket id, quotes, or trailing period.',
		ticket === undefined
			? "- ticket: the issue id (like ABC-123) the work is for, only when the conversation names one; otherwise null."
			: `- ticket: "${ticket}" — already known; repeat it.`,
		"- clear: true only when the goal is clear enough that this name should never change; false while the ask is vague, exploratory, or not yet said.",
		...(goal === INTERACTIVE_GOAL || goal.length === 0
			? ["", "Primary source — opening ask and station:"]
			: [
					"",
					"Primary source — delegated goal:",
					clip(collapse(goal), 300),
					"",
					"Opening ask and station:",
				]),
		excerpt.head.length === 0 ? "(nothing said yet)" : excerpt.head,
		...(excerpt.tail.length === 0
			? []
			: [
					"",
					"Recent station (only to disambiguate the overall topic; never title this subtask):",
					excerpt.tail,
				]),
	].join("\n");

const cleanName = (raw: string, maxChars = MAX_NAME_CHARS): string | undefined => {
	const line = plainTextOf(raw)
		.split("\n")
		.map((candidate) => collapse(candidate))
		.find((candidate) => candidate.length > 0);
	if (line === undefined) return undefined;
	const bare = collapse(
		line
			.replace(/^(title|name)\s*:\s*/i, "")
			.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
			.replace(/[.。]+$/, ""),
	);
	if (bare.length < 3) return undefined;
	if (bare.length <= maxChars) return bare;
	const cut = bare.slice(0, maxChars - 1);
	const atWord = cut.lastIndexOf(" ");
	return `${atWord > maxChars / 2 ? cut.slice(0, atWord) : cut}…`;
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type TicketFinder = {
	inBranch(branch: string): string | undefined;
	inText(text: string): string | undefined;
};

export const ticketFinder = (teams: readonly string[]): TicketFinder => {
	const keys = teams.map((team) => team.trim().toUpperCase()).filter((team) => team.length > 0);
	const key = keys.length === 0 ? "[A-Z]{2,10}" : `(?:${keys.map(escapeRegExp).join("|")})`;
	const branchPattern = new RegExp(`(?:^|/)(${key})-(\\d{1,7})(?=[-/]|$)`, "i");
	const textPattern = new RegExp(`(?<![A-Za-z0-9-])(${key})-(\\d{1,7})(?![A-Za-z0-9])`);
	const idOf = (match: RegExpMatchArray | null): string | undefined =>
		match === null ? undefined : `${match[1]!.toUpperCase()}-${match[2]}`;
	return {
		inBranch: (branch) => idOf(branch.match(branchPattern)),
		inText: (text) => idOf(text.match(textPattern)),
	};
};

const openingAsk = (excerpt: NamingExcerpt): string =>
	excerpt.head
		.split("\n")
		.filter((line) => line.startsWith("user: "))
		.map((line) => line.slice("user: ".length))
		.join("\n");

export const ticketOf = (
	finder: TicketFinder,
	{ goal, branch, excerpt }: { goal: string; branch?: string; excerpt: NamingExcerpt },
): string | undefined =>
	(branch === undefined ? undefined : finder.inBranch(branch)) ??
	finder.inText(goal) ??
	finder.inText(openingAsk(excerpt));

export const titleOf = (ticket: string | undefined, action: string): string | undefined => {
	if (ticket === undefined) return cleanName(action);
	const unprefixed = action.replace(new RegExp(`^\\s*\\[?${escapeRegExp(ticket)}\\]?[\\s:—-]*`, "i"), "");
	const bare = cleanName(unprefixed, MAX_NAME_CHARS - ticket.length - 1);
	return bare === undefined ? ticket : `${ticket} ${bare}`;
};

type ModelReply = { action: string; ticket?: string; clear: boolean };

const replyOf = (stdout: string): ModelReply | undefined => {
	const start = stdout.indexOf("{");
	const end = stdout.lastIndexOf("}");
	if (start !== -1 && end > start) {
		try {
			const parsed: unknown = JSON.parse(stdout.slice(start, end + 1));
			if (typeof parsed === "object" && parsed !== null) {
				const record = parsed as Record<string, unknown>;
				if (typeof record.action === "string") {
					return {
						action: record.action,
						...(typeof record.ticket === "string" ? { ticket: record.ticket } : {}),
						clear: record.clear === true,
					};
				}
			}
		} catch {}
	}
	const action = cleanName(stdout);
	return action === undefined ? undefined : { action, clear: false };
};

const PI_ONE_SHOT_SCRIPT = `set -u
model=$1
system=$2
prompt=$3
pi_bin=$(command -v pi || true)
[ -n "$pi_bin" ] || pi_bin="$HOME/.npm-global/bin/pi"
if [ ! -x "$pi_bin" ]; then
  printf '%s\\n' "pi is not installed where the namer can see it." >&2
  exit 127
fi
exec "$pi_bin" -p --no-session --no-prompt-templates --no-extensions --no-skills --no-context-files --no-tools --model "$model" --system-prompt "$system" "$prompt"
`;

const NO_NAME = "The namer's pi call answered without a name.";

const PROVIDER_ANSWER = /\b([1-5]\d\d): (\{.*\})$/;

const PROVIDER_KIND: Readonly<Record<string, string>> = { budget_exceeded: "budget exceeded" };

const providerAnswerOf = (status: string, body: Record<string, unknown>): string => {
	const detail = isRecord(body.error) ? body.error : body;
	const type = typeof detail.type === "string" ? detail.type : "";
	const kind = PROVIDER_KIND[type] ?? (status === "429" ? "rate limited" : undefined);
	const message = typeof detail.message === "string" ? `: ${collapse(detail.message)}` : "";
	return `the model provider answered ${status}${kind === undefined ? "" : ` (${kind})`}${message}`;
};

const bodyOf = (json: string): unknown => {
	try {
		return JSON.parse(json);
	} catch {
		return undefined;
	}
};

const troubleOf = (stderr: string): string => {
	const plain = collapse(plainTextOf(stderr));
	const answer = plain.match(PROVIDER_ANSWER);
	const body = answer === null ? undefined : bodyOf(answer[2]!);
	return clip(answer !== null && isRecord(body) ? providerAnswerOf(answer[1]!, body) : plain, 300);
};

export const createPiNamer = ({
	runner,
	model,
	tickets,
	timeoutMs = 45_000,
}: {
	runner: ManagedCommandRunner;
	model: string;
	tickets: TicketFinder;
	timeoutMs?: number;
}): ConversationNamer => ({
	name: async (input) => {
		const { goal, items, branch } = input;
		const excerpt = excerptOf(items);
		if (excerpt.head.length === 0) return undefined;
		const known = ticketOf(tickets, { goal, branch, excerpt });
		const prompt = namingPrompt({ goal, excerpt, ticket: known });
		const provisional = async (trouble: string): Promise<Naming | undefined> => {
			const fallback = await createExcerptNamer({ tickets }).name(input);
			return fallback === undefined ? undefined : { ...fallback, settled: false, trouble };
		};
		const result = await runner
			.run(["/bin/sh", "-c", PI_ONE_SHOT_SCRIPT, "tend-namer", model, NAMING_SYSTEM_PROMPT, prompt], { timeoutMs })
			.catch((error: unknown) => ({ failed: messageOf(error) }));
		if ("failed" in result) return provisional(`The namer's pi call failed: ${clip(collapse(result.failed), 300)}`);
		if (result.exitCode !== 0) return provisional(`The namer's pi call exited ${result.exitCode}: ${troubleOf(result.stderr)}`);
		const reply = replyOf(result.stdout);
		if (reply === undefined) return provisional(NO_NAME);
		const ticket = known ?? (reply.ticket === undefined ? undefined : tickets.inText(reply.ticket));
		const title = titleOf(ticket, reply.action);
		if (title === undefined) return provisional(NO_NAME);
		return { title, ...(ticket === undefined ? {} : { ticket }), settled: ticket !== undefined || reply.clear, trouble: null };
	},
});

export const createExcerptNamer = ({ tickets }: { tickets: TicketFinder }): ConversationNamer => ({
	name: async ({ goal, items, branch }) => {
		const excerpt = excerptOf(items);
		const ticket = ticketOf(tickets, { goal, branch, excerpt });
		const title = titleOf(ticket, openingAsk(excerpt) || excerpt.head);
		return title === undefined ? undefined : { title, ...(ticket === undefined ? {} : { ticket }), settled: true, trouble: null };
	},
});
