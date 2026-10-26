import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const STATIONS = join(import.meta.dir, "stations");

const sourcesUnder = (directory: string): string[] =>
	readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourcesUnder(path);
		return /\.(ts|tsx|md)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
	});

const asksInChat = (text: string): string[] =>
	text.split(/[.!?\n]/).filter((sentence) => /\bask(s|ed)?\b/i.test(sentence) && /\bin (this|your|its) (conversation|chat)\b/i.test(sentence));

test("no station brief or README tells an agent to ask Brian in its conversation: questions go on the board with sessions_ask", () => {
	const found = sourcesUnder(STATIONS).flatMap((path) => asksInChat(readFileSync(path, "utf8")).map((sentence) => `${relative(STATIONS, path)}: ${sentence.trim()}`));
	expect(found).toEqual([]);
});
