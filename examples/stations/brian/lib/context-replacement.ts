import type { Ask } from "./asks";

export const REPLACEMENT_VERBS = ["contextSource", "replaceContext", "landReplacement"] as const;

export const replacementOperationsOf = (workersId: string): string[] => REPLACEMENT_VERBS.map((verb) => `actions.${workersId}.${verb}`);

export const isReplacementAsk = (ask: Ask): boolean => ask.kind === "confirm" && ask.about !== null && ask.about.kind === "context";
