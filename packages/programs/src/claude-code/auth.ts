import type { ProgramAuth } from "../auth";
import { externallyManaged, HOME } from "./launch";

const ANTHROPIC = "https://api.anthropic.com";

const originOf = (input: string): string | null => {
  if (!input.trim()) return ANTHROPIC;
  if (!URL.canParse(input)) return null;
  const url = new URL(input);
  return url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    url.pathname === "/"
    ? url.origin
    : null;
};

export const AUTH: ProgramAuth = {
  takes: { kind: "home", home: HOME },
  billing: (daemon) => (externallyManaged(daemon) ? "managed" : "subscription"),
  providers: { kind: "one" },
  keys: {
    taken: { kind: "asked", name: "Anthropic API", address: ANTHROPIC },
    endpoint: async (_, { provider, endpoint: given }) => {
      const endpoint = provider === null ? originOf(given) : null;
      return endpoint === null
        ? {
            kind: "none",
            why: "Enter an HTTPS origin with no path, credentials, query or fragment.",
          }
        : { kind: "endpoint", endpoint };
    },
  },
};
