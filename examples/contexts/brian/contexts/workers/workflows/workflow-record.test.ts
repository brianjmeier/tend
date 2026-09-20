import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { entered, left, nodeContextId, openStay, standingIn, workflowRecords, type WorkflowNode, type WorkflowRecord } from "./workflow-record";

const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
const temp = (): string => { const path = mkdtempSync(join(tmpdir(), "tend-workflow-record-")); temps.push(path); return path; };

const node = (id: string, over: Partial<WorkflowNode> = {}): WorkflowNode => ({
	id, contextId: nodeContextId("sess-1", id), title: id, directory: `/trees/${id}`, shape: `box-${id}`, prompt: `Do ${id}.`, actions: [], digest: "d1", activated: null, occupants: [], passed: [], ...over,
});

test("a record round-trips whole, lists beside the others, and leaves with its trees", async () => {
	const root = temp();
	const records = workflowRecords({ root, now: () => "2026-09-17T00:00:00.000Z" });
	expect(await records.read("sess-1")).toBeNull();
	await expect(records.held("sess-1")).rejects.toThrow("call define");
	const record: WorkflowRecord = {
		owner: "sess-1",
		board: "plan",
		nodes: [node("research", { model: "litellm/openai/us/gpt-5.6-sol", thinkingLevel: "high" }), node("build")],
		edges: [{ from: "research", to: "build", shape: "arrow-1", drawn: "board", taken: [] }],
	};
	await records.write(record);
	expect(await records.read("sess-1")).toEqual(record);
	expect(records.path("sess-1")).toBe(join(root, "sess-1.json"));
	expect(records.nodeDirectory("sess-1", "build")).toBe(join(root, "sess-1", "build"));
	expect(nodeContextId("sess-1", "build")).toMatch(/^wf-[0-9a-f]{8}-build$/);
	expect(nodeContextId("sess-2", "build")).not.toBe(nodeContextId("sess-1", "build"));

	await records.write({ ...record, owner: "sess-2" });
	expect((await records.all()).map((held) => held.owner)).toEqual(["sess-1", "sess-2"]);

	const updated = await records.update("sess-1", (held) => ({ ...held, board: "plan-2" }));
	expect(updated.board).toBe("plan-2");
	expect((await records.read("sess-1"))?.board).toBe("plan-2");

	mkdirSync(records.nodeDirectory("sess-1", "build"), { recursive: true });
	writeFileSync(join(records.nodeDirectory("sess-1", "build"), "tend.context.ts"), "export default 1\n");
	await records.remove("sess-1");
	expect(await records.read("sess-1")).toBeNull();
	expect(existsSync(records.trees("sess-1"))).toBe(false);
	expect(existsSync(`${records.path("sess-1")}.bak`)).toBe(false);
	expect((await records.all()).map((held) => held.owner)).toEqual(["sess-2"]);
	await records.remove("nobody");
});

test("a stay opens on enter, is the open stay while it stands, and closes on leave with its outcome and revision", () => {
	const record: WorkflowRecord = { owner: "sess-1", board: "plan", nodes: [node("build")], edges: [] };
	const stood = entered(record.nodes[0]!, { session: "sess-1", model: "a/b", thinkingLevel: "low", enteredAt: "t1", messageRevisionAt: { entered: 4 } });
	expect(stood.occupants).toEqual(["sess-1"]);
	expect(standingIn({ ...record, nodes: [stood] }, "sess-1")?.id).toBe("build");
	expect(openStay(stood, "sess-1")).toMatchObject({ model: "a/b", thinkingLevel: "low" });
	const gone = left(stood, "sess-1", "t2", 9, "done");
	expect(gone.occupants).toEqual([]);
	expect(openStay(gone, "sess-1")).toBeNull();
	expect(gone.passed).toEqual([{ session: "sess-1", model: "a/b", thinkingLevel: "low", enteredAt: "t1", leftAt: "t2", outcome: "done", messageRevisionAt: { entered: 4, left: 9 } }]);
	expect(standingIn({ ...record, nodes: [gone] }, "sess-1")).toBeNull();
});
