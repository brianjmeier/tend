import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import type { AgentProgram, LaunchSkills } from "tend";
import { piSessionFileOf, piTransport } from "tend/agents";
import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";
import { stateRoot } from "./private-state";

const MODEL_DISCOVERY_FILE = "litellm-models.js";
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
 * The machine's one agent program: pi in RPC mode, inside the checkout's dev
 * shell — the same toolchain the terminal launcher used to enter, minus
 * everything that existed only because a pane was watching.
 *
 * Two facts shape the script. The daemon fronts the child's PATH with its
 * pi ADAPTER SHIM (that is how the Tend extension rides along), and the
 * shim refuses — exit 126 — unless PATH is exactly `$TEND_BIN:$parent`; the
 * dev shell rewrites PATH, so the invariant is re-established inside the
 * shell with the shim first and the shell's own absolute entries as the
 * parent, exactly the dance the terminal launcher did. Without a shim in
 * the environment, pi is resolved to an absolute path BEFORE the shell is
 * entered, because the dev shell's PATH will not carry an npm-global.
 *
 * A launch that names `TEND_PATH_FRONT` (Workers' supabase shim) keeps that
 * directory first: the dev shell may put its own CLIs ahead of anything the
 * launch PATH carried.
 *
 * The daemon owns the session file's path and sets the child's cwd (the
 * conversation's `cwd` — a managed checkout, or the daemon's own directory
 * when none was named); the shell command with no installable argument uses
 * that directory's flake. Where the shell cannot stand — its command is not
 * installed, or a nix shell has no flake in reach — the agent starts plainly
 * instead. A child that cannot stand exits nonzero and the conversation
 * records the exit note; there is no interactive-shell fallback
 * (conversations-everywhere D3).
 */
const shellPiAgentScript = (command: string): string => `set -u
${enterWhereTheShellStands(command)}
session=$1
extension=$2
shift 2
if [ -n "$extension" ]; then
  set -- --extension "$extension" "$@"
fi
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
  pi_bin=$(command -v pi || true)
  [ -n "$pi_bin" ] || pi_bin="$HOME/.npm-global/bin/pi"
  if [ ! -x "$pi_bin" ]; then
    printf '%s\\n' "pi is not installed where the shell agent can see it." >&2
    exit 127
  fi
  exec $enter "$pi_bin" "$@" --workflow-profile tend --mode rpc --session "$session"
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
  printf "%s\\n" "The dev shell left no usable PATH for the pi adapter." >&2
  exit 126
fi
if [ -n "\${TEND_PATH_FRONT-}" ]; then
  runtime_path="$TEND_PATH_FRONT:$runtime_path"
fi
export TEND_PI_PARENT_PATH="$runtime_path"
export PATH="$TEND_BIN:$runtime_path"
session=$1
shift
exec pi "$@" --workflow-profile tend --mode rpc --session "$session"
' tend-shell-pi "$session" "$@"
`;

/** The conversation's own skills, each a `--skill` folder for pi. */
const skillArgsOf = (skills: LaunchSkills | undefined): string[] =>
	skills === undefined ? [] : skills.names.flatMap((name) => ["--skill", join(skills.root, "skills", name)]);

/** The agent program for a machine whose pi runs through a dev shell command. */
export const agentInShell = (command: string): AgentProgram => ({
	id: "pi",
	label: "Pi",
	availabilityNote: DEV_SHELL_AVAILABILITY_NOTE,
	/* The shell runs pi in RPC mode: pi's transport speaks to it. */
	transport: piTransport(),
	files: { [MODEL_DISCOVERY_FILE]: LITELLM_MODEL_DISCOVERY_SOURCE },
	command: ({ stateDir, resume, files, environment, skills }) => {
		const extension = files?.[MODEL_DISCOVERY_FILE];
		/* A recorded session pins immutable source bytes. Never launch its old
		   key-fetching extension even when the authored program has been updated. */
		if (extension === undefined || basename(extension) !== `${LITELLM_MODEL_DISCOVERY_SHA256}-${MODEL_DISCOVERY_FILE}`) {
			throw new Error("The session's Pi model extension is outdated; migrate its pinned launch file before reviving.");
		}
		return {
			executable: "/bin/sh",
			args: ["-c", shellPiAgentScript(command), "tend-shell-pi", piSessionFileOf(stateDir, resume), extension, ...skillArgsOf(skills)],
			env: { TEND_LITELLM_CATALOG_CACHE: join(stateRoot(environment ?? process.env, "workers", "model-catalog"), "catalog.json") },
		};
	},
});

/** Peer sessions and no-session model discovery use the same dev shell. */
const peerCommandInShell = (launch: {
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
' tend-shell-peer "$@"
`, "tend-shell-peer", launch.executable, ...launch.args],
	...(launch.env === undefined ? {} : { env: { ...launch.env } }),
});

/** Run a shipped peer through the same authored dev shell as Pi. The peer
 * keeps its own transport, launch files, transcript roots and environment;
 * only the executable is reached through the shell. Inside it, restore
 * Tend's adapter bin ahead of the shell PATH so its CLI remains available. */
export const peerInShell = (agent: AgentProgram, command: string): AgentProgram => {
	const discovery = agent.modelDiscovery;
	const modelDiscovery: AgentProgram["modelDiscovery"] = discovery === undefined ? undefined : {
		...discovery,
		command: (input) => peerCommandInShell(discovery.command(input), command),
	};
	return {
		...agent,
		availabilityNote: DEV_SHELL_AVAILABILITY_NOTE,
		modelDiscovery,
		command: (input) => peerCommandInShell(agent.command(input), command),
	};
};
