/**
 * What a `gh` argv is: a read that changes nothing on GitHub or a write, and
 * the label telemetry files it under — the kind of request, never its field
 * values, GraphQL body, review text or credentials.
 */

const isMethodFlag = (argument: string) => argument === "-X" || argument === "--method";
const isFieldFlag = (argument: string) => ["-f", "--raw-field", "-F", "--field"].includes(argument);
/** The value after each flag the predicate names; a flag last on the line has none. */
const valuesAfter = (argv: readonly string[], isFlag: (argument: string) => boolean): string[] =>
	argv.slice(0, -1).flatMap((argument, index) => (isFlag(argument) ? [argv[index + 1] ?? ""] : []));

const explicitMethod = (argv: readonly string[]): string | undefined => valuesAfter(argv, isMethodFlag)[0]?.toUpperCase();
const fieldValues = (argv: readonly string[]): string[] => valuesAfter(argv, isFieldFlag);
/** The GraphQL query among the field values, where one is given. */
const graphqlQueryOf = (argv: readonly string[]): string | undefined =>
	fieldValues(argv)
		.map((field) => field.match(/^query=(.*)$/s)?.[1])
		.find((value) => value !== undefined);

const READ_SUBCOMMANDS = new Set(["checks", "diff", "list", "status", "view"]);
const READ_COMMANDS = new Set(["pr", "issue", "run", "repo", "release"]);

/**
 * Whether a `gh` argv changes nothing on GitHub. One classifier serves two
 * callers: the service coalesces overlapping reads, and the budgeted runner
 * asks a read again after a timeout. Both err the same way — a missed read
 * only loses an optimization or a retry; mistaking a write for a read could
 * lose or double an action.
 */
export const isGitHubRead = (argv: readonly string[]): boolean => {
	if (argv[0] !== "gh") return false;
	const [, command, sub] = argv;
	if (command === "api") {
		const method = explicitMethod(argv);
		if (method !== undefined && method !== "GET") return false;
		if (argv.some((argument) => argument === "--input" || argument.startsWith("--method="))) {
			return false;
		}
		if (sub === "graphql") {
			const query = graphqlQueryOf(argv);
			return query === undefined || !/^\s*mutation\b/i.test(query);
		}
		/* `gh api -f ...` defaults to POST for REST endpoints. */
		return method === "GET" || fieldValues(argv).length === 0;
	}
	if (command === "search") return true;
	return command !== undefined && READ_COMMANDS.has(command) && sub !== undefined && READ_SUBCOMMANDS.has(sub);
};

const graphqlOperation = (argv: readonly string[]): string => {
	const named = graphqlQueryOf(argv)?.match(/^\s*(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)\b/i)?.[1];
	return `api graphql ${named ?? "anonymous"}`;
};

/** A label that identifies the kind of request without persisting argv field
 * values, GraphQL bodies, review text, or credentials. */
export const githubOperation = (argv: readonly string[]): string => {
	const command = argv[1] ?? "unknown";
	const subcommand = argv[2] ?? "unknown";
	if (command === "api") {
		if (subcommand === "graphql") return graphqlOperation(argv);
		const method = explicitMethod(argv) ?? (fieldValues(argv).length === 0 ? "GET" : "POST");
		const endpoint = subcommand
			.replace(/^repos\/[^/]+\/[^/]+/, "repos/:owner/:repo")
			.replace(/\/(?:\d+|[0-9a-f]{40})(?=\/|$)/gi, "/:id");
		return `api ${method} ${endpoint}`;
	}
	return `${command} ${subcommand}`;
};
