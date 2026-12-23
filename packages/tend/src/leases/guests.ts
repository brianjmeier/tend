import type { Answer } from "../../../protocol/src/index";
import type { Tend } from "../tend";

export type Guest = { readonly owner: string; readonly workspace: string };
export type GuestAction =
  | { kind: "lease"; needs: string }
  | { kind: "keep"; kept: boolean }
  | { kind: "release"; lease: string | null }
  | { kind: "held" | "using" };

export type GuestPool = {
  readonly variants: readonly string[];
  call(tend: Tend, guest: Guest, action: GuestAction): Promise<Answer>;
};

export const isGuest = (owner: string): boolean =>
  /^mcp-[a-f0-9]{24}$/.test(owner);
