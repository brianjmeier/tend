import { defineContext, githubPrSource, repoParam, repoAnchor } from "./define.mjs";

const DEFAULT_OWNER_LABELS = ["owner:brian"];
const DEFAULT_MANUAL_ONLY_LABEL_INCLUDES = ["adr", "glossary"];
const DEFAULT_WORKING_HOURS = {
	timeZone: "America/Argentina/Buenos_Aires",
	start: "08:00",
	end: "20:00",
};

function stringArrayParam(value, fallback) {
	return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim()) : fallback;
}

function workingHoursParam(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return DEFAULT_WORKING_HOURS;
	return {
		timeZone: typeof value.timeZone === "string" ? value.timeZone : DEFAULT_WORKING_HOURS.timeZone,
		start: typeof value.start === "string" ? value.start : DEFAULT_WORKING_HOURS.start,
		end: typeof value.end === "string" ? value.end : DEFAULT_WORKING_HOURS.end,
	};
}

export default ({ cwd, params }) => {
	const ownerLabels = stringArrayParam(params?.ownerLabels, DEFAULT_OWNER_LABELS);
	const manualOnlyLabelIncludes = stringArrayParam(params?.manualOnlyLabelIncludes, DEFAULT_MANUAL_ONLY_LABEL_INCLUDES);
	const workingHours = workingHoursParam(params?.workingHours);

	return defineContext({
		id: "reviewers",
		name: "PR Reviewers",
		description: "PR review sessions for non-draft PRs from others, with approval-gated review posting.",
		paramSchema: {
			repo: repoParam(),
			ownerLabels: {
				type: "string[]",
				description: "PR labels that mean Brian is a code owner for automatic review eligibility.",
				default: DEFAULT_OWNER_LABELS,
				example: ["owner:brian", "team:legal-platform"],
			},
			manualOnlyLabelIncludes: {
				type: "string[]",
				description: "Case-insensitive label fragments that keep a PR manual-only, such as ADR-only or glossary-only changes.",
				default: DEFAULT_MANUAL_ONLY_LABEL_INCLUDES,
				example: ["adr", "glossary"],
			},
			workingHours: {
				type: "object",
				description: "Local monitor dispatch window. Outside this window the scheduler records a skip instead of creating review sessions.",
				default: DEFAULT_WORKING_HOURS,
				example: { timeZone: "America/Argentina/Buenos_Aires", start: "09:00", end: "18:00" },
			},
		},
		recipe: {
			context: {
				cwd: repoAnchor(params, cwd),
				defaultBranch: "main",
				workspaceIsolation: "shallow-clone",
				workspaceRefreshPolicy: "clean-only",
				sessionStartPolicy: "automatic",
				newSession: { input: "pr", promptField: false, freshToggle: false, label: "Review a PR" },
				model: "openai/gpt-5.5",
				thinking: "high",
				allowedTools: ["read", "grep", "find", "ls", "bash", "pr-tools", "tool_code", "inbox_events", "tend", "sessions", "monitor_runtime", "review_doc"],
				permissions: {
					allow: [
						"git*",
						"pwd",
						"ls*",
						"cat*",
						"head*",
						"tail*",
						"rg*",
						"grep*",
						"find*",
						"sed*",
						"awk*",
						"jq*",
						"bash ~/.config/opencode/scripts/pr-tools.sh list*",
						"bash ~/.config/opencode/scripts/pr-tools.sh status*",
						"bash ~/.config/opencode/scripts/pr-tools.sh diff*",
						"bash ~/.config/opencode/scripts/pr-tools.sh worktree*",
						"bash ~/.config/opencode/scripts/pr-tools.sh portfolio*",
						"bash ~/.config/opencode/scripts/pr-tools.sh review-details*",
						"bash ~/.config/opencode/scripts/pr-tools.sh threads list*",
						"bash ~/.config/opencode/scripts/pr-tools.sh threads view*",
						"bash ~/.config/opencode/scripts/pr-tools.sh changed*",
						"bash ~/.config/opencode/scripts/pr-tools.sh scan*",
						"bash ~/.config/opencode/scripts/pr-tools.sh attach list*",
						"bash ~/.config/opencode/scripts/pr-tools.sh attach get*",
					],
					deny: [
						"rm -rf *",
						"rm -fr *",
						"git push*",
						"git reset --hard*",
						"git clean -f*",
						"bash ~/.config/opencode/scripts/pr-tools.sh create*",
						"bash ~/.config/opencode/scripts/pr-tools.sh review *",
						"bash ~/.config/opencode/scripts/pr-tools.sh comment*",
						"bash ~/.config/opencode/scripts/pr-tools.sh request-review*",
						"bash ~/.config/opencode/scripts/pr-tools.sh threads reply*",
						"bash ~/.config/opencode/scripts/pr-tools.sh threads resolve*",
						"bash ~/.config/opencode/scripts/pr-tools.sh threads unresolve*",
						"bash ~/.config/opencode/scripts/pr-tools.sh attach delete*",
						"curl -X POST*",
						"curl -X PUT*",
						"curl -X DELETE*",
						"curl -X PATCH*",
					],
				},
				board: {
					sections: [
						{
							id: "review-queue",
							title: "Review queue",
							inboxId: "reviewers-inbox",
							statuses: ["pending", "routed"],
							limit: 3,
							empty: "No PRs waiting",
							itemTitlePath: "payload.title",
							state: {
								path: "payload.event.reason",
								values: {
									new_reviewable_pr: { label: "waiting", tone: "accent", icon: ">" },
									reviewed_pr_pushed: { label: "changed", tone: "warning", icon: "!" },
								},
								fallback: { label: "pending", tone: "muted", icon: "." },
							},
							fields: [
								{ label: "PR", path: "payload.pr", prefix: "#" },
								{ label: "CI", path: "payload.event.ciLabel", fallback: "unknown" },
								{ label: "Review", path: "payload.event.reviewLabel", fallback: "unknown" },
								{ label: "Gate", path: "payload.event.eligibilityLabel", fallback: "reviewable" },
							],
						},
					],
				},
			},
			sources: [githubPrSource()],
			inboxes: [
				{
					id: "reviewers-inbox",
					name: "Reviewers Inbox",
					description: "PR events waiting for review routes.",
					maxEvents: 500,
				},
			],
			monitors: [
				{
					id: "reviewers-github-prs",
					name: "GitHub PR Monitor",
					description: "Poll non-draft PRs from others and route new PRs or post-review pushes to visible reviewer context sessions.",
					sourceType: "github",
					sourceId: "github-prs",
					inboxId: "reviewers-inbox",
					enabled: true,
					reviewFilter: {
						ownerLabels,
						manualOnlyLabelIncludes,
						requireRequestedReviewerOrOwnerLabel: true,
					},
					intervalMs: 15 * 60_000,
					workingHours,
					poll: {
						tool: "github-prs",
						author: "others",
						limit: 50,
						includeChecks: true,
						includeReviews: true,
						includeDetails: true,
						intent: "pr-reviewer",
					},
					routes: [
						{
							event: "new_reviewable_pr",
							action: "context_session",
							sessionKey: "review-pr:{pr}",
							name: "Review PR #{pr}",
							branch: "main",
							prompt:
								"Load and follow the ai-pr-review skill for PR #{pr}. Use pr-tools for deterministic PR details, status, worktree, and diff context. Focus on correctness, regressions, tests, and security-relevant risks. Prepare review findings and a review package, but do not submit, post, comment, approve, or request changes on GitHub without Brian's explicit approval. Publish your findings as a review_doc (one finding per section, annotated code, a single bottom question-form for any blocking decision) and republish that doc to address feedback on re-review.",
							fork: false,
						},
						{
							event: "reviewed_pr_pushed",
							action: "context_session",
							sessionKey: "review-pr:{pr}",
							name: "Re-review PR #{pr}",
							branch: "main",
							prompt:
								"Load and follow the ai-pr-review skill for PR #{pr}. The monitor detected a new push after Brian had already reviewed once. Use pr-tools changed/status/diff to focus on new changes. Prepare updated findings and a review package, but do not submit, post, comment, approve, or request changes on GitHub without Brian's explicit approval. Republish your review_doc for this PR with resolved findings dropped and any new risks added.",
							fork: false,
						},
					],
				},
			],
		},
	});
};
