import type {
  ModelBan,
  ModelId,
  ModelOffer,
  ProgramName,
} from "../../../../packages/protocol/src/index";
import type {
  Credential,
  ModelRefusal,
  Route,
} from "../../../../packages/programs/src/index";
import type { Free } from "./ledger";
export type CredentialKind = Credential["kind"];

export type FencedProgram = {
  readonly program: ProgramName;
  readonly kinds: readonly CredentialKind[];
};

export type Fence = {
  readonly programs: readonly ProgramName[] | null;
  readonly kinds: readonly FencedProgram[];
  readonly denyProviders: readonly string[];
};

export const ANYTHING: Fence = { programs: null, kinds: [], denyProviders: [] };

const KIND_WORDS: Readonly<Record<CredentialKind, string>> = {
  home: "an account home",
  tag: "a key tag",
  own: "its own sign-in",
};

const providerOf = (model: ModelId): string | null => {
  const slash = model.indexOf("/");
  return slash < 0 ? null : model.slice(0, slash);
};

type Fenced =
  | { readonly kind: "program" }
  | { readonly kind: "credential" }
  | { readonly kind: "provider"; readonly provider: string };

export const fencedBy = (fence: Fence, route: Route): Fenced | null => {
  if (fence.programs !== null && !fence.programs.includes(route.program))
    return { kind: "program" };
  const kinds =
    fence.kinds.find((fenced) => fenced.program === route.program)?.kinds ??
    null;
  if (kinds !== null && !kinds.includes(route.credential.kind))
    return { kind: "credential" };
  const provider = route.model === null ? null : providerOf(route.model);
  if (provider !== null && fence.denyProviders.includes(provider))
    return { kind: "provider", provider };
  return null;
};

const fencedWords = (
  fenced: Fenced,
  route: Route,
  shown: (program: ProgramName) => string,
): string => {
  if (fenced.kind === "program")
    return `the program ${shown(route.program)} is outside its fence`;
  if (fenced.kind === "credential")
    return `${shown(route.program)} on ${KIND_WORDS[route.credential.kind]} is outside its fence`;
  return `the provider ${fenced.provider} is outside its fence`;
};

export const fenceRefuses = (
  fence: Fence,
  route: Route,
  shown: (program: ProgramName) => string,
): string | null => {
  const fenced = fencedBy(fence, route);
  return fenced === null ? null : fencedWords(fenced, route, shown);
};

export type BanOn = (
  route: Route,
  offers: readonly ModelOffer[],
) => ModelBan | null;
export type RoutingEvent =
  | { readonly kind: "refused"; readonly refusal: ModelRefusal }
  | { readonly kind: "warned" }
  | { readonly kind: "wake" }
  | { readonly kind: "idle" }
  | { readonly kind: "pinned" };

export type Why =
  | { readonly kind: "left"; readonly refusal: ModelRefusal }
  | { readonly kind: "freed" }
  | { readonly kind: "pinned" };

export type Decision =
  | { readonly kind: "stay" }
  | {
      readonly kind: "move";
      readonly freshSession: boolean;
      readonly to: Route;

      readonly why: Why;
    }
  | { readonly kind: "hold"; readonly until: Free | null };
