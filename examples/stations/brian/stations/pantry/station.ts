import type { StationIo } from "./lib/station-io";
import { defineStation, local, ssh, type ActionSection, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";


import { activationScopeOf } from "./lib/lane-session";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { PassStopped, passSteps } from "./lib/pass-step";
import { stateRoot } from "./lib/private-state";
import { createSupabaseDriver, foldersIn, preflightOf, prepareWorkdir, reblockWorkdir, removeWorkdir, supabaseDigest } from "./kinds/supabase";
import { createStorageDriver } from "./kinds/storage";
import { createPantry, DEFAULT_POOL_SETTINGS, type Pantry, type PoolStore } from "./pool";
import { maxRunningOf, pantryCarriesOf, PANTRY_SETTINGS, reclaimIdleMsOf, type PantrySettings } from "./settings";
import { createPoolStore } from "./store";
import type { PantryDraw } from "./view";

const projectInput = { project: { type: "string", description: "The Supabase project id of a stack Pantry did not start." } } as const;
const leaseInput = { lease: { type: "string", description: "The lease." } } as const;
const explainInput = {
	request: { type: "string", description: "The lease request to explain." },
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
	const poolSettings = { ...DEFAULT_POOL_SETTINGS, maxRunning: maxRunningOf(settings), reclaimIdleMs: reclaimIdleMsOf(settings) };
	let pantry: Pantry | null = null;
	const { within, current } = activationScopeOf<{ signal: AbortSignal; tend: Tend<PantryDraw> }>("Pantry");
	const stopOf = () => current().signal;
	const commands: ManagedCommandRunner = {
		run: (argv, options) => {
			const { signal: stop, tend } = current();
			return io.commands(tend).run(argv, { ...options, signal: options?.signal === undefined ? stop : AbortSignal.any([options.signal, stop]) });
		},
	};
	const memory: Parameters<typeof createPantry>[0]["memory"] = {
		ask: (input) => current().tend.memory.ask(input),
		withdraw: (input) => current().tend.memory.withdraw(input),
		machines: () => current().tend.memory.machines(),
		settle: async (input) => {
			const live = current().tend.memory;
			if (typeof live.settle === "function") await live.settle(input);
		},
	};
	const stoppableStore = (store: PoolStore): PoolStore => ({
		read: () => store.read(),
		write: async (state) => {
			const stop = stopOf();
			if (stop.aborted) throw new PassStopped("writing the pool", stop.reason);
			await store.write(state);
		},
	});
	const pantryOf = (): Pantry => {
		if (pantry !== null) return pantry;
		pantry = createPantry({
			store: stoppableStore(createPoolStore(root)),
			driver: createSupabaseDriver(commands, { cli: settings.cli, wait: io.wait }),
			storage: createStorageDriver(commands),
			preflight: preflightOf,
			digest: supabaseDigest,
			prepare: prepareWorkdir,
			reblock: reblockWorkdir,
			removeWorkdir,
			workdirOf: (instance) => stateRoot(io.environment, "pantry", "instances", instance),
			foldersOnDisk: () => foldersIn(stateRoot(io.environment, "pantry", "instances")),
			goldenWorkdirOf: (key) => stateRoot(io.environment, "pantry", "golden", key),
			goldenFoldersOnDisk: () => foldersIn(stateRoot(io.environment, "pantry", "golden")),
			workers,
			settings: poolSettings,
			newId: io.newId,
			now: io.now,
			memory,
		});
		return pantry;
	};
	const pass = (tend: Tend<PantryDraw>, ctx: Parameters<Pantry["pass"]>[0]["ctx"]): Promise<void> => within({ signal: ctx.signal, tend }, async () => {
		if (ctx.signal.aborted) return;
		const wait = passSteps(ctx.signal);
		try {
			const draw = await wait("the pass", pantryOf().pass({ tend, ctx }));
			await wait("drawing", tend.draw(draw));
		} catch (error) {
			if (error instanceof PassStopped || ctx.signal.aborted) return;
			throw error;
		}
	});
	const stoppable = (actions: Record<string, ActionSection<PantryDraw, unknown>>): Record<string, ActionSection<PantryDraw, unknown>> =>
		Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, {
			...action,
			run: (tend, input, ctx) => within({ signal: ctx.signal, tend }, () => passSteps(ctx.signal)(`actions.pantry.${name}`, Promise.resolve(action.run(tend, input, ctx)))),
		}]));
	return defineStation<PantryDraw>({
		id: "pantry",
		title: "Pantry",
		icon: "package",
		starterBoard: "blank",
		childRoles: [],
		settings: PANTRY_SETTINGS,
		machine: settings.machine === "local" ? local({ terminal: zellij() }) : ssh({ host: settings.machine, terminal: zellij() }),
		carries: pantryCarriesOf(settings),
		loop: { every: "10s", run: pass },
		actions: stoppable({
			explainLease: {
				title: "Explain lease",
				description: "Read why a database lease waits, reuses a database or prepares one. Reading it changes no requests or resources.",
				input: explainInput,
				access: "all",
				grantResource: "request",
				run: (tend, input: InferActionInput<typeof explainInput>, ctx) => pantryOf().explain({ tend, ctx }, input.request),
			},
			stopStray: {
				description: "Stop the running containers of a Supabase stack Pantry did not start. Its data stays.",
				input: projectInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof projectInput>) => pantryOf().stopStray(input.project),
			},
			keepLease: {
				description: "Keep a paused holder's database, data and all, past the day Pantry otherwise gives it; it is kept until its holder works again.",
				input: leaseInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof leaseInput>) => pantryOf().keep(input.lease),
			},
			releaseLease: {
				description: "Let a database lease go now; its Worker's next call to `database` asks again.",
				input: leaseInput,
				access: "user",
				run: (tend, input: InferActionInput<typeof leaseInput>) => pantryOf().release(input.lease),
			},
		}),
	});
};
