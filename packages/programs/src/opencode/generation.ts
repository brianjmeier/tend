export const VERSION_ARGS = ["--version"] as const;

export type Generation = {
  readonly major: number | null;
  readonly modelsArgs: readonly string[];
};

export const V1: Generation = { major: 1, modelsArgs: ["--pure", "models"] };

export const V2: Generation = {
  major: 2,
  modelsArgs: ["models", "--standalone"],
};

export const UNKNOWN: Generation = { major: null, modelsArgs: ["models"] };

const GENERATIONS: ReadonlyMap<number, Generation> = new Map([
  [1, V1],
  [2, V2],
]);

export const generationOf = (versionText: string): Generation => {
  const match = /(?:^|\s)v?(\d+)\./.exec(versionText.trim());
  if (match === null) return UNKNOWN;
  const major = Number(match[1]);
  if (GENERATIONS.has(major)) return GENERATIONS.get(major)!;
  return major > 2 ? V2 : UNKNOWN;
};
