import { useId, useState } from "react";
import {
	Banner,
	Chip,
	EmptyState,
	IntakeField,
	IntakeInput,
	Link,
	Plate,
	Press,
	RegionActions,
	RegionIntake,
	type RegionProps,
	Tip,
} from "tend/kit";

import type { TunnelsDraw } from "./controller";
import { tunnelPortOf } from "./devbox-mailbox";
import { messageOf } from "./lib/errors";
import { PORT_MAX, PORT_MIN, urlOf } from "./lib/tunnel-requests";

const NOT_YET_DRAWN: TunnelsDraw = { tunnels: [], outcomes: [], remote: { kind: "polling" }, checkedAt: "" };

export default function TunnelsView({ draw, dispatch }: RegionProps<TunnelsDraw>) {
	const [port, setPort] = useState("");
	const [busy, setBusy] = useState<number | "list" | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [openRequest, setOpenRequest] = useState(0);
	const press = async (name: "open" | "close" | "list", input: Record<string, unknown>, key: number | "list") => {
		setBusy(key);
		setFailure(null);
		try {
			await dispatch(name, input);
		} catch (refused) {
			const reason = messageOf(refused);
			if (name !== "open") setFailure(reason);
			return reason;
		} finally {
			setBusy(null);
		}
	};
	const refresh = () => { void press("list", {}, "list"); };
	const chosen = tunnelPortOf(port.trim());
	const portReasonId = useId();
	const invalidPort = port.trim() !== "" && chosen === undefined;
	const { tunnels, outcomes, remote, error } = draw ?? NOT_YET_DRAWN;
	return (
		<>
			<RegionIntake
				label="Open tunnel"
				submitLabel="Open tunnel"
				submitIcon="plus"
				canSubmit={chosen !== undefined && busy === null}
				openRequest={openRequest}
				onSubmit={async () => {
					if (chosen === undefined) return;
					const refusal = await press("open", { port: chosen }, chosen);
					if (refusal !== undefined) throw new Error(refusal);
					setPort((held) => held === port ? "" : held);
				}}
			>
				<IntakeField label="Devbox port">
					<IntakeInput value={port} placeholder="3000" mono autoFocus invalid={invalidPort} describedBy={invalidPort ? portReasonId : undefined} onInput={setPort} />
				</IntakeField>
				{invalidPort ? <span id={portReasonId} className="block text-note text-red phone:mx-4">Enter a port from {PORT_MIN} to {PORT_MAX}.</span> : null}
			</RegionIntake>
			<RegionActions>
				<Press kind="quiet" size="sm" icon="refresh" disabled={busy !== null} onClick={refresh}>Refresh</Press>
			</RegionActions>
			<div className="px-2 pb-2 flex flex-col gap-2">
				{error === undefined ? null : <Banner tone="lost" onRetry={refresh}>{error}</Banner>}
				{remote.kind === "unreachable" ? <Banner tone="warn" title={`Retrying after ${remote.retryAt}`}>{remote.message}</Banner> : null}
				{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
				{tunnels.length === 0 ? (
					<EmptyState
						icon="cable"
						verb={<Press kind="primary" size="sm" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>Open tunnel</Press>}
					>
						No tunnels up
					</EmptyState>
				) : (
					<div>
						<Plate label="Tunnels" count={tunnels.length} />
						{tunnels.map((tunnel) => (
							<div key={tunnel.port} className="flex items-center gap-2 px-2 py-1">
								<Link href={urlOf(tunnel.port)}>{urlOf(tunnel.port)}</Link>
								<Tip text={`ssh PID ${tunnel.pid}`}><Chip mono>:{tunnel.port}</Chip></Tip>
								<span className="flex-1" />
								<Press kind="quiet" size="sm" disabled={busy !== null} onClick={() => { void press("close", { port: tunnel.port }, tunnel.port); }}>
									{busy === tunnel.port ? "Working…" : "Close"}
								</Press>
							</div>
						))}
					</div>
				)}
				{outcomes.length === 0 ? null : (
					<div>
						<Plate label="Devbox requests" count={outcomes.length} />
						{outcomes.map((outcome) => (
							<div key={`${outcome.at}-${outcome.request}`} className="flex items-center gap-2 px-2 py-1 text-note">
								<Chip tone={outcome.result === "refused" ? "red" : "neutral"}>{outcome.result}</Chip>
								<Chip mono>{outcome.request}</Chip>
								<Tip text={outcome.message}><span className="text-muted truncate">{outcome.message}</span></Tip>
							</div>
						))}
					</div>
				)}
			</div>
		</>
	);
}
