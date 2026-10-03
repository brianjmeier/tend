import { local, ssh, skillNameOf, type AgentProgram, type Skills } from "tend";
import { agentProgramsFor, TEND_PAIRING_SKILL, withSkills } from "tend/agents";

import { boardGuidance } from "./board-guidance";
import type { WorkflowProfile } from "./lib/workflow-profile";
import { delegationGuidance } from "./delegation-guidance";
import { monitorGuidance } from "./monitor-guidance";
import { pantryGuidance } from "./pantry-guidance";
import { withPathFront } from "./supabase-shim";
import { tendGuidance } from "./tend-guidance";
import { workflowGuidance } from "./workflow-guidance";

const skillsNamed = (sources: readonly string[]): Skills =>
	Object.fromEntries(sources.map((source) => {
		const name = skillNameOf(source);
		if (name === undefined) throw new Error("A Workers skill needs a name in its frontmatter.");
		return [name, source];
	}));

export const workerSkillsOf = (pantry: boolean): Skills =>
	skillsNamed([TEND_PAIRING_SKILL, boardGuidance, monitorGuidance, delegationGuidance, workflowGuidance, tendGuidance, ...(pantry ? [pantryGuidance] : [])]);

export const guidedMachine = (profile: WorkflowProfile) => {
	const base = profile.execution.machine();
	if (!base.agent) return base;
	const { pantry } = profile.providers;
	const skills = workerSkillsOf(pantry);
	const taught = (program: AgentProgram): AgentProgram => {
		const skilled = withSkills(program, skills);
		return pantry ? withPathFront(skilled) : skilled;
	};
	const agent = taught(base.agent);
	const agents = agentProgramsFor(base).filter((program) => program.id !== agent.id).map(taught);
	if (base.transport === "local") return local({ terminal: base.terminal, agent, agents });
	return ssh({ host: base.host, terminal: base.terminal, agent, agents });
};
