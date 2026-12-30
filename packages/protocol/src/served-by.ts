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

const REGION =
  /^(?:global|us|eu|uk|apac|(?:us|eu|ap|ca|sa|me|af|asia|europe)-[a-z]+-?\d+)$/i;

const REGION_NAMES: Readonly<Record<string, string>> = {
  global: "Global",
  us: "US",
  eu: "EU",
  uk: "UK",
  apac: "APAC",
};

const regionName = (region: string): string =>
  REGION_NAMES[region.toLowerCase()] ?? region;

export const servedBy = (model: string): string | null => {
  const [provider, host, ...rest] = model.split("/");
  if (!provider || !host) return null;
  if (rest.length === 0) return providerName(provider);
  const region = rest.slice(0, -1).find((part) => REGION.test(part));
  return `${HOSTS[host] ?? host} · ${region === undefined ? "region not stated" : regionName(region)}`;
};
