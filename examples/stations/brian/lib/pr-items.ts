
import { join } from "node:path";

import { loadDurableFile, saveDurableFile } from "./durable-file";
import { decodePrItems, encodePrItems, NO_PR_ITEMS, PR_ITEMS_FILE, PR_ITEMS_STALE_MS, type PrFeed, type PrItems } from "./pr-items-shape";
import { stateRoot } from "./private-state";

export * from "./pr-items-shape";

const SKEW_MS = 5_000;

export const prItemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), PR_ITEMS_FILE);

export const publishPrItems = (path: string, items: PrItems): Promise<void> => saveDurableFile(path, encodePrItems(items));

const statusOf = (publishedAt: number, now: number): PrFeed["status"] =>
	publishedAt > now + SKEW_MS || now - publishedAt > PR_ITEMS_STALE_MS ? "stale" : "fresh";

export const readPrItems = async (path: string, now: number): Promise<PrFeed> => {
	const loaded = await loadDurableFile(path, { decode: decodePrItems, missing: () => NO_PR_ITEMS });
	if (!loaded.ok || loaded.value.publishedAt === 0) return { ...NO_PR_ITEMS, status: "missing" };
	return { ...loaded.value, status: statusOf(loaded.value.publishedAt, now) };
};
