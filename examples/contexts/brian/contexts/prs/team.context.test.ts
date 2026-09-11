/**
 * The team context's action declarations the desk dispatches without a
 * press: `refresh` takes the PR the desk opens on as its row hint — the
 * Inbox held seven "unknown key pr" failed launches from one instant when a
 * build without this input met the desk's auto-dispatch (A2's reading of
 * the live state document) — and `dismiss-report` names the PR whose kept
 * report leaves the desk (PR-06).
 */

import { expect, test } from "bun:test";

import { createTeamPrsContext } from "./team.context";
import { FIX_REPORT_CI_STATUSES, FIX_REPORT_RULES } from "./internal/fix-runtime";
import { createWorkflowProfile } from "./lib/workflow-profile";
/* The SDK's own input gate, the one the daemon runs before `run` — reached by
   path because `tend` does not export it to contexts (a context never
   validates its own input; only this test does, to prove the boundary). */
import { validateActionInput } from "../../../../../packages/tend/src/action-schema";

const actions = () => createTeamPrsContext(createWorkflowProfile({ mode: "work", personalRepository: "tend" })).actions ?? {};

test("refresh declares the PR as an optional hint — the desk's `{ pr }` and the header's `{}` are both its input", () => {
	expect(actions().refresh?.input).toEqual({ pr: { type: "number", optional: true } });
});

test("dismiss-report is a user press that names the PR", () => {
	const action = actions()["dismiss-report"];
	expect(action?.access).toBe("user");
	expect(action?.input).toEqual({ pr: { type: "number", description: "The pull request number." } });
});

/* B1.a — the fix report's contract on the wire. The devbox invocation log
   (2026-09-09..11) held 34 accepted `actions.prs.report` calls against ~62
   refused: 21× a ciStatus outside the enum ("pending", "success",
   "in_progress (25 checks…)"), 17× missing observedAt/ciStatus, 11× a summary
   over 2000 characters — every one refused only after the SDK had accepted
   it, by a runtime whose rule the schema never stated. The declaration now
   carries the runtime's enum and its rule texts, from one constant. */
const reportInput = () =>
	actions().report?.input as Record<string, { enum?: readonly string[]; description?: string }> | undefined;

test("report declares ciStatus with exactly the runtime's enum, and each fix field says its rule", () => {
	const input = reportInput();
	expect(input?.ciStatus?.enum).toEqual(FIX_REPORT_CI_STATUSES);
	for (const field of ["observedAt", "headSha", "ciStatus", "pushedSha", "summary", "threadsAnswered", "followUps", "questions"] as const) {
		expect(input?.[field]?.description).toBe(FIX_REPORT_RULES[field]);
	}
	expect(input?.summary?.description).toContain("1–2000");
	expect(input?.observedAt?.description).toContain("ISO 8601");
	expect(input?.headSha?.description).toContain("40-hex");
});

test("the SDK refuses the log's top rejection at the boundary, naming the field", () => {
	const valid = {
		pr: 3394,
		verdict: "fixed",
		summary: "Fixed the inherited-publisher finding in 065990ad; tests green.",
		observedAt: "2026-09-09T14:13:44Z",
		headSha: "065990ade9a784b9d6ad769824968379f50a5078",
		pushedSha: "065990ade9a784b9d6ad769824968379f50a5078",
		ciStatus: "running",
		threadsAnswered: ["PRRT_kwDOMKnxMs6grcRu"],
	};
	const schema = actions().report!.input!;
	expect(validateActionInput(schema, valid).ciStatus).toBe("running");
	expect(() => validateActionInput(schema, { ...valid, ciStatus: "pending on pushed head 065990ad" })).toThrow(
		'ciStatus must be one of "passing", "running", "failing", "unknown".',
	);
	expect(() => validateActionInput(schema, { ...valid, ciStatus: "success" })).toThrow("ciStatus must be one of");
});
