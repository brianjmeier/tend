import test from "node:test";
import assert from "node:assert/strict";

import {
	defineBoardSection,
	defineMonitor,
	defineInbox,
	defineContext,
	defineParam,
	defineRoute,
	contextSessionRoute,
} from "../agent/contexts/define.mjs";
import workingRecipe from "../agent/contexts/working.mjs";
import babysitRecipe from "../agent/contexts/babysit-prs.mjs";
import reviewersRecipe from "../agent/contexts/reviewers.mjs";

test("the installed recipes still pass defineContext validation", () => {
	assert.equal(workingRecipe({ cwd: "/repo" }).id, "working");
	assert.equal(babysitRecipe({ cwd: "/repo" }).id, "babysit-prs");
	assert.equal(reviewersRecipe({ cwd: "/repo" }).id, "reviewers");
	// recipe params still flow through unchanged
	const babysit = babysitRecipe({ cwd: "/repo", params: { jobs: ["call-ci / lint"] } });
	assert.deepEqual(babysit.recipe.monitors[0].poll.watchedJobs, ["call-ci / lint"]);
});

test("defineContext returns the definition unchanged (byte-identical materialization)", () => {
	const definition = { id: "x", recipe: { context: { cwd: "/r" } } };
	assert.equal(defineContext(definition), definition);
});

test("defineContext throws field-named errors on malformed recipes", () => {
	assert.throws(() => defineContext({ recipe: { context: {} } }), /id must be a non-empty string/);
	assert.throws(() => defineContext({ id: "x" }), /recipe must be an object/);
	assert.throws(() => defineContext({ id: "x", recipe: {} }), /recipe\.context must be an object/);
	assert.throws(() => defineContext({ id: "x", recipe: { context: {}, monitors: {} } }), /recipe\.monitors must be an array/);
	assert.throws(
		() => defineContext({ id: "x", recipe: { context: {}, inboxes: [{ name: "no id" }] } }),
		/recipe\.inboxes\[0\]\.id/,
	);
	assert.throws(
		() =>
			defineContext({
				id: "x",
				recipe: { context: {}, monitors: [{ id: "b", routes: [{ action: "context_session" }] }] },
			}),
		/routes\[0\]\.event/,
	);
});

test("newSession config flows through and is validated", () => {
	// working uses a branch input, reviewers a PR input — both pass through byte-for-byte.
	assert.deepEqual(workingRecipe({ cwd: "/repo" }).recipe.context.newSession, {
		input: "branch",
		defaultBranch: "main",
		promptField: true,
		freshToggle: true,
	});
	assert.deepEqual(reviewersRecipe({ cwd: "/repo" }).recipe.context.newSession, {
		input: "pr",
		promptField: false,
		freshToggle: false,
		label: "Review a PR",
	});

	// input is required and constrained to branch|pr; defaultBranch/label must be strings.
	assert.throws(
		() => defineContext({ id: "x", recipe: { context: { newSession: {} } } }),
		/recipe\.context\.newSession\.input/,
	);
	assert.throws(
		() => defineContext({ id: "x", recipe: { context: { newSession: { input: "tag" } } } }),
		/newSession\.input must be "branch" or "pr"/,
	);
	assert.throws(
		() => defineContext({ id: "x", recipe: { context: { newSession: { input: "branch", defaultBranch: 7 } } } }),
		/recipe\.context\.newSession\.defaultBranch/,
	);
	assert.doesNotThrow(() =>
		defineContext({ id: "x", recipe: { context: { newSession: { input: "pr", label: "Review a PR" } } } }),
	);
});

test("defineParam documents a tunable knob", () => {
	assert.deepEqual(defineParam({ type: "string[]", description: "jobs", default: ["a"], discoverWith: "/x" }), {
		type: "string[]",
		description: "jobs",
		default: ["a"],
		discoverWith: "/x",
	});
	assert.throws(() => defineParam({ description: "no type" }), /defineParam\.type/);
});

test("composable helpers build the runtime record shapes", () => {
	assert.deepEqual(defineInbox({ id: "inbox" }), { id: "inbox", maxEvents: 500 });
	assert.deepEqual(defineRoute({ event: "ci_failed", sessionKey: "babysit-pr:{pr}" }), {
		event: "ci_failed",
		action: "context_session",
		sessionKey: "babysit-pr:{pr}",
	});
	assert.deepEqual(contextSessionRoute("new_pr", { name: "Review" }), {
		event: "new_pr",
		action: "context_session",
		name: "Review",
	});
	const monitor = defineMonitor({ id: "b", inboxId: "inbox", routes: [contextSessionRoute("e")] });
	assert.equal(monitor.id, "b");
	assert.equal(monitor.enabled, true);
	assert.equal(monitor.routes.length, 1);
	assert.equal(defineBoardSection({ id: "s", inboxId: "inbox" }).id, "s");
	assert.throws(() => defineBoardSection({ id: "s" }), /defineBoardSection\.inboxId/);
});

test("a minimal scaffold-shaped recipe validates (guards the all-sync-breaks blast radius)", () => {
	// Mirrors what scaffold_code / `tools/contexts scaffold` emit: id + recipe.context
	// with empty board/inboxes/monitors. If defineContext ever rejected this shape,
	// every freshly scaffolded context would fail to sync.
	assert.doesNotThrow(() =>
		defineContext({
			id: "scaffolded",
			name: "Scaffolded Context",
			description: "x",
			recipe: { context: { cwd: "/repo", board: { sections: [] } }, inboxes: [], monitors: [] },
		}),
	);
});

test("an context can be authored entirely from composable helpers", () => {
	const context = defineContext({
		id: "demo",
		name: "Demo Context",
		paramSchema: { limit: defineParam({ type: "number", description: "max items" }) },
		recipe: {
			context: { cwd: "/repo", board: { sections: [defineBoardSection({ id: "queue", inboxId: "demo-inbox" })] } },
			inboxes: [defineInbox({ id: "demo-inbox", name: "Demo Inbox" })],
			monitors: [
				defineMonitor({
					id: "demo-monitor",
					inboxId: "demo-inbox",
					routes: [contextSessionRoute("new_item", { sessionKey: "demo:{id}", name: "Handle {id}" })],
				}),
			],
		},
	});
	assert.equal(context.id, "demo");
	assert.equal(context.recipe.monitors[0].routes[0].action, "context_session");
});
