export type JsonLines<T> = { entries: T[]; damaged: number; whole: boolean };

const NUL = /\u0000/g;
const parsedOr = (line: string): unknown => {
	try { return JSON.parse(line) as unknown; } catch { return undefined; }
};

export const readJsonLines = <T>(text: string, decode: (value: unknown) => value is T): JsonLines<T> => {
	const entries: T[] = [];
	let damaged = 0;
	for (const line of text.split("\n")) {
		if (line.trim() === "") continue;
		const value = parsedOr(line.replace(NUL, "").trim());
		if (decode(value)) entries.push(value);
		else damaged += 1;
	}
	return { entries, damaged, whole: damaged === 0 && !text.includes("\u0000") && (text === "" || text.endsWith("\n")) };
};

export const jsonLinesText = (entries: readonly unknown[]): string => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");

export const damagedLinesWords = (path: string, damaged: number, what: string): string =>
	`${path}: skipped ${damaged} damaged ${what} line${damaged === 1 ? "" : "s"} (likely a cut-off write)`;

export const onceEach = (log: (line: string) => void): ((line: string) => void) => {
	const said = new Set<string>();
	return (line) => {
		if (said.has(line)) return;
		said.add(line);
		log(line);
	};
};
