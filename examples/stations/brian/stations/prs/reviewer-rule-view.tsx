import { useEffect } from "react";
import { type CommandCenterMode, type CommandCenterSection, type Controls, Press, type RegionStage } from "tend/kit";

import type { Project } from "./lib/projects";
import { REVIEWER_RULE_OPENS } from "./presentation";
import { isGithubLogin, loginsOf, ruleWords, type ReviewerRule } from "./reviewer-rule";

const SET = "setReviewerRule";
const CLEAR = "clearReviewerRule";

/** The standing line while Brian's reviewer rule is set, with its Clear. */
export function ReviewerRuleLine({ rule, controls }: { readonly rule: ReviewerRule | null; readonly controls: Controls }) {
	if (rule === null) return null;
	const clearing = controls.state(CLEAR);
	return (
		<div data-reviewer-rule="" className="flex min-h-7 flex-wrap items-center gap-2 px-[10px] text-note text-muted">
			<span>{ruleWords(rule)}</span>
			<span className="text-faint">·</span>
			<Press kind="quiet" size="sm" onClick={() => controls.run(CLEAR, CLEAR, {})}>Clear</Press>
			{clearing.failure === undefined ? null : <span className="text-red">{clearing.failure}</span>}
		</div>
	);
}

/** ⌘K's mode for the rule: type logins, pick all PRs or one project's. */
export const reviewerRuleMode = (projects: readonly Project[], controls: Controls): CommandCenterMode => ({
	title: "Set reviewer rule",
	placeholder: "GitHub logins, such as tarun",
	search: (query: string): readonly CommandCenterSection[] => {
		const logins = loginsOf(query);
		const named = logins.map((login) => `@${login}`).join(", ");
		const invalid = logins.filter((login) => !isGithubLogin(login));
		if (logins.length === 0 || invalid.length > 0) {
			const title = logins.length === 0 ? "Type the GitHub logins to request" : `${invalid.join(", ")} is not a GitHub login`;
			return [{ label: "Reviewer rule", rows: [{ id: "type", title, disabled: true, onSelect: () => undefined }] }];
		}
		const set = (project: Project | null) => () => { controls.run(SET, SET, project === null ? { logins } : { logins, project: project.id }); };
		return [{
			label: "Reviewer rule",
			rows: [
				{ id: "all", title: `Request ${named} on your ready, green PRs`, onSelect: set(null) },
				...projects.map((project) => ({ id: `project:${project.id}`, title: `Request ${named} on your ready, green PRs in ${project.name}`, onSelect: set(project) })),
			],
		}];
	},
});

/** Opens the rule's ⌘K mode when the page's ⋯ asks for it. */
export function useReviewerRuleOpening(stage: RegionStage, projects: readonly Project[], controls: Controls) {
	const request = stage.openRequest;
	useEffect(() => {
		if (request === undefined || request.key !== REVIEWER_RULE_OPENS) return;
		stage.consumeOpenRequest?.(request.id);
		stage.openCommandCenter?.(reviewerRuleMode(projects, controls));
	}, [request?.id]);
}
