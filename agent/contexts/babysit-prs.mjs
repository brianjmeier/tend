import { defineContext, githubPrSource, repoParam, repoAnchor, DEV_ALLOW, DESTRUCTIVE_DENY } from "./define.mjs";

const DEFAULT_WATCHED_JOBS = [
	"Approve and auto-merge OpenCode CLI update",
	"Defer auto-merge for draft PR",
	"Disable auto-merge",
	"Enable auto-merge",
	"Handle review fixes needed",
	"Label by PR size",
	"Label by file paths",
	"Semantic Change Gate",
	"audit-public-dir",
	"build-preview-images",
	"call-ci / build",
	"call-ci / client-data-guardrail",
	"call-ci / db-codegen-check",
	"call-ci / integration-tests",
	"call-ci / lint",
	"call-ci / prototype-ci-guard",
	"call-ci / setup",
	"call-ci / supabase-security",
	"call-ci / typecheck",
	"call-ci / unit-tests",
	"call-ci / validate-schemas",
	"check-test-coverage",
	"ci",
	"compute-hashes / compute",
	"compute-hashes / get-apps / get-apps",
	"dependabot",
	"deploy-preview",
	"detect-docker-changes / detect",
	"detect-docker-changes / get-apps / get-apps",
	"docker-build-apps",
	"docker-build-apps (dashboard)",
	"docker-build-apps (gru)",
	"docker-build-apps (pred-eng)",
	"docker-build-base",
	"docker-build-status",
	"docker-setup",
	"get-apps",
	"minions-gru-gate",
	"opencode",
	"prototype marker gate",
	"pulumi-preview",
	"skip-workflow",
];

export default ({ cwd, params }) => {
	const watchedJobs = Array.isArray(params?.jobs)
		? params.jobs.filter((job) => typeof job === "string" && job.trim()).map((job) => job.trim())
		: DEFAULT_WATCHED_JOBS;
	// Babysitting is OPT-IN per PR: only numbers on this list produce events and
	// sessions, and the default is none. Choose PRs from the monitor card's
	// "Watch PRs…" picker or `/tend monitor watch babysit-prs-github-prs
	// --watched-prs 123,456` — both write this durable recipe param.
	const watchedPrs = Array.isArray(params?.watchedPrs)
		? params.watchedPrs.map((pr) => Number(pr)).filter((pr) => Number.isInteger(pr) && pr > 0)
		: [];
	return defineContext({
		id: "babysit-prs",
		name: "PR Babysitters",
		description: "Authored PR maintenance sessions for CI failures, conflicts, and requested changes — on the PRs you chose to watch.",
		paramSchema: {
			repo: repoParam(),
			jobs: {
				type: "string[]",
				description: "GitHub check-run/job names that should trigger CI-failure babysitting sessions.",
				default: DEFAULT_WATCHED_JOBS,
				example: ["call-ci / lint", "call-ci / typecheck"],
				discoverWith: "/tend discover-ci babysit-prs",
			},
			watchedPrs: {
				type: "number[]",
				description: "PR numbers to babysit (opt-in). Only listed PRs produce events and sessions; the default [] watches none.",
				default: [],
				example: [2500, 2531],
			},
		},
		recipe: {
			context: {
				cwd: repoAnchor(params, cwd),
				defaultBranch: "main",
				workspaceIsolation: "shallow-clone",
				workspaceRefreshPolicy: "clean-only",
				sessionStartPolicy: "automatic",
				newSession: { input: "pr", promptField: true, freshToggle: false, label: "Babysit a PR" },
				model: "openai/gpt-5.5",
				thinking: "high",
				allowedTools: ["read", "grep", "find", "ls", "bash", "edit", "write", "babysit-prs", "pr-tools", "tool_code", "inbox_events", "tend", "sessions", "monitor_runtime", "review_doc"],
				permissions: {
					allow: DEV_ALLOW,
					deny: DESTRUCTIVE_DENY,
				},
				board: {
					sections: [
						{
							id: "needs-attention",
							title: "Needs attention",
							inboxId: "babysit-prs-inbox",
							statuses: ["pending", "routed"],
							limit: 3,
							empty: "No watched PRs need action",
							itemTitlePath: "payload.title",
							state: {
								path: "payload.event.reason",
								values: {
									ci_failed: { label: "ci red", tone: "danger", icon: "!" },
									pr_conflict: { label: "conflict", tone: "warning", icon: "!" },
									requested_changes: { label: "changes", tone: "warning", icon: "!" },
								},
								fallback: { label: "pending", tone: "muted", icon: "." },
							},
							fields: [
								{ label: "PR", path: "payload.pr", prefix: "#" },
								{ label: "Need", path: "payload.event.reasonLabel", fallback: "attention" },
								{ label: "CI", path: "payload.event.ciLabel", fallback: "unknown" },
								{ label: "Failed", path: "payload.event.failedJobsText", fallback: "none" },
							],
						},
					],
				},
			},
			sources: [githubPrSource()],
			inboxes: [
				{
					id: "babysit-prs-inbox",
					name: "Babysit PRs Inbox",
					description: "Authored PR events that need maintenance.",
					maxEvents: 500,
				},
			],
			monitors: [
				{
					id: "babysit-prs-github-prs",
					name: "Babysit PRs GitHub Monitor",
					description: "Poll authored PRs and route configured CI failures, conflicts, and requested changes to visible babysitting sessions.",
					sourceType: "github",
					sourceId: "github-prs",
					inboxId: "babysit-prs-inbox",
					enabled: true,
					intervalMs: 5 * 60_000,
					poll: {
						tool: "github-prs",
						author: "me",
						limit: 50,
						includeChecks: true,
						includeReviews: true,
						includeDetails: true,
						intent: "babysit-prs",
						watchedJobs,
						watchedPrs,
					},
					routes: [
						{
							event: "ci_failed",
							action: "context_session",
							sessionKey: "babysit-pr:{pr}",
							name: "Babysit PR #{pr}",
							prompt:
								"Load and follow the babysit-prs skill for PR #{pr}. The monitor detected failing configured CI job(s): {payload.event.failedJobsText}. Use pr-tools status/checks/diff/changed for deterministic PR context, fix or clearly report the blocker, and keep the PR moving toward green.",
							fork: false,
						},
						{
							event: "pr_conflict",
							action: "context_session",
							sessionKey: "babysit-pr:{pr}",
							name: "Resolve PR #{pr} conflicts",
							prompt:
								"Load and follow the babysit-prs skill for PR #{pr}. The monitor detected merge conflicts. Use pr-tools status and the repo branch context to resolve or report the exact blocker.",
							fork: false,
						},
						{
							event: "requested_changes",
							action: "context_session",
							sessionKey: "babysit-pr:{pr}",
							name: "Address requested changes on PR #{pr}",
							prompt:
								"Load and follow the babysit-prs skill for PR #{pr}. The monitor detected requested changes. Inspect review details with pr-tools, address valid feedback, and summarize anything needing Brian's decision.",
							fork: false,
						},
					],
				},
			],
		},
	});
};
