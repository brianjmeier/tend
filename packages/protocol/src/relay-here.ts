import { text, union } from "./decode";

export const PHONE_RELAY_HERE_SETTING = "phone.relay-here";

export type RelayHere =
  | { readonly kind: "off" }
  | { readonly kind: "starting" }
  | { readonly kind: "listening"; readonly url: string }
  | { readonly kind: "stopped"; readonly why: string };

export const RELAY_SAYS = "tend relay: ";

export const ENDS_WITH_PARENT = "--ends-with-parent";

const LISTENING = `${RELAY_SAYS}listening on `;

export const relayListeningLine = (url: string): string => `${LISTENING}${url}`;

export const relayListeningIn = (line: string): string | null =>
  line.startsWith(LISTENING) ? line.slice(LISTENING.length) : null;

export const relayHere = union<RelayHere>({
  off: {},
  starting: {},
  listening: { url: text },
  stopped: { why: text },
});
