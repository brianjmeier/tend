import {
  isSweepDue,
  recordedSweeps,
  sightedOrphans,
  SWEEP_LOOK_MS,
  sweepsOf as genericSweepsOf,
  sweepWatchOf,
  withSweepWatch,
  type Json,
  type Sighted,
  type Sweeps as GenericSweeps,
  type Swept as GenericSwept,
  type SweepWatch,
} from "tend";

import { SEED_LIMIT_MS, START_LIMIT_MS } from "./supabase";

export { SWEEP_LOOK_MS };

export const SWEEP_GRACE_MS = START_LIMIT_MS + SEED_LIMIT_MS;

export type Swept = {
  readonly project: string;
  readonly machine: string;
  readonly at: number;
  readonly unnamedFor: number;
};

export type Watch = SweepWatch;

export type Sweeps = {
  readonly machines: { readonly [machine: string]: Watch };
  readonly swept: readonly Swept[];
};

export type { Sighted };

const toGenericSwept = (one: Swept): GenericSwept => ({
  id: one.project,
  machine: one.machine,
  at: one.at,
  unnamedFor: one.unnamedFor,
});
const fromGenericSwept = (one: GenericSwept): Swept => ({
  project: one.id,
  machine: one.machine,
  at: one.at,
  unnamedFor: one.unnamedFor,
});
const toGeneric = (sweeps: Sweeps): GenericSweeps => ({
  machines: sweeps.machines,
  swept: sweeps.swept.map(toGenericSwept),
});
const fromGeneric = (sweeps: GenericSweeps): Sweeps => ({
  machines: sweeps.machines,
  swept: sweeps.swept.map(fromGenericSwept),
});

export const sweepsOf = (kept: Json | null): Sweeps => {
  if (kept !== null && typeof kept === "object" && !Array.isArray(kept)) {
    const obj = kept as Readonly<Record<string, Json>>;
    if (Array.isArray(obj.swept)) {
      const normalized: Json = {
        ...obj,
        swept: obj.swept.map((one: Json) => {
          if (
            one !== null &&
            typeof one === "object" &&
            !Array.isArray(one) &&
            "project" in one
          ) {
            const { project, ...rest } = one as Readonly<Record<string, Json>>;
            return { ...rest, id: project ?? "" };
          }
          return one;
        }),
      };
      return fromGeneric(genericSweepsOf(normalized));
    }
  }
  return fromGeneric(genericSweepsOf(kept));
};

export const sweepsJson = (sweeps: Sweeps): Json =>
  JSON.parse(JSON.stringify(sweeps)) as Json;

export const watchOf = (sweeps: Sweeps, machine: string): Watch =>
  sweepWatchOf(toGeneric(sweeps), machine);

export const isDue = isSweepDue;

export const sighted = (
  listed: readonly string[],
  named: ReadonlySet<string>,
  before: Watch["unnamed"],
  now: number,
): Sighted => sightedOrphans(listed, named, before, now, SWEEP_GRACE_MS);

export const withWatch = (
  sweeps: Sweeps,
  machine: string,
  watch: Watch,
): Sweeps => fromGeneric(withSweepWatch(toGeneric(sweeps), machine, watch));

export const recorded = (
  sweeps: Sweeps,
  machine: string,
  unnamed: Watch["unnamed"],
  swept: readonly Swept[],
): Sweeps =>
  fromGeneric(
    recordedSweeps(
      toGeneric(sweeps),
      machine,
      unnamed,
      swept.map(toGenericSwept),
    ),
  );

// Keep the database toolkit's historical "project" field at the store boundary.
export const readSweeps = (kept: Json | null): GenericSweeps =>
  toGeneric(sweepsOf(kept));
export const writeSweeps = (sweeps: GenericSweeps): Json =>
  sweepsJson(fromGeneric(sweeps));
