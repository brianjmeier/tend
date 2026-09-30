// sorting.ts — sorting is a write: what a drop says while it is carried, and the writes it makes when let go. Imports presentation, priority, sources/contract (a type), view (types). Safe in a view bundle.

import { PLATE_LABEL, PRIORITY_WORD, STATUS_OF_PLATE, type DrawnRow } from "./presentation";
import { bandOfDrop, type Banded } from "./priority";
import type { Priority } from "./sources/contract";
import type { Plate as PlateId } from "./view";

/** What letting go here does, in the ghost's words: `Medium → Urgent · stays in Now` · `Now → Next` · `stays Medium` · `Now → Not now`. */
export const intentOf = (row: DrawnRow, from: PlateId, to: PlateId, places: readonly Banded[], before: string | null): string => {
	if (to === "notNow") return from === to ? `stays in ${PLATE_LABEL.notNow}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL.notNow}`;
	const band = bandOfDrop(places, before, row.priority);
	if (from === to) return band === null ? `stays ${PRIORITY_WORD[row.priority]}` : `${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]} · stays in ${PLATE_LABEL[to]}`;
	return band === null ? `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]} · ${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]}`;
};

/** The writes a drop makes, in order: into Not now a mute; inside a plate the band it lands in; into another plate the plate's status with the band, after an unmute where it came from Not now. */
export const writesOfDrop = (row: DrawnRow, source: PlateId, target: PlateId, band: Priority | null): { readonly action: string; readonly input: object }[] => {
	const id = row.id;
	if (target === "notNow") return source === "notNow" ? [] : [{ action: "notNow", input: { id } }];
	if (source === target) return band === null ? [] : [{ action: "update", input: { id, patch: { priority: band } } }];
	const status = STATUS_OF_PLATE[target];
	const patch = { ...(row.status === status ? {} : { status }), ...(band === null ? {} : { priority: band }) };
	return [
		...(source === "notNow" ? [{ action: "unmute", input: { id } }] : []),
		...(Object.keys(patch).length === 0 ? [] : [{ action: "update", input: { id, patch } }]),
	];
};
