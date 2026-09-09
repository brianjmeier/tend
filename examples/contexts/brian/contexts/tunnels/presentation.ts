import type { ContextPresenter } from "tend/kit";

import type { TunnelsDraw } from "./controller";

/** Tunnels is a control panel: the subtitle counts what is up. */
export const presentTunnels: ContextPresenter<TunnelsDraw | null> = ({ draw }) => {
	if (draw === null) return { subtitle: "Tunnels unavailable" };
	if (draw.error !== undefined) return { subtitle: "Tunnel script unavailable" };
	const count = draw.tunnels.length;
	return { subtitle: count === 0 ? "No tunnels" : `${count} ${count === 1 ? "tunnel" : "tunnels"} up` };
};

export { presentTunnels as present };
