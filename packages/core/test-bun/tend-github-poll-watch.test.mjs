import assert from "node:assert/strict";
import test from "node:test";

// Bun resolves .ts imports directly — no build step needed.
const { normalizeWatchedPrs, pollItemPrNumber, pollItemWatched } = await import("../src/tend-github-poll.ts");

// Opt-in PR watching: poll.watchedPrs as an ARRAY is the opt-in list ([] = none);
// absent/non-array = legacy watch-all.

test("pollItemPrNumber reads number/pr/id, numeric strings included", () => {
	assert.equal(pollItemPrNumber({ number: 2500 }), 2500);
	assert.equal(pollItemPrNumber({ pr: "31" }), 31);
	assert.equal(pollItemPrNumber({ id: 7 }), 7);
	assert.equal(pollItemPrNumber({ number: "abc" }), undefined);
	assert.equal(pollItemPrNumber({ number: 0 }), undefined);
	assert.equal(pollItemPrNumber({}), undefined);
});

test("normalizeWatchedPrs dedupes, sorts, drops junk; non-arrays mean no list", () => {
	assert.deepEqual(normalizeWatchedPrs([31, "7", 31, -2, "x", 2.5]), [7, 31]);
	assert.deepEqual(normalizeWatchedPrs([]), []);
	assert.equal(normalizeWatchedPrs(undefined), undefined);
	assert.equal(normalizeWatchedPrs("31"), undefined);
	assert.equal(normalizeWatchedPrs(null), undefined);
});

test("pollItemWatched: absent list watches all, [] watches none, list is exact", () => {
	const item = { number: 2500 };
	assert.equal(pollItemWatched(undefined, item), true, "no poll → watch-all");
	assert.equal(pollItemWatched({}, item), true, "no list → watch-all");
	assert.equal(pollItemWatched({ watchedPrs: [] }, item), false, "empty list → opt-in, none watched");
	assert.equal(pollItemWatched({ watchedPrs: [2500] }, item), true);
	assert.equal(pollItemWatched({ watchedPrs: [1] }, item), false);
	assert.equal(pollItemWatched({ watchedPrs: ["2500"] }, item), true, "string numbers normalize");
	// An item with no PR number is only watched in watch-all mode.
	assert.equal(pollItemWatched({}, { title: "no number" }), true);
	assert.equal(pollItemWatched({ watchedPrs: [1] }, { title: "no number" }), false);
});
