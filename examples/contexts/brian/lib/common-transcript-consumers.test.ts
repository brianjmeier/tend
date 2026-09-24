/**
 * The common transcript is the contract every adapter speaks. These are the
 * behaviours the Worker diagnostics and the conversation namer must keep when
 * the rows carry no pi metadata at all: outcome stays honest unknown rather
 * than being guessed from prose, the common `aborted` note still cancels, the
 * described program's reserved settings supply model and effort, and the
 * namer reads speech and tool markers from common parts.
 */

import { describe, expect, test } from "bun:test";
import type { ConversationItem, ConversationTranscriptRow, ProgramDescription } from "tend";

import { excerptOf, lineOf, partsTextOf } from "./conversation-naming";
import { resultFromTranscript } from "./worker-diagnostics";

const row = (role: ConversationItem["role"], parts: ConversationItem["parts"], detail?: unknown): ConversationTranscriptRow => ({
	item: { role, parts, ...(detail === undefined ? {} : { detail }) },
});
const program = (settings: ProgramDescription["settings"]): ProgramDescription => ({ label: "generic", settings, commands: [], chips: [] });
const text = (value: string) => ({ kind: "text" as const, text: value });

describe("a generic adapter's rows without pi detail", () => {
	test("stay honest unknown, and a reported rest keeps its reported success", () => {
		const rows = [row("user", [text("go")]), row("agent", [text("Done")])];
		expect(resultFromTranscript({ items: rows }, "now").status).toBe("unknown");
		expect(resultFromTranscript({ items: rows }, "now", true).status).toBe("succeeded");
	});

	test("prose that reads like a provider failure never classifies one", () => {
		const rows = [
			row("user", [text("run the thing")]),
			row("agent", [text("The provider said 503 budget exceeded.")]),
			row("agent", [{ kind: "note", text: "503: budget exceeded", note: "system" }]),
		];
		expect(resultFromTranscript({ items: rows }, "now").status).toBe("unknown");
		expect(resultFromTranscript({ items: rows }, "now", true).status).toBe("succeeded");
	});

	test("an unrelated tool error or a quoted user error is not the worker's failure", () => {
		const tool = [row("user", [text("go")]), row("tool", [{ kind: "tool", callId: "c1", name: "read", state: "failed", output: "503 unavailable" }])];
		expect(resultFromTranscript({ items: tool }, "now").status).toBe("unknown");
		const quoted = [row("user", [text("503 budget exceeded is what the log said")])];
		expect(resultFromTranscript({ items: quoted }, "now").status).toBe("unknown");
	});

	test("the common aborted note cancels with no detail at all, even over a report", () => {
		const rows = [row("user", [text("go")]), row("agent", [{ kind: "note", text: "stopped", note: "aborted" }])];
		expect(resultFromTranscript({ items: rows }, "now", true)).toMatchObject({ status: "cancelled" });
	});

	test("the common aborted note cancels on a note-role item too", () => {
		const rows = [row("user", [text("go")]), row("note", [{ kind: "note", text: "stopped", note: "aborted" }])];
		expect(resultFromTranscript({ items: rows }, "now", true)).toMatchObject({ status: "cancelled" });
	});

	test("malformed or other-provider detail stays unknown rather than inferred", () => {
		const shapes: unknown[] = [
			{ role: "assistant" },
			{ role: "assistant", stopReason: "whatever", errorMessage: "boom" },
			{ role: "user", stopReason: "error", errorMessage: "boom" },
			{ provider: "other", stopReason: "error", errorMessage: "boom" },
		];
		for (const detail of shapes) {
			const rows = [row("user", [text("go")]), row("agent", [text("Done")], detail)];
			expect(resultFromTranscript({ items: rows }, "now").status).toBe("unknown");
		}
	});
});

describe("the described program's reserved settings", () => {
	test("supply the model and effort, and nothing reads a top-level equivalent", () => {
		const rows = [row("user", [text("go")]), row("agent", [text("Done")])];
		const settings = program([
			{ id: "model", label: "Model", kind: "choice", value: "litellm/anthropic/us/claude-fable-5.1", worn: true, options: [] },
			{ id: "effort", label: "Thinking", kind: "choice", value: "low", worn: true, options: [] },
		]);
		expect(resultFromTranscript({ items: rows, program: settings, revision: 9 }, "now")).toMatchObject({
			model: "litellm/anthropic/us/claude-fable-5.1",
			thinkingLevel: "low",
			revision: 9,
		});
		expect(resultFromTranscript({ items: rows, program: program([]) }, "now")).not.toHaveProperty("model");
	});
});

describe("the log projection over common rows", () => {
	test("keeps speech, notices, and tool markers in order, and never a thought", () => {
		const parts = [
			text("Reading the test."),
			{ kind: "tool" as const, callId: "c1", name: "read", state: "failed" as const },
			{ kind: "note" as const, text: "503 provider unavailable", note: "system" as const },
			{ kind: "thinking" as const, text: "private" },
		];
		expect(partsTextOf(parts, true)).toBe("Reading the test. [read failed] 503 provider unavailable");
		expect(partsTextOf(parts)).toBe("Reading the test. [read failed]");
		expect(partsTextOf([{ kind: "note", text: "compacted the middle", note: "compaction" }], true)).toBe(
			"compacted the middle",
		);
		expect(partsTextOf(undefined, true)).toBe("");
	});
});

describe("the namer's excerpt over common rows", () => {
	test("keeps speech and tool markers, drops thinking, and never invents silence", () => {
		const rows = [
			row("user", [text("  Fix the   retry race ")]),
			row("agent", [{ kind: "thinking", text: "private" }, { kind: "tool", callId: "c1", name: "read", state: "running" }, text("Reading the test.")]),
			row("tool", [{ kind: "tool", callId: "c1", name: "read", state: "failed", output: "boom" }]),
		];
		expect(lineOf(rows[0]!)).toBe("user: Fix the retry race");
		expect(lineOf(rows[1]!)).toBe("agent: [read] Reading the test.");
		expect(lineOf(rows[2]!)).toBe("tool: [read failed]");
		expect(lineOf(row("note", [{ kind: "note", text: "compaction", note: "compaction" }]))).toBeUndefined();
		expect(lineOf(row("agent", [{ kind: "thinking", text: "private" }]))).toBeUndefined();
		const excerpt = excerptOf(rows, { head: 90, tail: 90 });
		expect(excerpt.head).toContain("user: Fix the retry race");
		expect(excerpt.head).toContain("agent: [read] Reading the test.");
	});

	test("notes and thinking alone never name a conversation", () => {
		const rows = [
			row("note", [{ kind: "note", text: "compacted the middle", note: "compaction" }]),
			row("agent", [{ kind: "thinking", text: "private" }]),
		];
		expect(excerptOf(rows)).toEqual({ head: "", tail: "" });
	});

	test("keeps the opening and the latest stretch within their budgets, never overlapping", () => {
		const rows = Array.from({ length: 40 }, (_, index) =>
			row(index % 2 === 0 ? "user" : "agent", [text(`line ${index} ${"x".repeat(30)}`)]),
		);
		const excerpt = excerptOf(rows, { head: 90, tail: 130 });
		const head = excerpt.head.split("\n");
		const tail = excerpt.tail.split("\n");
		expect(head[0]).toStartWith("user: line 0 ");
		expect(tail[tail.length - 1]).toStartWith("agent: line 39 ");
		expect(excerpt.head.length).toBeLessThanOrEqual(90);
		expect(excerpt.tail.length).toBeLessThanOrEqual(130);
		expect(head.filter((line) => tail.includes(line))).toEqual([]);
	});
});
