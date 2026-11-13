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
type Step = Pick<Reviewers["steps"][number], "program" | "account" | "model">;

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

const plainStep = ({ program, account, model }: Step): Step => ({ program, account, model });
const sameStep = (one: Step | undefined, other: Step): boolean => one !== undefined && one.program === other.program && one.account === other.account && one.model === other.model;
const labelIn = (options: Reviewers["offers"][number]["accounts"], value: string): string => options.find((option) => option.value === value)?.label ?? value;
const moved = (steps: readonly Step[], from: number, to: number): Step[] => {
	const next = [...steps];
	const [step] = next.splice(from, 1);
	next.splice(to, 0, step!);
	return next;
};

function StepState({ drawn, edited }: { readonly drawn: Reviewers["steps"][number] | undefined; readonly edited: Step }) {
	if (drawn === undefined || !sameStep(drawn, edited)) return <span data-step-state="" className="text-meta text-muted">Not saved yet.</span>;
	if (drawn.state === "in use") return <span data-step-state="" className="text-meta text-ink">In use now.</span>;
	if (drawn.state === "standing by") return <span data-step-state="" className="text-meta text-muted">Standing by.</span>;
	return <span data-step-state="" className="text-meta text-red">{drawn.retryAt === null ? `Down: ${drawn.why ?? "no reason given"}. Out until the steps change.` : `Down: ${drawn.why ?? "no reason given"}. Tried again ${expiryWords(drawn.retryAt)}.`}</span>;
}

function StepRow({ step, at, count, drawn, offers, onChange, onMove, onRemove }: {
	readonly step: Step;
	readonly at: number;
	readonly count: number;
	readonly drawn: Reviewers["steps"][number] | undefined;
	readonly offers: Reviewers["offers"];
	readonly onChange: (step: Step) => void;
	readonly onMove: (to: number) => void;
	readonly onRemove: () => void;
}) {
	const offer = offers.find((each) => each.program.value === step.program) ?? offers[0]!;
	const modelName = labelIn(offer.models, step.model);
	return (
		<div data-reviewer-step={String(at)} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-[6px]">
			<span className="w-5 flex-none font-mono text-fact text-muted">{String(at + 1)}.</span>
			<IntakeChoice
				value={offer.program.label}
				options={offers.map(({ program }) => program)}
				onChoose={(program) => {
					const next = offers.find((each) => each.program.value === program)!;
					onChange({ program, account: next.accounts[0]!.value, model: next.models[0]!.value });
				}}
			/>
			<span className="text-meta text-muted">on</span>
			<IntakeChoice value={labelIn(offer.accounts, step.account)} options={offer.accounts} onChoose={(account) => onChange({ ...step, account })} />
			<span className="text-meta text-muted">with</span>
			<IntakeChoice value={modelName} options={offer.models} onChoose={(model) => onChange({ ...step, model })} />
			<span className="min-w-0 flex-1"><StepState drawn={drawn} edited={step} /></span>
			<span className="flex items-center gap-1">
				<Press kind="quiet" size="sm" disabled={at === 0} label={`Move ${modelName} up`} onClick={() => onMove(at - 1)}>Up</Press>
				<Press kind="quiet" size="sm" disabled={at === count - 1} label={`Move ${modelName} down`} onClick={() => onMove(at + 1)}>Down</Press>
				<IconButton name="x" label={`Remove ${modelName}`} disabled={count === 1} onClick={onRemove} />
			</span>
		</div>
	);
}

function ReviewersPlate({ reviewers, controls }: { readonly reviewers: Reviewers; readonly controls: Controls }) {
	const [steps, setSteps] = useState<readonly Step[]>(() => reviewers.steps.map(plainStep));
	const save = controls.state(controlKey("setReviewers", "ladder"));
	const changed = steps.length !== reviewers.steps.length || steps.some((step, at) => !sameStep(reviewers.steps[at], step));
	const first = reviewers.offers[0]!;
	return (
		<div data-plate="reviewers">
			<Plate label="Reviewers" count={steps.length} />
			{steps.map((step, at) => (
				<StepRow
					key={`${String(at)}:${step.program}:${step.account}:${step.model}`}
					step={step}
					at={at}
					count={steps.length}
					drawn={reviewers.steps[at]}
					offers={reviewers.offers}
					onChange={(next) => setSteps(steps.map((each, index) => (index === at ? next : each)))}
					onMove={(to) => setSteps(moved(steps, at, to))}
					onRemove={() => setSteps(steps.filter((_, index) => index !== at))}
				/>
			))}
			<span className="flex flex-wrap items-center gap-1 px-3 py-[6px]">
				<Press kind="quiet" size="sm" icon="plus" onClick={() => setSteps([...steps, { program: first.program.value, account: first.accounts[0]!.value, model: first.models[0]!.value }])}>Add step</Press>
				<Press kind="quiet" size="sm" icon="check" disabled={!changed || steps.length === 0} busy={save.busy === true} onClick={() => controls.run(controlKey("setReviewers", "ladder"), "setReviewers", { steps })}>Save</Press>
				{save.failure === undefined ? null : <Tip text={save.failure}><Chip tone="red">Failed</Chip></Tip>}
			</span>
			<span className="flex flex-wrap items-center gap-1 px-3 pb-[6px]">
				<span className="text-meta text-muted">Fill in from</span>
				{reviewers.presets.map((preset) => <Press key={preset.id} kind="quiet" size="sm" onClick={() => setSteps(preset.steps.map(plainStep))}>{preset.label}</Press>)}
			</span>
		</div>
	);
}

const drawnKey = (reviewers: Reviewers): string => reviewers.steps.map(({ program, account, model }) => `${program}/${account}/${model}`).join(",");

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
				{draw.reviewers === null ? null : <ReviewersPlate key={drawnKey(draw.reviewers)} reviewers={draw.reviewers} controls={controls} />}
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
