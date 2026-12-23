import {
  dict,
  list,
  nullable,
  real,
  struct,
  text,
  whole,
  json,
  union,
} from "./decode";
import { TendyId, ToolkitId } from "./ids";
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

const resourceKind = struct<ResourceKind>({
  toolkit: ToolkitId,
  name: text,
  leases: union<LeasesRead>({
    read: { rows: list(listedRow) },
    failed: { why: text },
  }),
});

const HELD_LEASES = "tend.resources.held.";

export const heldLeasesKey = (garden: TendyId): string =>
  `${HELD_LEASES}${garden}`;

export const gardenOfHeldLeases = (key: string): string | null =>
  key.startsWith(HELD_LEASES) ? key.slice(HELD_LEASES.length) : null;

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

// A login, a query and a fragment can each hold a password or a token.
export const withoutLogin = (address: string): string => {
  if (!/[@?#]/.test(address)) return address;
  const scheme = SCHEME.exec(address)?.[0] ?? "";
  const url = scheme === "" ? null : URL.parse(address);
  if (url !== null && url.username === "" && url.password === "")
    return address.split(/[?#]/)[0]!;
  const rest = address.slice(scheme.length);
  return `${scheme}${rest.slice(rest.lastIndexOf("@") + 1).split(/[?#]/)[0]!}`;
};

export const safeKinds = (
  kinds: readonly ResourceKind[],
): readonly ResourceKind[] =>
  kinds.map((kind) =>
    kind.leases.kind === "failed"
      ? kind
      : {
          ...kind,
          leases: {
            kind: "read",
            rows: kind.leases.rows.map((row) => ({
              ...row,
              address: row.address === null ? null : withoutLogin(row.address),
            })),
          },
        },
  );

export type LeasesHeld = {
  readonly kinds: readonly ResourceKind[];
  readonly at: number;
};

export const leasesHeld = dict(
  text,
  struct<LeasesHeld>({ kinds: list(resourceKind), at: whole }),
);

export type MachineResources = MessageOf<typeof machineResources>;
export const machineResources = message({
  load: nullable(struct<Load>({ average: real, cores: whole })),
  memory: nullable(room),
  disk: nullable(room),
  kinds: list(resourceKind),
});

export type ResourcesAsked = {
  readonly machine: string;
  readonly garden: TendyId;
};

export const resourcesAsked = struct<ResourcesAsked>({
  machine: text,
  garden: TendyId,
});

export type ResourcePress = {
  readonly machine: string;
  readonly garden: TendyId;
  readonly toolkit: ToolkitId;
  readonly label: string;
  readonly tool: string;
  readonly input: Json;
};

export const resourcePress = struct<ResourcePress>({
  machine: text,
  garden: TendyId,
  toolkit: ToolkitId,
  label: text,
  tool: text,
  input: json,
});
