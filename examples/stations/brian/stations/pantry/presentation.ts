import type { StationPresenter } from "tend/kit";

import { subtitleOf, type PantryDraw } from "./view";

export const present: StationPresenter<PantryDraw | null> = ({ draw }) => ({ subtitle: draw === null ? "Pantry unavailable" : subtitleOf(draw) });
