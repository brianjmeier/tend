import type { AgentProgram } from "tend";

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

export const inAgentShell = (argv: readonly string[], command: string | null): readonly string[] => ["/bin/sh", "-c", `set -u
${command === null ? "enter=" : enterWhereTheShellStands(command)}
enter_and_exec() {
  if [ -n "$enter" ]; then exec $enter "$@"; fi
  case "\${SHELL-}" in
    /*/bash|/*/zsh|/*/sh|/*/dash|/*/ksh) if [ -x "$SHELL" ]; then exec "$SHELL" -lc 'exec "$@"' tend-login "$@"; fi ;;
  esac
  exec "$@"
}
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
  enter_and_exec "$@"
fi
export TEND_BIN="$tend_bin"
enter_and_exec /bin/bash -c '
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
`, "tend-shell", ...argv];

const commandInShell = (launch: {
	readonly executable: string;
	readonly args: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
}, command: string) => {
	const [executable, ...args] = inAgentShell([launch.executable, ...launch.args], command);
	return { executable: executable!, args, ...(launch.env === undefined ? {} : { env: { ...launch.env } }) };
};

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
