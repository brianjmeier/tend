export const RUNS_HERE = 'exec /bin/sh -c "$command"';

export const standInSsh = (
  hosts: Readonly<Record<string, string>>,
): string => `#!/bin/sh
for word; do
  shift
  [ "$word" = "--" ] && break
  set -- "$@" "$word"
done
host="$1"
command="$2"
shift 2
case "$host" in
${Object.entries(hosts)
  .map(([host, does]) => `  ${host}) ${does} ;;`)
  .join("\n")}
  *) printf 'ssh: Could not resolve hostname %s\\n' "$host" >&2; exit 255 ;;
esac
`;
