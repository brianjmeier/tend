
import type { DatabaseAdapter } from "./adapter";
import { monorepo } from "./monorepo";

export type { DatabaseAdapter } from "./adapter";

export const DATABASE_ADAPTERS: readonly DatabaseAdapter[] = [monorepo];

export const adapterFor = (repository: string, adapters: readonly DatabaseAdapter[] = DATABASE_ADAPTERS): DatabaseAdapter | undefined =>
	adapters.find((adapter) => adapter.repository === repository);
