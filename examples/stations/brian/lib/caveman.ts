import { skillNameOf, type Skills } from "tend";

import {
	cavecrewSkill,
	cavemanCommitSkill,
	cavemanReviewSkill,
	cavemanSkill,
	investigateFirstSkill,
	leanBuildSkill,
	migrationSkill,
	safeRefactorSkill,
	surgicalPatchSkill,
	ultracaveSkill,
	verifyAndStopSkill,
} from "./caveman-skills";

/** How a role speaks: not at all in caveman, caveman, or ultracave. */
export type CavemanLevel = "off" | "caveman" | "ultra";

/** A station's caveman levels by role; an unset role is off. A lead is a
 *  station's lead conversation, a worker any conversation Workers launches
 *  without a parent (PR fix and review sessions too), a sub-worker one
 *  launched under another Worker. */
export type CavemanSettings = Readonly<{ lead?: CavemanLevel; worker?: CavemanLevel; subWorker?: CavemanLevel }>;

/** Caveman resolved for one station: the overlays every program carries, and
 *  the voice skill each role's conversation carries. */
export type Caveman = Readonly<{ program: Skills; lead: Skills; worker: Skills; subWorker: Skills }>;

const named = (sources: readonly string[]): Skills =>
	Object.freeze(Object.fromEntries(sources.map((source) => [skillNameOf(source)!, source])));

const OVERLAYS = named([
	cavemanReviewSkill, cavemanCommitSkill, cavecrewSkill,
	investigateFirstSkill, leanBuildSkill, surgicalPatchSkill, safeRefactorSkill, migrationSkill, verifyAndStopSkill,
]);

const VOICES: Readonly<Record<CavemanLevel, Skills>> = {
	off: Object.freeze({}),
	caveman: named([cavemanSkill]),
	ultra: named([ultracaveSkill]),
};

/** The levels a setting may name, in the order a refusal lists them. */
export const CAVEMAN_LEVELS: readonly CavemanLevel[] = ["off", "caveman", "ultra"];

/** A level typed into a setting, or undefined when it names none. Empty is off. */
export const cavemanLevelOf = (value: string): CavemanLevel | undefined => {
	const level = value.trim().toLowerCase();
	if (level === "") return "off";
	return CAVEMAN_LEVELS.find((known) => known === level);
};

export const cavemanOf = (settings: CavemanSettings | undefined): Caveman => {
	const lead = settings?.lead ?? "off";
	const worker = settings?.worker ?? "off";
	const subWorker = settings?.subWorker ?? "off";
	const anyOn = [lead, worker, subWorker].some((level) => level !== "off");
	return Object.freeze({
		program: anyOn ? OVERLAYS : VOICES.off,
		lead: VOICES[lead],
		worker: VOICES[worker],
		subWorker: VOICES[subWorker],
	});
};
