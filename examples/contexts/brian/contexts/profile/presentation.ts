import type { ContextPresenter } from "tend/kit";

import type { ProfileDraw } from "./controller";
import type { ProfileSelection } from "./lib/profile-display";

const selectionLabel = (selection: ProfileSelection): string =>
	selection.mode === "work" ? "Work · Devbox" : "Personal · This Mac";

/** Profile is a control panel, not a navigation filter. */
export const presentProfile: ContextPresenter<ProfileDraw | null> = ({ draw }) => {
	if (draw === null || draw.selection === null) return { subtitle: "Profile unavailable" };
	return { subtitle: selectionLabel(draw.selection) };
};

export { presentProfile as present };
