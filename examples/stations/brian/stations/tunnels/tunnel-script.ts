import type { ManagedCommandResult, ManagedCommandRunner } from "./lib/managed-command";
import { causeOf } from "./lib/text";
import { tunnelPort, urlOf } from "./lib/tunnel-requests";

export type Tunnel = { readonly port: number; readonly pid: number };

export type TunnelOpened = { readonly port: number; readonly url: string; readonly detail: string };

export type TunnelScriptOptions = {
	readonly script: string;
	readonly remoteHost: string;
	readonly remoteUser?: string;
	readonly env: Readonly<Record<string, string | undefined>>;
};

export const scriptEnvironment = (options: Pick<TunnelScriptOptions, "remoteHost" | "remoteUser" | "env">): Readonly<Record<string, string>> => {
	const { env } = options;
	const host = options.remoteHost || env.WORK_HOST || "";
	const user = options.remoteUser || env.WORK_USER || "";
	return { ...(host.length === 0 ? {} : { WORK_HOST: host }), ...(user.length === 0 ? {} : { WORK_USER: user }) };
};

const OPEN_TIMEOUT_MS = 20_000;
const STOP_TIMEOUT_MS = 10_000;
const LIST_TIMEOUT_MS = 5_000;

const openArgv = (script: string, port: number): readonly string[] => [script, String(port)];
const closeArgv = (script: string, port: number): readonly string[] => [script, "stop", String(port)];
const listArgv = (script: string): readonly string[] => [script, "ls"];

const tunnelOn = (line: string): Tunnel[] => {
	const match = /^\s*:(\d+)\s+PID\s+(\d+)\s*$/.exec(line);
	return match === null ? [] : [{ port: Number(match[1]), pid: Number(match[2]) }];
};

const parseTunnelList = (stdout: string): Tunnel[] =>
	stdout.split("\n").flatMap(tunnelOn).sort((left, right) => left.port - right.port);

const outputOf = (result: ManagedCommandResult): string => `${result.stdout}${result.stderr}`.trim();

const refusal = (sentence: string, detail: string): Error =>
	new Error(detail.length === 0 ? sentence : `${sentence} ${causeOf(detail)}`);

export const createTunnelScript = (options: TunnelScriptOptions) => {
	const environment = scriptEnvironment(options);
	const missingVariables = ["WORK_HOST", "WORK_USER"].filter((name) => !(name in environment));
	const requireEnvironment = (): void => {
		if (missingVariables.length > 0) {
			throw new Error(`${missingVariables.join(" and ")} must be known for the tunnel script: set remoteHost/remoteUser on the tunnels station, or the Tend daemon's environment.`);
		}
	};
	const runOptions = (timeoutMs: number, source: string) => ({ timeoutMs, source, env: environment });

	const open = async (runner: ManagedCommandRunner, requested: number): Promise<TunnelOpened> => {
		const port = tunnelPort(requested);
		requireEnvironment();
		const result = await runner.run(openArgv(options.script, port), runOptions(OPEN_TIMEOUT_MS, "tunnels-open"));
		const detail = outputOf(result);
		if (result.exitCode !== 0 || !/\bup \(PID \d+\)/.test(result.stdout)) throw refusal(`The tunnel on :${port} did not come up.`, detail);
		return { port, url: urlOf(port), detail };
	};

	const close = async (runner: ManagedCommandRunner, requested: number): Promise<{ port: number; detail: string }> => {
		const port = tunnelPort(requested);
		const result = await runner.run(closeArgv(options.script, port), runOptions(STOP_TIMEOUT_MS, "tunnels-close"));
		const detail = outputOf(result);
		if (result.exitCode !== 0 && !/^No tunnel on /.test(detail)) throw refusal(`The tunnel on :${port} could not be stopped.`, detail);
		return { port, detail };
	};

	const list = async (runner: ManagedCommandRunner): Promise<Tunnel[]> => {
		requireEnvironment();
		const result = await runner.run(listArgv(options.script), runOptions(LIST_TIMEOUT_MS, "tunnels-list"));
		if (result.exitCode !== 0) throw new Error(`tunnel ls exited with status ${result.exitCode}. ${causeOf(result.stderr)}`.trim());
		return parseTunnelList(result.stdout);
	};

	return { open, close, list };
};

export type TunnelScript = ReturnType<typeof createTunnelScript>;
