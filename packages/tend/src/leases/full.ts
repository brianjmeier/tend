import { MINUTE } from "./minute";

export type Full = {
  readonly loadPerCore: number;
  readonly memoryFreeMb: number;
};

export const HELD_BY_THE_MACHINE_MS = 10 * MINUTE;

const LACKING: Readonly<Record<string, string>> = {
  processor: "too little of its processor",
  memory: "too little memory",
};

export const machineFull = (lacks: unknown): string | null => {
  const words = typeof lacks === "string" ? LACKING[lacks] : undefined;
  return words === undefined
    ? null
    : `This machine has ${words} free to start more`;
};
