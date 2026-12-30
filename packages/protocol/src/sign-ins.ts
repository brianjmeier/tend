import type { PickedCredential } from "./picks";

export type HeldBy =
  | { readonly kind: "program" }
  | { readonly kind: "signIn"; readonly provider: string }
  | { readonly kind: "folder"; readonly name: string }
  | { readonly kind: "key"; readonly id: string }
  | { readonly kind: "name"; readonly name: string };

const SIGN_IN = "signin.";
const KEY = "api.";

export const heldBy = (credential: PickedCredential): HeldBy => {
  if (credential.kind === "own") return { kind: "program" };
  const { name } = credential;
  if (credential.kind === "home") return { kind: "folder", name };
  if (name.startsWith(SIGN_IN))
    return { kind: "signIn", provider: name.slice(SIGN_IN.length) };
  if (name.startsWith(KEY)) return { kind: "key", id: name.slice(KEY.length) };
  return { kind: "name", name };
};

export const credentialOf = (held: HeldBy): PickedCredential => {
  switch (held.kind) {
    case "program":
      return { kind: "own" };
    case "folder":
      return { kind: "home", name: held.name };
    case "signIn":
      return { kind: "tag", name: SIGN_IN + held.provider };
    case "key":
      return { kind: "tag", name: KEY + held.id };
    case "name":
      return { kind: "tag", name: held.name };
  }
};

export const programHolds = (credential: PickedCredential): boolean => {
  const { kind } = heldBy(credential);
  return kind === "program" || kind === "signIn";
};

export const sameCredential = (
  a: PickedCredential,
  b: PickedCredential,
): boolean =>
  a.kind === b.kind &&
  (a.kind === "own" || (b.kind !== "own" && a.name === b.name));

export const holderOf = (credential: PickedCredential): PickedCredential =>
  programHolds(credential) ? { kind: "own" } : credential;

export const runsOnKey = (credential: PickedCredential): boolean => {
  const { kind } = heldBy(credential);
  return kind === "key" || kind === "name";
};

const NAMES: Readonly<Record<string, string>> = {
  anthropic: "Anthropic",
  "github-copilot": "GitHub Copilot",
  google: "Google",
  litellm: "LiteLLM",
  ollama: "Ollama",
  openai: "OpenAI",
  "openai-codex": "OpenAI Codex",
  opencode: "OpenCode Zen",
  "opencode-go": "OpenCode Go",
  openrouter: "OpenRouter",
  xai: "xAI",
};

export const providerName = (provider: string): string =>
  NAMES[provider] ?? provider;

export const providerOf = (model: string): string | null => {
  const slash = model.indexOf("/");
  return slash > 0 ? model.slice(0, slash) : null;
};

export const signInWords = (credential: PickedCredential): string => {
  const held = heldBy(credential);
  switch (held.kind) {
    case "program":
      return "the machine's own sign-in";
    case "signIn":
      return `its sign-in to ${providerName(held.provider)}`;
    case "folder":
      return `the account ${held.name}`;
    case "key":
      return "an API key";
    case "name":
      return `the key ${held.name}`;
  }
};
