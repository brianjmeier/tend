import type { AgentProgram } from "tend";
import { piSessionFileOf, piTransport } from "tend/agents";
import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";

const MODEL_DISCOVERY_FILE = "litellm-models.js";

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
 * The daemon owns the session file's path and sets the child's cwd (the
 * conversation's `cwd` — a managed checkout); the shell command with no
 * installable argument uses exactly that directory's flake. A child that
 * cannot stand exits nonzero and the conversation records the exit note;
 * there is no interactive-shell fallback (conversations-everywhere D3).
 */
const shellPiAgentScript = (command: string): string => `set -u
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
  exec ${command} "$pi_bin" "$@" --workflow-profile tend --mode rpc --session "$session"
fi
export TEND_BIN="$tend_bin"
exec ${command} /bin/bash -c '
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
export TEND_PI_PARENT_PATH="$runtime_path"
export PATH="$TEND_BIN:$runtime_path"
session=$1
shift
exec pi "$@" --workflow-profile tend --mode rpc --session "$session"
' tend-shell-pi "$session" "$@"
`;

/** The agent program for a machine whose pi runs through a dev shell command. */
export const agentInShell = (command: string): AgentProgram => ({
	id: "pi",
	label: "Pi",
	/* The shell runs pi in RPC mode: pi's transport speaks to it. */
	transport: piTransport(),
	files: { [MODEL_DISCOVERY_FILE]: LITELLM_MODEL_DISCOVERY_SOURCE },
	command: ({ stateDir, resume, files }) => ({
		executable: "/bin/sh",
		args: ["-c", shellPiAgentScript(command), "tend-shell-pi", piSessionFileOf(stateDir, resume), files?.[MODEL_DISCOVERY_FILE] ?? ""],
	}),
});
