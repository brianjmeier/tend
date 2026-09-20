import type { AgentProgram } from "tend";

/** Add a prepared launch file to the existing launch, named to pi by one flag, without replacing its model, shell, or default Tend guidance. */
function withLaunchFile(agent: AgentProgram, flag: "--skill" | "--extension", name: string, text: string): AgentProgram {
	return {
		...agent,
		files: { ...agent.files, [name]: text },
		command: (input) => {
			const path = input.files?.[name];
			if (!path) throw new Error(`Workers launch file ${name} was not prepared for this launch.`);
			const command = agent.command(input);
			return { ...command, args: [...command.args, flag, path] };
		},
	};
}

export const withSkill = (agent: AgentProgram, name: string, text: string): AgentProgram => withLaunchFile(agent, "--skill", name, text);

/** A pi extension of the Worker's own — tools beside Tend's, on the machine the Worker runs on. */
export const withExtension = (agent: AgentProgram, name: string, source: string): AgentProgram => withLaunchFile(agent, "--extension", name, source);
