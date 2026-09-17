import { describe, expect, test } from "bun:test";

import { createWorkersContext } from "./context";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { withWorkflowGuidance, workflowGuidance } from "./workflow-guidance";

describe("the workflows skill", () => {
	test("rides the Worker's program as a skill file named to pi by --skill, and keeps the agent's id", () => {
		const base = { id: "devbox-pi", command: () => ({ executable: "pi", args: ["--mode", "rpc"] }) };
		const program = withWorkflowGuidance(base);
		expect(program.id).toBe("devbox-pi");
		expect(Object.keys(program.files ?? {})).toEqual(["brian-worker-workflows.md"]);
		expect(program.command({ sessionFile: "s", files: { "brian-worker-workflows.md": "/launch/abc-brian-worker-workflows.md" } }).args).toEqual(["--mode", "rpc", "--skill", "/launch/abc-brian-worker-workflows.md"]);
	});

	test("names the verbs it teaches, and every one is mounted where it says: define, lock, enter, promote, landPromotion on Workers; next, leave, report on the node", () => {
		expect(workflowGuidance.startsWith("---\nname: brian-worker-workflows\n")).toBe(true);
		const context = createWorkersContext(createWorkflowProfile());
		for (const verb of ["define", "lock", "enter", "promote", "landPromotion", "delegate"]) expect(context.actions).toHaveProperty(verb);
		for (const verb of ["next", "leave", "report"]) expect(context.actions).not.toHaveProperty(verb);
		for (const phrase of ["`enter { node }` moves you in", "`lock {}`", "Everything you send\n   into a node is `background`", "`promote` is called from Workers", "A box's label is its node's\n   title", "call `landPromotion { askId }`", "`hand { to, handoff }`", "Never `report` an\n   artefact", "the task brief is not an artefact", "say in one sentence what changed"]) expect(workflowGuidance).toContain(phrase);
		expect(Object.keys(context.machine.agent?.files ?? {})).toContain("brian-worker-workflows.md");
		expect((context.actions!.delegate!.input as Record<string, unknown>)).toHaveProperty("node");
		expect((context.actions!.delegate!.input as Record<string, unknown>)).toHaveProperty("handoff");
		for (const field of ["edges", "name"]) expect(context.actions!.define!.input as Record<string, unknown>).toHaveProperty(field);
	});
});
