import type { StationIo } from "./lib/station-io";
import { defineStation, local, ssh, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";


import { stateRoot } from "./lib/private-state";
import { createSupabaseDriver, prepareWorkdir, removeWorkdir, supabaseDigest } from "./kinds/supabase";
import { createPantry, type Pantry } from "./pool";
import { poolSettingsOf, PANTRY_SETTINGS, type PantrySettings } from "./settings";
import { createPoolStore } from "./store";
import type { PantryDraw } from "./view";

const projectInput = { project: { type: "string", description: "The Supabase project id of a stack Pantry did not start." } } as const;
const leaseInput = { lease: { type: "string", description: "The lease to let go now." } } as const;

/**
 * Pantry keeps the databases Workers eat from (backlog/pantry/design.md):
 * Supabase stacks it starts from its own workdirs, leased to Workers'
 * sessions through requests, and put away when nobody holds them. It runs
 * on the machine Workers runs on — a request reaches only stations on the
 * same daemon — and starts nothing on its own: a database exists because a
 * lease asked for it.
 */
/** What Pantry reads from outside itself, bound by `tend.station.ts`. */
export type PantryIo = {
	readonly now: () => number;
	readonly newId: () => string;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly commands: StationIo["commands"];
};

export const createPantryStation = (settings: PantrySettings, io: PantryIo, workers = "workers") => {
	const root = stateRoot(io.environment, "pantry");
	const pool = poolSettingsOf(settings);
	let pantry: Pantry | null = null;
	/** One pool per activation: its background starts belong to the handle that began them. */
	const pantryOf = (tend: Tend<PantryDraw>): Pantry => {
		if (pantry !== null) return pantry;
		pantry = createPantry({
			store: createPoolStore(root),
			driver: createSupabaseDriver(io.commands(tend), { cli: settings.cli, exclude: settings.exclude }),
			digest: supabaseDigest,
			prepare: prepareWorkdir,
			removeWorkdir,
			workdirOf: (instance) => stateRoot(io.environment, "pantry", "instances", instance),
			workers,
			settings: pool,
			newId: io.newId,
			now: io.now,
		});
		return pantry;
	};
	return defineStation<PantryDraw>({
		id: "pantry",
		title: "Pantry",
		icon: "package",
		settings: PANTRY_SETTINGS,
		machine: settings.machine === "local" ? local({ terminal: zellij() }) : ssh({ host: settings.machine, terminal: zellij() }),
		loop: { every: "10s", run: async (tend, ctx) => { await tend.draw(await pantryOf(tend).pass({ tend, ctx })); } },
		actions: {
			stopStray: {
				description: "Stop the running containers of a Supabase stack Pantry did not start. Its data stays.",
				input: projectInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof projectInput>) => pantryOf(tend).stopStray(input.project),
			},
			releaseLease: {
				description: "Let a database lease go now; its Worker's next call to `database` asks again.",
				input: leaseInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof leaseInput>) => pantryOf(tend).release(input.lease),
			},
		},
	});
};
