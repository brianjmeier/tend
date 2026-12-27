import { partKey } from "../runtime/stores";
import type { PartKey } from "../state/index";

const SCOPE = "stored";
export const STORED = `${SCOPE}/`;
export const partOf = (key: string): PartKey => partKey([SCOPE, key]);
