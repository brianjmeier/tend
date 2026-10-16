import { setting, settingsOf, type CarriedTreeDeclaration, type SettingsOf } from "tend";

export const PANTRY_SETTINGS = {
	machine: setting.machine({ title: "Where Pantry runs — the machine Workers runs on" }),
	cli: setting.text({ title: "The Supabase CLI Pantry runs", default: "supabase" }),
	setupRoot: setting.text({ title: "The setup Tend carries to Pantry's machine" }),
	carryRequestsTo: setting.text({ title: "The station asked about setup files changed there" }),
};

export type PantrySettings = SettingsOf<typeof PANTRY_SETTINGS>;

export const pantrySettingsOf = (values: unknown): PantrySettings => settingsOf(PANTRY_SETTINGS, values, "pantry");

export const pantryCarriesOf = (settings: PantrySettings): CarriedTreeDeclaration[] => [{ from: settings.setupRoot, slot: "setup", requestsTo: settings.carryRequestsTo }];
