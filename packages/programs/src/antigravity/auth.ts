import type { ProgramAuth } from "../auth";

const KEYED = [
  "AGY_ADC_AUTH",
  "AGY_LLM_GATEWAY_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];

export const AUTH: ProgramAuth = {
  takes: { kind: "none" },
  billing: (daemon) =>
    KEYED.some((name) => daemon[name]) ? "managed" : "subscription",
  providers: { kind: "one" },
  keys: null,
};
