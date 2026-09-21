import type { ManagedCommandRunner } from "./managed-command";
import { clip } from "./text";

/**
 * Naming a conversation from what it says.
 *
 * A lane starts life as `worker:<slot> · <goal>` — the crash-safe identity
 * plus whatever was typed at delegation, which for an interactive lane is
 * nothing at all. Once the conversation has said something, a small model is
 * asked "what is this about?" over an EXCERPT — the opening lines for the
 * framing and a smaller latest stretch for disambiguation — never the whole
 * transcript, so the question costs the same whether the lane is one turn
 * old or a hundred. The answer becomes the session's display name.
 *
 * The excerpt reader is tolerant of pi's message shapes (a string content, a
 * block list with text / tool calls / results) and drops thinking, because a
 * name is drawn from what was said and done, not from deliberation.
 *
 * This is generic: anything holding a transcript and a display name can be
 * named this way — Workers first, other lanes when they want it.
 */

/** The answer a namer gives, or nothing when the model gave no usable line. */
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

/** One block of a pi content list, read tolerantly. */
const blockText = (block: unknown): string | undefined => {
	if (typeof block === "string") return block;
	if (typeof block !== "object" || block === null) return undefined;
	const record = block as Record<string, unknown>;
	switch (record.type) {
		case "text":
			return typeof record.text === "string" ? record.text : undefined;
		case "toolCall":
		case "tool_use": {
			const name = typeof record.name === "string" ? record.name : "tool";
			return `[${name}]`;
		}
		case "toolResult":
		case "tool_result":
			return "[result]";
		default:
			return undefined;
	}
};

/** A pi message item as one line: `role: what it said`, or nothing. */
export const lineOf = (item: unknown): string | undefined => {
	if (typeof item !== "object" || item === null) return undefined;
	const record = item as Record<string, unknown>;
	if (typeof record.role !== "string") return undefined;
	const text = collapse(partsOf(record.content).join(" "));
	return text.length === 0 ? undefined : `${record.role}: ${clip(text, LINE_CHARS)}`;
};

/** A message's content as its spoken parts: a block list's texts, a bare string, or nothing. */
const partsOf = (content: unknown): string[] => {
	if (Array.isArray(content)) return content.map(blockText).filter((part): part is string => part !== undefined);
	if (typeof content === "string") return [content];
	return [];
};

/** The opening lines up to the head budget, and the closing lines up to the
 *  tail budget, never overlapping; a short conversation is all head. */
const excerptOf = (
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
			? ["", "Primary source — opening ask and context:"]
			: [
					"",
					"Primary source — delegated goal:",
					clip(collapse(goal), 300),
					"",
					"Opening ask and context:",
				]),
		excerpt.head.length === 0 ? "(nothing said yet)" : excerpt.head,
		...(excerpt.tail.length === 0
			? []
			: [
					"",
					"Recent context (only to disambiguate the overall topic; never title this subtask):",
					excerpt.tail,
				]),
	].join("\n");

/** The model's reply as a display name: its first real line, unquoted,
 *  unpunctuated at the end, bounded — or nothing when there is no such line. */
const cleanName = (raw: string): string | undefined => {
	const line = raw
		/* pi's one-shot stdout carries terminal escapes (an OSC notify ahead of
		   the answer); a name is the words, never the control sequences. */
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

/* pi in one-shot mode, resolved the way the shell agent resolves it: the
   daemon's PATH may not carry the npm-global bin. No session file — a naming
   pass leaves nothing behind. */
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

/** A namer that asks pi's one-shot mode on the machine the context runs on. */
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
		/* Nothing said, nothing asked: a model handed silence names the
		   question it was handed. */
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

/** A namer with no model: the conversation's first line, cleaned and clipped. */
export const createExcerptNamer = (): ConversationNamer => ({
	name: async ({ items }) => cleanName(excerptOf(items).head),
});
