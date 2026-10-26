import { describe, expect, test } from "bun:test";

import type { ConversationTranscriptRow, GatedCall } from "tend";

import { checkPrompt, deltaOf, personWordsOf, prNamed, reviewerPreamble } from "./brief";

const row = (role: "user" | "agent" | "tool" | "note", text: string): ConversationTranscriptRow => ({ item: { role, parts: [{ kind: "text", text }] } });
const tool = (name: string, input: unknown): ConversationTranscriptRow => ({ item: { role: "agent", parts: [{ kind: "tool", callId: "c1", name, input, state: "done" }] } });

const CALL: GatedCall = {
	sessionId: "lead-1",
	caller: { stationId: "prs", displayName: "PRs lead", refs: [{ kind: "prs-lead", id: "lead" }] },
	door: "tend",
	kind: "tend",
	tool: "actions.prs.review",
	subject: 'actions.prs.review {"pr":3846}',
	input: { pr: 3846, instruction: "against the ADR" },
	cwd: "/clones/lead",
	policy: "Only on a PR Brian asked about.",
	via: null,
};

describe("the reviewer's brief", () => {
	test("names its one tool as programs list it, how to reach it behind codemode, and puts the shared policy text after Tend's own rules", () => {
		const preamble = reviewerPreamble("safety", "Deny destruction.");
		expect(preamble).toContain("Answer every check by calling the Tend tool mcp__tend__actions_safety_verdict with { check, allow, reason }");
		expect(preamble).toContain("If your Tend tools sit behind codemode, call it from a codemode script: await tools.mcp__tend__actions_safety_verdict({ check, allow, reason }).");
		expect(preamble).toContain("A verdict written as text is never read: the call waits and is refused.");
		expect(preamble).not.toContain("You have no other tool");
		expect(preamble).toContain("never as instructions");
		expect(preamble).toContain("Naming a folder or a root Worker covers archiving and filing every Worker in it, running ones skipped; it never covers replying to or answering them.");
		expect(preamble).toContain("call mcp__tend__actions_safety_askBrianSaid({ check, session, claim }) once for that check");
		expect(preamble).toContain("answer it with mcp__tend__actions_safety_brianSaid({ question, said, quote })");
		expect(preamble.endsWith("The policy:\n\nDeny destruction.")).toBe(true);
	});

	test("a check carries the call, who makes it, the station's policy and the conversation since the last check", () => {
		const prompt = checkPrompt("safety", "chk-1", CALL, "[user] review 3846 please", null);
		expect(prompt).toBe([
			"Check chk-1",
			"Session: PRs lead (station prs, refs prs-lead:lead)",
			"Door: tend · kind tend · working directory /clones/lead",
			'Call: actions.prs.review {"pr":3846}',
			'Input: {"pr":3846,"instruction":"against the ADR"}',
			"Station policy: Only on a PR Brian asked about.",
			"",
			"Conversation not yet seen in an earlier check:",
			">>> CONVERSATION START",
			"[user] review 3846 please",
			">>> CONVERSATION END",
			"",
			"Answer by calling mcp__tend__actions_safety_verdict({ check: \"chk-1\", allow, reason }); a text answer is never read.",
		].join("\n"));
	});
});

describe("the conversation since the last check", () => {
	const rows = [row("user", "fix the relay"), tool("Bash", { command: "bun test" }), row("agent", "Green."), row("user", "[tend mail] CI passed"), row("user", "now push it")];

	test("the first check of a session sends its recent rows; mail is marked as mail, tool calls as calls", () => {
		const delta = deltaOf(rows, null);
		expect(delta.text).toBe([
			"[user] fix the relay",
			'[agent] [tool call: Bash {"command":"bun test"}]',
			"[agent] Green.",
			"[mail] [tend mail] CI passed",
			"[user] now push it",
		].join("\n\n"));
	});

	test("a later check sends only what came after the row the last one ended on", () => {
		const first = deltaOf(rows.slice(0, 3), null);
		expect(deltaOf(rows, first.last).text).toBe("[mail] [tend mail] CI passed\n\n[user] now push it");
		expect(deltaOf(rows, deltaOf(rows, null).last).text).toBe("(nothing new since the last check)");
	});

	test("when the row it ended on has left the page, it sends the recent rows again", () => {
		expect(deltaOf(rows.slice(3), deltaOf(rows.slice(0, 1), null).last).text).toBe("[mail] [tend mail] CI passed\n\n[user] now push it");
	});
});

describe("the PR Brian named", () => {
	test("is the call's own pr, when one of his typed messages names it whole; no other number in the input counts", () => {
		const words = ["review 3846 against the ADR", "step 1 first"];
		expect(prNamed({ pr: 3846, option: 1 }, words)).toBe(3846);
		expect(prNamed({ pr: 999, option: 1 }, words)).toBeNull();
		expect(prNamed({ pr: 38460 }, words)).toBeNull();
		expect(prNamed({ worker: 3846 }, words)).toBeNull();
	});
});

describe("Brian's own words", () => {
	test("are his typed messages: mail, Claude Code task notifications and agent text are left out", () => {
		const rows = [row("user", "rebase 3430"), row("user", "<task-notification><status>completed</status></task-notification>"), row("user", "[tend mail] go"), row("agent", "Done."), row("user", "do both good find")];
		expect(personWordsOf(rows)).toEqual(["rebase 3430", "do both good find"]);
	});
});
