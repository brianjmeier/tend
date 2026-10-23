#!/bin/sh
set -u
slot="${TEND_CARRY_SLOT:?TEND_CARRY_SLOT names the carried slot}"
failed=0

state="${XDG_STATE_HOME:-$HOME/.local/state}/tend"

move_aside() {
	case "$1" in "$HOME"/*) kept="$state/pre-carry/${1#"$HOME"/}" ;; *) kept="$state/pre-carry/${1#/}" ;; esac
	if [ -e "$kept" ] || [ -L "$kept" ]; then
		n=2
		while [ -e "$kept.$n" ] || [ -L "$kept.$n" ]; do n=$((n + 1)); done
		kept="$kept.$n"
	fi
	mkdir -p "$(dirname "$kept")" && mv "$1" "$kept" && echo "moved $1 to $kept to link it to the carried setup" >&2
}

keep_machine_lessons() {
	[ -f "$2" ] && [ ! -L "$2" ] && [ -f "$1" ] || return 0
	[ -s "$1" ] && [ -n "$(tail -c 1 "$1")" ] && echo >> "$1"
	grep -vxF -f "$1" "$2" >> "$1" || true
}

home_real="$(cd "$HOME" && pwd -P)"
left_alone=""

shown() {
	case "$1" in "$home_real"/*) echo "~/${1#"$home_real"/}" ;; "$HOME"/*) echo "~/${1#"$HOME"/}" ;; *) echo "$1" ;; esac
}

checkout_of() {
	dir="$1"
	while [ ! -d "$dir" ]; do dir="$(dirname "$dir")"; done
	dir="$(cd "$dir" && pwd -P)" || return 1
	[ "$(git -C "$dir" rev-parse --is-inside-work-tree 2>/dev/null)" = true ] && git -C "$dir" rev-parse --show-toplevel
}

leave_alone() {
	rest="${2#"$HOME"/}"
	case "$rest" in "$2") top="$2" ;; *) top="$HOME/${rest%%/*}" ;; esac
	echo "$(shown "$2") is inside the git checkout $(shown "$1"); Tend leaves it alone. Point $(shown "$top") at a plain folder to use the carried setup." >&2
	failed=1
}

for root in "$HOME/.pi" "$HOME/.claude"; do
	if [ -L "$root" ] && repo="$(checkout_of "$root/")"; then
		leave_alone "$repo" "$root"
		left_alone="$left_alone $root"
	fi
done

under_left_alone() {
	for root in $left_alone; do
		case "$1" in "$root"/*) return 0 ;; esac
	done
	return 1
}

link() {
	under_left_alone "$2" && return
	[ "$1" -ef "$2" ] && [ ! -L "$2" ] && return
	if repo="$(checkout_of "$(dirname "$2")")"; then
		leave_alone "$repo" "$2"
		return
	fi
	if [ -e "$2" ] && [ ! -L "$2" ]; then
		move_aside "$2" || { failed=1; return; }
	fi
	mkdir -p "$(dirname "$2")" && ln -sfn "$1" "$2" || failed=1
}

unlink_gone() {
	for entry in "$1"/*; do
		if [ -L "$entry" ] && { [ ! -e "$entry" ] || { [ -d "$entry" ] && [ ! -e "$entry/SKILL.md" ]; }; }; then
			case "$(readlink "$entry")" in "$slot"/*) rm "$entry" || failed=1 ;; esac
		fi
	done
}

for entry in AGENTS.md AGENTS.tend.md mcp.json model-profiles.json models.json permissions.json settings.json agents context extensions prompts skills themes; do
	[ -e "$slot/pi/agent/$entry" ] && link "$slot/pi/agent/$entry" "$HOME/.pi/agent/$entry"
done
[ -d "$slot/pi/tools" ] && link "$slot/pi/tools" "$HOME/.pi/tools"
[ -f "$slot/pi/lessons.md" ] && keep_machine_lessons "$slot/pi/lessons.md" "$HOME/.pi/lessons.md" && link "$slot/pi/lessons.md" "$HOME/.pi/lessons.md"

[ -f "$slot/claude-code/CLAUDE.md" ] && link "$slot/claude-code/CLAUDE.md" "$HOME/.claude/CLAUDE.md"
for kind in skills agents; do
	under_left_alone "$HOME/.claude/$kind" || unlink_gone "$HOME/.claude/$kind"
	for entry in "$slot/claude-code/.claude/$kind"/*; do
		{ [ -f "$entry" ] || [ -e "$entry/SKILL.md" ]; } && link "$entry" "$HOME/.claude/$kind/$(basename "$entry")"
	done
done
for entry in "$slot/pi/agent/skills"/*; do
	[ -e "$entry/SKILL.md" ] && [ ! -e "$slot/claude-code/.claude/skills/$(basename "$entry")" ] && link "$entry" "$HOME/.claude/skills/$(basename "$entry")"
done

[ -f "$slot/tools/video-demo/video-demo.mjs" ] && link "$slot/tools/video-demo/video-demo.mjs" "$HOME/.local/bin/video-demo"
# video-demo replaced video-demo-scaffold: drop a link an earlier bootstrap made to it.
case "$(readlink "$HOME/.local/bin/video-demo-scaffold" 2>/dev/null)" in *video-demo-scaffold.mjs) rm "$HOME/.local/bin/video-demo-scaffold" || failed=1 ;; esac

slot_name="$(basename "$slot")"
station="$(basename "$(dirname "$slot")")"
link "$slot" "$state/carried/$station/$slot_name"

exit "$failed"
