import type { GatedCall } from "tend";

import { framesDefused } from "./brief";
import { ticketFinder } from "./lib/conversation-naming";
import { messageOf } from "./lib/errors";
import { decodeItems } from "./lib/item-shapes";
import { projectIndexOf, type ProjectIndex } from "./lib/projects";

export const LINEAR_FRAME = "Linear:";
const NO_PROJECT_CHECK = "so no call is placed in a Linear project";

type Index = { kind: "index"; index: ProjectIndex } | { kind: "absent"; why: string };

const indexOf = (path: string, text: string | null): Index => {
	if (text === null) return { kind: "absent", why: `Backlog's ticket index (${path}) is missing` };
	const items = decodeItems(JSON.parse(text) as unknown);
	if (items.index === undefined) return { kind: "absent", why: `Backlog's published items (${path}) carry no ticket index` };
	return { kind: "index", index: projectIndexOf(items) };
};

const textsOf = (call: GatedCall): readonly string[] => [call.subject, JSON.stringify(call.input) ?? ""];

const anyTicketOf = (texts: readonly string[]): string | null => {
	const finder = ticketFinder([]);
	return texts.map((text) => finder.inBranch(text) ?? finder.inText(text)).find((key) => key !== undefined) ?? null;
};

const placed = (index: ProjectIndex, key: string): string => {
	const found = index.projectOf(key);
	if (found.kind === "project") return `${LINEAR_FRAME} this call names ${key}, which is in project ${framesDefused(JSON.stringify(found.project.name))}`;
	if (found.kind === "none") return `${LINEAR_FRAME} this call names ${key}, which is in no project`;
	return `${LINEAR_FRAME} this call names ${key}, which is not in Backlog's index`;
};

/** Safety's own line on the Linear project of the ticket a call names. */
export const linearLineOf = async (read: (path: string) => Promise<string | null>, path: string, call: GatedCall): Promise<string> => {
	const texts = textsOf(call);
	const found: Index = await read(path).then((text) => indexOf(path, text)).catch((error: unknown) => ({ kind: "absent", why: `Backlog's ticket index (${path}) could not be read: ${messageOf(error)}` }));
	if (found.kind === "absent") {
		const key = anyTicketOf(texts);
		return key === null ? `${LINEAR_FRAME} ${found.why}, ${NO_PROJECT_CHECK}` : `${LINEAR_FRAME} ${found.why}, ${NO_PROJECT_CHECK}: ${key}'s project is unknown`;
	}
	const key = found.index.ticketKeyOf(...texts);
	return key === null ? `${LINEAR_FRAME} this call names no ticket` : placed(found.index, key);
};
