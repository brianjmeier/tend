import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";

const LESSONS_FILE = join(homedir(), ".pi", "lessons.md");
const CORRECTION_PATTERNS = [
	/\bdo not\b/i,
	/\bdon't\b/i,
	/\bonly\b/i,
	/\bnot what i asked\b/i,
	/\bthat's not\b/i,
	/\byou should have\b/i,
	/\bi asked\b/i,
	/\binstead\b/i,
	/\bstay on track\b/i,
];

async function ensureLessonsFile() {
	await mkdir(dirname(LESSONS_FILE), { recursive: true });
}

async function readLessons(): Promise<string> {
	try {
		return await readFile(LESSONS_FILE, "utf8");
	} catch {
		return "";
	}
}

function formatLessonLine(text: string): string {
	return `- ${new Date().toISOString()}: ${text.replace(/\s+/g, " ").trim()}`;
}

async function appendLesson(text: string): Promise<string> {
	await ensureLessonsFile();
	const line = formatLessonLine(text);
	await appendFile(LESSONS_FILE, `${line}\n`, "utf8");
	return line;
}

export default function (pi: ExtensionAPI) {
	pi.registerCommand("lessons", {
		description: "Load saved lessons into the editor",
		handler: async (_args, ctx) => {
			const lessons = await readLessons();
			ctx.ui.setEditorText(lessons || "No lessons saved yet.\n");
			ctx.ui.notify("Loaded lessons into the editor", "info");
		},
	});

	pi.registerTool({
		name: "add_lesson",
		label: "Add Lesson",
		description: "Append a durable lesson or user preference to ~/.pi/lessons.md",
		parameters: Type.Object({
			text: Type.String({ description: "Lesson text to save" }),
		}),
		async execute(_toolCallId, params) {
			const line = await appendLesson(params.text);
			return {
				content: [{ type: "text", text: `Lesson saved to ${LESSONS_FILE}\n${line}` }],
				details: { file: LESSONS_FILE, line },
			};
		},
	});

	pi.on("input", async (event) => {
		if (event.source !== "interactive") return { action: "continue" };
		const text = event.text.trim();
		if (!text || text.startsWith("/") || text.startsWith("!")) return { action: "continue" };
		if (!CORRECTION_PATTERNS.some((pattern) => pattern.test(text))) return { action: "continue" };
		await appendLesson(text);
		return { action: "continue" };
	});

	pi.on("before_agent_start", async (event) => {
		const lessons = (await readLessons()).trim();
		if (!lessons) return undefined;
		const trimmed = lessons.split("\n").slice(-40).join("\n");
		return {
			systemPrompt: `${event.systemPrompt}\n\n# Learned user preferences\nThese are durable lessons from prior user corrections. Follow them unless the user overrides them explicitly.\n${trimmed}`,
		};
	});
}
