// strip.tsx — a PR's live state, a fixed strip above its board: the number and head, the call where one waits, the gates with the holding ones marked, the checks with a red one named, the merge and the queue, and when the checks were read. The station's monitor reads it; this file renders it. Imports facts, view, lib/landing-judgment, lib/text.

import { cx, StateWord } from "tend/kit";

import { short } from "./facts";
import { HELD_FOR } from "./lib/landing-judgment";
import { clockOf } from "./lib/text";
import { GATE_LABEL, isOnlyWaiting, type Checks, type ChecksReading, type Decision, type Gate, type PrReading, type Row, type Tone } from "./view";

export const TONE_DOT: Readonly<Record<Tone, string>> = {
	bad: "border-red bg-red",
	warn: "border-amber bg-amber",
	ok: "border-green bg-green",
	none: "border-line-strong bg-transparent",
};

type Said = { word: string; tone: Tone };

const verdictOf = (checks: Checks): Said => {
	if (checks.failing.length > 0) return { word: "red", tone: "bad" };
	if (checks.pending > 0) return { word: "running", tone: "warn" };
	if (checks.passed > 0) return { word: "green", tone: "ok" };
	return { word: "no checks", tone: "none" };
};

const COUNTS = [
	{ count: (checks: Checks) => checks.failing.length, word: "failed" },
	{ count: (checks: Checks) => checks.pending, word: "running" },
	{ count: (checks: Checks) => checks.passed, word: "passed" },
	{ count: (checks: Checks) => checks.skipped, word: "skipped" },
] as const;

const countsOf = (checks: Checks): string[] => COUNTS.map(({ count, word }) => ({ count: count(checks), word })).filter(({ count }) => count > 0).map(({ count, word }) => `${count} ${word}`);

/** The CI gate as the monitor read it at this head — the verdict, the red checks by name, the counts — else as the store's read of the page says it. */
const ciGateOf = (row: Row, checks: ChecksReading): Gate => {
	const listed = row.gates.find((gate) => gate.id === "ci")!;
	if (checks.kind !== "live") return listed;
	const verdict = verdictOf(checks.checks);
	const failing = checks.checks.failing.length === 0 ? [] : [`${checks.checks.failing.join(", ")} failed`];
	return { id: "ci", tone: verdict.tone, facts: [verdict.word, ...failing, countsOf(checks.checks).join(" · ")] };
};

const queueOf = ({ queue }: PrReading): Said => {
	if (queue.kind === "queued") return { word: `queued · position ${queue.position}`, tone: "ok" };
	if (queue.kind === "removed") return { word: `removed · ${queue.reason}`, tone: "bad" };
	return { word: "not queued", tone: "none" };
};

const conflictOf = ({ base, hasConflicts }: PrReading): Said => (hasConflicts ? { word: `conflicts with ${base}`, tone: "bad" } : { word: `no conflicts with ${base}`, tone: "ok" });

const freshnessOf = (checks: ChecksReading): string | null => {
	if (checks.kind === "live") return `live · updated ${clockOf(checks.at)}`;
	if (checks.kind === "unread") return null;
	const lastGood = checks.lastGoodAt === null ? "never read" : `last good ${clockOf(checks.lastGoodAt)}`;
	return `checks unavailable · ${checks.why} · tried ${clockOf(checks.at)} · ${lastGood}`;
};

const isHolding = (tone: Tone): boolean => tone === "bad" || tone === "warn";

function Dot({ tone }: { readonly tone: Tone }) {
	return <span aria-hidden="true" className={cx("inline-block size-[8px] flex-none rounded-full border-[1.5px]", TONE_DOT[tone])} />;
}

function Pill({ id, tone, text }: { readonly id: string; readonly tone: Tone; readonly text: string }) {
	return (
		<span data-strip-item={id} data-tone={tone} title={text} className={cx("inline-flex min-w-0 max-w-full items-center gap-[6px] rounded-full border border-line px-2 py-[2px]", isHolding(tone) ? "font-semibold text-ink" : "text-muted")}>
			<Dot tone={tone} />
			<span className="min-w-0 truncate">{text}</span>
		</span>
	);
}

/** The strip: `#<n> · head <sha>` and the call's eyebrow with what held it, the read's moment at the right; under them the gates — CI from the monitor's read — the merge and the queue. */
export function PrStrip({ row, decision, reading }: { readonly row: Row; readonly decision: Decision | null; readonly reading: PrReading }) {
	const gates = [ciGateOf(row, reading.checks), ...row.gates.filter((gate) => gate.id !== "ci")];
	const freshness = freshnessOf(reading.checks);
	const isWaiting = row.question === null && row.held !== null && isOnlyWaiting(row.held.heldFor);
	const heldFor = decision === null || row.held === null ? [] : row.held.heldFor.map((criterion) => HELD_FOR[criterion]);
	const conflict = conflictOf(reading);
	const queue = queueOf(reading);
	return (
		<section data-pr-strip={row.number} aria-label={`#${row.number} live state`} className="grid flex-none gap-[6px] border-b border-line bg-surface px-4 py-2 text-note">
			<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
				<span className="font-mono text-muted">#{row.number} · head {short(row.head)}</span>
				{decision === null ? null : <StateWord state={isWaiting ? "resting" : "needs"}>{decision.eyebrow}</StateWord>}
				{heldFor.length === 0 ? null : <span data-strip-held-for className="text-muted">held for · {heldFor.join(" · ")}</span>}
				<span className="flex-1" />
				{freshness === null ? null : <span data-strip-freshness className="text-faint">{freshness}</span>}
			</div>
			<div className="flex min-w-0 flex-wrap items-center gap-[6px]">
				{gates.map((gate) => <Pill key={gate.id} id={gate.id} tone={gate.tone} text={[GATE_LABEL[gate.id], ...gate.facts].join(" · ")} />)}
				<Pill id="conflicts" tone={conflict.tone} text={conflict.word} />
				<Pill id="queue" tone={queue.tone} text={`Merge queue · ${queue.word}`} />
			</div>
		</section>
	);
}
