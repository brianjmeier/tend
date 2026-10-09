import { isAbsolute } from "node:path";
import { local, ssh, type AgentProgram, type MachineDeclaration, type Terminal } from "tend";
import { tmux, zellij, type CommandRunner } from "tend/terminals";

export type WorkflowMachineAuthoring = Readonly<{
	machine(withAgent: boolean): MachineDeclaration;
	materializeNodeMachine(directory: string): { imports: readonly string[]; expression: string };
}>;

type ShippedOptions = {
	host: string;
	agent: AgentProgram | null;
	agents: readonly AgentProgram[];
	environmentDirectory: string | null;
	runner: CommandRunner | null;
};

type ShippedTerminal = {
	name: string;
	make(options: { environmentDirectory?: string }): Terminal;
};

const shippedAuthoring = ({ host, agent, agents, environmentDirectory, runner }: ShippedOptions, terminal: ShippedTerminal): WorkflowMachineAuthoring => {
	if (runner !== null) throw new Error("A custom terminal runner needs transferable authored source; the shipped workflow machine cannot recreate it.");
	if (agent === null && agents.length > 0) throw new Error("An agent-free workflow machine cannot offer additional programs.");
	if (environmentDirectory !== null && (!isAbsolute(environmentDirectory) || environmentDirectory.includes("\0"))) {
		throw new Error("The terminal environment directory must be an absolute path.");
	}
	const terminalOptions = environmentDirectory === null ? {} : { environmentDirectory };
	const terminalSource = environmentDirectory === null ? `${terminal.name}()` : `${terminal.name}({ environmentDirectory: ${JSON.stringify(environmentDirectory)} })`;
	return {
		machine: (withAgent) => host === "local"
			? local({ terminal: terminal.make(terminalOptions), ...(withAgent && agent !== null ? { agent, agents: [...agents] } : {}) })
			: ssh({ host, terminal: terminal.make(terminalOptions), ...(withAgent && agent !== null ? { agent, agents: [...agents] } : {}) }),
		materializeNodeMachine: (_directory) => ({
			imports: [`import { ${host === "local" ? "local" : "ssh"} } from "tend";`, `import { ${terminal.name} } from "tend/terminals";`],
			expression: host === "local" ? `local({ terminal: ${terminalSource} })` : `ssh({ host: ${JSON.stringify(host)}, terminal: ${terminalSource} })`,
		}),
	};
};

export const shippedZellijAuthoring = (options: ShippedOptions): WorkflowMachineAuthoring =>
	shippedAuthoring(options, { name: "zellij", make: zellij });

export const shippedTmuxAuthoring = (options: ShippedOptions): WorkflowMachineAuthoring =>
	shippedAuthoring(options, { name: "tmux", make: tmux });
