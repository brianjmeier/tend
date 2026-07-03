import assert from "node:assert/strict";
import test from "node:test";

import { CREATURE_NAMES, isCreatureName, pickCreatureName } from "../packages/core/src/session-names.js";

test("creature pool is a non-trivial, unique, lowercase list", () => {
	assert.ok(CREATURE_NAMES.length >= 30, "expected a sizable creature pool");
	const set = new Set(CREATURE_NAMES);
	assert.equal(set.size, CREATURE_NAMES.length, "creature names must be unique");
	for (const name of CREATURE_NAMES) {
		assert.equal(name, name.toLowerCase(), `${name} must be lowercase`);
		assert.match(name, /^[a-z][a-z-]*$/, `${name} must be a plain slug`);
	}
});

test("isCreatureName recognizes placeholders and rejects refined names", () => {
	assert.equal(isCreatureName("griffin"), true);
	assert.equal(isCreatureName("  Griffin  "), true, "trims + case-insensitive");
	assert.equal(isCreatureName("rls-policy-review"), false);
	assert.equal(isCreatureName(""), false);
	assert.equal(isCreatureName(undefined), false);
	assert.equal(isCreatureName(42), false);
});

test("pickCreatureName avoids names already in use", () => {
	const used = CREATURE_NAMES.slice(0, CREATURE_NAMES.length - 1);
	const remaining = CREATURE_NAMES[CREATURE_NAMES.length - 1];
	// random() = 0 always picks the first free entry; only one is free here.
	const picked = pickCreatureName(used, () => 0);
	assert.equal(picked, remaining);
});

test("pickCreatureName is case-insensitive about used names", () => {
	const picked = pickCreatureName(["GRIFFIN"], () => 0);
	assert.notEqual(picked.toLowerCase(), "griffin");
	assert.ok(CREATURE_NAMES.includes(picked));
});

test("pickCreatureName falls back to a unique suffixed name when all are taken", () => {
	// Every creature used -> must produce a still-unique creature-<suffix> name.
	const picked = pickCreatureName(CREATURE_NAMES, () => 0.5);
	assert.match(picked, /^[a-z]+-\d{4}$/);
	assert.equal(isCreatureName(picked), false, "suffixed name is no longer a bare placeholder");
});

test("pickCreatureName tolerates a non-array used list", () => {
	const picked = pickCreatureName(undefined, () => 0);
	assert.equal(picked, CREATURE_NAMES[0]);
});
