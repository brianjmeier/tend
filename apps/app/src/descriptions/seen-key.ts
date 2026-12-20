import type { TendyId } from "../../../../packages/protocol/src/index";

export const seenKey = (tendy: TendyId): string => `tend.canvas.seen.${tendy}`;
