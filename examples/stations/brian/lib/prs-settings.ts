
import { githubNameOf, managedRepositoryOf, type ManagedRepositories, type ManagedRepository } from "./managed-workspaces";
import { defaultRosterRoot } from "./worker-roster";
import { dirname, join } from "node:path";
import { BRIAN_WORKING_HOURS, type WorkingHoursConfig } from "./working-hours";

/** A first-line fixer's model and effort; null runs new fixers on the station's ladder. */
export type FirstLine = { model: string; thinkingLevel: string } | null;

export type PrStationChoices = { leadLadder: string; firstLine: FirstLine };

export type Settings = { me: string; reviewBot: string; owner: string; repo: string; workspaceRepo: ManagedRepository; capacity: number; statePath: string
	selfReview?: { model?: string; thinkingLevel?: string }
	flakyTickets: { team: string; project: string }
	/** The cheap model a fixer's guided option runs on; null leaves guided options refused. */
	guided: { model: string; thinkingLevel: string | null } | null
	/** What a new first-line fixer launches on; a woken one keeps its own. */
	firstLine: FirstLine
	/** Authors whose approvals from a public review of ours never land by themselves: an APPROVE is held for Post; request-changes and comments post as the reviewer judged. */
	holdApprovalsFrom?: readonly string[]
	workingHours: WorkingHoursConfig
	/** Working hours a requested human review may wait before its PR counts as stalled. */
	reviewWindowHours: number
	/** Bot-only fix rounds a PR may run in a row before its fixer waits for a person. */
	botRoundLimit: number };

export type PrStationSettings = Settings & Pick<PrStationChoices, "leadLadder">;

export const prsStatePath = (environment: Readonly<Record<string, string | undefined>>, station: string) => join(defaultRosterRoot(environment, station), "prs.json");

export const siblingStatePath = (statePath: string, station: string) => join(dirname(dirname(statePath)), station, "prs.json");

export const settingsOf = (station: string, environment: Readonly<Record<string, string | undefined>>, login: string | undefined, catalog: ManagedRepositories, guided: Settings["guided"], firstLine: FirstLine): Settings => {
	const configured = environment.PRS_WORKSPACE_REPO ?? Object.keys(catalog)[0];
	const workspaceRepo = configured === undefined ? "" : managedRepositoryOf(configured, "PRS_WORKSPACE_REPO", catalog);
	const repository = environment.PRS_REPOSITORY ?? (workspaceRepo === "" ? "" : githubNameOf(workspaceRepo, catalog));
	const [owner = "", repo = ""] = repository.split("/");
	return {
		me: environment.PRS_DEV_LOGIN ?? login ?? "me",
		reviewBot: environment.PRS_REVIEW_BOT ?? "coderabbitai",
		owner,
		repo,
		workspaceRepo,
		capacity: Number(environment.PRS_CAPACITY ?? 30),
		statePath: prsStatePath(environment, station),
		firstLine,
		guided: environment.PRS_GUIDED_MODEL === undefined || environment.PRS_GUIDED_MODEL === "" ? guided : { model: environment.PRS_GUIDED_MODEL, thinkingLevel: environment.PRS_GUIDED_THINKING_LEVEL ?? null },
		flakyTickets: { team: environment.PRS_FLAKY_TEAM ?? "THE", project: environment.PRS_FLAKY_PROJECT ?? "Reduce E2E Flakiness" },
		selfReview: { model: environment.PRS_SELF_REVIEW_MODEL, thinkingLevel: environment.PRS_SELF_REVIEW_THINKING_LEVEL },
		workingHours: BRIAN_WORKING_HOURS,
		reviewWindowHours: Number(environment.PRS_REVIEW_WINDOW_HOURS ?? 24),
		botRoundLimit: Number(environment.PRS_BOT_ROUND_LIMIT ?? 3),
		holdApprovalsFrom: (environment.PRS_HOLD_APPROVALS_FROM ?? "").split(",").map((login) => login.trim()).filter((login) => login !== ""),
	};
};
