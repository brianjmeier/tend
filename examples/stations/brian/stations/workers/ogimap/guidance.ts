/** How readily a Worker reaches for Ogimap: never on its own, offering it, or moving a
 *  change there once it is scoped. The person can always ask for it by name. */
export const OGIMAP_MODES = ["off", "ask", "auto"] as const;
export type OgimapMode = (typeof OGIMAP_MODES)[number];
export const OGIMAP_DEFAULT: OgimapMode = "ask";

export const ogimapModeOf = (word: string | undefined): OgimapMode | undefined => {
	const mode = word?.trim().toLowerCase() || OGIMAP_DEFAULT;
	return (OGIMAP_MODES as readonly string[]).includes(mode) ? (mode as OgimapMode) : undefined;
};

const SHAPE = `A change's shape matters when it moves responsibility between modules, adds or
rewires a flow between parts, changes a data model or an algorithm, or touches more
than a couple of functions. A fix inside one function, a rename, a dependency bump or a
test-only change does not need a map: just do it.`;

const WHEN: Readonly<Record<Exclude<OgimapMode, "off">, string>> = {
	ask: `Before you change code for such a change, offer the map in one line ("Shape this
on a map first, in Ogimap?") and wait. Use Ogimap when the person says yes or asks for
it; otherwise carry on as usual.`,
	auto: `For such a change, use Ogimap without asking first: say in one line that you
are scoping it for a map, and go. If the person says not to, don't.`,
};

/** The Worker's skill for the setting's mode; none when it is off. */
export const ogimapGuidance = (mode: OgimapMode): string | null =>
	mode === "off"
		? null
		: `---
name: worker-ogimap
description: Use when the person asks for a code change whose shape matters (architecture, a flow between parts, a data model, an algorithm), before you change any code; or when they ask how a part of the code works and want a map of it to come back to.
---

Ogimap lets the person change code by editing a flow map of it (boxes of
pseudocode, arrows between them) instead of chatting. ${SHAPE}

${WHEN[mode]}

To use it: scope the task here first, reading only. Change nothing yet. Ask
only what the code can't tell you, at most two questions a reply, each with
the answer you'd pick. When nothing important is open, call ogimapStart with
the title, the person's prompt and a brief, then take the Ogimap turns
Workers hands you.

## A map to understand code, not to change it

When the person asks how something already works ("explain the backfill",
"what does this reuse?") and wants something to come back to, offer an
as-is map. Ogimap commits its map where it runs, so run it from a fresh
Worker in a new worktree off origin/main, on a scratch branch named for the
topic, and push nothing. The brief says to draw the code as it is: every
box is built, its pseudocode is the real code with file:line on main, and
code that is only on a PR is drawn and labelled so. An open decision goes
on its box as another way, not as a plan to build. Draw it, say in a few
lines what is on it, and wait: build only when the person edits a box and
hands it over. The map stays on that branch; starting Ogimap there again
reopens it, and boxes whose code changed since say "code changed".
`;
