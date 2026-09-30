import { local, ssh, type AgentProgram } from "tend";
import { claudeCode, codex, opencode, pi, TEND_CLI_PAIRING } from "tend/agents";

import { boardGuidance, withBoardGuidance } from "./board-guidance";
import { withGcloudAuth } from "./gcloud-guidance";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegationGuidance, withDelegationGuidance } from "./delegation-guidance";
import { monitorGuidance, withMonitorGuidance } from "./monitor-guidance";
import { tendGuidance, withTendGuidance } from "./tend-guidance";
import { withWorkflowGuidance, workflowGuidance } from "./workflow-guidance";

/** Workers' own skills, in the order pi is taught them. */
const WORKER_SKILLS = [boardGuidance, monitorGuidance, delegationGuidance, workflowGuidance, tendGuidance] as const;

const FRONTMATTER = /^---\nname: (.+)\ndescription: (.+)\n---\n/;

/** One pi skill as a section of a program's guidance: its name and its
 *  "use when" head it, so "the worker-monitors skill" still names what the
 *  program was handed; its own headings sit under it. */
export const skillSection = (skill: string): string => {
	const head = FRONTMATTER.exec(skill);
	if (head === null) throw new Error("A Workers skill needs name and description frontmatter.");
	const body = skill.slice(head[0].length).trim().replace(/^(#+) /gm, "##$1 ");
	return `## The ${head[1]} skill\n\n${head[2]}\n\n${body}`;
};

/** What a program other than pi is taught, as one Markdown source: the
 *  pairing preferences every Tend conversation keeps, then Workers' skills.
 *  Each program takes it through its own launch (C3): Claude Code as its
 *  appended system prompt file, Codex as the thread's developer
 *  instructions, OpenCode as its launch's OPENCODE_CONFIG_CONTENT layer —
 *  never a file in the person's provider setup. */
export const workerGuidanceSource = (): string =>
	[TEND_CLI_PAIRING, "# Workers", ...WORKER_SKILLS.map(skillSection)].join("\n\n");

/** pi's route: each skill a `--skill` launch file, and the gcloud
 *  extension when the station's sign-in switch is on. */
const teachPi = (agent: AgentProgram, gcloudAuth: boolean): AgentProgram => {
	const taught = withTendGuidance(withWorkflowGuidance(withDelegationGuidance(withMonitorGuidance(withBoardGuidance(agent)))));
	return gcloudAuth ? withGcloudAuth(taught) : taught;
};

/** The shipped programs other than pi, each taught Workers' guidance. */
const taughtPeers = (): AgentProgram[] => {
	const guidance = { source: workerGuidanceSource() };
	return [claudeCode({ guidance }), codex({ guidance }), opencode({ guidance })];
};

/**
 * The profile's machine with every program a Worker may run on taught its
 * skills: the program the station names (pi unless its settings say
 * otherwise) starts new Workers, and the rest are the machine's catalog, so
 * a Worker switched from its Provider menu keeps Workers' guidance on any
 * of them. pi keeps its `--skill` files; a machine with no agent is left as
 * it is.
 */
export const guidedMachine = (profile: WorkflowProfile) => {
	const base = profile.execution.machine();
	if (!base.agent) return base;
	const gcloudAuth = profile.providers.gcloudAuth;
	const peers = taughtPeers().map(profile.execution.wrapProgram);
	const agent = peers.find((peer) => peer.id === base.agent?.id) ?? teachPi(base.agent, gcloudAuth);
	const agents = [
		...(agent.id === "pi" ? [] : [teachPi(profile.execution.wrapProgram(pi()), gcloudAuth)]),
		...peers.filter((peer) => peer.id !== agent.id),
	];
	if (base.transport === "local") return local({ terminal: base.terminal, agent, agents });
	return ssh({ host: base.host, terminal: base.terminal, agent, agents });
};
