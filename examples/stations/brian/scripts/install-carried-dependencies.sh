#!/bin/sh
set -u
slot="${TEND_CARRY_SLOT:?TEND_CARRY_SLOT names the carried slot}"
failed=0

for directory in pi/agent/extensions pi/tools; do
	lock="$slot/$directory/bun.lock"
	installed="$slot/$directory/node_modules/.tend-carry-bun.lock"
	[ -f "$lock" ] || continue
	cmp -s "$lock" "$installed" && continue
	if (cd "$slot/$directory" && bun install --frozen-lockfile); then
		cp "$lock" "$installed" || failed=1
	else
		echo "bun install --frozen-lockfile failed in $directory" >&2
		failed=1
	fi
done

exit "$failed"
