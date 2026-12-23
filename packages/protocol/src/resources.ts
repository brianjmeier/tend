import {
  list,
  nullable,
  real,
  struct,
  text,
  whole,
  json,
  union,
} from "./decode";
import { ToolkitId } from "./ids";
import { message, type MessageOf } from "./message";
import { listedRow, type ListedRow } from "./readings";
import type { Json } from "./decode";

export type Load = { readonly average: number; readonly cores: number };

export type Room = { readonly total: number; readonly free: number };

export type LeasesRead =
  | { readonly kind: "read"; readonly rows: readonly ListedRow[] }
  | { readonly kind: "failed"; readonly why: string };

export type ResourceKind = {
  readonly toolkit: ToolkitId;
  readonly name: string;
  readonly leases: LeasesRead;
};

const room = struct<Room>({ total: whole, free: whole });

export type MachineResources = MessageOf<typeof machineResources>;
export const machineResources = message({
  load: nullable(struct<Load>({ average: real, cores: whole })),
  memory: nullable(room),
  disk: nullable(room),
  kinds: list(
    struct<ResourceKind>({
      toolkit: ToolkitId,
      name: text,
      leases: union<LeasesRead>({
        read: { rows: list(listedRow) },
        failed: { why: text },
      }),
    }),
  ),
});

export type ResourcesAsked = { readonly machine: string };

export const resourcesAsked = struct<ResourcesAsked>({ machine: text });

export type ResourcePress = {
  readonly machine: string;
  readonly toolkit: ToolkitId;
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
};

export const resourcePress = struct<ResourcePress>({
  machine: text,
  toolkit: ToolkitId,
  label: text,
  tool: text,
  input: json,
});
