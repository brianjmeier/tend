// Ports the LOCAL-leg #[cfg(test)] spec of src-tauri/src/tend_pr.rs: the local
// `gh pr list` argv builder, the author-login flattening, and the failure /
// non-array JSON handling. The remote (SSH) argv is NOT ported here — that leg
// stays native and is fronted by the contract's LIST_PRS_NATIVE_ONLY guard, so
// the core module only implements the local branch.
//
// The runner is exercised with an in-process fake (a function returning a
// scripted { success, stdout, stderr }), so no test spawns the real gh.

import assert from "node:assert/strict";
import test from "node:test";

import { listContextPrsWithRunner, listPrsCommand } from "../src/tend-pr-list.mjs";

test("builds the local gh pr list command with cwd", () => {
	const spec = listPrsCommand({ contextId: "reviewers", cwd: "/repo/theo" }, {});
	assert.equal(spec.command, "gh");
	// gh has no -C flag; the repo dir is the process cwd instead.
	assert.ok(!spec.args.includes("-C"));
	assert.equal(spec.cwd, "/repo/theo");
	assert.deepEqual(spec.args, ["pr", "list", "--json", "number,title,headRefName,author,isDraft", "--limit", "50"]);
});

test("omits cwd when no cwd is provided", () => {
	const spec = listPrsCommand({ contextId: "reviewers" }, {});
	assert.equal(spec.command, "gh");
	assert.equal(spec.cwd, undefined);
	assert.ok(!spec.args.includes("-C"));
});

test("rejects a cwd that looks like a flag", () => {
	assert.throws(
		() => listPrsCommand({ cwd: "--repo" }, {}),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});

test("honors the PI_TEND_GH_COMMAND override", () => {
	const spec = listPrsCommand({}, { PI_TEND_GH_COMMAND: "  /opt/gh  " });
	assert.equal(spec.command, "/opt/gh");
});

test("flattens author login and parses pr rows", () => {
	const spec = { command: "gh", args: ["pr", "list"], cwd: undefined };
	const seen = [];
	const runner = (s) => {
		seen.push(s);
		return {
			success: true,
			stdout: JSON.stringify([
				{ number: 128, title: "Fix RLS", headRefName: "fix/rls", author: { login: "octocat" }, isDraft: false },
				{ number: 130, title: "WIP", headRefName: "wip/thing", author: { login: "hubot" }, isDraft: true },
			]),
			stderr: "",
		};
	};

	const result = listContextPrsWithRunner(spec, runner);
	const prs = result.prs;
	assert.equal(prs.length, 2);
	assert.equal(prs[0].number, 128);
	assert.equal(prs[0].title, "Fix RLS");
	assert.equal(prs[0].headRefName, "fix/rls");
	assert.equal(prs[0].author, "octocat");
	assert.equal(prs[0].isDraft, false);
	assert.equal(prs[1].author, "hubot");
	assert.equal(prs[1].isDraft, true);
	assert.equal(seen.length, 1);
});

test("surfaces gh failure stderr", () => {
	const spec = { command: "gh", args: ["pr", "list"], cwd: undefined };
	const runner = () => ({ success: false, stdout: "", stderr: "no git remote found" });
	assert.throws(
		() => listContextPrsWithRunner(spec, runner),
		(error) => {
			assert.equal(error.code, "LIST_PRS_FAILED");
			assert.ok(error.message.includes("no git remote found"));
			return true;
		},
	);
});

test("rejects non-array gh JSON", () => {
	const spec = { command: "gh", args: ["pr", "list"], cwd: undefined };
	const runner = () => ({ success: true, stdout: "{}", stderr: "" });
	assert.throws(
		() => listContextPrsWithRunner(spec, runner),
		(error) => {
			assert.equal(error.code, "INVALID_LIST_PRS");
			return true;
		},
	);
});

test("surfaces a spawn failure as LIST_PRS_FAILED", () => {
	const spec = { command: "gh", args: ["pr", "list"], cwd: undefined };
	const runner = () => {
		throw "Could not run gh command: ENOENT";
	};
	assert.throws(
		() => listContextPrsWithRunner(spec, runner),
		(error) => {
			assert.equal(error.code, "LIST_PRS_FAILED");
			assert.ok(error.message.includes("Could not run gh command"));
			return true;
		},
	);
});
