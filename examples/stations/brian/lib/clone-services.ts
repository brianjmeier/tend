/* What a Worker started in its clone and left running outside its process
   group: Docker containers that bind-mount something inside the slot. Each
   one's Compose project (the Supabase CLI labels its own the same way) goes
   whole — containers, volumes, network — so nothing re-creates a mount
   point in a clone that is about to be removed. */
import { runChecked, type ManagedCommandRunner } from "./managed-command";

const PROJECT_LABELS = ["com.docker.compose.project", "com.supabase.cli.project"] as const;

type Inspected = { Id: string; Mounts?: { Source?: string }[] | null; Config?: { Labels?: Record<string, string> | null } | null };

const words = (stdout: string): string[] => stdout.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);

const containerIds = async (runner: ManagedCommandRunner): Promise<string[]> => {
	try {
		const listed = await runner.run(["docker", "ps", "-aq"], { source: "workers.clone-services" });
		return listed.exitCode === 0 ? words(listed.stdout) : [];
	} catch {
		return [];
	}
};

/** Takes down what runs in `directory`; answers the projects (or bare
 *  container ids) it removed. */
export const releaseServicesIn = async (runner: ManagedCommandRunner, directory: string): Promise<string[]> => {
	const ids = await containerIds(runner);
	if (ids.length === 0) return [];
	const docker = (...argv: string[]) => runChecked(runner, ["docker", ...argv], { source: "workers.clone-services" });
	const inspected = JSON.parse(await docker("inspect", ...ids)) as Inspected[];
	const projectOf = (container: Inspected): string | undefined => container.Config?.Labels?.[PROJECT_LABELS[0]] ?? container.Config?.Labels?.[PROJECT_LABELS[1]];
	const inside = (container: Inspected): boolean =>
		(container.Mounts ?? []).some((mount) => mount.Source === directory || mount.Source?.startsWith(`${directory}/`) === true);
	const touching = inspected.filter(inside);
	const projects = [...new Set(touching.map(projectOf).filter((project): project is string => project !== undefined))];
	const loose = touching.filter((container) => projectOf(container) === undefined).map((container) => container.Id);
	for (const project of projects) {
		await docker("rm", "-f", ...inspected.filter((container) => projectOf(container) === project).map((container) => container.Id));
		for (const kind of ["volume", "network"] as const) {
			const labelled = new Set<string>();
			for (const label of PROJECT_LABELS) for (const name of words(await docker(kind, "ls", "-q", "--filter", `label=${label}=${project}`))) labelled.add(name);
			if (labelled.size > 0) await docker(kind, "rm", ...labelled);
		}
	}
	if (loose.length > 0) await docker("rm", "-f", ...loose);
	return [...projects, ...loose];
};
