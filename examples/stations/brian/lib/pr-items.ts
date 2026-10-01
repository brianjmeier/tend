// pr-items.ts — what PRs publishes of its pull requests for other stations to read: per PR its number, repository, title and link, the state it stands in as PRs' own rows say it, the stack it sits in, the lane sessions PRs holds on it, draft or not, merged or not, closed without merging or not, auto merge on or off, whether Brian wrote it, when its head last moved, and — while a land stands on it — what the land waits on; and each land PRs holds, how it stands or how it ended. PRs owns every word here; a reader interprets nothing and places the reason beside its own rows. One durable file under PRs' state root, written on its tick and bounded; a reader marks it missing, fresh or stale. Its shape — types, bounds, encode, decode — is pr-items-shape.ts, re-exported here. Imports durable-file, private-state, pr-items-shape.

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

/** What PRs last wrote, and whether it is today's picture: nothing written, or a file that does not read as one, is missing; a read older than a quarter hour, or from the future, is stale. */
export const readPrItems = async (path: string, now: number = Date.now()): Promise<PrFeed> => {
	const loaded = await loadDurableFile(path, { decode: decodePrItems, missing: () => NO_PR_ITEMS });
	if (!loaded.ok || loaded.value.publishedAt === 0) return { ...NO_PR_ITEMS, status: "missing" };
	return { ...loaded.value, status: statusOf(loaded.value.publishedAt, now) };
};
