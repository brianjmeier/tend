import { local, ssh, type AgentProgram } from "tend";
import { claudeCode, codex, opencode, pi, TEND_CLI_PAIRING } from "tend/agents";

import { boardGuidance, withBoardGuidance } from "./board-guidance";
import { withGcloudAuth } from "./gcloud-guidance";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegationGuidance, withDelegationGuidance } from "./delegation-guidance";
import { monitorGuidance, withMonitorGuidance } from "./monitor-guidance";
import { pantryGuidance, withPantryGuidance } from "./pantry-guidance";
import { withPathFront } from "./supabase-shim";
import { tendGuidance, withTendGuidance } from "./tend-guidance";
import { withWorkflowGuidance, workflowGuidance } from "./workflow-guidance";

/** Workers' own skills, in the order pi is taught them; the databases skill
 *  joins them when the station's Pantry switch is on. */
const WORKER_SKILLS = [boardGuidance, monitorGuidance, delegationGuidance, workflowGuidance, tendGuidance] as const;

const workerSkills = (pantry: boolean): readonly string[] => (pantry ? [...WORKER_SKILLS, pantryGuidance] : WORKER_SKILLS);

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
export const workerGuidanceSource = (pantry = false): string =>
	[TEND_CLI_PAIRING, "# Workers", ...workerSkills(pantry).map(skillSection)].join("\n\n");

/** pi's route: each skill a `--skill` launch file, the databases skill
 *  when the Pantry switch is on, and the gcloud extension when the
 *  sign-in switch is on. */
const teachPi = (agent: AgentProgram, gcloudAuth: boolean, pantry: boolean): AgentProgram => {
	const base = withTendGuidance(withWorkflowGuidance(withDelegationGuidance(withMonitorGuidance(withBoardGuidance(agent)))));
	const taught = pantry ? withPantryGuidance(base) : base;
	return gcloudAuth ? withGcloudAuth(taught) : taught;
};

/** The shipped programs other than pi, each taught Workers' guidance. */
const taughtPeers = (pantry: boolean): AgentProgram[] => {
	const guidance = { source: workerGuidanceSource(pantry) };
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
	const { gcloudAuth, pantry } = profile.providers;
	/* With Pantry on, every program finds the supabase shim first on its PATH. */
	const fronted = (program: AgentProgram): AgentProgram => (pantry ? withPathFront(program) : program);
	const peers = taughtPeers(pantry).map(profile.execution.wrapProgram);
	const chosen = peers.find((peer) => peer.id === base.agent?.id) ?? teachPi(base.agent, gcloudAuth, pantry);
	const agent = fronted(chosen);
	const agents = [
		...(chosen.id === "pi" ? [] : [teachPi(profile.execution.wrapProgram(pi()), gcloudAuth, pantry)]),
		...peers.filter((peer) => peer.id !== chosen.id),
	].map(fronted);
	if (base.transport === "local") return local({ terminal: base.terminal, agent, agents });
	return ssh({ host: base.host, terminal: base.terminal, agent, agents });
};
