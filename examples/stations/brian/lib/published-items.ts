
import { join } from "node:path";

import { loadDurableFile, saveDurableFile } from "./durable-file";
import { boundedItems, decodeItems, encodeItems, ITEMS_FILE, NO_ITEMS, type Items } from "./item-shapes";
import { stateRoot } from "./private-state";
import { projectIndexOf, type ProjectIndex } from "./projects";
import { boundedSpecs, decodeSpecs, NO_SPECS, SPECS_FILE, type Specs } from "./spec-shapes";

export * from "./item-shapes";
export * from "./spec-shapes";

export const itemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), ITEMS_FILE);

export const publishItems = (path: string, items: Items): Promise<void> => saveDurableFile(path, encodeItems(boundedItems(items)));

export const readItems = async (path: string): Promise<Items> => {
	const loaded = await loadDurableFile(path, { decode: decodeItems, missing: () => NO_ITEMS });
	return loaded.ok ? loaded.value : NO_ITEMS;
};

export const readBacklogItems = (environment: Readonly<Record<string, string | undefined>>): Promise<Items> => readItems(itemsPath(environment, "backlog"));

export const readProjectIndex = async (environment: Readonly<Record<string, string | undefined>>): Promise<ProjectIndex> => projectIndexOf(await readBacklogItems(environment));

export const specsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), SPECS_FILE);

export const publishSpecs = (path: string, specs: Specs): Promise<void> => saveDurableFile(path, boundedSpecs(specs));

export const readSpecs = async (path: string): Promise<Specs> => {
	const loaded = await loadDurableFile(path, { decode: decodeSpecs, missing: () => NO_SPECS });
	return loaded.ok ? loaded.value : NO_SPECS;
};
