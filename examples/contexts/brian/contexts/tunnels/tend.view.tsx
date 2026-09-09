import { useState } from "react";
import {
	Banner,
	Chip,
	EmptyState,
	ExternalLink,
	IntakeField,
	IntakeInput,
	Plate,
	Press,
	RegionActions,
	RegionIntake,
	type RegionProps,
} from "tend/kit";

import { PORT_MAX, PORT_MIN, urlOf, type TunnelsDraw } from "./controller";

type TunnelsProps = RegionProps<TunnelsDraw>;

const portOf = (value: string): number | undefined => {
	const port = /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
	return Number.isInteger(port) && port >= PORT_MIN && port <= PORT_MAX ? port : undefined;
};

/** One row per tunnel: the URL out, the port as a chip, Close on the right. */
export default function TunnelsView({ draw, dispatch }: TunnelsProps) {
	const [port, setPort] = useState("");
	const [busy, setBusy] = useState<number | "list" | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [openRequest, setOpenRequest] = useState(0);
	const press = async (name: "open" | "close" | "list", input: Record<string, unknown>, key: number | "list") => {
		setBusy(key);
		setFailure(null);
		try {
			await dispatch(name, input);
		} catch (error) {
			setFailure(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(null);
		}
	};
	const chosen = portOf(port);
	const tunnels = draw?.tunnels ?? [];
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
					await press("open", { port: chosen }, chosen);
					setPort("");
				}}
			>
				<IntakeField label="Devbox port">
					<IntakeInput value={port} placeholder="3000" mono autoFocus onInput={setPort} />
				</IntakeField>
			</RegionIntake>
			<RegionActions>
				<Press kind="quiet" size="sm" icon="refresh" disabled={busy !== null} onClick={() => { void press("list", {}, "list"); }}>Refresh</Press>
			</RegionActions>
			<div className="px-2 pb-2 flex flex-col gap-2">
				{draw?.error === undefined ? null : <Banner tone="lost" onRetry={() => { void press("list", {}, "list"); }}>{draw.error}</Banner>}
				{draw?.remote.kind === "unreachable" ? <Banner tone="warn" title={`Retrying after ${draw.remote.retryAt}`}>{draw.remote.message}</Banner> : null}
				{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
				{tunnels.length === 0 ? (
					<EmptyState
						icon="external"
						verb={<Press kind="primary" size="sm" icon="plus" onClick={() => setOpenRequest((held) => held + 1)}>Open tunnel</Press>}
					>
						No tunnels up
					</EmptyState>
				) : (
					<div>
						<Plate label="Tunnels" count={tunnels.length} />
						{tunnels.map((tunnel) => (
							<div key={tunnel.port} className="flex items-center gap-2 px-2 py-1">
								<ExternalLink href={urlOf(tunnel.port)}>{urlOf(tunnel.port)}</ExternalLink>
								<Chip mono title={`ssh PID ${tunnel.pid}`}>:{tunnel.port}</Chip>
								<span className="flex-1" />
								<Press kind="quiet" size="sm" disabled={busy !== null} onClick={() => { void press("close", { port: tunnel.port }, tunnel.port); }}>
									{busy === tunnel.port ? "Working…" : "Close"}
								</Press>
							</div>
						))}
					</div>
				)}
				{draw === null || draw.outcomes.length === 0 ? null : (
					<div>
						<Plate label="Devbox requests" count={draw.outcomes.length} />
						{draw.outcomes.map((outcome) => (
							<div key={`${outcome.at}-${outcome.request}`} className="flex items-center gap-2 px-2 py-1 text-note">
								<Chip tone={outcome.result === "refused" ? "red" : "neutral"}>{outcome.result}</Chip>
								<Chip mono>{outcome.request}</Chip>
								<span className="text-muted truncate" title={outcome.message}>{outcome.message}</span>
							</div>
						))}
					</div>
				)}
			</div>
		</>
	);
}
