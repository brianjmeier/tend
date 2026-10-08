import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import type { AgentProgram } from "tend";
import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { stateRoot } from "./private-state";

export const MODEL_DISCOVERY_FILE = "litellm-models.js";
export const LITELLM_MODEL_DISCOVERY_SHA256 = createHash("sha256").update(LITELLM_MODEL_DISCOVERY_SOURCE).digest("hex");
const LAUNCHABLE_DISCOVERY_SHA256 = new Set([LITELLM_MODEL_DISCOVERY_SHA256, "a8f84feebd4dc450f2b5977336c41283d15b903e5ad91167e3c7f5d751b43b1d"]);
export const DEV_SHELL_AVAILABILITY_NOTE = "Dev shell · executable unverified";

const enterWhereTheShellStands = (command: string): string => {
	const executable = command.trim().split(/\s+/)[0] ?? "";
	const stands = executable !== "nix" ? `enter=${JSON.stringify(command)}` : `dir=$(pwd -P)
  while :; do
    if [ -e "$dir/flake.nix" ]; then enter=${JSON.stringify(command)}; break; fi
    if [ -e "$dir/.git" ] || [ "$dir" = / ]; then break; fi
    dir=$(dirname "$dir")
  done`;
	return `enter=
if command -v ${executable} >/dev/null 2>&1; then
  ${stands}
fi`;
};

const pinnedModelCommand = <Command extends { readonly env?: Readonly<Record<string, string>> }>(
	input: Pick<Parameters<AgentProgram["command"]>[0], "files" | "environment">,
	build: () => Command,
) => {
	const extension = input.files?.[MODEL_DISCOVERY_FILE];
	const pinned = extension === undefined ? "" : basename(extension);
	if (!pinned.endsWith(`-${MODEL_DISCOVERY_FILE}`) || !LAUNCHABLE_DISCOVERY_SHA256.has(pinned.slice(0, -`-${MODEL_DISCOVERY_FILE}`.length))) {
		throw new Error("The session's Pi model extension is outdated; migrate its pinned launch file before reviving.");
	}
	if (input.environment === undefined) throw new Error("The model catalog needs the captured launch environment.");
	const launch = build();
	return { ...launch, env: { ...launch.env, TEND_LITELLM_CATALOG_CACHE: join(stateRoot(input.environment, "workers", "model-catalog"), "catalog.json") } };
};

export const withPinnedModelDiscovery = (program: AgentProgram): AgentProgram => {
	const discovery = program.modelDiscovery;
	return {
		...program,
		command: (input) => pinnedModelCommand(input, () => program.command(input)),
		...(discovery === undefined ? {} : { modelDiscovery: {
			...discovery,
			command: (input: Parameters<typeof discovery.command>[0]) => pinnedModelCommand(input, () => discovery.command(input)),
		} }),
	};
};

const commandInShell = (launch: {
	readonly executable: string;
	readonly args: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
}, command: string) => ({
	executable: "/bin/sh",
	args: ["-c", `set -u
${enterWhereTheShellStands(command)}
parent=\${TEND_PI_PARENT_PATH-}
tend_bin=
if [ -n "$parent" ]; then
  suffix=:$parent
  case "$PATH" in
    *"$suffix") tend_bin=\${PATH%"$suffix"} ;;
  esac
  case "$tend_bin" in
    /*) case "$tend_bin" in *:*) tend_bin= ;; esac ;;
    *) tend_bin= ;;
  esac
fi
if [ -z "$tend_bin" ]; then
  case "$1" in
    */*) ;;
    *) resolved=$(command -v "$1" || true); if [ -n "$resolved" ]; then shift; set -- "$resolved" "$@"; fi ;;
  esac
  exec $enter "$@"
fi
export TEND_BIN="$tend_bin"
exec $enter /bin/bash -c '
runtime_path=
IFS=: read -r -a entries <<< "$PATH"
for entry in "\${entries[@]}"; do
  [ "$entry" = "$TEND_BIN" ] && continue
  case "$entry" in
    /*) runtime_path="\${runtime_path:+$runtime_path:}$entry" ;;
  esac
done
if [ -z "$runtime_path" ]; then
  printf "%s\\n" "The dev shell left no usable PATH for the agent." >&2
  exit 126
fi
if [ -n "\${TEND_PATH_FRONT-}" ]; then
  runtime_path="$TEND_PATH_FRONT:$runtime_path"
fi
export TEND_PI_PARENT_PATH="$runtime_path"
export PATH="$TEND_BIN:$runtime_path"
exec "$@"
' tend-shell "$@"
`, "tend-shell", launch.executable, ...launch.args],
	...(launch.env === undefined ? {} : { env: { ...launch.env } }),
});

type ShellLaunch = Parameters<typeof commandInShell>[0];

const VERTEX_ENV = [
	"CLAUDE_CODE_USE_VERTEX",
	"ANTHROPIC_VERTEX_PROJECT_ID",
	"CLOUD_ML_REGION",
	"GOOGLE_CLOUD_PROJECT",
	"VERTEX_LOCATION",
] as const;

const withoutVertex = (launch: ShellLaunch): ShellLaunch => ({
	...launch,
	executable: "/usr/bin/env",
	args: [...VERTEX_ENV.flatMap((name) => ["-u", name]), launch.executable, ...launch.args],
});

export const inShell = (program: AgentProgram, command: string): AgentProgram => {
	const discovery = program.modelDiscovery;
	const launchInShell = (launch: ShellLaunch) =>
		commandInShell(program.id === "claude-code" ? withoutVertex(launch) : launch, command);
	const modelDiscovery: AgentProgram["modelDiscovery"] = discovery === undefined ? undefined : {
		...discovery,
		command: (input) => launchInShell(discovery.command(input)),
	};
	return {
		...program,
		availabilityNote: DEV_SHELL_AVAILABILITY_NOTE,
		modelDiscovery,
		command: (input) => launchInShell(program.command(input)),
	};
};
