import { decodeWith, struct, text } from "../../protocol/src/decode";
import { keptKeyPair, keptKeyPairOf } from "../../protocol/src/keys";
import {
  deviceNameRefusal,
  isPairingPlace,
  notPairedHere,
  PAIRING_CODE,
  readPairingLink,
  type PairingLink,
} from "../../protocol/src/phone";
import type { WireOurs } from "../../protocol/src/wire";
import { thrownWords, type KeyPair, type Timers } from "../../world/src/index";
import { isRefused, isWaits, parsedJson, type Called } from "./index";
import type { RelayClient, Sealed } from "./relay";
import {
  handedOver,
  openLine,
  type Admit,
  type Down,
  type Handed,
  type Place,
  type Reach,
  type Stage,
} from "./sealed";

export type Pairing = Sealed & {
  readonly device: string;
  readonly name: string;
};

export type Written =
  | { readonly kind: "written" }
  | { readonly kind: "refused"; readonly why: string };

export type Keep = {
  read(): string | null;
  write(text: string): Written;
  clear(): void;
};

export type MemoryKeep = Keep & { text(): string | null };

export const memoryKeep = (): MemoryKeep => {
  let held: string | null = null;
  return {
    read: () => held,
    write: (said) => {
      held = said;
      return { kind: "written" };
    },
    clear: () => {
      held = null;
    },
    text: () => held,
  };
};

const pairing = struct<Pairing>({
  relay: text,
  route: text,
  seal: text,
  key: keptKeyPairOf("sign"),
  device: text,
  name: text,
});

export type KeptRead =
  | { readonly kind: "none" }
  | { readonly kind: "kept"; readonly pairing: Pairing }
  | { readonly kind: "spoiled" };

const SPOILED: KeptRead = { kind: "spoiled" };

export const keptPairing = (keep: Keep): KeptRead => {
  const said = keep.read();
  if (said === null) return { kind: "none" };
  const parsed = parsedJson(said);
  if (parsed.kind === "broken") return SPOILED;
  const read = decodeWith(pairing, parsed.value);
  return read.kind === "decoded" && isPairingPlace(read.value)
    ? { kind: "kept", pairing: read.value }
    : SPOILED;
};

export const keepPairing = (keep: Keep, kept: Pairing): Written =>
  keep.write(JSON.stringify({ ...kept, key: keptKeyPair(kept.key) }));

export const forgetPairing = (keep: Keep): void => keep.clear();

export const PAIRING_LINK_MAX_BYTES = 4096;

export type LinkRefused =
  | { readonly kind: "too-long" }
  | { readonly kind: "not-a-link" }
  | { readonly kind: "unreadable"; readonly why: string };

export type LinkRead =
  { readonly kind: "link"; readonly link: PairingLink } | LinkRefused;

export const linkRead = (said: string): LinkRead => {
  if (
    said.length > PAIRING_LINK_MAX_BYTES ||
    new TextEncoder().encode(said).length > PAIRING_LINK_MAX_BYTES
  )
    return { kind: "too-long" };
  try {
    const link = readPairingLink(said.trim());
    return link === null ? { kind: "not-a-link" } : { kind: "link", link };
  } catch (error) {
    return { kind: "unreadable", why: thrownWords(error) };
  }
};

export type Paired =
  | {
      readonly kind: "paired";
      readonly pairing: Pairing;
      readonly line: Handed;
    }
  | LinkRefused
  | { readonly kind: "name"; readonly why: string }
  | { readonly kind: "denied"; readonly why: string }
  | { readonly kind: "down"; readonly down: Down };

export type PairStep = "dialling" | Stage;

export const NOT_A_CODE =
  "a pairing code is 8 letters and digits, from A to Z and 2 to 7";

type Named =
  | { readonly kind: "named"; readonly name: string }
  | { readonly kind: "name"; readonly why: string };

const namedAs = (name: string): Named => {
  const named = name.trim();
  const refused = deviceNameRefusal(named);
  return refused === null
    ? { kind: "named", name: named }
    : { kind: "name", why: refused };
};

const pairedOver = async (
  place: Place,
  admit: Admit,
  reach: Reach,
  ours: WireOurs,
  step: (step: PairStep) => void,
  stop: AbortSignal,
): Promise<Paired> => {
  step("dialling");
  try {
    const key: KeyPair = await reach.crypto.mint("sign");
    const at: Place = {
      relay: place.relay,
      route: place.route,
      seal: place.seal,
    };
    const opening = await openLine(reach, at, key, admit, ours, step, stop);
    if (opening.kind === "denied") return { kind: "denied", why: opening.why };
    if (opening.kind === "down") return { kind: "down", down: opening.down };
    return {
      kind: "paired",
      pairing: {
        ...at,
        key,
        device: opening.admitted.device,
        name: opening.admitted.name,
      },
      line: handedOver(opening),
    };
  } catch {
    return { kind: "down", down: { kind: "refused", refusal: "failed" } };
  }
};

export const pairFrom = async (
  link: string,
  name: string,
  reach: Reach,
  ours: WireOurs,
  step: (step: PairStep) => void,
  stop: AbortSignal,
): Promise<Paired> => {
  const read = linkRead(link);
  if (read.kind !== "link") return read;
  const named = namedAs(name);
  if (named.kind === "name") return named;
  return pairedOver(
    read.link,
    { kind: "pair", code: read.link.code, name: named.name },
    reach,
    ours,
    step,
    stop,
  );
};

export const pairByNumber = async (
  place: Place,
  name: string,
  reach: Reach,
  ours: WireOurs,
  step: (step: PairStep) => void,
  number: (number: string) => void,
  stop: AbortSignal,
): Promise<Paired> => {
  if (!isPairingPlace(place)) return { kind: "not-a-link" };
  const named = namedAs(name);
  if (named.kind === "name") return named;
  return pairedOver(
    place,
    { kind: "ask", name: named.name, number },
    reach,
    ours,
    step,
    stop,
  );
};

export const typedCode = (typed: string): string | null => {
  const code = typed.replace(/[\s-]/g, "").toUpperCase();
  return PAIRING_CODE.test(code) ? code : null;
};

export const pairByCode = async (
  place: Place,
  typed: string,
  name: string,
  reach: Reach,
  ours: WireOurs,
  step: (step: PairStep) => void,
  stop: AbortSignal,
): Promise<Paired> => {
  if (!isPairingPlace(place)) return { kind: "not-a-link" };
  const code = typedCode(typed);
  if (code === null) return { kind: "denied", why: NOT_A_CODE };
  const named = namedAs(name);
  if (named.kind === "name") return named;
  return pairedOver(
    place,
    { kind: "cpace", code, name: named.name },
    reach,
    ours,
    step,
    stop,
  );
};

export const UNPAIR_MS = 5_000;

export type Unpaired = "confirmed" | "unconfirmed";

const answeredGone = (said: Called<"phone.unpair">): boolean => {
  if (isRefused(said))
    return said.kind === "unauthorized" && notPairedHere(said.why);
  return !isWaits(said) && said.kind === "done";
};

export const unpairFrom = (
  client: Pick<RelayClient, "call" | "state">,
  timers: Timers,
): Promise<Unpaired> =>
  new Promise((resolve) => {
    const state = client.state();
    if (state.kind === "unpaired" && notPairedHere(state.why))
      return resolve("confirmed");
    const late = timers.setTimeout(() => resolve("unconfirmed"), UNPAIR_MS);
    const settled = (left: Unpaired): void => {
      timers.clearTimeout(late);
      resolve(left);
    };
    client.call("phone.unpair", {}).then(
      (said) => settled(answeredGone(said) ? "confirmed" : "unconfirmed"),
      () => settled("unconfirmed"),
    );
  });
