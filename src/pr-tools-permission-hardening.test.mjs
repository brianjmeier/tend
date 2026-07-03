import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const globalPermissions = JSON.parse(readFileSync("agent/permissions.json", "utf8"));
const prToolsExtension = readFileSync("agent/extensions/pr-tools.ts", "utf8");
const reviewersContext = readFileSync("agent/contexts/reviewers.mjs", "utf8");

test("pr-tools wrapper gates GitHub-mutating commands behind an approval token", () => {
	assert.match(prToolsExtension, /const WRITE_APPROVAL_ENV = "PI_PR_TOOLS_WRITE_TOKEN"/);
	for (const command of ["create", "review", "comment", "request-review"]) {
		assert.match(prToolsExtension, new RegExp(`MUTATING_COMMANDS = new Set\\(\\[[^\\]]*"${command}"`), `${command} is classified as mutating`);
	}
	for (const action of ["reply", "resolve", "unresolve"]) {
		assert.match(prToolsExtension, new RegExp(`MUTATING_THREAD_ACTIONS = new Set\\(\\[[^\\]]*"${action}"`), `threads ${action} is classified as mutating`);
	}
	assert.match(prToolsExtension, /command === "attach"/);
	assert.match(prToolsExtension, /READONLY_ATTACH_ACTIONS/);
	assert.match(prToolsExtension, /approvalToken/);
	assert.match(prToolsExtension, /PR write blocked/);
});

test("global permissions deny direct mutating gh api and pr-tools bash routes", () => {
	const deny = globalPermissions.bash.deny;
	for (const pattern of [
		"gh api --method POST*",
		"gh api --method=PATCH*",
		"gh api -X DELETE*",
		"gh api* --method PUT*",
		"bash ~/.config/opencode/scripts/pr-tools.sh create*",
		"bash ~/.config/opencode/scripts/pr-tools.sh review *",
		"bash ~/.config/opencode/scripts/pr-tools.sh comment*",
		"bash ~/.config/opencode/scripts/pr-tools.sh request-review*",
		"bash ~/.config/opencode/scripts/pr-tools.sh threads reply*",
		"bash ~/.config/opencode/scripts/pr-tools.sh threads resolve*",
	]) {
		assert.ok(deny.includes(pattern), `${pattern} is denied`);
	}
	assert.ok(!deny.includes("bash ~/.config/opencode/scripts/pr-tools.sh review*"), "review-details must not be shadowed by a broad review deny");
});

test("global permissions deny common secret file reads before checker review", () => {
	const deny = globalPermissions.bash.deny;
	for (const pattern of [
		"cat ~/.ssh/*",
		"head ~/.ssh/*",
		"tail ~/.ssh/*",
		"cat ~/.config/*auth*",
		"cat .env*",
		"head .env*",
		"tail .env*",
		"cat */.env*",
	]) {
		assert.ok(deny.includes(pattern), `${pattern} is denied`);
	}
});

test("reviewers context allows PR inspection without wildcard PR writes", () => {
	assert.doesNotMatch(reviewersContext, /bash ~\/\.config\/opencode\/scripts\/pr-tools\.sh \*"/);
	for (const command of ["list", "status", "diff", "worktree", "review-details", "threads list", "threads view", "changed", "scan"]) {
		assert.match(reviewersContext, new RegExp(`bash ~\\/\\.config\\/opencode\\/scripts\\/pr-tools\\.sh ${command.replace(" ", "\\s+")}\\*`), `${command} is allowed`);
	}
	for (const command of ["create", "comment", "request-review", "threads reply", "threads resolve", "attach delete"]) {
		assert.match(reviewersContext, new RegExp(`bash ~\\/\\.config\\/opencode\\/scripts\\/pr-tools\\.sh ${command.replace(" ", "\\s+")}\\*`), `${command} is explicitly denied`);
	}
	assert.match(reviewersContext, /bash ~\/\.config\/opencode\/scripts\/pr-tools\.sh review \*/);
	assert.doesNotMatch(reviewersContext, /bash ~\/\.config\/opencode\/scripts\/pr-tools\.sh review\*"/);
});
