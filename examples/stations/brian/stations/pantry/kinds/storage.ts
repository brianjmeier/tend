import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import type { StorageCompanion } from "../lib/pantry-protocol";
import { linesOf } from "../lib/text";
import { portBase } from "./supabase";

export type { StorageCompanion } from "../lib/pantry-protocol";

const STORAGE_PORT_OFFSET = 99;
const COMPOSE_PROJECT_LABEL = "com.docker.compose.project";
const STORAGE_PROJECT = /^pantry-.+-gcs$/;
const UP_MS = 5 * 60_000;
const DOWN_MS = 2 * 60_000;

export const storageProjectOf = (instance: string): string => `pantry-${instance}-gcs`;
export const storagePortOf = (block: number): number => portBase(block) + STORAGE_PORT_OFFSET;
export const storageUrlOf = (port: number): string => `http://127.0.0.1:${port}`;

const advertisedOf = (companion: StorageCompanion, hostPort: number): string => {
	if (companion.advertise === undefined) return "";
	const host = `127.0.0.1:${hostPort}`;
	const command = companion.advertise.command.map((part) => part.replaceAll("{url}", storageUrlOf(hostPort)).replaceAll("{host}", host));
	return `  ${JSON.stringify(companion.advertise.service)}:\n    command: !override ${JSON.stringify(command)}\n`;
};

export const storageOverrideOf = (companion: StorageCompanion, hostPort: number): string =>
	`services:\n  ${JSON.stringify(companion.service)}:\n    ports: !override\n      - "127.0.0.1:${hostPort}:${companion.port}"\n${advertisedOf(companion, hostPort)}`;

export const storageProjectsOf = (listed: string): Set<string> => new Set(linesOf(listed).map((line) => line.trim()).filter((project) => STORAGE_PROJECT.test(project)));

export type StorageDriver = {
	up(project: string, workdir: string, companion: StorageCompanion, hostPort: number): Promise<void>;
	down(project: string): Promise<void>;
	running(): Promise<ReadonlySet<string>>;
};

export const createStorageDriver = (runner: ManagedCommandRunner): StorageDriver => {
	const compose = (project: string, argv: readonly string[], timeoutMs: number) =>
		runChecked(runner, ["docker", "compose", "-p", project, ...argv], { timeoutMs, source: "pantry.storage" });
	return {
		up: async (project, workdir, companion, hostPort) => {
			const override = join(workdir, "storage.compose.yml");
			await rm(override, { force: true });
			await writeFile(override, storageOverrideOf(companion, hostPort), { mode: 0o600, flag: "wx" });
			await compose(project, ["-f", companion.compose, "-f", override, "up", "-d", companion.service], UP_MS);
		},
		down: async (project) => {
			await compose(project, ["down", "-v", "--remove-orphans"], DOWN_MS);
		},
		running: async () => {
			const projectsIn = (argv: readonly string[]) => runChecked(runner, ["docker", ...argv, "--filter", `label=${COMPOSE_PROJECT_LABEL}`, "--format", `{{.Label "${COMPOSE_PROJECT_LABEL}"}}`], { source: "pantry.storage" });
			const [containers, networks] = await Promise.all([projectsIn(["ps", "-a"]), projectsIn(["network", "ls"])]);
			return storageProjectsOf(`${containers}\n${networks}`);
		},
	};
};
