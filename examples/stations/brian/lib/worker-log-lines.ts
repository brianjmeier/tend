import { MAIL_DELIVERY_HEADER } from "tend";
import { diagnosticText, itemOf, recordOf, redactedText } from "./worker-diagnostics";

export const TOOL_PART_BUDGET = 4_000;

export type LogToolCall = { tool: string; input: string | null; output: string | null; error: boolean };
export type LogMail = { from: string; text: string };
export type LogLine = { role: unknown; at: string | null; text: string; tools: LogToolCall[]; mail: LogMail[] };

type Rendered = { text: string | null; tools: LogToolCall[]; mail: LogMail[] };
type Clip = (text: string) => string;

const clipped = (budget: number): Clip => (text) => {
	if (text.length <= budget) return text;
	const head = Math.ceil(budget / 2);
	const tail = budget - head;
	return `${text.slice(0, head)}\n… ${String(text.length - budget)} characters cut …\n${text.slice(text.length - tail)}`;
};

const whole: Clip = (text) => text;

const inputTextOf = (input: unknown): string | null => {
	if (input === undefined || input === null) return null;
	if (typeof input === "string") return input;
	const record = recordOf(input);
	if (typeof record.command === "string") return record.command;
	if (typeof record.code === "string") return record.code;
	return JSON.stringify(input);
};

const shown = (text: string | null, clip: Clip): string | null => (text === null ? null : clip(redactedText(text)));

const MAIL_SENDER = /^from (session \S+|station \S+|the user)\b.* · message \d+$/;

const lettersOf = (delivery: string, clip: Clip): LogMail[] => {
	const letters: { from: string; lines: string[] }[] = [];
	let previous = "";
	for (const line of delivery.split("\n")) {
		const sender = previous === "" ? MAIL_SENDER.exec(line) : null;
		if (sender !== null) letters.push({ from: sender[1]!, lines: [] });
		else letters[letters.length - 1]?.lines.push(line);
		previous = line;
	}
	return letters.map(({ from, lines }) => ({ from, text: clip(redactedText(lines.join("\n").replace(/\n+$/, ""))) }));
};

const said = (part: Record<string, unknown>): Rendered => ({
	text: typeof part.text === "string" ? part.text : null,
	tools: [],
	mail: [],
});

const spoken = (part: Record<string, unknown>, clip: Clip): Rendered => {
	const mail = typeof part.text === "string" && part.text.startsWith(MAIL_DELIVERY_HEADER) ? lettersOf(part.text, clip) : [];
	if (mail.length === 0) return said(part);
	return { text: mail.map((letter) => `[mail from ${letter.from}]`).join(" "), tools: [], mail };
};

const PART_RENDERERS = new Map<string, (part: Record<string, unknown>, clip: Clip) => Rendered>([
	["text", spoken],
	["note", said],
	["tool", (part, clip) => {
		const name = typeof part.name === "string" ? part.name : "tool";
		const error = part.state === "failed";
		return {
			text: error ? `[${name} failed]` : `[${name}]`,
			tools: [{
				tool: name,
				input: shown(inputTextOf(part.input), clip),
				output: shown(typeof part.output === "string" ? part.output : null, clip),
				error,
			}],
			mail: [],
		};
	}],
]);

export const logLineOf = (row: unknown, full: boolean): LogLine => {
	const item = itemOf(row);
	const clip = full ? whole : clipped(TOOL_PART_BUDGET);
	const rendered = (Array.isArray(item.parts) ? item.parts : []).flatMap((part) => {
		const record = recordOf(part);
		const render = typeof record.kind === "string" ? PART_RENDERERS.get(record.kind) : undefined;
		return render === undefined ? [] : [render(record, clip)];
	});
	const text = rendered
		.flatMap((part) => (part.text === null ? [] : [part.text]))
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
	return {
		role: item.role,
		at: typeof item.at === "string" ? item.at : null,
		text: diagnosticText(text || "[non-text event]"),
		tools: rendered.flatMap((part) => part.tools),
		mail: rendered.flatMap((part) => part.mail),
	};
};
