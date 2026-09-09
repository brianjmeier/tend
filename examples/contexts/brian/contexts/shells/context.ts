import { defineContext, type Launch } from "tend";

import type { WorkflowProfile } from "./lib/workflow-profile";

export const plainLoginShell: Launch = {
	executable: "/usr/bin/env",
	args: ["bash", "-l"],
};

export const createShellsContext = (profile: WorkflowProfile) => defineContext({
	id: profile.state.contextId("shells"),
	title: "Shells",
	/* The icon the shell wears for this context (ledger 177). */
	icon: "terminal",
	machine: profile.execution.machine(false),
	actions: {
		"open-shell": {
			description: "Open a login shell on this profile’s machine.",
			input: {},
			/* The +: 'Open shell…' in the sidebar and ⌘K. */
			title: "Open shell…",
			primary: true,
			run: (tend) =>
				tend.sessions.spawn({
					displayName: "Shell",
					launch: plainLoginShell,
				}),
		},
	},
});
