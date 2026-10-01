export const REPLACEMENT_VERBS = ["contextSource", "replaceContext", "landReplacement"] as const;

export const replacementOperationsOf = (workersId: string): string[] => REPLACEMENT_VERBS.map((verb) => `actions.${workersId}.${verb}`);
