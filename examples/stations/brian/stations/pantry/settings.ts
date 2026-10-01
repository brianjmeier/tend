import { setting, settingsOf, type SettingsOf } from "tend";

import { DEFAULT_EXCLUDED } from "./kinds/supabase";
import { DEFAULT_POOL_SETTINGS, type PoolSettings } from "./pool";

export const PANTRY_SETTINGS = {
	machine: setting.machine({ title: "Where Pantry runs — the machine Workers runs on" }),
	maxInstances: setting.text({ title: "Most databases running at once", default: String(DEFAULT_POOL_SETTINGS.maxInstances) }),
	exclude: setting.list({ title: "Supabase containers left out of every database", default: [...DEFAULT_EXCLUDED] }),
	cli: setting.text({ title: "The Supabase CLI Pantry runs", default: "supabase" }),
};

export type PantrySettings = SettingsOf<typeof PANTRY_SETTINGS>;

export const pantrySettingsOf = (values: unknown): PantrySettings => settingsOf(PANTRY_SETTINGS, values, "pantry");

/** The pool's bounds: the cap from the settings, the clocks Pantry keeps. */
export const poolSettingsOf = (settings: PantrySettings): PoolSettings => {
	const cap = Number(settings.maxInstances);
	if (!Number.isSafeInteger(cap) || cap < 1 || cap > 99) throw new Error(`Pantry's most databases running at once is a whole number from 1 to 99 — got ${JSON.stringify(settings.maxInstances)}.`);
	return { ...DEFAULT_POOL_SETTINGS, maxInstances: cap };
};
