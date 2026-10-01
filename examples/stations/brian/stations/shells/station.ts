import { defineStation, type Launch } from "tend";

import type { WorkflowProfile } from "./lib/workflow-profile";

export const plainLoginShell: Launch = {
	executable: "/usr/bin/env",
	args: ["bash", "-l"],
};

export const createShellsStation = (profile: WorkflowProfile) => defineStation({
	id: profile.state.stationId("shells"),
	title: "Shells",
	/* The icon the shell wears for this station (ledger 177). */
	icon: "terminal",
	machine: profile.execution.machine(false),
	actions: {
		"open-shell": {
			description: "Open a login shell on this profile’s machine.",
			input: {},
			/* The +: 'Open shell…' in the sidebar and ⌘K. */
			title: "Open shell…",
			primary: true,
			access: "user",
			delegable: true,
			run: (tend) =>
				tend.sessions.spawn({
					displayName: "Shell",
					launch: plainLoginShell,
				}),
		},
	},
});
