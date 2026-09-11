import { boundedLine, isRecord } from "./lib/decode";
import {
	invalidResponse,
	paginate,
	repositoryCoordinates,
	rollupSummary,
	runGitHub,
	type CheckSummary,
} from "./lib/github";
import type { ManagedCommandRunner } from "./lib/managed-command";

export interface SoloPullRequest {
	number: number;
	title: string;
	/** GitHub actor login; absent in older persisted draws. */
	author?: string;
	url: string;
	state: "OPEN" | "CLOSED" | "MERGED";
	headRefName: string;
	baseRefName: string;
	headSha: string;
	isCrossRepository: boolean;
	isDraft: boolean;
	checks: CheckSummary;
}

export interface SoloPrReader {
	list(): Promise<SoloPullRequest[]>;
	read(number: number): Promise<SoloPullRequest>;
}

const PULL_REQUEST_FIELDS = `
  number title url state headRefName baseRefName headRefOid isCrossRepository isDraft
  author { login }
  statusCheckRollup { state }
`;

const LIST_QUERY = `query TendSoloPullRequests($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 100, after: $after) {
      nodes {${PULL_REQUEST_FIELDS}}
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

const READ_QUERY = `query TendSoloPullRequest($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {${PULL_REQUEST_FIELDS}}
  }
}`;

const isState = (value: unknown): value is SoloPullRequest["state"] =>
	value === "OPEN" || value === "CLOSED" || value === "MERGED";

const isSha = (value: unknown): value is string =>
	typeof value === "string" && /^[0-9a-f]{40}$/i.test(value);

const decodePullRequest = (value: unknown, repository: string): SoloPullRequest | undefined => {
	const coordinates = repositoryCoordinates(repository);
	if (!isRecord(value) || coordinates === undefined) return undefined;
	const checks = rollupSummary(value.statusCheckRollup);
	if (
		typeof value.number !== "number" ||
		!Number.isSafeInteger(value.number) ||
		value.number < 1 ||
		!boundedLine(value.title, 500) ||
		value.url !== `https://github.com/${coordinates.owner}/${coordinates.name}/pull/${value.number}` ||
		!isState(value.state) ||
		!boundedLine(value.headRefName, 255) ||
		!boundedLine(value.baseRefName, 255) ||
		!isSha(value.headRefOid) ||
		typeof value.isCrossRepository !== "boolean" ||
		typeof value.isDraft !== "boolean" ||
		checks === undefined
	) {
		return undefined;
	}
	return {
		number: value.number,
		title: value.title,
		author: isRecord(value.author) && boundedLine(value.author.login, 100) ? value.author.login : "",
		url: value.url,
		state: value.state,
		headRefName: value.headRefName,
		baseRefName: value.baseRefName,
		headSha: value.headRefOid,
		isCrossRepository: value.isCrossRepository,
		isDraft: value.isDraft,
		checks,
	};
};

const graphqlArgv = (
	query: string,
	coordinates: { owner: string; name: string },
	fields: readonly string[] = [],
): string[] => [
	"gh",
	"api",
	"graphql",
	"--raw-field",
	`query=${query}`,
	"--field",
	`owner=${coordinates.owner}`,
	"--field",
	`name=${coordinates.name}`,
	...fields,
];

const listPage = (value: unknown, repository: string) => {
	if (isRecord(value) && Array.isArray(value.errors) && value.errors.length > 0) return invalidResponse();
	const pullRequests =
		isRecord(value) && isRecord(value.data) && isRecord(value.data.repository)
			? value.data.repository.pullRequests
			: undefined;
	if (!isRecord(pullRequests) || !Array.isArray(pullRequests.nodes) || !isRecord(pullRequests.pageInfo)) {
		return invalidResponse();
	}
	const rows = pullRequests.nodes.map((node) => decodePullRequest(node, repository));
	if (rows.some((row) => row === undefined || row.state !== "OPEN")) return invalidResponse();
	return {
		rows: rows as SoloPullRequest[],
		pageInfo: {
			hasNextPage: pullRequests.pageInfo.hasNextPage,
			endCursor: pullRequests.pageInfo.endCursor,
		},
	};
};

export const createSoloPrReader = ({
	repository,
	runner,
}: {
	repository: string;
	runner: ManagedCommandRunner;
}): SoloPrReader => {
	const coordinates = repositoryCoordinates(repository);
	if (coordinates === undefined) throw new Error(`The repository "${repository}" is not owner/name.`);

	return {
		list: () =>
			paginate(
				runner,
				(after) =>
					graphqlArgv(
						LIST_QUERY,
						coordinates,
						after === null ? [] : ["--field", `after=${after}`],
					),
				(value) => listPage(value, repository),
			),
		read: async (number) => {
			if (!Number.isSafeInteger(number) || number < 1) {
				throw new Error("The pull request number is invalid.");
			}
			const value = await runGitHub(
				runner,
				graphqlArgv(READ_QUERY, coordinates, ["--field", `number=${number}`]),
				{ source: "prs.solo.read" },
			);
			if (isRecord(value) && Array.isArray(value.errors) && value.errors.length > 0) return invalidResponse();
			const node =
				isRecord(value) && isRecord(value.data) && isRecord(value.data.repository)
					? value.data.repository.pullRequest
					: undefined;
			const pullRequest = decodePullRequest(node, repository);
			if (pullRequest === undefined || pullRequest.number !== number) return invalidResponse();
			return pullRequest;
		},
	};
};
