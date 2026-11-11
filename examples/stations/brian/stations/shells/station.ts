import { defineStation, type Launch } from "tend";

import type { WorkflowProfile } from "./lib/workflow-profile";

export const plainLoginShell: Launch = {
	executable: "/usr/bin/env",
	args: ["bash", "-l"],
};

export const createShellsStation = (profile: WorkflowProfile) => defineStation({
	id: profile.state.stationId("shells"),
	title: "Shells",
	icon: "terminal",
	starterBoard: "blank",
	childRoles: [],
	machine: profile.execution.machine(false),
	actions: {
		"open-shell": {
			description: "Open a login shell on this profile’s machine.",
			input: {},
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
