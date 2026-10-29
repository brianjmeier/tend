
const isMethodFlag = (argument: string) => argument === "-X" || argument === "--method";
const isFieldFlag = (argument: string) => ["-f", "--raw-field", "-F", "--field"].includes(argument);
const valuesAfter = (argv: readonly string[], isFlag: (argument: string) => boolean): string[] =>
	argv.slice(0, -1).flatMap((argument, index) => (isFlag(argument) ? [argv[index + 1] ?? ""] : []));

const explicitMethod = (argv: readonly string[]): string | undefined => valuesAfter(argv, isMethodFlag)[0]?.toUpperCase();
const fieldValues = (argv: readonly string[]): string[] => valuesAfter(argv, isFieldFlag);
const graphqlQueryOf = (argv: readonly string[]): string | undefined =>
	fieldValues(argv)
		.map((field) => field.match(/^query=(.*)$/s)?.[1])
		.find((value) => value !== undefined);

const READ_SUBCOMMANDS = new Set(["checks", "diff", "list", "status", "view"]);
const READ_COMMANDS = new Set(["pr", "issue", "run", "repo", "release"]);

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
		return method === "GET" || fieldValues(argv).length === 0;
	}
	if (command === "search") return true;
	return command !== undefined && READ_COMMANDS.has(command) && sub !== undefined && READ_SUBCOMMANDS.has(sub);
};

const REPEATABLE_MUTATIONS = new Set([
	"enablePullRequestAutoMerge",
	"disablePullRequestAutoMerge",
	"markPullRequestReadyForReview",
	"convertPullRequestToDraft",
	"addLabelsToLabelable",
	"removeLabelsFromLabelable",
	"updatePullRequest",
	"dismissPullRequestReview",
	"resolveReviewThread",
	"unresolveReviewThread",
]);
const mutationsOf = (query: string): string[] =>
	[...query.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*input\s*:/g)].map((match) => match[1] ?? "");
const LABEL_FLAGS = new Set(["--add-label", "--remove-label", "--repo", "-R"]);
const isOnlyLabels = (argv: readonly string[]): boolean => {
	const flags = argv.slice(3).filter((argument) => argument.startsWith("-"));
	return flags.length > 0 && flags.some((flag) => flag !== "--repo" && flag !== "-R") && flags.every((flag) => LABEL_FLAGS.has(flag));
};
const restEndpointOf = (argv: readonly string[]): string =>
	argv.find((argument, index) => index > 1 && argument.startsWith("repos/") && !isFieldFlag(argv[index - 1] ?? "")) ?? "";
const isRepeatableRest = (argv: readonly string[]): boolean => {
	const method = explicitMethod(argv);
	const endpoint = restEndpointOf(argv);
	if (method === "PATCH") return /^repos\/[^/]+\/[^/]+\/(?:pulls\/\d+|issues\/comments\/\d+)$/.test(endpoint);
	if (method === "PUT") return /^repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews\/\d+\/dismissals$/.test(endpoint);
	return false;
};

export const isRepeatableGitHubWrite = (argv: readonly string[]): boolean => {
	if (argv[0] !== "gh" || isGitHubRead(argv)) return false;
	const [, command, sub] = argv;
	if (command === "api" && sub === "graphql") {
		const mutations = mutationsOf(graphqlQueryOf(argv) ?? "");
		return mutations.length > 0 && mutations.every((name) => REPEATABLE_MUTATIONS.has(name));
	}
	if (command === "api") return isRepeatableRest(argv);
	if (command !== "pr") return false;
	if (sub === "merge") return argv.includes("--auto") || argv.includes("--disable-auto");
	if (sub === "ready" || sub === "update-branch") return true;
	return sub === "edit" && isOnlyLabels(argv);
};

const graphqlOperation = (argv: readonly string[]): string => {
	const named = graphqlQueryOf(argv)?.match(/^\s*(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)\b/i)?.[1];
	return `api graphql ${named ?? "anonymous"}`;
};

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

const numberField = (argv: readonly string[]): string | undefined =>
	fieldValues(argv).map((field) => field.match(/^(?:number|pr)=(\d+)$/)?.[1]).find((value) => value !== undefined);

const pullNumberText = (argv: readonly string[]): string | undefined => {
	const [, command, sub, target] = argv;
	if (command === "pr") return target?.match(/^\d+$/)?.[0];
	if (command !== "api") return undefined;
	if (sub === "graphql") return numberField(argv);
	return restEndpointOf(argv).match(/^repos\/[^/]+\/[^/]+\/(?:pulls|issues)\/(\d+)(?:\/|$)/)?.[1];
};

export const githubPullOf = (argv: readonly string[]): number | null => {
	const number = argv[0] === "gh" ? pullNumberText(argv) : undefined;
	return number === undefined ? null : Number(number);
};
