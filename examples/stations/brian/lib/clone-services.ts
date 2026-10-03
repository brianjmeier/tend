import { runChecked, type ManagedCommandRunner } from "./managed-command";

const PROJECT_LABELS = ["com.docker.compose.project", "com.supabase.cli.project"] as const;

type Inspected = {
	Id: string;
	Mounts?: { Type?: string; Source?: string }[] | null;
	Config?: { Labels?: Record<string, string> | null } | null;
};

const words = (stdout: string): string[] => stdout.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);

const isWithin = (path: string, directory: string): boolean => path === directory || path.startsWith(`${directory}/`);

const binds = (container: Inspected): string[] =>
	(container.Mounts ?? []).flatMap((mount) => (mount.Type === "bind" && mount.Source !== undefined ? [mount.Source] : []));

const projectOf = (container: Inspected): string | undefined =>
	container.Config?.Labels?.[PROJECT_LABELS[0]] ?? container.Config?.Labels?.[PROJECT_LABELS[1]];

const inspectAll = async (runner: ManagedCommandRunner): Promise<Inspected[]> => {
	try {
		const listed = await runner.run(["docker", "ps", "-aq"], { source: "workers.clone-services" });
		const ids = listed.exitCode === 0 ? words(listed.stdout) : [];
		if (ids.length === 0) return [];
		const inspected = await runner.run(["docker", "inspect", ...ids], { source: "workers.clone-services" });
		return inspected.stdout.trim().length === 0 ? [] : (JSON.parse(inspected.stdout) as Inspected[]);
	} catch {
		return [];
	}
};

const dockerOf = (runner: ManagedCommandRunner) => (...argv: string[]) =>
	runChecked(runner, ["docker", ...argv], { source: "workers.clone-services" });

export const stopServicesIn = async (
	runner: ManagedCommandRunner,
	directory: string,
	home: string,
): Promise<{ stopped: string[]; dataOf: string[] }> => {
	const inspected = await inspectAll(runner);
	const docker = dockerOf(runner);
	const touches = (container: Inspected): boolean => binds(container).some((source) => isWithin(source, directory));
	const reachesElsewhere = (container: Inspected): boolean =>
		binds(container).some((source) => isWithin(source, home) && !isWithin(source, directory));
	const touching = inspected.filter(touches);
	const stopped: string[] = [];
	const dataOf: string[] = [];
	for (const project of [...new Set(touching.map(projectOf).filter((each): each is string => each !== undefined))]) {
		const members = inspected.filter((container) => projectOf(container) === project);
		const isOwned = !members.some(reachesElsewhere);
		const going = isOwned ? members : members.filter(touches);
		await docker("rm", "-f", ...going.map((container) => container.Id));
		if (going.length === members.length) dataOf.push(project);
		stopped.push(...(isOwned ? [project] : going.map((container) => container.Id)));
	}
	const loose = touching.filter((container) => projectOf(container) === undefined).map((container) => container.Id);
	if (loose.length > 0) await docker("rm", "-f", ...loose);
	return { stopped: [...stopped, ...loose], dataOf };
};

export const dropServiceData = async (runner: ManagedCommandRunner, projects: readonly string[]): Promise<void> => {
	const docker = dockerOf(runner);
	for (const project of projects) {
		for (const kind of ["volume", "network"] as const) {
			const labelled = new Set<string>();
			for (const label of PROJECT_LABELS) for (const name of words(await docker(kind, "ls", "-q", "--filter", `label=${label}=${project}`))) labelled.add(name);
			if (labelled.size > 0) await docker(kind, "rm", ...labelled);
		}
	}
};