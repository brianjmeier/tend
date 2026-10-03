
import { boundedLine, isRecord, isString } from "./decode";
import { ITEMS_AT_MOST } from "./item-shapes";

export type PublishedSpec = { id: string; key: string; text: string; isClipped: boolean };
export type Specs = { specs: PublishedSpec[] };
export type SpecText = { text: string; isClipped: boolean };

export const NO_SPECS: Specs = { specs: [] };
export const SPECS_FILE = "specs.json";
export const SPEC_TEXT_AT_MOST = 16 * 1024;
const ID_AT_MOST = 200;
const KEY_AT_MOST = 64;

const boundedSpec = (spec: PublishedSpec): PublishedSpec => {
	const isClipped = spec.isClipped || spec.text.length > SPEC_TEXT_AT_MOST;
	return { id: spec.id, key: spec.key, text: spec.text.slice(0, SPEC_TEXT_AT_MOST), isClipped };
};

export const boundedSpecs = (specs: Specs): Specs => ({ specs: specs.specs.slice(0, ITEMS_AT_MOST).map(boundedSpec) });

const isSpec = (value: unknown): value is PublishedSpec =>
	isRecord(value) && boundedLine(value.id, ID_AT_MOST) && isString(value.key) && value.key.length <= KEY_AT_MOST &&
	isString(value.text) && value.text.length <= SPEC_TEXT_AT_MOST && typeof value.isClipped === "boolean";

export const decodeSpecs = (value: unknown): Specs => {
	if (!isRecord(value) || !Array.isArray(value.specs) || value.specs.length > ITEMS_AT_MOST || !value.specs.every(isSpec)) throw new Error("Not published specs.");
	return { specs: value.specs.map(boundedSpec) };
};

export const specTextOf = (specs: Specs, id: string): SpecText | null => {
	const found = specs.specs.find((spec) => spec.id === id);
	return found === undefined ? null : { text: found.text, isClipped: found.isClipped };
};
