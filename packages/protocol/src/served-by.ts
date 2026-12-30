import { isRegionPath } from "./model-names";
import { providerName } from "./sign-ins";

const HOSTS: Readonly<Record<string, string>> = {
  anthropic: "Anthropic",
  azure: "Azure",
  bedrock: "Amazon Bedrock",
  fireworks: "Fireworks",
  fireworks_ai: "Fireworks",
  gemini: "Google",
  google: "Google",
  openai: "OpenAI",
  vertex_ai: "Vertex AI",
};

const regionName = (region: string): string =>
  region.toLowerCase() === "global"
    ? "Global"
    : /^[a-z]{2,5}$/i.test(region)
      ? region.toUpperCase()
      : region;

const between = (_: string, index: number, path: readonly string[]) =>
  index > 0 && index < path.length - 1;

export const namesARegion = (model: string): boolean =>
  model.split("/").filter(between).some(isRegionPath);

export const regionless = (model: string): string =>
  model
    .split("/")
    .filter((part, ...at) => !between(part, ...at) || !isRegionPath(part))
    .join("/");

export const servedBy = (model: string): string | null => {
  const [provider, ...rest] = model.split("/");
  if (!provider || rest.length === 0) return null;
  const middle = rest.slice(0, -1);
  const through = HOSTS[provider] ?? providerName(provider);
  const region = middle.find((part) => isRegionPath(part));
  const host =
    middle.flatMap((part) => HOSTS[part] ?? [])[0] ??
    (region === undefined
      ? null
      : (middle.find((part) => part !== region) ?? null));
  if (region !== undefined) return `${host ?? through} · ${regionName(region)}`;
  return host === null || host === through
    ? through
    : `${host} via ${through} · region unknown`;
};
