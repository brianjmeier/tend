import { setting, settingsOf, type CarriedTreeDeclaration, type SettingsOf } from "tend";

export const PANTRY_SETTINGS = {
	machine: setting.machine({ title: "Where Pantry runs — the machine Workers runs on" }),
	cli: setting.text({ title: "The Supabase CLI Pantry runs", default: "supabase" }),
	setupRoot: setting.text({ title: "The setup Tend carries to Pantry's machine" }),
	carryRequestsTo: setting.text({ title: "The station asked about setup files changed there" }),
	maxRunning: setting.text({ title: "The most databases Pantry runs at once", default: "8" }),
	reclaimIdleMinutes: setting.text({ title: "Idle minutes before Pantry takes a database back", default: "120" }),
};

export type PantrySettings = SettingsOf<typeof PANTRY_SETTINGS>;

export const pantrySettingsOf = (values: unknown): PantrySettings => settingsOf(PANTRY_SETTINGS, values, "pantry");

export const maxRunningOf = (settings: PantrySettings): number => {
	const count = Number(settings.maxRunning);
	if (!/^\d+$/.test(settings.maxRunning) || count < 1) throw new Error(`Pantry's maxRunning must be a whole number of databases, at least 1; it reads "${settings.maxRunning}".`);
	return count;
};

export const reclaimIdleMsOf = (settings: PantrySettings): number => {
	const minutes = Number(settings.reclaimIdleMinutes);
	if (!/^\d+$/.test(settings.reclaimIdleMinutes) || minutes < 1) throw new Error(`Pantry's reclaimIdleMinutes must be a whole number of minutes, at least 1; it reads "${settings.reclaimIdleMinutes}".`);
	return minutes * 60_000;
};

export const pantryCarriesOf = (settings: PantrySettings): CarriedTreeDeclaration[] => [{ from: settings.setupRoot, slot: "setup", requestsTo: settings.carryRequestsTo }];
