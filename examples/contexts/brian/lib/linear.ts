import { boundedLine, CONTROLS, isRecord } from "./decode";
import { runJson, type ManagedCommandRunner } from "./managed-command";

/**
 * The Linear facts Brian's Tend contexts draw.
 *
 * Observation only: tickets are read through the managed command runner and
 * handed back as plain objects. A ticket becomes a planning session exactly
 * when Brian presses Plan, never because this reader saw it.
 *
 * The assigned-ticket scope is the current cycle and nothing else. Which cycle
 * that is belongs to Linear, not to this reader: the filter asks for the cycle
 * Linear itself calls active, so no date arithmetic here can disagree with the
 * workspace's own calendar. A ticket in no cycle at all is out of scope by the
 * same rule. The project lookup is scope-free: it names the project of any
 * ticket the workspace knows, so a board can file a pull request under the
 * project of the ticket its title or branch names.
 *
 * Unlike the shipped template, no workspace slug or team key is pinned here:
 * Brian's Linear has several teams, so any well-formed identifier whose URL
 * agrees with it is accepted.
 */

export type LinearTicket = {
	identifier: string;
	title: string;
	url: string;
	project: string | null;
};

const IDENTIFIER = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,8}$/;
const WORKSPACE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const ASSIGNED_TICKETS_QUERY = `query AssignedTickets($after: String) {
  issues(
    filter: {
      assignee: { isMe: { eq: true } }
      state: { type: { in: ["unstarted", "started"] } }
      cycle: { isActive: { eq: true } }
    }
    first: 100
    after: $after
  ) {
    nodes {
      identifier
      title
      url
      project { name }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const invalidResponse = (): never => {
	throw new Error("Linear returned an invalid response.");
};

/** One `linear` call and its JSON answer, or Linear's refusal sentence. */
const runLinear = async (
	runner: ManagedCommandRunner,
	argv: readonly string[],
): Promise<unknown> => {
	try {
		return await runJson(runner, argv);
	} catch (error) {
		if (error instanceof Error && error.message.endsWith("returned an invalid response.")) {
			return invalidResponse();
		}
		throw error;
	}
};

const isLinearIdentifier = (value: unknown): value is string =>
	boundedLine(value, 32) && IDENTIFIER.test(value);

const isTicketUrl = (value: unknown, identifier: string): value is string => {
	if (typeof value !== "string" || value.length > 256 || value !== value.trim()) {
		return false;
	}
	try {
		const url = new URL(value);
		const segments = url.pathname.replace(/^\//, "").split("/");
		return (
			url.protocol === "https:" &&
			url.hostname === "linear.app" &&
			url.port === "" &&
			url.username === "" &&
			url.password === "" &&
			url.hash === "" &&
			segments.length >= 3 &&
			WORKSPACE.test(segments[0]!) &&
			segments[1] === "issue" &&
			segments[2] === identifier
		);
	} catch {
		return false;
	}
};

export const decodeLinearTicket = (value: unknown): LinearTicket | undefined => {
	if (!isRecord(value) || !isLinearIdentifier(value.identifier)) return undefined;
	const project = value.project;
	if (
		!boundedLine(value.title, 500) ||
		!isTicketUrl(value.url, value.identifier) ||
		!(project === null || (isRecord(project) && boundedLine(project.name, 100)))
	) {
		return undefined;
	}
	return {
		identifier: value.identifier,
		title: value.title,
		url: value.url as string,
		project: project === null ? null : (project.name as string),
	};
};

const isCursor = (value: unknown): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= 1_024 &&
	value === value.trim() &&
	!CONTROLS.test(value);

/** Every page of the current cycle's assigned tickets, to exhaustion in a bound. */
export const assignedLinearTickets = async (
	runner: ManagedCommandRunner,
): Promise<LinearTicket[]> => {
	const tickets: LinearTicket[] = [];
	const identifiers = new Set<string>();
	const cursors = new Set<string>();
	let after: string | null = null;
	for (let page = 0; page < 1_000; page += 1) {
		const parsed = await runLinear(runner, [
			"linear",
			"api",
			ASSIGNED_TICKETS_QUERY,
			"--variables-json",
			JSON.stringify({ after }),
		]);
		const issues =
			isRecord(parsed) && parsed.errors === undefined && isRecord(parsed.data)
				? parsed.data.issues
				: undefined;
		if (!isRecord(issues) || !Array.isArray(issues.nodes) || !isRecord(issues.pageInfo)) {
			return invalidResponse();
		}
		const pageInfo = issues.pageInfo;
		if (
			typeof pageInfo.hasNextPage !== "boolean" ||
			!(pageInfo.endCursor === null || isCursor(pageInfo.endCursor))
		) {
			return invalidResponse();
		}
		for (const node of issues.nodes) {
			const ticket = decodeLinearTicket(node);
			if (ticket === undefined || identifiers.has(ticket.identifier)) return invalidResponse();
			identifiers.add(ticket.identifier);
			tickets.push(ticket);
		}
		if (!pageInfo.hasNextPage) return tickets;
		if (!isCursor(pageInfo.endCursor) || cursors.has(pageInfo.endCursor)) {
			return invalidResponse();
		}
		cursors.add(pageInfo.endCursor);
		after = pageInfo.endCursor;
	}
	return invalidResponse();
};

/** The point-read behind Plan: one ticket, read at the moment it is asked for. */
export const assignedTicketByIdentifier = async (
	identifier: string,
	runner: ManagedCommandRunner,
): Promise<LinearTicket> => {
	if (!isLinearIdentifier(identifier)) {
		throw new Error("The Linear ticket identifier is invalid.");
	}
	const ticket = (await assignedLinearTickets(runner)).find(
		(candidate) => candidate.identifier === identifier,
	);
	if (ticket === undefined) {
		throw new Error(`${identifier} is no longer an assigned ticket.`);
	}
	return ticket;
};

/** The ticket a text names, the way every context extracts it: prefer this
 *  org's prefix, because titles like "…ADR-052 (ENG-4387)" carry decoy keys
 *  first. */
export const extractTicket = (text: string): string | null =>
	text.match(/\bENG-\d+\b/)?.[0] ?? text.match(/\b([A-Z]{2,6}-\d+)\b/)?.[1] ?? null;

/** The ticket a branch names. Branches lowercase the key ("brian/eng-4387-…"),
 *  so this pass is the org prefix case-folded — folding the general pattern
 *  too would read "node-18" as a ticket. */
export const extractBranchTicket = (branch: string): string | null =>
	branch.match(/\bthe-(\d+)\b/i)?.[0]?.toUpperCase() ?? null;

/** One aliased query resolves at most this many tickets — the board names a
 *  handful, and a runaway list stays bounded. */
const PROJECT_LOOKUP_LIMIT = 50;

/** The project each named ticket files under, keyed by identifier. A ticket
 *  Linear does not know is absent from the result; a known ticket in no
 *  project maps to null. One query for the whole list. */
export const projectsByTicket = async (
	runner: ManagedCommandRunner,
	identifiers: readonly string[],
): Promise<Record<string, string | null>> => {
	const unique = [...new Set(identifiers)].filter(isLinearIdentifier).slice(0, PROJECT_LOOKUP_LIMIT);
	if (unique.length === 0) return {};
	/* Aliases keep this one round trip. The identifiers are regex-locked to
	   uppercase letters, digits and a dash, so embedding them in the query
	   string quotes nothing dangerous. */
	const query = `query { ${unique
		.map((identifier, index) => `t${index}: issue(id: "${identifier}") { identifier project { name } }`)
		.join(" ")} }`;
	const parsed = await runLinear(runner, ["linear", "api", query]);
	if (!isRecord(parsed) || parsed.errors !== undefined || !isRecord(parsed.data)) {
		return invalidResponse();
	}
	const projects: Record<string, string | null> = {};
	for (const node of Object.values(parsed.data)) {
		if (node === null) continue;
		if (
			!isRecord(node) ||
			!isLinearIdentifier(node.identifier) ||
			!(node.project === null || (isRecord(node.project) && boundedLine(node.project.name, 100)))
		) {
			return invalidResponse();
		}
		projects[node.identifier] =
			node.project === null ? null : (node.project as { name: string }).name;
	}
	return projects;
};
