import type { Control, Json } from "../../protocol/src/index";
import { NO_SSH_HOSTS, type HostsRead } from "./set-up";

const MINUTE_MS = 60_000;

export type CountShown = {
  readonly value: number;
  readonly least: number;
  readonly most: number;
};

export const countShownOf = (
  value: Json,
  count: Extract<Control, { readonly kind: "count" }>,
): CountShown => ({
  value: typeof value === "number" ? value : count.least,
  least: count.least,
  most: count.most,
});

export type LengthParts = { readonly hours: number; readonly minutes: number };

export const lengthPartsOf = (value: Json): LengthParts => {
  const minutes = typeof value === "number" ? Math.round(value / MINUTE_MS) : 0;
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
};

export const lengthOf = (parts: LengthParts): number =>
  (parts.hours * 60 + parts.minutes) * MINUTE_MS;

export type HostRow = { readonly host: string; readonly chosen: boolean };

export type HostPicks = {
  readonly word: string;
  readonly rows: readonly HostRow[];
  readonly notes: readonly string[];
};

export const CHOOSE_A_HOST = "Choose a host";

const READING_HOSTS = "Reading ~/.ssh/config on this machine.";

const unlisted = (
  value: string,
  hosts: readonly string[],
): readonly string[] =>
  value === "" || hosts.includes(value)
    ? []
    : [`${value} is not in ~/.ssh/config on this machine.`];

export const hostPicksOf = (read: HostsRead, value: Json): HostPicks => {
  const chosen = typeof value === "string" ? value : "";
  const word = chosen === "" ? CHOOSE_A_HOST : chosen;
  if (read.kind === "reading")
    return { word, rows: [], notes: [READING_HOSTS] };
  if (read.kind === "refused") return { word, rows: [], notes: [read.why] };
  const { hosts, notes } = read.hosts;
  const said =
    hosts.length === 0 && notes.length === 0 ? [NO_SSH_HOSTS] : notes;
  return {
    word,
    rows: hosts.map((host) => ({ host, chosen: host === chosen })),
    notes: [...unlisted(chosen, hosts), ...said],
  };
};
