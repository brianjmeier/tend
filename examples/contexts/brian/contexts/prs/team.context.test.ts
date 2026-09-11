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
import { createWorkflowProfile } from "./lib/workflow-profile";

const actions = () => createTeamPrsContext(createWorkflowProfile({ mode: "work", personalRepository: "tend" })).actions ?? {};

test("refresh declares the PR as an optional hint — the desk's `{ pr }` and the header's `{}` are both its input", () => {
	expect(actions().refresh?.input).toEqual({ pr: { type: "number", optional: true } });
});

test("dismiss-report is a user press that names the PR", () => {
	const action = actions()["dismiss-report"];
	expect(action?.access).toBe("user");
	expect(action?.input).toEqual({ pr: { type: "number", description: "The pull request number." } });
});
