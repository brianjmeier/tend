import { isRecord } from "./decode";
import { isMigrations, type Migrations } from "./migrations-fingerprint";
import { keepAll, listShapeOf, shelveNothing } from "./private-list";
import { createPrivateList, defaultRosterRoot } from "./worker-roster";
import type { WorkflowProfile } from "./workflow-profile";

export type KeptMigrations = { id: string; migrations: Migrations; keptAt: number };

export type LeaseMigrationsStore = {
	list(): Promise<KeptMigrations[]>;
	of(id: string): Promise<Migrations | undefined>;
	put(kept: KeptMigrations): Promise<void>;
	drop(id: string): Promise<void>;
};

const STATE_ERROR = "Workers' record of fresh leases' migrations is not private owned state.";
const SHAPE_ERROR = "Workers' record of fresh leases' migrations is not readable.";

const keptOf = (value: unknown): KeptMigrations => {
	if (!isRecord(value) || typeof value.id !== "string" || !isMigrations(value.migrations) || typeof value.keptAt !== "number") throw new Error(SHAPE_ERROR);
	return { id: value.id, migrations: value.migrations, keptAt: value.keptAt };
};

export const createLeaseMigrations = ({ root }: { root: string }): LeaseMigrationsStore => {
	const list = createPrivateList({
		root,
		name: "lease-migrations.json",
		key: "leases",
		decode: listShapeOf("leases", keptOf, (kept) => kept.id, SHAPE_ERROR),
		item: keptOf,
		shrink: keepAll,
		shelve: shelveNothing,
		stateError: STATE_ERROR,
		shapeError: SHAPE_ERROR,
		warn: (line) => console.warn(line),
	});
	const without = (items: KeptMigrations[], id: string): KeptMigrations[] => items.filter((kept) => kept.id !== id);
	return {
		list: list.read,
		of: async (id) => (await list.read()).find((kept) => kept.id === id)?.migrations,
		put: (kept) => list.mutate((items) => ({ items: [...without(items, kept.id), kept], result: undefined })),
		drop: (id) => list.mutate((items) => ({ items: without(items, id), result: undefined })),
	};
};

export const leaseMigrationsOf = (profile: WorkflowProfile, environment: Readonly<Record<string, string | undefined>>): LeaseMigrationsStore =>
	createLeaseMigrations({ root: defaultRosterRoot(environment, profile.state.namespace("workers")) });
