import {
  decodedOr,
  dict,
  list,
  struct,
  text,
  whole,
  type Json,
} from "../../../protocol/src/index";
import { MINUTE } from "./lease";

export const SWEEP_LOOK_MS = 5 * MINUTE;

const SWEPT_KEPT = 10;

export type Swept = {
  readonly id: string;
  readonly machine: string;
  readonly at: number;
  readonly unnamedFor: number;
};

export type Watch = {
  readonly lookedAt: number;
  readonly unnamed: { readonly [id: string]: number };
};

export type Sweeps = {
  readonly machines: { readonly [machine: string]: Watch };
  readonly swept: readonly Swept[];
};

const NONE: Sweeps = { machines: {}, swept: [] };

const UNWATCHED: Watch = { lookedAt: 0, unnamed: {} };

const watchCodec = struct<Watch>({
  lookedAt: whole,
  unnamed: dict(text, whole),
});

const sweepsCodec = struct<Sweeps>({
  machines: dict(text, watchCodec),
  swept: list(
    struct<Swept>({ id: text, machine: text, at: whole, unnamedFor: whole }),
  ),
});

export const sweepsOf = (kept: Json | null): Sweeps =>
  decodedOr(sweepsCodec, kept, NONE);

export const sweepsJson = (sweeps: Sweeps): Json =>
  JSON.parse(JSON.stringify(sweeps)) as Json;

export const watchOf = (sweeps: Sweeps, machine: string): Watch =>
  sweeps.machines[machine] ?? UNWATCHED;

export const isDue = (watch: Watch, now: number): boolean =>
  now - watch.lookedAt >= SWEEP_LOOK_MS;

export type Sighted = {
  readonly unnamed: { readonly [id: string]: number };
  readonly due: readonly string[];
};

export const sighted = (
  listed: readonly string[],
  named: ReadonlySet<string>,
  before: Watch["unnamed"],
  now: number,
  graceMs: number,
): Sighted => {
  const unnamed = Object.fromEntries(
    [...new Set(listed)]
      .filter((id) => !named.has(id))
      .map((id) => [id, before[id] ?? now] as const),
  );
  return {
    unnamed,
    due: Object.keys(unnamed).filter((id) => now - unnamed[id]! >= graceMs),
  };
};

export const withWatch = (
  sweeps: Sweeps,
  machine: string,
  watch: Watch,
): Sweeps => ({
  ...sweeps,
  machines: { ...sweeps.machines, [machine]: watch },
});

export const recorded = (
  sweeps: Sweeps,
  machine: string,
  unnamed: Watch["unnamed"],
  swept: readonly Swept[],
): Sweeps => {
  const watch = watchOf(sweeps, machine);
  const left = Object.fromEntries(
    Object.entries(unnamed).filter(
      ([id]) => !swept.some((one) => one.id === id),
    ),
  );
  return {
    machines: { ...sweeps.machines, [machine]: { ...watch, unnamed: left } },
    swept: [...swept, ...sweeps.swept].slice(0, SWEPT_KEPT),
  };
};
