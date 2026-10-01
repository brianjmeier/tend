// retrospects-file.ts — the one durable file the Retrospective publishes its friction runs in (lib/friction's shape), written on its tick and read by the station that asked. Imports durable-file, friction.

import { loadDurableFile, saveDurableFile } from "./durable-file";
import { boundedRetrospects, decodeRetrospects, NO_RETROSPECTS, type Retrospects } from "./friction";

export const publishRetrospects = (path: string, retrospects: Retrospects): Promise<void> => saveDurableFile(path, boundedRetrospects(retrospects));

/** What the Retrospective last wrote; nothing written, or a file that does not read as one, is none. */
export const readRetrospects = async (path: string): Promise<Retrospects> => {
	const loaded = await loadDurableFile(path, { decode: decodeRetrospects, missing: () => NO_RETROSPECTS });
	return loaded.ok ? loaded.value : NO_RETROSPECTS;
};
