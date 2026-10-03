import type { ManagedCommandRunner } from "./managed-command";
import { clip } from "./text";


export interface ConversationNamer {
	name(input: { goal: string; items: readonly unknown[] }): Promise<string | undefined>;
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
	"You create stable navigation titles for conversations between a person and a coding agent. Name the conversation's enduring goal or original ask, never its latest implementation detail. Answer with the title only.";

const namingPrompt = ({
	goal,
	excerpt,
}: {
	goal: string;
	excerpt: NamingExcerpt;
}): string =>
	[
		"Choose a durable navigation title for this entire conversation. Reply with ONLY a title: three to seven words, no quotes, no trailing period, in the conversation's own language. Name the broad work or ask, not the participants, current file, transient error, or latest implementation step.",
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

const cleanName = (raw: string): string | undefined => {
	const line = raw
		.replace(/\][^]*(?:|\\)/g, "")
		.replace(/\[[0-9;?]*[ -/]*[@-~]/g, "")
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
	if (bare.length <= MAX_NAME_CHARS) return bare;
	const cut = bare.slice(0, MAX_NAME_CHARS - 1);
	const atWord = cut.lastIndexOf(" ");
	return `${atWord > MAX_NAME_CHARS / 2 ? cut.slice(0, atWord) : cut}…`;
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
exec "$pi_bin" -p --no-session --no-prompt-templates --model "$model" --system-prompt "$system" "$prompt"
`;

export const createPiNamer = ({
	runner,
	model,
	timeoutMs = 45_000,
}: {
	runner: ManagedCommandRunner;
	model: string;
	timeoutMs?: number;
}): ConversationNamer => ({
	name: async ({ goal, items }) => {
		const excerpt = excerptOf(items);
		if (excerpt.head.length === 0) return undefined;
		const prompt = namingPrompt({ goal, excerpt });
		const result = await runner.run(
			["/bin/sh", "-c", PI_ONE_SHOT_SCRIPT, "tend-namer", model, NAMING_SYSTEM_PROMPT, prompt],
			{ timeoutMs },
		);
		if (result.exitCode !== 0) {
			throw new Error(
				`The namer's pi call exited ${result.exitCode}: ${clip(collapse(result.stderr), 300)}`,
			);
		}
		return cleanName(result.stdout);
	},
});

export const createExcerptNamer = (): ConversationNamer => ({
	name: async ({ items }) => cleanName(excerptOf(items).head),
});
