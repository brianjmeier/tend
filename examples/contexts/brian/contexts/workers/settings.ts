import { setting, settingsOf, type SettingsOf } from "tend";

export const WORKERS_SETTINGS = {
	machine: setting.machine({ title: "Where workers run" }),
	login: setting.text({ title: "GitHub login", optional: true }),
	repositories: setting.list({ title: "Repositories — owner/name, the first is the default", default: [] }),
	namingModel: setting.text({ title: "Model that names conversations", optional: true }),
};

export type WorkersSettings = SettingsOf<typeof WORKERS_SETTINGS>;

export const workersSettingsOf = (values: unknown): WorkersSettings =>
	settingsOf(WORKERS_SETTINGS, values, "workers");
