import {
  PAIRING_MINUTES,
  type CodeEnded,
  type PhoneAsk,
  type PhoneDevice,
  type PhoneLine,
  type PhoneShown,
} from "../../protocol/src/phone";
import type { RelayHere } from "../../protocol/src/relay-here";
import { ageOf } from "./age";

export type PhoneReading =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly shown: PhoneShown }
  | { readonly kind: "refused"; readonly why: string };

export type PhoneTone = "off" | "quiet" | "working" | "refused";

export type PhonePairingView = {
  readonly code: string;
  readonly link: string;
  readonly ends: string;
  readonly connecting: string | null;
};

export type PhoneDeviceView = {
  readonly id: string;
  readonly name: string;
  readonly seen: string;
  readonly paired: string;
};

export type PhoneSwitch = { readonly on: boolean; readonly relay: string };

export type RelayAdvice =
  | { readonly kind: "unset" }
  | { readonly kind: "this-computer-only" }
  | { readonly kind: "refused"; readonly why: string };

export type PairPress =
  | { readonly kind: "none" }
  | { readonly kind: "open" }
  | { readonly kind: "held"; readonly why: string };

export type RelayHereView = {
  readonly on: boolean;
  readonly tone: PhoneTone;
  readonly words: string | null;
};

export const phoneReachesOf = (machine: string): string =>
  `A phone reaches ${machine}`;

export const relayHereOf = (machine: string): string =>
  `Run a relay on ${machine}`;

export const RELAY_UNSET =
  "Write the address of a relay you run elsewhere, or turn the relay on above.";

export const relayOnlyHereOf = (machine: string): string =>
  `No phone reaches the relay on ${machine} yet: it answers ${machine} only.`;

export const PAIR_HELD = "Pairing waits for the relay's https address.";

export const PAIRING_ELSEWHERE =
  "For a phone on another network: scan it in Tend";

export const PAIRING_CONNECTING =
  "Still connecting to the relay: the code works once the line is up.";

export const RELAY_HTTPS =
  "A phone reaches a relay only over https: put Tailscale or Caddy in front of the relay, and write its https address here.";

export const RELAY_SHOWN = [
  "Put https in front",
  "What a relay can see, and what it cannot",
  "Point Tend at it",
] as const;

export const RELAY_ELSEWHERE =
  'A container host and Cloudflare run the relay from a copy of Tend\'s repository: their steps are under "Any container host" and "Cloudflare" in its apps/relay/README.md.';

type ReadmeLine = { readonly text: string; readonly heading: string | null };

const FENCE = "```";

const HEADING = /^#+ (.*)$/;

const readmeLines = (readme: string): readonly ReadmeLine[] => {
  const lines: ReadmeLine[] = [];
  let fenced = false;
  for (const text of readme.split("\n")) {
    const heading =
      fenced || text.startsWith(FENCE) ? null : HEADING.exec(text);
    if (text.startsWith(FENCE)) fenced = !fenced;
    lines.push({ text, heading: heading === null ? null : heading[1]! });
  }
  return lines;
};

const sectionOf = (
  lines: readonly ReadmeLine[],
  heading: string,
): readonly string[] => {
  const start = lines.findIndex((line) => line.heading === heading);
  if (start === -1) return [];
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => line.heading !== null);
  return [
    `## ${heading}`,
    ...(end === -1 ? after : after.slice(0, end)).map((line) => line.text),
  ];
};

export const relayInstructions = (readme: string): string => {
  const lines = readmeLines(readme);
  return [
    ...RELAY_SHOWN.flatMap((heading) => sectionOf(lines, heading)),
    RELAY_ELSEWHERE,
  ].join("\n");
};

export type PhoneView = {
  readonly tone: PhoneTone;
  readonly words: string;
  readonly setting: PhoneSwitch | null;
  readonly relay: RelayAdvice | null;
  readonly relayHere: RelayHereView | null;
  readonly pair: PairPress;
  readonly pairing: PhonePairingView | null;
  readonly ended: string | null;
  readonly devices: readonly PhoneDeviceView[];
};

const phones = (count: number): string =>
  `${count} phone${count === 1 ? "" : "s"}`;

const ago = (iso: string, now: number): string => {
  const age = ageOf(iso, now);
  return age === "0m" ? "just now" : `${age} ago`;
};

const lineWords = (
  line: PhoneLine,
  paired: number,
): { readonly tone: PhoneTone; readonly words: string } => {
  if (line.kind === "off") return { tone: "off", words: "The phone is off." };
  if (line.kind === "no-relay")
    return { tone: "quiet", words: "No relay is set." };
  if (line.kind === "unusable-relay")
    return {
      tone: "refused",
      words: `The relay's address is kept but not dialled: ${line.why}`,
    };
  if (line.kind === "refused")
    return {
      tone: "refused",
      words: `The relay refused this daemon: ${line.why}`,
    };
  if (line.kind === "taken")
    return {
      tone: "refused",
      words:
        "Another daemon took this daemon's place at the relay, so this one stopped. Turn the phone off and on again to take it back.",
    };
  if (line.kind === "failed")
    return {
      tone: "refused",
      words: `The phone could not start: ${line.why}. Fix that, then turn the phone off and on again.`,
    };
  if (line.kind === "dialling" && line.why !== null)
    return {
      tone: "working",
      words: `Dialling the relay again, try ${line.attempt}: ${line.why}`,
    };
  if (line.kind === "dialling")
    return { tone: "working", words: "Dialling the relay." };
  if (paired === 0) return { tone: "quiet", words: "Waiting for a phone." };
  return { tone: "quiet", words: `Paired with ${phones(paired)}.` };
};

const relayAdvice = (shown: PhoneShown, words: string): RelayAdvice | null => {
  if (shown.line.kind === "unusable-relay")
    return { kind: "refused", why: words };
  if (shown.relay !== "") return null;
  return shown.relayHere.kind === "off"
    ? { kind: "unset" }
    : { kind: "this-computer-only" };
};

const pairable = (line: PhoneLine): boolean =>
  line.kind === "up" || line.kind === "dialling";

const pairPressOf = (shown: PhoneShown): PairPress => {
  if (!pairable(shown.line)) return { kind: "none" };
  return shown.relay === "" || shown.relay.startsWith("http:")
    ? { kind: "held", why: PAIR_HELD }
    : { kind: "open" };
};

export const relayHereView = (here: RelayHere): RelayHereView => {
  if (here.kind === "off") return { on: false, tone: "off", words: null };
  if (here.kind === "starting")
    return { on: true, tone: "working", words: "Starting the relay." };
  if (here.kind === "listening")
    return {
      on: true,
      tone: "quiet",
      words: `The relay listens at ${here.url}.`,
    };
  return {
    on: true,
    tone: "refused",
    words: `The relay stopped: ${here.why}${/[.!?]$/.test(here.why) ? "" : "."} Turn it off and on again to start it.`,
  };
};

const minutesLeft = (ends: string, now: number): number => {
  const left = Date.parse(ends) - now;
  return left > 0
    ? Math.min(PAIRING_MINUTES, Math.max(1, Math.floor(left / 60_000)))
    : 0;
};

const pairingView = (
  shown: PhoneShown,
  now: number,
): PhonePairingView | null => {
  const { pairing } = shown;
  if (pairing === null || !pairable(shown.line)) return null;
  const left = minutesLeft(pairing.ends, now);
  if (!(left > 0)) return null;
  return {
    code: `${pairing.code.slice(0, 4)} ${pairing.code.slice(4)}`,
    link: pairing.link,
    ends: `The code works for ${left} more minute${left === 1 ? "" : "s"}.`,
    connecting: shown.line.kind === "up" ? null : PAIRING_CONNECTING,
  };
};

const endedWords = (ended: CodeEnded): string => {
  if (ended.kind === "used") return `The last code paired ${ended.device}.`;
  if (ended.kind === "spent")
    return `Someone tried the last code ${ended.tries} times without the right letters, so it stopped working and they were not let in.`;
  return "The last code ran out of time before a phone used it.";
};

const deviceView = (device: PhoneDevice, now: number): PhoneDeviceView => ({
  id: device.id,
  name: device.name,
  seen: `Last seen ${ago(device.seen, now)}`,
  paired: `Paired ${ago(device.paired, now)}`,
});

export const phoneView = (reading: PhoneReading, now: number): PhoneView => {
  if (reading.kind === "reading")
    return {
      tone: "working",
      words: "Asking about the phone.",
      setting: null,
      relay: null,
      relayHere: null,
      pair: { kind: "none" },
      pairing: null,
      ended: null,
      devices: [],
    };
  if (reading.kind === "refused")
    return {
      tone: "refused",
      words: reading.why,
      setting: null,
      relay: null,
      relayHere: null,
      pair: { kind: "none" },
      pairing: null,
      ended: null,
      devices: [],
    };
  const { shown } = reading;
  const said = lineWords(shown.line, shown.devices.length);
  return {
    ...said,
    setting: { on: shown.on, relay: shown.relay },
    relay: relayAdvice(shown, said.words),
    relayHere: relayHereView(shown.relayHere),
    pair: pairPressOf(shown),
    pairing: pairingView(shown, now),
    ended:
      pairable(shown.line) && shown.ended !== null
        ? endedWords(shown.ended)
        : null,
    devices: shown.devices.map((device) => deviceView(device, now)),
  };
};

export type NamedWords = {
  readonly before: string;
  readonly name: string;
  readonly after: string;
};

export type PhoneAskView = {
  readonly label: string;
  readonly title: NamedWords;
  readonly number: string;
  readonly line: NamedWords;
  readonly note: { readonly title: string; readonly body: string };
};

export const PAIR_ASKED = "Pair";

export const NOT_THIS_PHONE = "Not this phone";

const groupedNumber = (number: string): string =>
  `${number.slice(0, 3)} ${number.slice(3)}`;

export const phoneAskView = (ask: PhoneAsk): PhoneAskView => {
  const number = groupedNumber(ask.number);
  const label = `Pair ${ask.name}?`;
  return {
    label,
    title: { before: "Pair ", name: ask.name, after: "?" },
    number,
    line: {
      before: "Pair only if ",
      name: ask.name,
      after: " shows the same number. It will reach this computer's gardens.",
    },
    note: { title: label, body: `Pair only if the phone shows ${number}.` },
  };
};
