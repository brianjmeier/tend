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
    address: "asked",
    endpoint: (given) => {
      const endpoint = originOf(given);
      return endpoint === null
        ? {
            kind: "none",
            why: "Enter an HTTPS origin with no path, credentials, query or fragment.",
          }
        : { kind: "endpoint", endpoint };
    },
  },
};
