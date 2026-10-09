
import { PRIORITY_WORD, STATUS_OF_PLATE, type DrawnRow } from "./presentation";
import { PLATE_LABEL } from "./view-presentation";
import { bandOfDrop, type Banded } from "./priority";
import type { Priority } from "./sources/contract";
import type { Plate as PlateId } from "./view";

export const intentOf = (row: DrawnRow, from: PlateId, to: PlateId, places: readonly Banded[], before: string | null): string => {
	if (to === "notNow") return from === to ? `stays in ${PLATE_LABEL.notNow}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL.notNow}`;
	const band = bandOfDrop(places, before, row.priority);
	if (from === to) return band === null ? `stays ${PRIORITY_WORD[row.priority]}` : `${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]} · stays in ${PLATE_LABEL[to]}`;
	return band === null ? `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]} · ${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]}`;
};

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
