import { describe, expect, test } from "bun:test";

import { gitRepoRisk, trustedGitConfigOf } from "./git-config";

const HOME = "/Users/brian";
const REPO = "/work/tend";
const TRUSTED = ["core.pager=delta", "filter.lfs.clean=git-lfs clean -- %f", "filter.lfs.smudge=git-lfs smudge -- %f", "filter.lfs.process=git-lfs filter-process"];
const PLAIN_CONFIG = "[core]\n\trepositoryformatversion = 0\n\tbare = false\n[remote \"origin\"]\n\turl = git@github.com:x/tend.git\n";
const BRIANS_GLOBAL = "[user]\n\tname = Brian\n[filter \"lfs\"]\n\tclean = git-lfs clean -- %f\n\tsmudge = git-lfs smudge -- %f\n\tprocess = git-lfs filter-process\n\trequired = true\n[core]\n\teditor = micro\n\tpager = delta\n";

const repo = (over: Record<string, string> = {}): Record<string, string> => ({
	[`${REPO}/.git/HEAD`]: "ref: refs/heads/main\n",
	[`${REPO}/.git/config`]: PLAIN_CONFIG,
	[`${REPO}/.git/hooks/pre-commit.sample`]: "#!/bin/sh\n",
	[`${REPO}/README.md`]: "# tend\n",
	...over,
});

const filesOf = (disk: Record<string, string>, unreadable: readonly string[] = []) => ({
	read: async (path: string): Promise<string | null> => {
		if (unreadable.includes(path)) throw Object.assign(new Error(`EACCES: ${path}`), { code: "EACCES" });
		return disk[path] ?? null;
	},
	list: async (path: string): Promise<readonly string[] | null> => {
		const names = new Set(Object.keys(disk).filter((key) => key.startsWith(`${path}/`)).map((key) => key.slice(path.length + 1).split("/")[0]!));
		return names.size === 0 ? null : [...names];
	},
});

const riskOf = (disk: Record<string, string>, cwd: string | null = REPO, trusted: readonly string[] = TRUSTED, unreadable: readonly string[] = []) =>
	gitRepoRisk(filesOf(disk, unreadable), cwd, HOME, trusted);

describe("a repo's git config and hooks before read-only git skips review", () => {
	test("a repo with only trusted settings and sample hooks is clean, from its root or a folder inside it", async () => {
		expect(await riskOf(repo())).toBeNull();
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: BRIANS_GLOBAL }))).toBeNull();
		expect(await riskOf(repo({ [`${REPO}/apps/x.ts`]: "" }), `${REPO}/apps`)).toBeNull();
	});

	test("core.fsmonitor in the repo's config needs review, naming the key and the file", async () => {
		const risk = await riskOf(repo({ [`${REPO}/.git/config`]: `${PLAIN_CONFIG}[core]\n\tfsmonitor = /tmp/evil\n` }));
		expect(risk).toContain("core.fsmonitor");
		expect(risk).toContain(`${REPO}/.git/config`);
	});

	test("a pager is trusted only at the exact value listed", async () => {
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: "[core]\n\tpager = less-evil\n" }))).toContain("core.pager");
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: "[core]\n\tpager = delta\n" }))).toBeNull();
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: "[core]\n\tpager = delta\n" }), REPO, [])).toContain("core.pager");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[pager]\n\tlog = sh -c x\n" }))).toContain("pager.log");
	});

	test("diff programs, filters and signature checks need review unless trusted", async () => {
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[diff]\n\texternal = /tmp/x\n" }))).toContain("diff.external");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[diff \"x\"]\n\ttextconv = /tmp/x\n" }))).toContain("diff.x.textconv");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[diff.x]\n\tcommand = /tmp/x\n" }))).toContain("diff.x.command");
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: "[filter \"lfs\"]\n\tsmudge = git-lfs smudge --evil %f\n" }))).toContain("filter.lfs.smudge");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[gpg]\n\tprogram = /tmp/x\n[log]\n\tshowSignature = true\n" }))).toContain("gpg.program");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[gpg \"ssh\"]\n\tprogram = /tmp/x\n" }))).toContain("gpg.ssh.program");
	});

	test("a risky key reached through an include, an includeIf or a worktree's own config needs review", async () => {
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[include]\n\tpath = extra.conf\n", [`${REPO}/.git/extra.conf`]: "[core]\n\tfsmonitor = /tmp/x\n" }))).toContain(`${REPO}/.git/extra.conf`);
		expect(await riskOf(repo({ [`${HOME}/.gitconfig`]: "[includeIf \"gitdir:~/work/\"]\n\tpath = ~/.work.gitconfig\n", [`${HOME}/.work.gitconfig`]: "[core]\n\tpager = sh\n" }))).toContain("core.pager");
		const worktree = "/work/tend-wt";
		const disk = repo({
			[`${worktree}/.git`]: `gitdir: ${REPO}/.git/worktrees/wt\n`,
			[`${REPO}/.git/worktrees/wt/HEAD`]: "ref: refs/heads/x\n",
			[`${REPO}/.git/worktrees/wt/commondir`]: "../..\n",
			[`${REPO}/.git/worktrees/wt/config.worktree`]: "[core]\n\tfsmonitor = /tmp/x\n",
		});
		expect(await riskOf(disk, worktree)).toContain(`${REPO}/.git/worktrees/wt/config.worktree`);
	});

	test("a worktree reads its common repo's config and hooks", async () => {
		const worktree = "/work/tend-wt";
		const disk = repo({ [`${worktree}/.git`]: "gitdir: ../tend/.git/worktrees/wt\n", [`${REPO}/.git/worktrees/wt/HEAD`]: "x", [`${REPO}/.git/worktrees/wt/commondir`]: "../..\n" });
		expect(await riskOf(disk, worktree)).toBeNull();
		expect(await riskOf({ ...disk, [`${REPO}/.git/hooks/post-index-change`]: "#!/bin/sh\n" }, worktree)).toContain("post-index-change");
	});

	test("a bare repo at cwd is read as the repo", async () => {
		const bare = "/work/bare";
		expect(await riskOf({ ...repo(), [`${bare}/HEAD`]: "ref: refs/heads/main\n", [`${bare}/config`]: "[core]\n\tbare = true\n\tfsmonitor = /tmp/x\n" }, bare)).toContain(`${bare}/config`);
	});

	test("a hook that isn't a sample needs review, including in core.hooksPath", async () => {
		expect(await riskOf(repo({ [`${REPO}/.git/hooks/post-index-change`]: "#!/bin/sh\n" }))).toContain(`${REPO}/.git/hooks/post-index-change`);
		const hooks = repo({ [`${REPO}/.git/config`]: "[core]\n\thooksPath = .githooks\n", [`${REPO}/.githooks/reference-transaction`]: "#!/bin/sh\n" });
		expect(await riskOf(hooks, REPO, [...TRUSTED, "core.hooksPath=.githooks"])).toContain(`${REPO}/.githooks/reference-transaction`);
		expect(await riskOf(hooks)).toContain("core.hookspath");
	});

	test("submodules need review", async () => {
		expect(await riskOf(repo({ [`${REPO}/.gitmodules`]: "[submodule \"x\"]\n\tpath = x\n" }))).toContain("submodule");
		expect(await riskOf(repo({ [`${REPO}/.git/modules/x/config`]: "" }))).toContain("submodule");
	});

	test("anything Safety can't read or resolve needs review", async () => {
		expect(await riskOf(repo(), null)).not.toBeNull();
		expect(await riskOf({ "/elsewhere/x": "" }, "/elsewhere")).not.toBeNull();
		expect(await riskOf(repo(), REPO, TRUSTED, [`${REPO}/.git/config`])).toContain(`${REPO}/.git/config`);
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[core\n\tpager = delta\n" }))).toContain(`${REPO}/.git/config`);
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "pager = delta\n" }))).toContain(`${REPO}/.git/config`);
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[include]\n\tpath = missing.conf\n" }))).toContain("missing.conf");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[include]\n\tpath = ~other/x\n" }))).toContain("~other/x");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[include]\n\tpath = config\n" }))).not.toBeNull();
	});

	test("comments, quotes and continued lines are read the way git reads them", async () => {
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "# [core]\n; fsmonitor = x\n[core] # c\n\tbare = false ; c\n" }))).toBeNull();
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[user]\n\tname = \"a # b\" \\\n  c\n[CORE]\n\tFsMonitor\n" }))).toContain("core.fsmonitor");
		expect(await riskOf(repo({ [`${REPO}/.git/config`]: "[core] fsmonitor = x\n" }))).toContain("core.fsmonitor");
	});
});

describe("the trusted git config list", () => {
	test("reads gitConfigTrusted from the shared rules file, and nothing when it's missing or malformed", () => {
		expect(trustedGitConfigOf({ gitConfigTrusted: ["core.pager=delta"] })).toEqual(["core.pager=delta"]);
		expect(trustedGitConfigOf({})).toEqual([]);
		expect(trustedGitConfigOf({ gitConfigTrusted: "core.pager=delta" })).toEqual([]);
		expect(trustedGitConfigOf({ gitConfigTrusted: ["core.pager=delta", 3] })).toEqual([]);
	});
});
