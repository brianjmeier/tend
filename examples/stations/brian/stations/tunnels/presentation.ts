import type { StationPresenter } from "tend/kit";

import type { TunnelsDraw } from "./controller";

const tunnelsUp = (count: number): string => {
	if (count === 0) return "No tunnels";
	if (count === 1) return "1 tunnel up";
	return `${count} tunnels up`;
};

/** Tunnels is a control panel: the subtitle counts what is up. */
export const presentTunnels: StationPresenter<TunnelsDraw | null> = ({ draw }) => {
	if (draw === null) return { subtitle: "Tunnels unavailable" };
	if (draw.error !== undefined) return { subtitle: "Tunnel script unavailable" };
	return { subtitle: tunnelsUp(draw.tunnels.length) };
};

export { presentTunnels as present };
