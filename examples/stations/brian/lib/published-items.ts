// published-items.ts — what a station publishes of its items for other stations to name things by: tickets and projects, each with an opaque id, the key it prints, a title, done or not, the link the source opens it at and the repository the publisher works it in, a project's tickets inside it, a ticket's spec state, whether its spec conversation waits on Brian, and its blockers when the publisher says, the source's label, and when the source was read. The publisher owns every mapping into this shape; a reader interprets nothing. One durable file under the publisher's state root, written on its tick and bounded; `resolve-name` asks the publisher, through tend.requests, whether some words name one of its items, `file-ticket` asks it to file some words as a ticket, `file-and-spec` asks it to file one and open a spec conversation with Brian about it, and `withdraw-ticket` asks it to take back a ticket it filed for the asker, and `unblock` and `reblock` ask it to take away or put back what makes one of its tickets block another. Beside it, a second bounded file holds the spec text of the specced tickets, read only when a reader asks for one. The pure shapes live in item-shapes.ts and spec-shapes.ts, re-exported here. Imports durable-file, item-shapes, private-state, spec-shapes.

import { join } from "node:path";

import { loadDurableFile, saveDurableFile } from "./durable-file";
import { boundedItems, decodeItems, encodeItems, ITEMS_FILE, NO_ITEMS, type Items } from "./item-shapes";
import { stateRoot } from "./private-state";
import { boundedSpecs, decodeSpecs, NO_SPECS, SPECS_FILE, type Specs } from "./spec-shapes";

export * from "./item-shapes";
export * from "./spec-shapes";

export const itemsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), ITEMS_FILE);

export const publishItems = (path: string, items: Items): Promise<void> => saveDurableFile(path, encodeItems(boundedItems(items)));

/** What the publisher last wrote; nothing written, or a file that does not read as one, is none. */
export const readItems = async (path: string): Promise<Items> => {
	const loaded = await loadDurableFile(path, { decode: decodeItems, missing: () => NO_ITEMS });
	return loaded.ok ? loaded.value : NO_ITEMS;
};

export const specsPath = (environment: Readonly<Record<string, string | undefined>>, publisher: string): string => join(stateRoot(environment, publisher), SPECS_FILE);

export const publishSpecs = (path: string, specs: Specs): Promise<void> => saveDurableFile(path, boundedSpecs(specs));

/** The spec text the publisher last wrote; nothing written, or a file that does not read as one, is none. */
export const readSpecs = async (path: string): Promise<Specs> => {
	const loaded = await loadDurableFile(path, { decode: decodeSpecs, missing: () => NO_SPECS });
	return loaded.ok ? loaded.value : NO_SPECS;
};
