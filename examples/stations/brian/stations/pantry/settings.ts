import { setting, settingsOf, SettingsRefusal, type CarriedTreeDeclaration, type SettingsOf } from "tend";

import { DEFAULT_EXCLUDED } from "./kinds/supabase";
import { DEFAULT_POOL_SETTINGS, type PoolSettings } from "./pool";

export const PANTRY_SETTINGS = {
	machine: setting.machine({ title: "Where Pantry runs — the machine Workers runs on" }),
	maxInstances: setting.text({ title: "Most databases running at once", default: String(DEFAULT_POOL_SETTINGS.maxInstances) }),
	exclude: setting.list({ title: "Supabase containers left out of every database", default: [...DEFAULT_EXCLUDED] }),
	cli: setting.text({ title: "The Supabase CLI Pantry runs", default: "supabase" }),
	setupRoot: setting.text({ title: "The setup Tend carries to Pantry's machine" }),
	carryRequestsTo: setting.text({ title: "The station asked about setup files changed there" }),
};

export type PantrySettings = SettingsOf<typeof PANTRY_SETTINGS>;

export const pantrySettingsOf = (values: unknown): PantrySettings => settingsOf(PANTRY_SETTINGS, values, "pantry");

export const pantryCarriesOf = (settings: PantrySettings): CarriedTreeDeclaration[] => [{ from: settings.setupRoot, slot: "setup", requestsTo: settings.carryRequestsTo }];

export const poolSettingsOf = (settings: PantrySettings): PoolSettings => {
	const cap = Number(settings.maxInstances);
	if (!Number.isSafeInteger(cap) || cap < 1 || cap > 99) throw new SettingsRefusal(`Pantry's most databases running at once is a whole number from 1 to 99 — got ${JSON.stringify(settings.maxInstances)}.`, PANTRY_SETTINGS);
	return { ...DEFAULT_POOL_SETTINGS, maxInstances: cap };
};
