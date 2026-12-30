import { isRecord, type SignedInHow } from "../../protocol/src/index";
import { FileError, type World } from "../../world/src/index";
import type { Daemon } from "./environment";
import type { Takes } from "./index";

export type SignIns = ReadonlyMap<string, SignedInHow>;

type Reads = Pick<World, "files" | "env">;

export type Endpoint =
  | { readonly kind: "endpoint"; readonly endpoint: string }
  | { readonly kind: "none"; readonly why: string };

export type NamedKeys =
  | {
      readonly address: "asked";
      readonly endpoint: (given: string) => Endpoint;
    }
  | {
      readonly address: "known";
      readonly endpoint: (world: Reads, provider: string) => Promise<Endpoint>;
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

export const readJson = async (
  world: Pick<World, "files">,
  path: string,
): Promise<unknown> => {
  try {
    return JSON.parse(new TextDecoder().decode(await world.files.read(path)));
  } catch (error) {
    if (error instanceof FileError || error instanceof SyntaxError) return null;
    throw error;
  }
};

export const signInsIn = (
  stored: unknown,
  kinds: Readonly<Record<string, SignedInHow>>,
): SignIns =>
  new Map(
    Object.entries(isRecord(stored) ? stored : {}).map(([provider, one]) => [
      provider,
      (isRecord(one) && typeof one.type === "string"
        ? kinds[one.type]
        : undefined) ?? "unknown",
    ]),
  );
