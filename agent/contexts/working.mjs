import { defineContext } from "./define.mjs";

export default ({ cwd }) =>
	defineContext({
		id: "working",
		name: "Builders",
		description: "Manual context for active work. No monitors or automatic routes are installed. Publish a review_doc when a change warrants visual review of what changed and why.",
		recipe: {
			context: {
				cwd,
				defaultBranch: "main",
				workspaceIsolation: "shallow-clone",
				workspaceRefreshPolicy: "clean-only",
				sessionStartPolicy: "manual",
				newSession: { input: "branch", defaultBranch: "main", promptField: true, freshToggle: true },
				model: "openai/gpt-5.5",
				thinking: "high",
				allowedTools: ["read", "grep", "find", "ls", "bash", "edit", "write", "tool_code", "subagent", "tend", "sessions", "inbox_events", "monitor_runtime", "pr-tools", "review_doc"],
			},
		},
	});
