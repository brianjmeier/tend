
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { boundedRetrospects, decodeRetrospects, NO_RETROSPECTS, type Retrospects } from "./friction";

export const publishRetrospects = (path: string, retrospects: Retrospects): Promise<void> => saveDurableFile(path, boundedRetrospects(retrospects));

export const readRetrospects = async (path: string): Promise<Retrospects> => {
	const loaded = await loadDurableFile(path, { decode: decodeRetrospects, missing: () => NO_RETROSPECTS });
	return loaded.ok ? loaded.value : NO_RETROSPECTS;
};
