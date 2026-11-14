import { useState } from "react";
import {
	Banner,
	Chip,
	controlKey,
	type Controls,
	cx,
	EmptyState,
	IconButton,
	IntakeChoice,
	IntakeField,
	IntakeInput,
	IntakeText,
	Plate,
	Press,
	RegionIntake,
	type RegionProps,
	Tip,
	useControls,
} from "tend/kit";

import { TIERS } from "./tiers";
import type { SafetyDraw } from "./view";

type Check = SafetyDraw["checks"][number];
type RuleList = SafetyDraw["rules"][number];
type Proposed = SafetyDraw["decisions"]["proposed"][number];
type Saved = SafetyDraw["decisions"]["saved"][number];
type Reviewers = NonNullable<SafetyDraw["reviewers"]>;
type Rung = Reviewers["rungs"][number];

const LINE = "grid min-h-[36px] items-center gap-x-[10px] border-b border-line px-3 py-1 [grid-template-columns:52px_minmax(0,120px)_minmax(0,2fr)_minmax(0,2fr)_auto]";
const KINDS = ["shell", "edit", "read", "mcp", "tend", "web", "other"] as const;
const KIND_WORD: Readonly<Record<(typeof KINDS)[number], string>> = { shell: "Shell", edit: "Edits", read: "Reads", mcp: "MCP tools", tend: "Tend calls", web: "Web", other: "Other tools" };
const TIER_WORD: Readonly<Record<(typeof TIERS)[number], string>> = { allow: "Allow", deny: "Deny", check: "Ask the reviewer", denyAbsolute: "Always deny" };
const VERDICT_WORD: Readonly<Record<Check["verdict"], string>> = { allowed: "Allowed", refused: "Refused", unavailable: "Checker down" };
const VERDICT_TONE: Readonly<Record<Check["verdict"], "neutral" | "red" | "amber">> = { allowed: "neutral", refused: "red", unavailable: "amber" };

const timeOf = (at: string): string => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const scopeWords = (scope: Proposed["scope"]): string => scope === "everyone" ? "Everyone" : scope.join(", ");
const twoDigits = (value: number): string => String(value).padStart(2, "0");
const localInputOf = (iso: string): string => {
	const at = new Date(iso);
	return `${String(at.getFullYear())}-${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())}T${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;
};
const expiryWords = (iso: string): string => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function ProposalLine({ proposal, controls }: { readonly proposal: Proposed; readonly controls: Controls }) {
	const [text, setText] = useState(proposal.text);
	const [expiry, setExpiry] = useState(localInputOf(proposal.expiresAt));
	const save = controls.state(controlKey("saveDecision", proposal.id));
	const discard = controls.state(controlKey("discardDecision", proposal.id));
	const failure = save.failure ?? discard.failure;
	const expiresAt = Date.parse(expiry);
	const canSave = text.trim() !== "" && !Number.isNaN(expiresAt);
	return (
		<div data-proposal={proposal.id} className="flex flex-col gap-2 border-b border-line px-3 py-2">
			<span className="text-meta text-muted">{proposal.proposedBy} proposes, for {scopeWords(proposal.scope)}</span>
			<IntakeField label="Decision"><IntakeText value={text} onInput={setText} /></IntakeField>
			{proposal.replaces.length === 0 ? null : (
				<div data-replaces="" className="flex flex-col gap-1">
					<span className="text-meta text-muted">Saving ends</span>
					{proposal.replaces.map((replaced) => (
						<span key={replaced.id} data-replaced={replaced.id} className="text-fact text-ink"><span className="font-mono text-muted">{replaced.id}</span> {replaced.firstLine}</span>
					))}
				</div>
			)}
			<IntakeField label="Expires">
				<input type="datetime-local" aria-label="Expires" className="h-7 rounded-card border border-line-strong bg-card px-[10px] font-mono text-fact text-ink outline-none" value={expiry} onInput={(event) => setExpiry((event.target as HTMLInputElement).value)} onChange={(event) => setExpiry(event.target.value)} />
			</IntakeField>
			<span className="flex items-center gap-1">
				<Press kind="quiet" size="sm" icon="check" disabled={!canSave} busy={save.busy === true} onClick={() => controls.run(controlKey("saveDecision", proposal.id), "saveDecision", { id: proposal.id, text: text.trim(), expiresAt: new Date(expiresAt).toISOString() })}>Save</Press>
				<Press kind="quiet" size="sm" icon="x" busy={discard.busy === true} onClick={() => controls.run(controlKey("discardDecision", proposal.id), "discardDecision", { id: proposal.id })}>Discard</Press>
				{failure === undefined ? null : <Tip text={failure}><Chip tone="red">Failed</Chip></Tip>}
			</span>
		</div>
	);
}

function SavedLine({ decision, controls }: { readonly decision: Saved; readonly controls: Controls }) {
	const revoke = controls.state(controlKey("revokeDecision", decision.id));
	return (
		<div data-decision={decision.id} className="flex items-start gap-2 border-b border-line px-3 py-2">
			<span className="min-w-0 flex-1 whitespace-pre-wrap text-row-title text-ink">{decision.text}</span>
			<span className="flex-none text-meta text-muted">{scopeWords(decision.scope)}</span>
			<Tip text={expiryWords(decision.expiresAt)}><span data-time-left="" className="flex-none text-meta text-muted">{decision.timeLeft}</span></Tip>
			<Press kind="quiet" size="sm" icon="x" busy={revoke.busy === true} onClick={() => controls.run(controlKey("revokeDecision", decision.id), "revokeDecision", { id: decision.id })}>Revoke</Press>
			{revoke.failure === undefined ? null : <Tip text={revoke.failure}><Chip tone="red">Failed</Chip></Tip>}
		</div>
	);
}

function CheckLine({ check, controls }: { readonly check: Check; readonly controls: Controls }) {
	const once = controls.state(controlKey("allowOnce", check.id));
	const always = controls.state(controlKey("alwaysAllow", check.id));
	const failure = once.failure ?? always.failure;
	return (
		<div data-check={check.id} data-verdict={check.verdict} className={LINE}>
			<span className="font-mono text-fact text-muted">{timeOf(check.at)}</span>
			<Tip text={`${check.caller.displayName} · ${check.caller.stationId}`}><span className="min-w-0 truncate text-row-title text-ink">{check.via === null ? check.caller.displayName : `${check.caller.displayName} · run by ${check.via.stationId}`}</span></Tip>
			<Tip text={`${check.tool} ${check.subject}`}><span data-call="" className="min-w-0 truncate font-mono text-fact text-ink">{check.subject}</span></Tip>
			<span className="flex min-w-0 items-center gap-2">
				<Chip tone={VERDICT_TONE[check.verdict]}>{VERDICT_WORD[check.verdict]}</Chip>
				<Tip text={check.reason}><span data-reason="" className={cx("min-w-0 truncate text-meta", check.verdict === "allowed" ? "text-muted" : "text-red")}>{check.reason}</span></Tip>
			</span>
			<span className="flex items-center gap-1">
				{check.verdict === "refused" ? (
					<>
						<Press kind="quiet" size="sm" icon="check" busy={once.busy === true} onClick={() => controls.run(controlKey("allowOnce", check.id), "allowOnce", { check: check.id })}>Allow once</Press>
						<Press kind="quiet" size="sm" icon="plus" busy={always.busy === true} onClick={() => controls.run(controlKey("alwaysAllow", check.id), "alwaysAllow", { check: check.id })}>Always allow</Press>
					</>
				) : null}
				{failure === undefined ? null : <Tip text={failure}><Chip tone="red">Failed</Chip></Tip>}
			</span>
		</div>
	);
}

function RuleLine({ list, controls }: { readonly list: RuleList; readonly controls: Controls }) {
	return (
		<div data-rules={`${list.kind}:${list.tier}`} className="flex flex-wrap items-center gap-[6px] border-b border-line px-3 py-[6px]">
			<span className="w-[150px] flex-none text-meta text-muted">{KIND_WORD[list.kind]} · {TIER_WORD[list.tier]}</span>
			{list.patterns.map((pattern) => (
				<span key={pattern} className="flex items-center gap-[2px]">
					<Chip mono>{pattern}</Chip>
					<IconButton name="x" label={`Remove ${pattern}`} onClick={() => controls.run(controlKey("rule", `${list.kind}:${list.tier}:${pattern}`), "rule", { kind: list.kind, tier: list.tier, pattern, change: "remove" })} />
				</span>
			))}
		</div>
	);
}

function AddRule({ dispatch }: { readonly dispatch: RegionProps<SafetyDraw>["dispatch"] }) {
	const [kind, setKind] = useState<string>("shell");
	const [tier, setTier] = useState<string>("allow");
	const [pattern, setPattern] = useState("");
	return (
		<RegionIntake
			label="Add rule"
			submitLabel="Add rule"
			submitIcon="plus"
			canSubmit={pattern.trim() !== ""}
			onSubmit={async () => {
				await dispatch("rule", { kind, tier, pattern: pattern.trim(), change: "add" });
				setPattern("");
			}}
		>
			<IntakeField label="Calls">
				<IntakeChoice value={kind} options={KINDS.map((value) => ({ value, label: KIND_WORD[value] }))} onChoose={setKind} />
			</IntakeField>
			<IntakeField label="Then">
				<IntakeChoice value={tier} options={TIERS.map((value) => ({ value, label: TIER_WORD[value] }))} onChoose={setTier} />
			</IntakeField>
			<IntakeField label="Pattern">
				<IntakeInput value={pattern} placeholder="git push origin brian/*" mono autoFocus onInput={setPattern} />
			</IntakeField>
		</RegionIntake>
	);
}

function HealthLine({ health }: { readonly health: SafetyDraw["health"] }) {
	const last = health.lastVerdictAt === null ? "No verdict since the daemon started." : `Last verdict at ${timeOf(health.lastVerdictAt)}.`;
	const counts = `In the last 10 minutes, ${String(health.answered)} checks answered and ${String(health.unavailable)} came back unavailable.`;
	const route = health.route === null ? "No reviewer route answers now." : `Reviewers run on ${health.route}.`;
	return <p data-safety-health="" className="m-0 px-3 text-meta text-ink">{[last, counts, route].join(" ")}</p>;
}

function RungState({ rung, live }: { readonly rung: Rung; readonly live: boolean }) {
	if (!live) return null;
	if (rung.state === "in use") return <span data-rung-state="" className="text-meta text-ink">In use now.</span>;
	if (rung.state === "standing by") return <span data-rung-state="" className="text-meta text-muted">Standing by.</span>;
	const why = rung.why ?? "no reason given";
	return <span data-rung-state="" className="text-meta text-red">{rung.until === null ? `Spent: ${why}.` : `Spent: ${why}. Tried again ${expiryWords(rung.until)}.`}</span>;
}

function ReviewersPlate({ reviewers }: { readonly reviewers: Reviewers }) {
	return (
		<div data-plate="reviewers">
			<Plate label="Reviewers" count={reviewers.rungs.length} />
			{reviewers.rungs.map((rung, at) => (
				<div key={`${String(at)}:${rung.label}`} data-reviewer-rung={String(at)} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-[6px]">
					<span className="w-5 flex-none font-mono text-fact text-muted">{String(at + 1)}.</span>
					<span className="text-row-title text-ink">{rung.label}</span>
					<span className="min-w-0 flex-1"><RungState rung={rung} live={reviewers.live} /></span>
				</div>
			))}
			<p className="m-0 px-3 py-[6px] text-meta text-muted">Change it in Settings › Agents.</p>
		</div>
	);
}

export default function SafetyView({ draw, dispatch }: RegionProps<SafetyDraw>) {
	const controls = useControls(dispatch);
	if (draw === null) return null;
	const refused = draw.checks.filter((check) => check.verdict !== "allowed");
	const rules = draw.rules.filter((list) => list.patterns.length > 0);
	return (
		<>
			<AddRule dispatch={dispatch} />
			<div data-safety-page="" className="flex flex-col gap-4 px-2 pb-2 pt-[2px] phone:px-0">
				{draw.alert === null ? null : <Banner tone="lost">{draw.alert}</Banner>}
				{draw.health === undefined ? null : <HealthLine health={draw.health} />}
				{draw.back === null ? null : <p data-safety-back="" className="m-0 px-3 text-meta text-muted">{draw.back}</p>}
				{refused.some((check) => check.verdict === "unavailable") ? <Banner tone="warn">The checker could not answer some calls, so they were refused. Rules still decide the calls they match.</Banner> : null}
				{draw.reviewers === null ? null : <ReviewersPlate reviewers={draw.reviewers} />}
				{draw.decisions === undefined ? null : (
					<div data-plate="decisions">
						<Plate label="Decisions" count={draw.decisions.proposed.length + draw.decisions.saved.length} />
						<p className="m-0 px-3 py-1 text-meta text-muted">Held on {draw.decisions.machine} only: each machine keeps its own decisions.</p>
						{draw.decisions.unreadable === null ? null : <Banner tone="warn">{draw.decisions.unreadable}</Banner>}
						{draw.decisions.proposed.map((proposal) => <ProposalLine key={proposal.id} proposal={proposal} controls={controls} />)}
						{draw.decisions.saved.map((decision) => <SavedLine key={decision.id} decision={decision} controls={controls} />)}
					</div>
				)}
				<div data-plate="refused">
					<Plate label="Refused" count={refused.length} />
					{refused.length === 0 ? <p className="m-0 px-3 py-2 text-meta text-muted">Nothing refused since the daemon started.</p> : refused.map((check) => <CheckLine key={check.id} check={check} controls={controls} />)}
				</div>
				<div data-plate="rules">
					<Plate label="Rules" count={rules.reduce((sum, list) => sum + list.patterns.length, 0)} />
					<p className="m-0 px-3 py-1 font-mono text-fact text-faint">{draw.rulesPath}</p>
					{rules.length === 0 ? <EmptyState icon="hand">No rules: every call goes to the reviewer</EmptyState> : rules.map((list) => <RuleLine key={`${list.kind}:${list.tier}`} list={list} controls={controls} />)}
				</div>
				<div data-plate="checks">
					<Plate label="Every check" count={draw.checks.length} />
					{draw.checks.map((check) => <CheckLine key={check.id} check={check} controls={controls} />)}
				</div>
			</div>
		</>
	);
}
