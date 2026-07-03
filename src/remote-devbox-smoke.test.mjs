import assert from "node:assert/strict";
import test from "node:test";

import {
	REQUIRED_REMOTE_DEVBOX_FLOW_IDS,
	buildSmokePlan,
	renderSmokePlanMarkdown,
} from "../scripts/smoke-remote-devbox.mjs";

test("remote devbox smoke plan covers every prod-readiness e2e flow", () => {
	const plan = buildSmokePlan({
		target: "devbox",
		remoteStateDir: "~/.pi/tend",
		repoUrl: "git@github.com:michiadas/example.git",
		branch: "main",
		localFile: "/tmp/evidence.txt",
		evidenceDir: "/tmp/tend-smoke",
	});

	assert.deepEqual(
		plan.flows.map((flow) => flow.id),
		REQUIRED_REMOTE_DEVBOX_FLOW_IDS,
	);
	assert.equal(plan.readyForRemoteRun, true);

	const markdown = renderSmokePlanMarkdown(plan);
	for (const flowId of REQUIRED_REMOTE_DEVBOX_FLOW_IDS) {
		assert.match(markdown, new RegExp(`Flow ID: \`${flowId}\``));
	}
	// Transport is set via the in-app `+ Remote` selector, not the removed console snippet.
	assert.doesNotMatch(markdown, /TEND_BOARD_TRANSPORT|TEND_TERMINAL_TRANSPORT/);
	assert.match(markdown, /click `\+ Remote`/);
	assert.match(markdown, /window\.TEND_WORKING_REPO_URL = "git@github.com:michiadas\/example.git"/);
	// The browser-bridge / SSH-tunnel / CDP feature was removed wholesale; the plan
	// must not resurface any of its flow, config, or renderer snippet.
	assert.doesNotMatch(markdown, /browser.?bridge|Browser Bridge|\bCDP\b|tunnel|autossh|TEND_BROWSER_BRIDGE/i);
	assert.match(markdown, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
	assert.match(markdown, /PI_TEND_HOME=/);
	assert.match(markdown, /tend board --json/);
	assert.match(markdown, /remote get-url origin/);
	assert.doesNotMatch(markdown, /tend board --json --state-dir/);
});

test("remote devbox smoke strict mode reports missing upload proof input", () => {
	const plan = buildSmokePlan({
		target: "devbox",
		remoteStateDir: "~/.pi/tend",
		repoUrl: "git@github.com:michiadas/example.git",
		strict: true,
	});

	assert.equal(plan.readyForRemoteRun, false);
	assert.ok(plan.missingRequired.includes("Local upload file"));
});
