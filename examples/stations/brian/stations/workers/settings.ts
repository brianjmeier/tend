import { setting, settingsOf, SettingsRefusal, type SettingsOf } from "tend";

import { BATCH_DEFAULTS, type BatchSettings } from "./lib/worker-batches";
import { parseModelRoute } from "./lib/model-route";
import type { Fallbacks } from "./lib/provider-retry";
import { CAVEMAN_LEVELS, cavemanLevelOf, type CavemanLevel, type CavemanSettings } from "./lib/caveman";
import { OGIMAP_MODES, ogimapModeOf, type OgimapMode } from "./ogimap/guidance";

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
	cavemanLead: setting.text({ title: "Caveman voice of the lead: off, caveman or ultra", optional: true }),
	cavemanWorker: setting.text({ title: "Caveman voice of a Worker: off, caveman or ultra", optional: true }),
	cavemanSubWorker: setting.text({ title: "Caveman voice of a sub-Worker: off, caveman or ultra", optional: true }),
	batchSize: setting.text({ title: "Small tickets queued to one batch Worker (default 5)", optional: true }),
	batchesPerMachine: setting.text({ title: "Batch Workers open at once on this machine (default 2)", optional: true }),
	fallbacks: setting.list({ title: "Fallback routes, each: route -> route, route", default: [] }),
	ogimap: setting.text({ title: "Map changes in Ogimap: off, ask or auto (default ask)", optional: true }),
};

export type WorkersSettings = Omit<SettingsOf<typeof WORKERS_SETTINGS>, "fallbacks" | "ogimap"> & { caveman: CavemanSettings; batches: BatchSettings; fallbacks: Fallbacks; ogimap: OgimapMode };

/** The Ogimap setting's mode; a word naming no mode refuses the settings, listing the modes. */
const ogimapSettingOf = (value: string | undefined): OgimapMode => {
	const mode = ogimapModeOf(value);
	if (mode !== undefined) return mode;
	throw new SettingsRefusal(`The setting "ogimap" of "workers" is "${value}"; use one of ${OGIMAP_MODES.join(", ")}.`, WORKERS_SETTINGS);
};

/** A count setting's number; a word that is no whole number above zero refuses the settings. */
const countSettingOf = (key: keyof typeof WORKERS_SETTINGS, value: string | undefined, fallback: number): number => {
	if (value === undefined || value.trim() === "") return fallback;
	const count = Number(value);
	if (Number.isSafeInteger(count) && count > 0) return count;
	throw new SettingsRefusal(`The setting "${key}" of "workers" is "${value}"; use a whole number above zero.`, WORKERS_SETTINGS);
};

/** A caveman setting's level; a word naming no level refuses the settings, listing the levels to retry with. */
const cavemanSettingOf = (key: keyof typeof WORKERS_SETTINGS, value: string | undefined): CavemanLevel | undefined => {
	if (value === undefined) return undefined;
	const level = cavemanLevelOf(value);
	if (level !== undefined) return level;
	throw new SettingsRefusal(`The setting "${key}" of "workers" is "${value}"; use one of ${CAVEMAN_LEVELS.join(", ")}.`, WORKERS_SETTINGS);
};

const FALLBACK_LINE = /^\s*(\S+)\s*->\s*(\S.*?)\s*$/;

/** The fallback routes, one line per route: `route -> route, route`. A line of any other shape, or a route named twice, refuses the settings. */
const fallbacksOf = (lines: readonly string[]): Fallbacks => {
	const fallbacks = new Map<string, readonly string[]>();
	for (const line of lines) {
		const match = FALLBACK_LINE.exec(line);
		const routes = match?.[2]?.split(",").map((route) => route.trim()) ?? [];
		const from = match?.[1];
		if (from === undefined || routes.some((route) => parseModelRoute(route) === undefined) || parseModelRoute(from) === undefined || fallbacks.has(from))
			throw new SettingsRefusal(`The setting "fallbacks" of "workers" has "${line}"; write each line as one model route, ->, then the routes to try after it in order, separated by commas, each route once, e.g. litellm/fireworks/global/deepseek-v4-1-flash -> litellm/venice/us/deepseek-v4-1-flash.`, WORKERS_SETTINGS);
		fallbacks.set(from, routes);
	}
	return fallbacks;
};

export const workersSettingsOf = (values: unknown): WorkersSettings => {
	const settings = settingsOf(WORKERS_SETTINGS, values, "workers");
	const caveman = {
		lead: cavemanSettingOf("cavemanLead", settings.cavemanLead),
		worker: cavemanSettingOf("cavemanWorker", settings.cavemanWorker),
		subWorker: cavemanSettingOf("cavemanSubWorker", settings.cavemanSubWorker),
	};
	const batches = {
		size: countSettingOf("batchSize", settings.batchSize, BATCH_DEFAULTS.size),
		perMachine: countSettingOf("batchesPerMachine", settings.batchesPerMachine, BATCH_DEFAULTS.perMachine),
	};
	return { ...settings, caveman, batches, fallbacks: fallbacksOf(settings.fallbacks), ogimap: ogimapSettingOf(settings.ogimap) };
};
