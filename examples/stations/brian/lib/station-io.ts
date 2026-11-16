import { randomUUID } from "node:crypto";
import type { KitTimers } from "tend/kit";
import { createGitHubCommandService, GITHUB_CONCURRENCY, type GitHubCommandEvent, type GitHubLine } from "./github-service";
import { createGitHubTelemetry } from "./github-telemetry";
import { createManagedCommandRunner, type CommandDefaults, type CommandIo, type ManagedCommandHost, type ManagedCommandRunner, type ManagedRequests } from "./managed-command";
import * as tendSdk from "tend";
import type { Tend } from "tend";
import { createWorkspaceStorage, type WorkspaceStorage } from "./workspace-storage";

export type StationIo = {
	readonly clock: KitTimers;
	readonly environment: Readonly<Record<string, string | undefined>>;
	readonly fetch: typeof globalThis.fetch;
	readonly processes: Pick<CommandIo, "spawn" | "signal"> & { readonly pid: number; readonly platform: string; readonly arch: string };
	readonly newId: () => string;
	readonly workspaceStorage: WorkspaceStorage;
	readonly githubLine: (since: number) => GitHubLine | null;
	readonly stationAsks: boolean;
	wait(ms: number, signal?: AbortSignal): Promise<void>;
	commands(tend: ManagedCommandHost & ManagedRequests, defaults?: CommandDefaults): ManagedCommandRunner;
};

export const createStationIo = (ports: {
	clock: KitTimers;
	environment: Readonly<Record<string, string | undefined>>;
	fetch: typeof globalThis.fetch;
	newId: () => string;
	workspaceStorage: WorkspaceStorage;
	spawn: typeof Bun.spawn;
	signal: typeof process.kill;
	pid: number;
	platform: string;
	arch: string;
	recordGitHub: (event: GitHubCommandEvent) => void;
	stationAsks: boolean;
}): StationIo => {
	const configured = Number(ports.environment.TEND_GITHUB_CONCURRENCY);
	const concurrency = Number.isSafeInteger(configured) && configured > 0 ? configured : GITHUB_CONCURRENCY;
	const wait: StationIo["wait"] = (ms, signal) => new Promise<void>(resolve => {
		if (signal?.aborted) { resolve(); return; }
		const done = () => { ports.clock.clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); };
		const timer = ports.clock.setTimeout(done, ms);
		signal?.addEventListener("abort", done, { once: true });
	});
	const github = createGitHubCommandService({ now: ports.clock.now, requestId: ports.newId, pid: ports.pid, record: ports.recordGitHub, concurrency });
	return {
		clock: ports.clock,
		environment: ports.environment,
		fetch: ports.fetch,
		processes: { spawn: ports.spawn, signal: ports.signal, pid: ports.pid, platform: ports.platform, arch: ports.arch },
		newId: ports.newId,
		workspaceStorage: ports.workspaceStorage,
		githubLine: github.line,
		stationAsks: ports.stationAsks,
		wait,
		commands: (tend, defaults) => createManagedCommandRunner(tend, { ...ports, github, wait }, defaults),
	};
};

export const realStationIo = (environment: Readonly<Record<string, string | undefined>>): StationIo => createStationIo({
	clock: {
		now: Date.now,
		setTimeout: (callback, ms) => setTimeout(callback, ms),
		clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
	},
	environment,
	fetch,
	newId: randomUUID,
	workspaceStorage: createWorkspaceStorage(randomUUID, Date.now),
	spawn: Bun.spawn,
	signal: process.kill,
	pid: process.pid,
	platform: process.platform,
	arch: process.arch,
	recordGitHub: createGitHubTelemetry({ environment }).record,
	stationAsks: Reflect.get(tendSdk, "STATION_ASK_ANSWERS") !== undefined,
});
