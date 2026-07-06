// Pure GitHub-poll logic ported verbatim from the TEND extension wiring
// (agent/extensions/tend.ts, milestone M3). Resolves the repo from a git remote
// or gh, runs the PR poll against the GitHub API, and summarizes CI check runs.
// Spawning gh/git is Node-side domain behavior, so it lives here; the pieces
// that take an ExtensionContext (discoverCiJobs, paramsWithDiscoveredCiJobs)
// stay in tend.ts and call into these pure parts.

import { gitText, runCommand, runJsonCommand } from "./tend-proc";
import { isRecord, readStoredRecord } from "./tend-store";
import { optionalNumber, optionalString, stringFromKeys } from "./tend-record-utils";
import { asBoolean } from "./tend-params";
import { isFailedCheckState } from "./tend-board-format";
import type { MonitorRecord, MonitorRuntimeParams } from "./tend-types";

export function parseGithubRepoFromRemote(remote: string): string | undefined {
	const trimmed = remote.trim().replace(/\.git$/, "");
	const ssh = trimmed.match(/^git@github\.com:([^/]+\/[^/]+)$/);
	if (ssh) return ssh[1];
	const https = trimmed.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/);
	if (https) return https[1];
	const gh = trimmed.match(/^gh:([^/]+\/[^/]+)$/);
	return gh?.[1];
}

export async function resolveGithubRepo(cwd: string, explicit?: string): Promise<string> {
	if (explicit?.trim()) return explicit.trim();
	const origin = await gitText(["remote", "get-url", "origin"], cwd).catch(() => "");
	const parsed = parseGithubRepoFromRemote(origin);
	if (parsed) return parsed;
	const ghRepo = await runCommand("gh", ["repo", "view", "--json", "nameWithOwner"], cwd)
		.then((result) => {
			const parsed = JSON.parse(result.stdout) as { nameWithOwner?: string };
			return parsed.nameWithOwner?.trim() ?? "";
		})
		.catch(() => "");
	if (ghRepo) return ghRepo;
	throw new Error("Could not resolve GitHub repo. Set poll.repo to owner/name or run from a GitHub-backed git repository.");
}

export function normalizeAuthorMatches(author: string, viewer: string, login: string | undefined): boolean {
	if (!login) return false;
	if (author === "all") return true;
	if (author === "me") return login === viewer;
	if (author === "others") return login !== viewer;
	return login === author;
}

// ---- Opt-in PR watching ----
// A monitor's `poll.watchedPrs` is the opt-in list: when it is an ARRAY, only
// the listed PR numbers produce events ([] watches none — babysitting is a
// choice, not a default). An absent/non-array value is the legacy watch-all
// behavior, so hand-made monitors keep working untouched.

// The PR number of a poll item, tolerant of the shapes the pollers emit
// (number / pr / id, numeric strings included).
export function pollItemPrNumber(item: Record<string, unknown>): number | undefined {
	for (const key of ["number", "pr", "id"]) {
		const raw = item[key];
		const parsed = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
		if (Number.isInteger(parsed) && parsed > 0) return parsed;
	}
	return undefined;
}

// Normalize a watch list: ints ≥ 1, deduped, ascending. Returns undefined for
// anything that isn't an array (i.e. "no list configured" — watch all).
export function normalizeWatchedPrs(raw: unknown): number[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const numbers = raw
		.map((value) => (typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN))
		.filter((value) => Number.isInteger(value) && value > 0);
	return [...new Set(numbers)].sort((a, b) => a - b);
}

// Should this poll item produce events? True when no watch list is configured
// (legacy watch-all) or the item's PR number is on the list. An item without a
// recognizable PR number is only watched in watch-all mode.
export function pollItemWatched(poll: Record<string, unknown> | undefined, item: Record<string, unknown>): boolean {
	const watched = normalizeWatchedPrs(poll?.watchedPrs);
	if (!watched) return true;
	const pr = pollItemPrNumber(item);
	return pr !== undefined && watched.includes(pr);
}

export async function runGithubPrPoll(poll: Record<string, unknown>, cwd: string): Promise<{ rawText: string; parsed: unknown }> {
	const repo = await resolveGithubRepo(cwd, optionalString(poll.repo, "poll.repo"));
	const author = optionalString(poll.author, "poll.author") ?? "all";
	const limit = Math.max(1, Math.min(100, Math.floor(optionalNumber(poll.limit, "poll.limit") ?? 50)));
	const includeReviews = asBoolean(poll.includeReviews);
	const includeChecks = asBoolean(poll.includeChecks);
	const includeDetails = asBoolean(poll.includeDetails) || includeReviews || includeChecks;
	const viewer = await runJsonCommand<{ login?: string }>("gh", ["api", "user"], cwd).then((user) => user.login ?? "");
	if (!viewer) throw new Error("Could not resolve GitHub viewer login.");

	const pulls = await runJsonCommand<Record<string, unknown>[]>(
		"gh",
		["api", `repos/${repo}/pulls?state=open&sort=updated&direction=desc&per_page=${limit}`],
		cwd,
	);
	const selected = pulls.filter((pr) => normalizeAuthorMatches(author, viewer, isRecord(pr.user) ? optionalString(pr.user.login, "pr.user.login") : undefined));
	const items: Record<string, unknown>[] = [];

	for (const pr of selected) {
		const number = typeof pr.number === "number" ? pr.number : Number(pr.number);
		if (!number) continue;
		const details = includeDetails
			? await runJsonCommand<Record<string, unknown>>("gh", ["api", `repos/${repo}/pulls/${number}`], cwd).catch(() => pr)
			: pr;
		const head = isRecord(details.head) ? details.head : isRecord(pr.head) ? pr.head : undefined;
		const base = isRecord(details.base) ? details.base : isRecord(pr.base) ? pr.base : undefined;
		const user = isRecord(details.user) ? details.user : isRecord(pr.user) ? pr.user : undefined;
		const item: Record<string, unknown> = {
			number,
			pr: number,
			title: details.title ?? pr.title,
			author: user ? user.login : undefined,
			branch: head ? head.ref : undefined,
			headRefName: head ? head.ref : undefined,
			base: base ? base.ref : undefined,
			draft: Boolean(details.draft ?? pr.draft),
			state: details.state ?? pr.state,
			url: details.html_url ?? pr.html_url,
			html_url: details.html_url ?? pr.html_url,
			headSha: head ? head.sha : undefined,
			head_oid: head ? head.sha : undefined,
			updatedAt: details.updated_at ?? pr.updated_at,
			createdAt: details.created_at ?? pr.created_at,
			additions: details.additions,
			deletions: details.deletions,
			changedFiles: details.changed_files,
			mergeable: details.mergeable,
			mergeableState: details.mergeable_state,
			labels: Array.isArray(details.labels)
				? (details.labels as Array<Record<string, unknown>>).map((l) => (typeof l.name === "string" ? l.name : "")).filter(Boolean)
				: [],
			requestedReviewers: Array.isArray(details.requested_reviewers)
				? (details.requested_reviewers as Array<Record<string, unknown>>).map((r) => (typeof r.login === "string" ? r.login : "")).filter(Boolean)
				: [],
			requestedTeams: Array.isArray(details.requested_teams)
				? (details.requested_teams as Array<Record<string, unknown>>).map((team) => {
						if (typeof team.slug === "string") return team.slug;
						if (typeof team.name === "string") return team.name;
						return "";
					}).filter(Boolean)
				: [],
			repo,
			viewer,
		};
		if (includeReviews) {
			const reviews = await runJsonCommand<Record<string, unknown>[]>("gh", ["api", `repos/${repo}/pulls/${number}/reviews?per_page=100`], cwd).catch(
				() => [],
			);
			item.reviews = reviews.map((review) => ({
				actor: isRecord(review.user) ? review.user.login : undefined,
				state: review.state,
				submittedAt: review.submitted_at,
			}));
			item.reviewedByMe = reviews.some((review) => {
				const actor = isRecord(review.user) ? review.user.login : undefined;
				const state = typeof review.state === "string" ? review.state : "";
				return actor === viewer && ["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(state);
			});
			item.requestedChanges = reviews.some((review) => {
				const actor = isRecord(review.user) ? review.user.login : undefined;
				return actor !== viewer && review.state === "CHANGES_REQUESTED";
			});
		}
		if (includeChecks) {
			item.checks = await runJsonCommand<Record<string, unknown>[]>(
				"gh",
				["pr", "checks", String(number), "--repo", repo, "--json", "name,state,startedAt,completedAt"],
				cwd,
			).catch(() => []);
		}
		items.push(item);
	}

	const rawText = JSON.stringify(items);
	return { rawText, parsed: items };
}

export function defaultCiDiscoveryMonitor(params: MonitorRuntimeParams): MonitorRecord | undefined {
	const id = params.monitorId || params.id;
	if (id && id !== "all" && id !== "babysit-prs") {
		const byId = readStoredRecord<MonitorRecord>("monitor", id);
		if (byId) return byId;
	}
	return readStoredRecord<MonitorRecord>("monitor", "babysit-prs-github-prs");
}

export function checkRunState(run: Record<string, unknown>): string {
	return stringFromKeys(run, ["conclusion", "state", "status"]) ?? "unknown";
}

export function checkRunName(run: Record<string, unknown>): string {
	return stringFromKeys(run, ["name", "context", "checkName", "workflowName", "jobName"]) ?? "unnamed check";
}

export function summarizeCiJobStats(stats: Map<string, Record<string, unknown>>) {
	return Array.from(stats.values()).sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}
