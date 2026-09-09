import { useEffect, useId, useRef, useState } from "react";
import {
	Banner,
	Chip,
	Loader,
	Press,
	RegionActions,
	type RegionProps,
	useRuntime,
} from "tend/kit";

import { activateProfile } from "./activation";
import type { ProfileDraw, ProfileSaveResult } from "./controller";
import { type PersonalRepository, type ProfileMode, type ProfileSelection } from "./lib/profile-display";

type ProfileProps = RegionProps<ProfileDraw>;
type Phase = "idle" | "applying" | "authenticating" | "refreshing";

const same = (left: ProfileSelection, right: ProfileSelection): boolean =>
	left.mode === right.mode && left.personalRepository === right.personalRepository;

const selectionLabel = (selection: ProfileSelection): string =>
	selection.mode === "work" ? "Work · Devbox" : `Personal · This Mac · ${selection.personalRepository === "tend" ? "Tend" : "Michiadas"}`;

export default function ProfileView({ draw, dispatch }: ProfileProps) {
	const { applyContextConfiguration } = useRuntime() as ReturnType<typeof useRuntime> & {
		applyContextConfiguration?: (targets: readonly { contextId: string; key: string }[]) => Promise<void>;
	};
	const [draft, setDraft] = useState<ProfileSelection | null>(draw?.selection ?? null);
	const [baseline, setBaseline] = useState<ProfileSelection | null>(draw?.selection ?? null);
	const [appliedSelection, setAppliedSelection] = useState<ProfileSelection | null>(draw?.appliedSelection ?? null);
	const [phase, setPhase] = useState<Phase>("idle");
	const [failure, setFailure] = useState<string | null>(null);
	const attemptedFallback = useRef<string | null>(null);
	const locallySavedDesired = useRef<ProfileSelection | null>(null);
	const modeId = useId();
	const drawnSelection = draw?.selection ?? null;
	const drawnMode = drawnSelection?.mode;
	const drawnRepository = drawnSelection?.personalRepository;
	const drawnAppliedMode = draw?.appliedSelection?.mode;
	const drawnAppliedRepository = draw?.appliedSelection?.personalRepository;
	const authenticationRequired = draw?.workAccess?.kind === "authentication-required";
	const authenticationMessage = draw?.workAccess?.kind === "authentication-required" ? draw.workAccess.message : undefined;
	const actualFallback = authenticationRequired && drawnSelection?.mode === "personal" ? drawnSelection : null;

	useEffect(() => {
		if (drawnSelection === null || phase !== "idle") return;
		/* External CLI refreshes update an untouched form. A dirty draft remains
		   the user's explicit CAS proposal, including after a failed save. */
		if (locallySavedDesired.current !== null && !same(drawnSelection, locallySavedDesired.current)) return;
		if (locallySavedDesired.current !== null) locallySavedDesired.current = null;
		if (draft === null || baseline === null || same(draft, baseline)) {
			setDraft(drawnSelection);
			setBaseline(drawnSelection);
		}
		setAppliedSelection(draw?.appliedSelection ?? null);
	}, [baseline, draft, drawnMode, drawnRepository, drawnAppliedMode, drawnAppliedRepository, phase]);

	const confirm = async (desired: ProfileSelection) => {
		if (applyContextConfiguration === undefined) throw new Error("This version of Tend cannot apply profile configuration. Update Tend and retry.");
		await activateProfile(desired, applyContextConfiguration);
		await dispatch("applied", { expectedDesired: desired });
		setDraft(desired);
		setBaseline(desired);
		setAppliedSelection(desired);
	};

	const apply = (saveDraft: boolean) => {
		if (baseline === null || draft === null) return;
		if (applyContextConfiguration === undefined) {
			setFailure("This version of Tend cannot apply profile configuration. Update Tend and retry.");
			return;
		}
		setPhase("applying");
		setFailure(null);
		void (async () => {
			const desired = saveDraft
				? (await dispatch("select", { selection: draft, expected: baseline }) as ProfileSaveResult).selection
				: baseline;
			if (saveDraft) {
				locallySavedDesired.current = desired;
				setDraft(desired);
				setBaseline(desired);
			}
			await confirm(desired);
		})()
			.then(() => {
				setPhase("idle");
			})
			.catch((error: unknown) => {
				setPhase("idle");
				setFailure(error instanceof Error ? error.message : String(error));
			});
	};

	const authenticate = () => {
		if (baseline === null || applyContextConfiguration === undefined) return;
		setPhase("authenticating");
		setFailure(null);
		void (async () => {
			const result = await dispatch("authenticate", { expected: baseline }) as ProfileSaveResult;
			locallySavedDesired.current = result.selection;
			setDraft(result.selection);
			setBaseline(result.selection);
			await confirm(result.selection);
			if (result.workAccess?.kind !== "available") setFailure(result.workAccess?.message ?? "Work authentication did not complete.");
		})()
			.then(() => { setPhase("idle"); })
			.catch((error: unknown) => {
				setPhase("idle");
				setFailure(error instanceof Error ? error.message : String(error));
			});
	};

	useEffect(() => {
		if (actualFallback === null || appliedSelection !== null && same(actualFallback, appliedSelection) || phase !== "idle") return;
		const key = `${actualFallback.mode}/${actualFallback.personalRepository}`;
		if (attemptedFallback.current === key) return;
		attemptedFallback.current = key;
		setPhase("applying");
		void confirm(actualFallback)
			.then(() => { setPhase("idle"); })
			.catch((error: unknown) => {
				setPhase("idle");
				setFailure(error instanceof Error ? error.message : String(error));
			});
	}, [actualFallback, appliedSelection, phase]);

	const rebase = () => {
		if (busy) return;
		setPhase("refreshing");
		void dispatch("refresh", {})
			.then((answer) => {
				const refreshed = answer as ProfileDraw;
				if (refreshed.selection !== null) {
					setBaseline(refreshed.selection);
					setAppliedSelection(refreshed.appliedSelection);
					setFailure(null);
				} else {
					setFailure(refreshed.error ?? "The saved profile could not be refreshed.");
				}
				setPhase("idle");
			})
			.catch((error: unknown) => {
				setPhase("idle");
				setFailure(error instanceof Error ? error.message : String(error));
			});
	};

	const setMode = (mode: ProfileMode) =>
		setDraft((current) => current === null ? current : { ...current, mode });
	const setRepository = (personalRepository: PersonalRepository) =>
		setDraft((current) => current === null ? current : { ...current, personalRepository });
	const busy = phase !== "idle" || draw?.authenticating === true;
	const changed = draft !== null && baseline !== null && !same(draft, baseline);
	const pending = baseline !== null && (appliedSelection === null || !same(baseline, appliedSelection));

	if (draw === null || draw.selection === null || draft === null) {
		return (
			<div className="px-3 py-4">
				{draw?.error === undefined
					? <div aria-busy="true" className="flex items-center gap-2 text-note text-muted"><Loader size="sm" label="Loading profile" /> Loading profile</div>
					: <Banner tone="lost" onRetry={() => { void dispatch("refresh", {}); }}>{draw.error}</Banner>}
			</div>
		);
	}

	return (
		<div className="px-4 py-4">
			<RegionActions><Chip tone={pending ? "accent" : "neutral"}>{busy ? "Applying" : changed ? "Unsaved changes" : pending ? "Pending" : "Confirmed"}</Chip></RegionActions>
			<div className="max-w-[560px] space-y-4">
				<div>
					<h3 className="text-ink font-medium">Where should new work run?</h3>
					<p className="mt-1 text-note text-muted">Choose the machine and repository for Workers, Pull Requests, and Shells.</p>
				</div>
				<div className="space-y-1 rounded-press border border-line bg-hover px-3 py-2 text-note">
					<div className="font-medium text-ink">Desired: {selectionLabel(baseline!)}</div>
					<div className="text-muted">{appliedSelection === null ? "No profile has been confirmed yet." : `Last confirmed: ${selectionLabel(appliedSelection)}`}</div>
				</div>
				<div>
					<div className="mb-2 text-note font-medium text-ink">Profile</div>
					<div role="radiogroup" aria-label="Workflow profile" className="flex gap-2">
						{(["work", "personal"] as const).map((mode) => (
							<label key={mode} className="flex-1 min-w-0 cursor-pointer text-note">
								<input type="radio" name={`profile-mode-${modeId}`} value={mode} checked={draft.mode === mode} disabled={busy} onChange={() => setMode(mode)} className="peer sr-only" />
								<span className={`block rounded-press border border-line px-3 py-3 peer-focus-visible:ring-2 peer-focus-visible:ring-accent ${draft.mode === mode ? "bg-hover text-ink" : "text-muted"}`}><span className="block font-medium">{mode === "work" ? "Work" : "Personal"}</span><span className="mt-1 block text-muted">{mode === "work" ? "Devbox · monorepo" : "This Mac · Codex subscription"}</span></span>
							</label>
						))}
					</div>
				</div>
				{draft.mode !== "personal" ? null : (
					<label className="flex flex-col gap-1 text-note text-ink">
						<span>Repository</span>
						<select value={draft.personalRepository} disabled={busy} onChange={(event) => setRepository(event.currentTarget.value as PersonalRepository)} className="h-9 rounded-press border border-line bg-surface px-2 text-note text-ink">
							<option value="tend">Tend</option>
							<option value="michiadas">Michiadas</option>
						</select>
					</label>
				)}
				{draw.error === undefined ? null : <Banner tone="lost" onRetry={() => { void dispatch("refresh", {}); }}>{draw.error}</Banner>}
				{authenticationRequired ? <Banner tone="lost">{authenticationMessage} Personal remains selected.</Banner> : null}
				{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
				{failure === null ? null : <Press kind="primary" size="sm" disabled={busy} onClick={rebase}>{phase === "refreshing" ? "Refreshing…" : "Refresh saved profile"}</Press>}
				{applyContextConfiguration === undefined ? <Banner tone="lost">Update Tend to apply this profile configuration.</Banner> : null}
				{authenticationRequired ? <Press kind="primary" size="sm" disabled={busy || applyContextConfiguration === undefined} onClick={authenticate}>{phase === "authenticating" ? "Authenticating…" : "Authenticate Work"}</Press> : null}
				<Press kind="primary" size="sm" disabled={busy || (!changed && !pending) || applyContextConfiguration === undefined} onClick={() => apply(changed)}>
					{phase === "applying" ? "Applying…" : changed ? "Apply changes" : pending ? "Retry pending profile" : "Profile applied"}
				</Press>
				{phase === "applying" ? <p role="status" className="text-note text-muted">Waiting for Workers, Pull Requests, and Shells to activate…</p> : null}
				{pending && phase === "idle" ? <p role="status" className="text-note text-muted">Saved, awaiting activation. Some contexts may still use the previous profile. Retry to verify all three.</p> : null}
				<p className="text-note text-muted">Applying updates the workflow contexts. Existing sessions keep their original machine.</p>
			</div>
		</div>
	);
}

export { present } from "./presentation";
