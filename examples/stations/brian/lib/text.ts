
export const clip = (text: string, limit: number): string =>
	text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;

export const clipEnd = (text: string, limit: number): string =>
	text.length <= limit ? text : `…${text.slice(-(limit - 1))}`;

export const clipMiddle = (text: string, limit: number, head: number): string =>
	text.length <= limit ? text : `${text.slice(0, head)}…${text.slice(-(limit - head - 1))}`;

export const linesOf = (text: string): string[] => text.split("\n").map((line) => line.trim()).filter((line) => line !== "");

const TERMINAL_CONTROLS = /(?:\u001b\]|\u009d)[^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]|[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

export const plainTextOf = (output: string): string => output.replace(/\r\n?/g, "\n").replace(TERMINAL_CONTROLS, "");

const CAUSE_MAX = 800;
const ERROR_LINE = /^(error|fatal)\b/i;

export const wellFormed = (text: string): string => text.replace(/\p{Cs}/gu, "\uFFFD");

export const causeOf = (output: string): string => {
	const lines = linesOf(plainTextOf(output));
	const errorAt = lines.findIndex((line) => ERROR_LINE.test(line));
	if (errorAt !== -1) return clip(lines.slice(Math.max(0, errorAt - 1)).join("\n"), CAUSE_MAX);
	return clipEnd(lines.join("\n"), CAUSE_MAX);
};

export const listOf = (names: readonly string[]): string =>
	names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

export const clockOf = (at: number): string => `${new Date(at).toISOString().slice(11, 16)} UTC`;

export const goalTitle = (goal: string): string => goal.split("\n", 1)[0]!;

const SUMMARY_MAX = 80;
const NOT_A_SUMMARY = /^(#{1,6}\s|#{1,6}$|```|~~~|([-*_])(\s*\2){2,}$)/;

const withoutMarkdown = (line: string): string =>
	line
		.replace(/^(>\s*)+/, "")
		.replace(/^([-*+]|\d+[.)])\s+/, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\*\*|__|`)/g, "")
		.trim();

export const summaryLineOf = (text: string): string => {
	const line = linesOf(text).find((each) => !NOT_A_SUMMARY.test(each)) ?? "";
	return clip(oneLine(withoutMarkdown(line)), SUMMARY_MAX);
};

export const ordinal = (n: number): string => {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
	return `${n}${suffix}`;
};

export const countWord = (count: number, one: string, many = `${one}s`): string =>
	`${count} ${count === 1 ? one : many}`;

export const DAYS_FROM_HOURS = 24;

export const ageOf = (iso: string | null, now: number): string => {
	if (iso === null) return "";
	const then = Date.parse(iso);
	if (Number.isNaN(then)) return "";
	const minutes = Math.max(0, Math.round((now - then) / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < DAYS_FROM_HOURS) return `${hours}h`;
	return `${Math.max(1, Math.round(hours / 24))}d`;
};

const encoder = new TextEncoder();

export const bytesOf = (text: string): number => encoder.encode(text).length;

export const MAIL_FITS_BYTES = 12 * 1024;

export const fitBytes = (text: string, limit: number, tail: string): string => {
	if (bytesOf(text) <= limit) return text;
	const room = limit - bytesOf(tail);
	let head = "";
	let used = 0;
	for (const point of text) {
		const size = bytesOf(point);
		if (used + size > room) break;
		head += point;
		used += size;
	}
	return `${head}${tail}`;
};
