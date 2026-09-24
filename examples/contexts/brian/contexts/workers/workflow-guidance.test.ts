import { describe, expect, test } from "bun:test";
import { piTransport } from "tend/agents";

import { createWorkersContext } from "./context";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { withWorkflowGuidance, workflowGuidance } from "./workflow-guidance";
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings";

describe("the workflows skill", () => {
	test("rides the Worker's program as a skill file named to pi by --skill, and keeps the agent's id", () => {
		const base = { id: "shell-pi", transport: piTransport(), command: () => ({ executable: "pi", args: ["--mode", "rpc"] }) };
		const program = withWorkflowGuidance(base);
		expect(program.id).toBe("shell-pi");
		expect(Object.keys(program.files ?? {})).toEqual(["worker-workflows.md"]);
		expect(program.command({ stateDir: "/tmp/state", files: { "worker-workflows.md": "/launch/abc-worker-workflows.md" } }).args).toEqual(["--mode", "rpc", "--skill", "/launch/abc-worker-workflows.md"]);
	});

	test("names the verbs it teaches, and every one is mounted where it says: define, lock, enter, promote, landPromotion on Workers; next, leave, report on the node", () => {
		expect(workflowGuidance.startsWith("---\nname: worker-workflows\n")).toBe(true);
		const context = createWorkersContext(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS));
		for (const verb of ["define", "lock", "enter", "promote", "landPromotion", "delegate"]) expect(context.actions).toHaveProperty(verb);
		for (const verb of ["next", "leave", "report"]) expect(context.actions).not.toHaveProperty(verb);
		for (const phrase of ["`enter { node }` moves you in", "`lock {}`", "Everything you send\n   into a node is `background`", "`promote` is called from Workers", "A box's label is its node's\n   title", "call `landPromotion { askId }`", "`hand { to, handoff, delivery }`", "Never `report` an artefact", "the task brief is not an artefact", "say in one sentence what changed"]) expect(workflowGuidance).toContain(phrase);
		/* The delivery choice is taught once, for the kit's hand and Workers' message alike, with no default and both words (Brian, 2026-09-18). */
		for (const phrase of ["**Choose the delivery, every time.**", "`hand` takes `delivery` and has no\n   default", "Workers' `message { to, body, delivery }`", '`"queue"` lands as mail the recipient reads at its next turn boundary', '`"steer"` interrupts its running turn after the\n   current tool call', "only to stop or redirect work in flight", "Never reach a session with `sessions.send` or `sessions.prompt`\n   yourself"]) expect(workflowGuidance).toContain(phrase);
		expect(workflowGuidance).not.toContain("follow-up");
		expect(context.actions).toHaveProperty("message");
		expect((context.actions!.message!.input as Record<string, { enum?: string[] }>).delivery).toMatchObject({ enum: ["queue", "steer"] });
		expect(Object.keys(context.machine.agent?.files ?? {})).toContain("worker-workflows.md");
		expect((context.actions!.delegate!.input as Record<string, unknown>)).toHaveProperty("node");
		expect((context.actions!.delegate!.input as Record<string, unknown>)).toHaveProperty("handoff");
		for (const field of ["edges", "name"]) expect(context.actions!.define!.input as Record<string, unknown>).toHaveProperty(field);
	});
});
