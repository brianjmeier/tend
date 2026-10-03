import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import type { AgentProgram } from "tend";
import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { stateRoot } from "./private-state";

export const MODEL_DISCOVERY_FILE = "litellm-models.js";
export const LITELLM_MODEL_DISCOVERY_SHA256 = createHash("sha256").update(LITELLM_MODEL_DISCOVERY_SOURCE).digest("hex");
export const DEV_SHELL_AVAILABILITY_NOTE = "Dev shell · executable unverified";

/**
 * Sets `enter` to the dev shell command where it can stand in the child's
 * cwd, else to nothing. nix looks for a flake up to the repository root.
 */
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

/**
 * A pi launch that loads the LiteLLM model-discovery extension. A recorded
 * session pins immutable source bytes: never launch its old key-fetching
 * extension even when the authored program has been updated.
 */
export const withPinnedModelDiscovery = (program: AgentProgram): AgentProgram => ({
	...program,
	command: (input) => {
		const extension = input.files?.[MODEL_DISCOVERY_FILE];
		if (extension === undefined || basename(extension) !== `${LITELLM_MODEL_DISCOVERY_SHA256}-${MODEL_DISCOVERY_FILE}`) {
			throw new Error("The session's Pi model extension is outdated; migrate its pinned launch file before reviving.");
		}
		if (input.environment === undefined) throw new Error("The model catalog needs the conversation's captured environment.");
		const launch = program.command(input);
		return { ...launch, env: { ...launch.env, TEND_LITELLM_CATALOG_CACHE: join(stateRoot(input.environment, "workers", "model-catalog"), "catalog.json") } };
	},
});

/**
 * A launch run inside the machine's dev shell, where the shell can stand.
 *
 * Two facts shape the script. The daemon fronts the child's PATH with its
 * adapter bin (Tend's CLI and pi's shim), and pi's shim refuses — exit 126 —
 * unless PATH is exactly `$TEND_BIN:$parent`; the dev shell rewrites PATH,
 * so the invariant is re-established inside the shell with the adapter bin
 * first and the shell's own absolute entries as the parent. Without an
 * adapter bin, the executable is resolved BEFORE the shell is entered,
 * because the dev shell's PATH may not carry where it is installed.
 *
 * A launch that names `TEND_PATH_FRONT` (Workers' supabase shim) keeps that
 * directory first: the dev shell may put its own CLIs ahead of anything the
 * launch PATH carried.
 */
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

/** Any program, reached through the machine's dev shell: it keeps its own
 *  transport, launch files, skills, transcript roots and environment; only
 *  its executable is reached through the shell. */
export const inShell = (program: AgentProgram, command: string): AgentProgram => {
	const discovery = program.modelDiscovery;
	const modelDiscovery: AgentProgram["modelDiscovery"] = discovery === undefined ? undefined : {
		...discovery,
		command: (input) => commandInShell(discovery.command(input), command),
	};
	return {
		...program,
		availabilityNote: DEV_SHELL_AVAILABILITY_NOTE,
		modelDiscovery,
		command: (input) => commandInShell(program.command(input), command),
	};
};
