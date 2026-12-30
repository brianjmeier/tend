import {
  isRecord,
  type KeysTaken,
  type SignedInHow,
} from "../../protocol/src/index";
import type { World } from "../../world/src/index";
import type { Daemon } from "./environment";
import type { Fields } from "./fields";
import type { Takes } from "./index";

export type SignIns = ReadonlyMap<string, SignedInHow>;

type Reads = Pick<World, "files" | "env">;

export type Endpoint =
  | { readonly kind: "endpoint"; readonly endpoint: string }
  | { readonly kind: "none"; readonly why: string };

export type NamedKeys = {
  readonly taken: KeysTaken;
  readonly endpoint: (
    world: Reads,
    of: Pick<ApiConnection, "provider" | "endpoint">,
  ) => Promise<Endpoint>;
};

export type ApiKey = { readonly endpoint: string; readonly key: string };

export type ApiConnection = ApiKey & { readonly provider: string | null };

export type HeldKey = ApiConnection | "unusable" | null;

export type ProgramAuth = {
  readonly takes: Takes;
  readonly billing: (daemon: Daemon) => "subscription" | "managed";
  readonly providers:
    | { readonly kind: "one" }
    | {
        readonly kind: "many";
        readonly signIns: (world: Reads) => Promise<SignIns>;
      };
  readonly keys: NamedKeys | null;
};

export const managed = (): "managed" => "managed";

export const signInsIn = (
  stored: Fields,
  kinds: Readonly<Record<string, SignedInHow>>,
): SignIns =>
  new Map(
    Object.entries(stored).map(([provider, one]) => [
      provider,
      (isRecord(one) && typeof one.type === "string"
        ? kinds[one.type]
        : undefined) ?? "unknown",
    ]),
  );
