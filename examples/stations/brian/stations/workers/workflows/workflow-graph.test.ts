import { expect, test } from "bun:test";

import { requireReachable, stageOrder, unreachable } from "./workflow-graph";

const edge = (from: string, to: string) => ({ from, to });

test("a node no path of edges from the orchestrator reaches hangs off nothing, even when other nodes lead into it in a circle", () => {
	expect(unreachable(["plan", "build"], [edge("orchestrator", "plan"), edge("plan", "build")])).toEqual([]);
	expect(unreachable(["plan", "build", "review"], [edge("orchestrator", "plan"), edge("build", "review"), edge("review", "build")])).toEqual(["build", "review"]);
	expect(() => requireReachable(["plan", "build"], [edge("orchestrator", "plan")])).toThrow('Node "build" would hang off nothing');
});

test("stages stand in order of their longest path from the orchestrator, a back edge counting for nothing, ties in the order they were declared", () => {
	const rls = [edge("orchestrator", "plan"), edge("orchestrator", "build"), edge("orchestrator", "review"), edge("orchestrator", "attack"), edge("plan", "build"), edge("build", "review"), edge("review", "attack"), edge("review", "build"), edge("attack", "build")];
	expect(stageOrder(["plan", "build", "review", "attack"], rls)).toEqual(["plan", "build", "review", "attack"]);
	expect(stageOrder(["review", "attack", "build", "plan"], rls)).toEqual(["plan", "build", "review", "attack"]);
	expect(stageOrder(["a", "b", "c"], [edge("orchestrator", "c"), edge("orchestrator", "b"), edge("orchestrator", "a")])).toEqual(["a", "b", "c"]);
});
