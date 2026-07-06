import { defineContext, repoParam, repoAnchor, DEV_ALLOW, DESTRUCTIVE_DENY } from "./define.mjs";

export default ({ cwd, params }) =>
	defineContext({
		id: "working",
		name: "Builders",
		description:
			"Manual context for active feature work. Sessions start by hand from a branch; no monitors or automatic routes. Publish a review_doc when a change warrants visual review of what changed and why.",
		paramSchema: {
			repo: repoParam(),
		},
		recipe: {
			context: {
				cwd: repoAnchor(params, cwd),
				defaultBranch: "main",
				workspaceIsolation: "shallow-clone",
				workspaceRefreshPolicy: "clean-only",
				sessionStartPolicy: "manual",
				newSession: { input: "branch", defaultBranch: "main", promptField: true, freshToggle: true },
				model: "openai/gpt-5.5",
				thinking: "high",
				allowedTools: [
					"read",
					"grep",
					"find",
					"ls",
					"bash",
					"edit",
					"write",
					"tool_code",
					"subagent",
					"tend",
					"sessions",
					"inbox_events",
					"monitor_runtime",
					"pr-tools",
					"review_doc",
				],
				permissions: {
					allow: DEV_ALLOW,
					deny: DESTRUCTIVE_DENY,
				},
			},
		},
	});
