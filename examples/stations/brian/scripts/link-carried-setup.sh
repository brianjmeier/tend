#!/bin/sh
set -u
slot="${TEND_CARRY_SLOT:?TEND_CARRY_SLOT names the carried slot}"
failed=0

link() {
	if [ -e "$2" ] && [ ! -L "$2" ]; then
		if [ -d "$2" ]; then kind=directory; else kind=file; fi
		echo "$2 is a real $kind; move it aside to link it to $1" >&2
		failed=1
		return
	fi
	mkdir -p "$(dirname "$2")" && ln -sfn "$1" "$2" || failed=1
}

unlink_gone() {
	for entry in "$1"/*; do
		if [ -L "$entry" ] && [ ! -e "$entry" ]; then
			case "$(readlink "$entry")" in "$slot"/*) rm "$entry" || failed=1 ;; esac
		fi
	done
}

for entry in AGENTS.md AGENTS.tend.md mcp.json model-profiles.json models.json permissions.json settings.json agents context extensions prompts skills themes; do
	[ -e "$slot/pi/agent/$entry" ] && link "$slot/pi/agent/$entry" "$HOME/.pi/agent/$entry"
done
[ -d "$slot/pi/tools" ] && link "$slot/pi/tools" "$HOME/.pi/tools"
[ -f "$slot/pi/lessons.md" ] && link "$slot/pi/lessons.md" "$HOME/.pi/lessons.md"

[ -f "$slot/claude-code/CLAUDE.md" ] && link "$slot/claude-code/CLAUDE.md" "$HOME/.claude/CLAUDE.md"
for kind in skills agents; do
	unlink_gone "$HOME/.claude/$kind"
	for entry in "$slot/claude-code/.claude/$kind"/*; do
		[ -e "$entry" ] && [ ! -L "$entry" ] && link "$entry" "$HOME/.claude/$kind/$(basename "$entry")"
	done
done
for entry in "$slot/pi/agent/skills"/*; do
	[ -d "$entry" ] && [ ! -e "$slot/claude-code/.claude/skills/$(basename "$entry")" ] && link "$entry" "$HOME/.claude/skills/$(basename "$entry")"
done

slot_name="$(basename "$slot")"
station="$(basename "$(dirname "$slot")")"
link "$slot" "${XDG_STATE_HOME:-$HOME/.local/state}/tend/carried/$station/$slot_name"

exit "$failed"
