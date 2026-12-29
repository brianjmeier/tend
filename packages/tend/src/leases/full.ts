import { MINUTE } from "./minute";

/** When a machine is too full for Leasehold to start more on it, whatever its kind. */
export type Full = {
  readonly loadPerCore: number;
  readonly memoryFreeMb: number;
};

/** The longest that a full machine alone holds something back: Leasehold starts it after five minutes all the same, and late ones ten seconds apart. */
export const HELD_BY_THE_MACHINE_MS = 10 * MINUTE;

const HOLDS_BACK = /waits for the machine, which has (.+?) free \(/;

/** What Leasehold says of one that only a full machine holds back, or null of any other. */
export const machineFull = (message: unknown): string | null => {
  const lacks =
    typeof message === "string" ? HOLDS_BACK.exec(message)?.[1] : undefined;
  return lacks === undefined
    ? null
    : `This machine has ${lacks} free to start more`;
};
