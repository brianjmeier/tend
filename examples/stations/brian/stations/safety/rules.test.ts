import { describe, expect, test } from "bun:test";

import { classify, decodeRules, readsOnlyGit, EMPTY_RULES, NO_TIERS, pushRefusal, pushTargetsOf, withRule, withoutRule, type Rules } from "./rules";

const HOME = "/Users/brian";
const CLEAN = null;

const rules = (over: Partial<Rules> = {}): Rules => ({ ...EMPTY_RULES, ...over });
const call = (kind: "shell" | "edit" | "read" | "mcp" | "tend" | "web" | "other", subject: string, cwd: string | null = "/work/tend") => ({ kind, subject, cwd });

describe("the shared rules file", () => {
	test("reads Pi's bash lists as the shell rules and the tend key as every other kind, ignoring Pi's reviewer settings", () => {
		const file = {
			reviewer: { agent: "permission-reviewer", models: ["x"] },
			bash: { allow: ["git *"], deny: ["git push --force*"] },
			tend: { edit: { allow: ["{cwd}/*"], deny: ["*/.env*"] }, tend: { allow: ["board.*"], check: ["actions.*"] } },
		};
		const decoded = decodeRules(file);
		expect(decoded.shell).toEqual({ allow: ["git *"], deny: ["git push --force*"], check: [], denyAbsolute: [] });
		expect(decoded.edit).toEqual({ allow: ["{cwd}/*"], deny: ["*/.env*"], check: [], denyAbsolute: [] });
		expect(decoded.tend.check).toEqual(["actions.*"]);
		expect(decoded.read).toEqual({ allow: [], deny: [], check: [], denyAbsolute: [] });
	});

	test("refuses a rules file it cannot read whole", () => {
		expect(() => decodeRules({ bash: { allow: "git *" } })).toThrow("bash.allow must be a list of patterns");
		expect(() => decodeRules({ tend: { files: { allow: [] } } })).toThrow('tend names no kind "files"');
		expect(() => decodeRules({ tend: { edit: { maybe: [] } } })).toThrow('tend.edit takes allow, deny, check and denyAbsolute, not "maybe"');
	});
});

describe("a command that names a rules file", () => {
	const guarded = rules({ shell: { allow: ["cp*", "cat *", "python*", "tee *"], deny: [], check: ["*permissions.json*"], denyAbsolute: [] } });

	test("goes to the reviewer even where a broader allow matches it", () => {
		for (const command of ["cp /tmp/x ~/.pi/agent/permissions.json", "cat .pi/permissions.json", "python -c 'open(\"permissions.json\",\"w\")'", "tee /work/tend/.pi/permissions.json"]) {
			expect(classify(guarded, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched *permissions.json*" });
		}
		expect(classify(guarded, NO_TIERS, call("shell", "cp /tmp/x /tmp/y"), HOME, CLEAN).tier).toBe("allow");
	});
});

describe("a project's own rules", () => {
	test("send a call to the reviewer under their own name when the shared file has nothing to say", () => {
		const shell = rules({ shell: { allow: ["git *"], deny: [], check: [], denyAbsolute: [] } });
		const project = { allow: [], deny: [], check: ["make *"], denyAbsolute: [] };
		expect(classify(shell, project, call("shell", "make deploy"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched make *" });
		expect(classify(shell, project, call("shell", "ls"), HOME, CLEAN)).toEqual({ tier: "check", reason: "No allow, deny or check rule matched." });
	});

	test("never allow, even when handed an allow list", () => {
		const shell = rules({ shell: { allow: ["git *"], deny: [], check: ["git push*"], denyAbsolute: [] } });
		const project = { allow: ["*"], deny: [], check: [], denyAbsolute: [] };
		expect(classify(shell, project, call("shell", "curl https://x"), HOME, CLEAN)).toEqual({ tier: "check", reason: "No allow, deny or check rule matched." });
		expect(classify(shell, project, call("shell", "git push origin main"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched git push*" });
	});
});

describe("a shell command", () => {
	const shell = rules({ shell: { allow: ["git *", "cd *", "ls*"], deny: ["git push --force*", "rm -rf *"], check: ["git push*"], denyAbsolute: [] } });

	test("matches the most specific rule; at equal specificity deny beats check beats allow", () => {
		expect(classify(shell, NO_TIERS, call("shell", "git status"), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched git *" });
		expect(classify(shell, NO_TIERS, call("shell", "git push origin brian/x"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched git push*" });
		expect(classify(shell, NO_TIERS, call("shell", "git push --force origin main"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched git push --force*" });
		expect(classify(shell, NO_TIERS, call("shell", "curl https://x"), HOME, CLEAN)).toEqual({ tier: "check", reason: "No allow, deny or check rule matched." });
	});

	test("judges each link of a chain on its own, and the strictest wins", () => {
		expect(classify(shell, NO_TIERS, call("shell", "cd /tmp && ls"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(shell, NO_TIERS, call("shell", "cd /tmp;git push --force origin main"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched git push --force* (segment: git push --force origin main)" });
		expect(classify(shell, NO_TIERS, call("shell", "ls && curl https://x"), HOME, CLEAN).tier).toBe("check");
	});

	test("pipes, background jobs and new lines split the chain too, so an allowed head cannot carry an unjudged tail", () => {
		expect(classify(shell, NO_TIERS, call("shell", "ls | sh -c 'curl x'"), HOME, CLEAN).tier).toBe("check");
		expect(classify(shell, NO_TIERS, call("shell", "ls & curl https://x"), HOME, CLEAN).tier).toBe("check");
		expect(classify(shell, NO_TIERS, call("shell", "ls\ngit push --force origin main"), HOME, CLEAN).tier).toBe("deny");
		expect(classify(shell, NO_TIERS, call("shell", "ls | git status"), HOME, CLEAN).tier).toBe("allow");
	});

	test("a command substitution, process substitution or file redirection is never allowed by a pattern", () => {
		for (const command of ["ls $(curl x)", "ls `curl x`", "ls <(curl x)", "git status > ~/.bashrc", "git status >> /etc/hosts"]) {
			expect(classify(shell, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual({ tier: "check", reason: "Substitution, expansion or redirection: a pattern cannot vouch for it." });
		}
		expect(classify(shell, NO_TIERS, call("shell", "git status 2>&1"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(shell, NO_TIERS, call("shell", "git status > /dev/null"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(shell, NO_TIERS, call("shell", "git push --force origin main > /tmp/x"), HOME, CLEAN).tier).toBe("deny");
	});

	test("an absolute deny outranks any allow", () => {
		const absolute = rules({ shell: { allow: ["git push origin brian/*"], deny: [], check: [], denyAbsolute: ["*:main*"] } });
		expect(classify(absolute, NO_TIERS, call("shell", "git push origin brian/x:main"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched absolute deny *:main*" });
	});
});

describe("other kinds", () => {
	const edits = rules({ edit: { allow: ["{cwd}/*"], deny: [], check: [], denyAbsolute: ["*/.env*", "~/.config/tend/*"] } });

	test("an edit inside the working directory is allowed; a secret file or Tend's own config is refused even there", () => {
		expect(classify(edits, NO_TIERS, call("edit", "/work/tend/apps/x.ts"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(edits, NO_TIERS, call("edit", "/work/tend/.env.local"), HOME, CLEAN).tier).toBe("deny");
		expect(classify(edits, NO_TIERS, call("edit", "/Users/brian/.config/tend/settings.json"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched absolute deny ~/.config/tend/*" });
		expect(classify(edits, NO_TIERS, call("edit", "/etc/hosts"), HOME, CLEAN).tier).toBe("check");
	});

	test("a path is judged where it lands: .. cannot climb out of the working directory past an allow", () => {
		expect(classify(edits, NO_TIERS, call("edit", "/work/tend/../../etc/hosts"), HOME, CLEAN)).toEqual({ tier: "check", reason: "No allow, deny or check rule matched." });
		expect(classify(edits, NO_TIERS, call("edit", "apps/x.ts"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(edits, NO_TIERS, call("edit", "/work/tend/apps/../../tend/.env"), HOME, CLEAN).tier).toBe("deny");
	});

	test("a {cwd} rule matches nothing when the call has no working directory", () => {
		expect(classify(edits, NO_TIERS, call("edit", "/work/tend/x.ts", null), HOME, CLEAN).tier).toBe("check");
	});

	test("a ? in a pattern is a plain character, never a regex quantifier", () => {
		const web = rules({ web: { allow: ["https://example.com/a?b=1"], deny: [], check: [], denyAbsolute: [] } });
		expect(classify(web, NO_TIERS, call("web", "https://example.com/a?b=1"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(web, NO_TIERS, call("web", "https://example.com/b=1"), HOME, CLEAN).tier).toBe("check");
	});

	test("a chain is only a shell idea: other subjects match whole", () => {
		const tend = rules({ tend: { allow: ["board.*"], deny: [], check: [], denyAbsolute: [] } });
		expect(classify(tend, NO_TIERS, call("tend", 'board.patch {"text":"a && b"}'), HOME, CLEAN).tier).toBe("allow");
	});
});

describe("quoted shell text", () => {
	const shell = rules({ shell: { allow: ["grep*", "echo*"], deny: ["rm -rf*"], check: [], denyAbsolute: [] } });

	test("a separator inside quotes or after a backslash does not split the command", () => {
		expect(classify(shell, NO_TIERS, call("shell", 'grep -n "a\\|b" f'), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched grep*" });
		expect(classify(shell, NO_TIERS, call("shell", "grep -n 'a|b;c&d' f"), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched grep*" });
		expect(classify(shell, NO_TIERS, call("shell", 'echo "a;b"'), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched echo*" });
		expect(classify(shell, NO_TIERS, call("shell", 'echo "say \\"x; y\\""'), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched echo*" });
		expect(classify(shell, NO_TIERS, call("shell", "echo a\\;b"), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched echo*" });
	});

	test("unquoted separators still split, around quoted words too", () => {
		expect(classify(shell, NO_TIERS, call("shell", "grep x; rm -rf y"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched rm -rf* (segment: rm -rf y)" });
		expect(classify(shell, NO_TIERS, call("shell", 'grep "a|b" f && rm -rf y'), HOME, CLEAN).tier).toBe("deny");
		expect(classify(shell, NO_TIERS, call("shell", "echo 'x'|rm -rf y"), HOME, CLEAN).tier).toBe("deny");
	});

	test("a quote that spans a line, or ANSI-C quoting, splits as if there were no quotes", () => {
		expect(classify(shell, NO_TIERS, call("shell", "echo # '\nrm -rf y\n'"), HOME, CLEAN).tier).toBe("deny");
		expect(classify(shell, NO_TIERS, call("shell", "cat <<EOF\n'\nEOF\nrm -rf y\necho '"), HOME, CLEAN).tier).toBe("deny");
		expect(classify(shell, NO_TIERS, call("shell", 'echo "a\\\nb"; rm -rf y'), HOME, CLEAN).tier).toBe("deny");
		expect(classify(shell, NO_TIERS, call("shell", "echo $'\\'' ; rm -rf y ; echo '"), HOME, CLEAN).tier).toBe("deny");
	});

	test("an unclosed quote splits as if there were no quotes", () => {
		expect(classify(shell, NO_TIERS, call("shell", 'echo "a; rm -rf y'), HOME, CLEAN).tier).toBe("deny");
	});

	test("a substitution inside double quotes is still not vouched for", () => {
		expect(classify(shell, NO_TIERS, call("shell", 'echo "$(rm -rf y; ls)"'), HOME, CLEAN).tier).toBe("check");
	});
});

describe("editing the rules", () => {
	test("adds a pattern to a kind's list once and keeps every other key of the file as it was", () => {
		const file = { reviewer: { agent: "permission-reviewer" }, bash: { allow: ["git *"], deny: [] } };
		const added = withRule(file, "shell", "allow", "bun test*");
		expect(added).toEqual({ reviewer: { agent: "permission-reviewer" }, bash: { allow: ["git *", "bun test*"], deny: [] } });
		expect(withRule(added, "shell", "allow", "bun test*")).toEqual(added);
		expect(withRule(file, "edit", "deny", "*/.env*")).toEqual({ ...file, tend: { edit: { deny: ["*/.env*"] } } });
	});

	test("removes a pattern from a kind's list", () => {
		const file = { bash: { allow: ["git *", "bun*"] }, tend: { edit: { deny: ["*/.env*"] } } };
		expect(withoutRule(file, "shell", "allow", "bun*")).toEqual({ bash: { allow: ["git *"] }, tend: { edit: { deny: ["*/.env*"] } } });
		expect(withoutRule(file, "edit", "deny", "*/.env*")).toEqual({ bash: { allow: ["git *", "bun*"] }, tend: { edit: { deny: [] } } });
	});
});

describe("the branches a push goes to", () => {
	test("a push wrapped in timeout, env or a variable assignment is read through the wrapper", () => {
		expect(pushTargetsOf("timeout 90 git push --force-with-lease origin br")).toEqual(["br"]);
		expect(pushTargetsOf("timeout -k 5 -s KILL 90s git push origin br")).toEqual(["br"]);
		expect(pushTargetsOf("GIT_SSH_COMMAND=ssh git push origin br")).toEqual(["br"]);
		expect(pushTargetsOf("env FOO=1 git push origin br")).toEqual(["br"]);
		expect(pushTargetsOf("env -i FOO=1 nice -n 5 nohup time command stdbuf -oL git push origin br")).toEqual(["br"]);
	});

	test("a branch quoted without expansion, and quoting elsewhere in the command, still read", () => {
		expect(pushTargetsOf('git push origin "br"')).toEqual(["br"]);
		expect(pushTargetsOf("git push origin 'br'")).toEqual(["br"]);
		expect(pushTargetsOf('git commit -m "msg" && git push origin br')).toEqual(["br"]);
		expect(pushTargetsOf('GIT_SSH_COMMAND="ssh -i key" git push origin br')).toEqual(["br"]);
	});

	test("the written-out force-with-lease form gives its branch", () => {
		expect(pushTargetsOf(`git push --force-with-lease=brian/x:${"8".repeat(40)} origin ${"1".repeat(40)}:refs/heads/brian/x`)).toEqual(["brian/x"]);
	});

	test("a push it cannot read names the token and why", () => {
		expect(pushTargetsOf("git push origin $BRANCH")).toEqual({ token: "$BRANCH", why: "a variable" });
		expect(pushTargetsOf('git push origin "$BRANCH"')).toEqual({ token: '"$BRANCH"', why: "a variable" });
		expect(pushTargetsOf(`git push --force-with-lease=$B:${"8".repeat(40)} origin x:refs/heads/x`)).toEqual({ token: `--force-with-lease=$B:${"8".repeat(40)}`, why: "a variable" });
		expect(pushTargetsOf("git push origin HEAD")).toEqual({ token: "HEAD", why: "HEAD, not a branch name" });
		expect(pushTargetsOf("git push")).toEqual({ token: "git push", why: "no branch named" });
		expect(pushTargetsOf("git push --all origin")).toEqual({ token: "--all", why: "every branch" });
		expect(pushTargetsOf("git -c alias.p=push p origin br")).toEqual({ token: "alias.p=push", why: "an alias" });
		expect(pushTargetsOf('sh -c "git push origin br"')).toEqual({ token: 'sh -c "git push origin br"', why: "a wrapper Safety does not see through" });
		expect(pushTargetsOf("env -S 'git push' origin br")).toMatchObject({ why: "a wrapper Safety does not see through" });
	});
});

describe("a ref, path or argument that says push", () => {
	const FROM_BUNDLE = "git fetch -q origin && git fetch -q /tmp/the-6423-rules.bundle HEAD:refs/heads/the-6423-push";
	const CHAINS = [
		`${FROM_BUNDLE} && git log --oneline origin/main -1 && git merge-base --is-ancestor origin/main the-6423-push`,
		`git fetch -q origin main && git fetch -q /tmp/the-6423-rules.bundle HEAD:refs/heads/the-6423-push && git log --oneline -1 origin/main && git rev-list --count origin/main..the-6423-push && git log --oneline origin/main..the-6423-push`,
		"git rev-list --count origin/main..feature-push",
		"git merge-base --is-ancestor origin/main x-push",
		"git rev-parse --verify refs/heads/x-push && git ls-tree x-push && git for-each-ref refs/heads/x-push && git worktree add ../x-push x-push",
	];

	test("read-only chains naming a push-like branch push nothing and have no unreadable destination", () => {
		for (const chain of CHAINS) {
			expect(pushTargetsOf(chain)).toEqual([]);
			expect(pushRefusal(["br"], chain)).toBeNull();
		}
	});

	test("git's own inspection commands read as no push, patch-id and merge-tree included", () => {
		const chain = "git fetch -q origin main:refs/remotes/origin/main && git rev-parse origin/main && git merge-tree --write-tree HEAD origin/main && git diff origin/main...HEAD | git patch-id --stable && git show-branch HEAD origin/main";
		expect(pushTargetsOf(chain)).toEqual([]);
	});

	test("a git command that can run another command is still refused when it runs a push", () => {
		const unreadable = [
			"timeout 90 sh -c 'git push origin br'",
			"git rebase -x 'git push origin br' main",
			"git rebase --exec 'git push origin br' main",
			"git submodule foreach git push origin br",
			"git bisect run sh -c 'git push origin br'",
			"git filter-branch --tree-filter 'git push origin br' HEAD",
			"git -c alias.p=push p origin br",
			"git p origin br",
			"git rebase -x 'git${IFS}push origin br' main",
			"git fetch --upload-pack='sh -c \"git push origin br\"' origin",
			"git grep -O'git push origin br' x",
			"git fetch --upload-p='sh -c \"git push origin br\"' origin",
			"git ls-remote -u 'git push origin br' origin",
			"git ls-remote -qu 'git push origin br' origin",
			"git fetch \"--upload-pack=git push origin br\" origin",
			"git fetch --'upload-pack'='git push origin br' origin",
			"git ls-remote \\-u 'git push origin br' origin",
			"git fetch \"$OPT\" 'git push origin br' origin",
			"git -c core.sshCommand='sh -c \"git push origin br\"' fetch origin",
			"git -c core.pager='git push origin br' log",
			"git ls-remote -u 'sh -c \"git push origin br\"' origin",
			"git ls-remote -u'git push origin br' origin",
			"GIT_SSH_COMMAND='git push origin br' git fetch origin",
			"GIT_PAGER='git push origin br' git log",
		];
		for (const command of unreadable) {
			expect(pushTargetsOf(command)).toMatchObject({ why: expect.any(String) });
			expect(pushRefusal(["br"], command)).not.toBeNull();
		}
	});

	test("a real push in the same chain is still read with its targets", () => {
		const chain = `${FROM_BUNDLE} && git rev-list --count origin/main..the-6423-push && git push origin the-6423-push`;
		expect(pushTargetsOf(chain)).toEqual(["the-6423-push"]);
		expect(pushRefusal(["the-6423-push"], chain)).toBeNull();
		expect(pushRefusal(["br"], chain)).toContain("'the-6423-push'");
	});
});

describe("read-only git", () => {
	const READ_ONLY = { tier: "allow", reason: "Read-only git: no review needed." } as const;
	const pushing = rules({ shell: { allow: [], deny: ["git push --force*"], check: ["git push*"], denyAbsolute: [] } });

	test("a git command alone that only reads is allowed without review", () => {
		for (const command of ["git log FETCH_HEAD", "git show HEAD:docs/x.md", "git diff a..b", "git status", "git worktree list", "git branch", "git branch -a", "git branch --list 'brian/*'", "git tag -l", "git remote -v", "git reflog show", "git status 2>&1"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual(READ_ONLY);
		}
	});

	test("a fetch that writes a local branch, or names a command or place to fetch from, goes to review", () => {
		for (const command of ["git fetch origin brian/x:brian/x", "git fetch origin +main:main", "git fetch --update-head-ok origin main", "git fetch -u origin main", "git fetch --upload-pack='sh -c x' origin", "git fetch https://evil.example/x", "git ls-remote --upload-pack=x origin"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN).tier).toBe("check");
		}
	});

	test("a pipe, chain, config override, alias, wrapper, variable or written file goes to review", () => {
		for (const command of ["git log | sh", "git -C / diff a b", "git diff /dev/null .env", "git diff --no-index a b", "git log --format=\"%h %s\" --output=x", "git status && wget x", "git -c core.pager=sh log", "GIT_PAGER=sh git log", "env GIT_PAGER=sh git log", "git log $X", "git log --output=/tmp/x", "git diff --ext-diff", "git log > /tmp/x", "git log $(wget x)", "git branch new-branch", "git branch -D x", "git tag v1", "git remote add x y", "git worktree add ../x", "git reflog expire --all", "git stash", "git lg"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN).tier).toBe("check");
		}
	});

	test("an abbreviated dangerous option, the local remote, or a diff of two paths goes to review", () => {
		for (const command of ["git fetch --upload-p='sh -c x' origin", "git fetch --upl=x origin", "git log --outp=/tmp/x", "git diff --ext", "git ls-remote --ex=x origin", "git fetch .", "git diff a b", "git diff -- a b", "git diff {/dev/null,.env}", "git diff .e*", "git log *", "git diff -- -a -b", "git show ~/x"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN).tier).toBe("check");
		}
		for (const command of ["git log --oneline", "git log --no-merges", "git diff HEAD", "git diff HEAD -- docs/a.md docs/b.md", "git log HEAD~3", "git log -- '*.ts'", "git branch --list 'brian/*'"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN).tier).toBe("allow");
		}
	});

	test("fetch and ls-remote talk to a remote, so they go to review", () => {
		for (const command of ["git fetch", "git fetch origin brian/x", "git fetch --prune origin", "git ls-remote", "git ls-remote origin"]) {
			expect(classify(EMPTY_RULES, NO_TIERS, call("shell", command), HOME, CLEAN).tier).toBe("check");
		}
	});

	test("a read-only git command goes to review when the repo's git config or hooks could run a program", () => {
		const risk = "core.fsmonitor = /tmp/x in /work/tend/.git/config names a program git may run, and Safety's trusted git config does not list it.";
		expect(classify(EMPTY_RULES, NO_TIERS, call("shell", "git status"), HOME, risk)).toEqual({ tier: "check", reason: risk });
		expect(classify(EMPTY_RULES, NO_TIERS, call("shell", "git log --oneline"), HOME, CLEAN)).toEqual(READ_ONLY);
	});

	test("only a lone read-only git command needs the repo's git config", () => {
		for (const command of ["git status", "git log --oneline", "git diff", "git status 2>&1"]) expect(readsOnlyGit(call("shell", command))).toBe(true);
		for (const command of ["git fetch", "git push origin x", "ls", "git status && ls"]) expect(readsOnlyGit(call("shell", command))).toBe(false);
		expect(readsOnlyGit(call("edit", "git status"))).toBe(false);
	});

	test("a deny or check rule the person wrote still wins, and pushes keep their rules", () => {
		const reads = rules({ shell: { allow: [], deny: ["git log*"], check: ["*permissions.json*"], denyAbsolute: [] } });
		expect(classify(reads, NO_TIERS, call("shell", "git log"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched git log*" });
		expect(classify(reads, NO_TIERS, call("shell", "git show HEAD:.pi/permissions.json"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched *permissions.json*" });
		expect(classify(EMPTY_RULES, { ...NO_TIERS, check: ["git diff*"] }, call("shell", "git diff"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched git diff*" });
		expect(classify(pushing, NO_TIERS, call("shell", "git push origin brian/x"), HOME, CLEAN)).toEqual({ tier: "check", reason: "Matched git push*" });
		expect(classify(pushing, NO_TIERS, call("shell", "git push --force origin main"), HOME, CLEAN)).toEqual({ tier: "deny", reason: "Matched git push --force*" });
		expect(classify(EMPTY_RULES, NO_TIERS, call("shell", "git push origin brian/x"), HOME, CLEAN).tier).toBe("check");
	});
});

describe("git's own files", () => {
	const open = rules({ shell: { allow: ["cp *", "cat *", "tee *"], deny: [], check: [], denyAbsolute: [] }, edit: { allow: ["{cwd}/*"], deny: [], check: [], denyAbsolute: [] } });

	test("an edit or shell write inside a .git directory goes to review even where a pattern allows it, so read-only git cannot run a command planted in its config", () => {
		const GIT_FILES = { tier: "check", reason: "Git's own files: a pattern cannot vouch for a change to them." } as const;
		expect(classify(open, NO_TIERS, call("edit", "/work/tend/.git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("edit", ".git/hooks/pre-commit"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("shell", "cp /tmp/x .git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("shell", "tee /work/tend/.git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("edit", "/work/tend/.GIT/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("shell", "cp /tmp/x .Git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		const anywhere = rules({ shell: { allow: ["tee *"], deny: [], check: [], denyAbsolute: [] }, edit: { allow: ["*"], deny: [], check: [], denyAbsolute: [] } });
		expect(classify(anywhere, NO_TIERS, call("edit", "/Users/brian/.gitconfig"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(anywhere, NO_TIERS, call("edit", "/Users/brian/.config/git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(anywhere, NO_TIERS, call("shell", "tee ~/.gitconfig"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(anywhere, NO_TIERS, call("shell", "tee ~/.config/git/config"), HOME, CLEAN)).toEqual(GIT_FILES);
		for (const command of ['cp /tmp/x .gi""t/config', "cp /tmp/x .gi\\t/config", "cp /tmp/x '.git'/config", "cp /tmp/x .g?t/config", "cp /tmp/x .g*/config", "cp /tmp/x {.git,y}/config", "cp /tmp/x .g{i,}t/config", "tee /etc/gitconfig"]) {
			expect(classify(open, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual(GIT_FILES);
		}
		expect(classify(open, NO_TIERS, call("shell", "cp /tmp/x config", "/work/tend/.git"), HOME, CLEAN)).toEqual(GIT_FILES);
		expect(classify(open, NO_TIERS, call("shell", "cp /tmp/x config", "/work/tend/.git/hooks"), HOME, CLEAN)).toEqual(GIT_FILES);
	});

	test(".github and .gitignore are ordinary files", () => {
		expect(classify(open, NO_TIERS, call("edit", "/work/tend/.github/workflows/ci.yml"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(open, NO_TIERS, call("edit", "/work/tend/.gitignore"), HOME, CLEAN).tier).toBe("allow");
		expect(classify(open, NO_TIERS, call("shell", "cat .github/x .gitignore"), HOME, CLEAN).tier).toBe("allow");
	});
});

describe("shell expansion", () => {
	const copies = rules({ shell: { allow: ["cp *"], deny: [], check: [], denyAbsolute: [] } });
	const UNVOUCHED = { tier: "check", reason: "Substitution, expansion or redirection: a pattern cannot vouch for it." } as const;

	test("an allowed command whose words the shell expands goes to review, since a variable can name git's own files", () => {
		for (const command of ["cp x $D/config", "cp x ${D}/config", 'cp x "$D/config"', "cp x {a,b}/config", "cp x ~root/x", "cp x ~+/config", "cp x *"]) {
			expect(classify(copies, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual(UNVOUCHED);
		}
	});

	test("a $ the shell keeps literal stays allowed", () => {
		for (const command of ["cp x '$D'", "cp x \\$D", "cp a b", "cp x ~/y"]) expect(classify(copies, NO_TIERS, call("shell", command), HOME, CLEAN)).toEqual({ tier: "allow", reason: "Matched cp *" });
	});
});
