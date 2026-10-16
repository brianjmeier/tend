import type { StationIo } from "./lib/station-io";
import { defineStation, local, ssh, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";


import { stateRoot } from "./lib/private-state";
import { createSupabaseDriver, foldersIn, preflightOf, prepareWorkdir, removeWorkdir, supabaseDigest } from "./kinds/supabase";
import { createPantry, type Pantry } from "./pool";
import { LEASE_SCENARIOS } from "./lease-policy";
import { pantryCarriesOf, poolSettingsOf, PANTRY_SETTINGS, type PantrySettings } from "./settings";
import { createPoolStore } from "./store";
import type { PantryDraw } from "./view";

const projectInput = { project: { type: "string", description: "The Supabase project id of a stack Pantry did not start." } } as const;
const leaseInput = { lease: { type: "string", description: "The lease to let go now." } } as const;
const explainInput = {
	request: { type: "string", description: "The lease request to explain." },
	scenario: { type: "string", enum: LEASE_SCENARIOS, description: "Read the current policy or simulate another available database slot without changing the pool." },
} as const;

export type PantryIo = {
	readonly now: () => number;
	readonly newId: () => string;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly commands: StationIo["commands"];
	readonly wait: StationIo["wait"];
};

export const createPantryStation = (settings: PantrySettings, io: PantryIo, workers = "workers") => {
	const root = stateRoot(io.environment, "pantry");
	const pool = poolSettingsOf(settings);
	let pantry: Pantry | null = null;
	const pantryOf = (tend: Tend<PantryDraw>): Pantry => {
		if (pantry !== null) return pantry;
		pantry = createPantry({
			store: createPoolStore(root),
			driver: createSupabaseDriver(io.commands(tend), { cli: settings.cli, exclude: settings.exclude, wait: io.wait }),
			preflight: preflightOf,
			digest: supabaseDigest,
			prepare: prepareWorkdir,
			removeWorkdir,
			workdirOf: (instance) => stateRoot(io.environment, "pantry", "instances", instance),
			foldersOnDisk: () => foldersIn(stateRoot(io.environment, "pantry", "instances")),
			workers,
			settings: pool,
			newId: io.newId,
			now: io.now,
			memory: tend.memory,
		});
		return pantry;
	};
	return defineStation<PantryDraw>({
		id: "pantry",
		title: "Pantry",
		icon: "package",
		settings: PANTRY_SETTINGS,
		machine: settings.machine === "local" ? local({ terminal: zellij() }) : ssh({ host: settings.machine, terminal: zellij() }),
		carries: pantryCarriesOf(settings),
		loop: { every: "10s", run: async (tend, ctx) => { await tend.draw(await pantryOf(tend).pass({ tend, ctx })); } },
		actions: {
			explainLease: {
				title: "Explain lease",
				description: "Read why a database lease waits, reuses a database or can proceed. A capacity hypothesis changes no requests or resources.",
				input: explainInput,
				access: "all",
				grantResource: "request",
				run: (tend, input: InferActionInput<typeof explainInput>, ctx) => pantryOf(tend).explain({ tend, ctx }, input.request, input.scenario),
			},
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
