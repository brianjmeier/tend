import { expect, test } from "bun:test";

import { readReviewerAnswer } from "./reviewer-answers";

const ALAN = { login: "alanpog", name: "Alan Pogorelov" };
const WILL = { login: "wsmith", name: "Will Smith" };
const TARUN_AND_ALAN = ["REDDITARUN", "alanpog"];

test("an everyday word that is someone's first name adds nobody; only a capitalized name or an exact login does", () => {
	expect(readReviewerAnswer("yes, will do", ["REDDITARUN"], [4107], [WILL]).chosen).toEqual(["REDDITARUN"]);
	expect(readReviewerAnswer("Yes, and Will too", ["REDDITARUN"], [4107], [WILL]).chosen).toEqual(["REDDITARUN", "wsmith"]);
	expect(readReviewerAnswer("yes, add @wsmith", ["REDDITARUN"], [4107], [WILL]).chosen).toEqual(["REDDITARUN", "wsmith"]);
});

test("an answer that holds a refusal anywhere chooses nobody", () => {
	for (const said of ["Yes, but not now", "Don't request them", "Yes... never mind", "Nope", "Nah", "Skip it", "Wait until Monday", "Yes, later", "Not yet"]) {
		expect(readReviewerAnswer(said, TARUN_AND_ALAN, [4107], [ALAN]).chosen).toEqual([]);
	}
});

test("an answer naming some of the question's PRs counts only for those, and “not #N” leaves N out", () => {
	expect(readReviewerAnswer("Yes for #4107", TARUN_AND_ALAN, [4107, 4101, 4106], []).prs).toEqual([4107]);
	expect(readReviewerAnswer("Yes, not #4101", TARUN_AND_ALAN, [4107, 4101, 4106], []).prs).toEqual([4107, 4106]);
	expect(readReviewerAnswer("Yes", TARUN_AND_ALAN, [4107, 4101, 4106], []).prs).toEqual([4107, 4101, 4106]);
});
