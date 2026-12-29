import { MINUTE } from "./minute";

/** When a machine is too full for Leasehold to start more on it, whatever its kind. */
export type Full = {
  readonly loadPerCore: number;
  readonly memoryFreeMb: number;
};

/** The longest that a full machine alone holds something back: Leasehold starts it after five minutes all the same, and late ones ten seconds apart. */
export const HELD_BY_THE_MACHINE_MS = 10 * MINUTE;

const LACKING: Readonly<Record<string, string>> = {
  processor: "too little of its processor",
  memory: "too little memory",
};

/** What to say of one that only a full machine holds back, by what Leasehold says it lacks, or null of any other. */
export const machineFull = (lacks: unknown): string | null => {
  const words = typeof lacks === "string" ? LACKING[lacks] : undefined;
  return words === undefined
    ? null
    : `This machine has ${words} free to start more`;
};
