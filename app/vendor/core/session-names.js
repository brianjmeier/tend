// session-names.js
//
// The pool of automatic, placeholder session names. Every session is born with a
// name so the board never shows a bare slug; when a session later gains naming
// context (a prompt, a PR) the renderer upgrades the placeholder to a real,
// gemma-generated name (see app/main.js upgradeSessionNames). Membership in this
// list is the "this is still a placeholder, safe to upgrade" signal — so the
// upgrade pass only ever replaces a name we assigned, never one the model
// already refined.
//
// Curated mythological creatures from across traditions. Pure data + two tiny
// helpers, exported for reuse and unit-tested under node (see
// src/session-names.test.mjs). No DOM, no imports — usable from the renderer and
// from tests alike.

export const CREATURE_NAMES = Object.freeze([
	"griffin",
	"phoenix",
	"chimera",
	"hydra",
	"kraken",
	"basilisk",
	"manticore",
	"pegasus",
	"cerberus",
	"minotaur",
	"sphinx",
	"cyclops",
	"wyvern",
	"valkyrie",
	"banshee",
	"kelpie",
	"selkie",
	"golem",
	"djinn",
	"naga",
	"garuda",
	"qilin",
	"kitsune",
	"tengu",
	"oni",
	"yeti",
	"wendigo",
	"thunderbird",
	"leviathan",
	"behemoth",
	"roc",
	"siren",
	"nymph",
	"satyr",
	"centaur",
	"gorgon",
	"salamander",
	"unicorn",
	"dryad",
	"fenrir",
]);

const CREATURE_SET = new Set(CREATURE_NAMES);

// Whether a name is one of our placeholders — i.e. still safe to auto-upgrade.
// Case-insensitive; any non-string is treated as "not a placeholder".
export function isCreatureName(name) {
	return typeof name === "string" && CREATURE_SET.has(name.trim().toLowerCase());
}

// Pick a creature name not already in `usedNames`. When every creature is taken,
// fall back to a still-unique `creature-<suffix>` so creation never blocks on a
// name collision. `random` is injectable for deterministic tests.
export function pickCreatureName(usedNames = [], random = Math.random) {
	const used = new Set(
		(Array.isArray(usedNames) ? usedNames : [])
			.filter((value) => typeof value === "string")
			.map((value) => value.trim().toLowerCase()),
	);
	const free = CREATURE_NAMES.filter((name) => !used.has(name));
	const pool = free.length > 0 ? free : CREATURE_NAMES;
	const base = pool[Math.floor(random() * pool.length)] ?? CREATURE_NAMES[0];
	if (free.length > 0) return base;
	// All creatures are taken — disambiguate with a short suffix until unique.
	for (let attempt = 0; attempt < 10000; attempt += 1) {
		const suffix = Math.floor(random() * 9000) + 1000;
		const candidate = `${base}-${suffix}`;
		if (!used.has(candidate)) return candidate;
	}
	return `${base}-${Date.now()}`;
}
