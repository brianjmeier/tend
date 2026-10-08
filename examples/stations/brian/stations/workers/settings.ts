import { setting, settingsOf, type SettingsOf } from "tend";

export const WORKERS_SETTINGS = {
	machine: setting.machine({ title: "Where workers run" }),
	login: setting.text({ title: "GitHub login", optional: true }),
	repositories: setting.list({ title: "Repositories — owner/name; choose when several", default: [] }),
	namingModel: setting.text({ title: "Model that names conversations", optional: true }),
	ticketTeams: setting.list({ title: "Linear team keys of ticket ids, e.g. ENG (none: any)", default: [] }),
	agentShell: setting.text({ title: "Dev-shell command before the agent (empty for none)", optional: true }),
	program: setting.text({ title: "Program workers start on — an offered catalog id", optional: true }),
	gcloudAuth: setting.switch({ title: "Google Cloud sign-in for workers" }),
	tunnels: setting.switch({ title: "Port forwarding through this Mac's tunnels station" }),
	pantry: setting.switch({ title: "Databases from the Pantry station" }),
};

export type WorkersSettings = SettingsOf<typeof WORKERS_SETTINGS>;

export const workersSettingsOf = (values: unknown): WorkersSettings =>
	settingsOf(WORKERS_SETTINGS, values, "workers");
