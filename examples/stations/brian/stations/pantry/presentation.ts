import type { StationPresenter } from "tend/kit";

import { subtitleOf, type PantryDraw } from "./view";

/** Pantry is a control panel: the subtitle counts what runs against the cap. */
export const present: StationPresenter<PantryDraw | null> = ({ draw }) => ({ subtitle: draw === null ? "Pantry unavailable" : subtitleOf(draw) });
