import { createContext, useContext } from "react";

import {
  DIALING_MACHINE,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import type { Data } from "../../../../packages/view/src/index";
import {
  hereMachineOf,
  DIALED_WORDS,
  machineWords,
  machineWordsAt,
} from "../../../../packages/view/src/machines";
import {
  EVERY_CALL,
  offeredBy,
  type Offered,
} from "../../../../packages/view/src/offered";
import type { PhoneWords } from "../../../../packages/view/src/phone-line";
import type { HomeElsewhere } from "../../../../packages/view/src/set-up";
import { WHOLE_PAGES, wordsPages, type PageReader } from "../pages/book";
import type { Asked, SurfaceAsk, SurfaceRead } from "../phone/surface";
import type { LastData } from "../use-daemon";

export type Versions = {
  readonly here: string;
  readonly computer: string | null;
  readonly outdated: boolean;
};

export type ThisPhone = {
  readonly name: string;
  readonly relay: string;
  readonly words: PhoneWords;
  readonly versions: Versions;
  readonly forget: () => Promise<void>;
};

export type SettingsHeld =
  | { readonly kind: "every" }
  | { readonly kind: "own"; readonly phone: ThisPhone };

export type MachineNaming = (
  data: Pick<Data, "machines">,
) => (machine: string) => string;

export type Arrival =
  | { readonly kind: "home" }
  | { readonly kind: "share" }
  | { readonly kind: "tendy" | "question"; readonly tendy: TendyId }
  | { readonly kind: "elsewhere" };

export type Arrivals = {
  readonly next: () => Arrival | null;
  readonly watch: (changed: () => void) => () => void;
  readonly taken: (arrival: Arrival) => void;
};

export const NO_ARRIVALS: Arrivals = {
  next: () => null,
  watch: () => () => {},
  taken: () => {},
};

export type NativePhone =
  | { readonly kind: "none" }
  | {
      readonly kind: "native";
      readonly pushFailure: string | null;
      readonly read: SurfaceRead;
      readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
    };

export const NO_NATIVE: NativePhone = { kind: "none" };

export type DesignScripts =
  | { readonly kind: "run" }
  | { readonly kind: "checked"; readonly said: string }
  | { readonly kind: "held"; readonly said: string };

const RUN: DesignScripts = { kind: "run" };

const UNPROVEN: DesignScripts = {
  kind: "held",
  said: "Its scripts run only where Tend has proven its frames sealed, so here it shows as it first draws.",
};

export const designScriptsOn = (
  native: NativePhone,
  words: PhoneWords,
): DesignScripts => {
  const platform = native.kind === "native" ? native.read.platform : null;
  if (platform === "ios") return RUN;
  if (platform === "android")
    return { kind: "checked", said: words.scriptsHeld };
  return { kind: "held", said: words.scriptsHeld };
};

export const canAssist = (native: NativePhone): boolean =>
  native.kind === "native" && native.read.assistant !== "unavailable";

const windowMachineWords: MachineNaming = (data) =>
  machineWordsAt(hereMachineOf(data));

export type GardenReach = {
  readonly offered: Offered;
  readonly tellsTheLine: boolean;
  readonly settings: SettingsHeld;
  readonly homeElsewhere: HomeElsewhere | null;
  readonly pages: PageReader;
  readonly machineWords: MachineNaming;
  readonly arrivals: Arrivals;
  readonly native: NativePhone;
  readonly designScripts: DesignScripts;
  readonly last: LastData | null;
};

export const WINDOW_REACH: GardenReach = {
  offered: offeredBy(EVERY_CALL),
  tellsTheLine: true,
  settings: { kind: "every" },
  homeElsewhere: null,
  pages: WHOLE_PAGES,
  machineWords: windowMachineWords,
  arrivals: NO_ARRIVALS,
  native: NO_NATIVE,
  designScripts: RUN,
  last: null,
};

const THROUGH_THE_RELAY: Offered = offeredBy((name) => PHONE_CALLS.has(name));

const phoneMachineWords = (machine: string): string =>
  machine === DIALING_MACHINE ? DIALED_WORDS : machineWords(machine);

export const nativeReach = (
  phone: ThisPhone,
  native: NativePhone,
  arrivals: Arrivals,
  last: LastData | null,
): GardenReach => ({
  offered: THROUGH_THE_RELAY,
  tellsTheLine: false,
  settings: { kind: "own", phone },
  homeElsewhere: phone.words.homeElsewhere,
  pages: wordsPages(phone.words),
  machineWords: () => phoneMachineWords,
  arrivals,
  native,
  designScripts: designScriptsOn(native, phone.words),
  last,
});

export const relayReach = (phone: ThisPhone): GardenReach =>
  nativeReach(phone, NO_NATIVE, NO_ARRIVALS, null);

/** What a client may do while it shows a kept copy: no Stop, no Begin, no writing on a draft and no Start, since a turn it shows may have ended, a draft may have begun and a garden may have gone since. */
export const keptReach = (reach: GardenReach): GardenReach => ({
  ...reach,
  offered: {
    ...reach.offered,
    stopTurns: false,
    beginTendies: false,
    writeCards: false,
    startTendies: false,
  },
});

export const ReachContext = createContext<GardenReach | null>(null);

export const useReach = (): GardenReach => {
  const reach = useContext(ReachContext);
  if (reach === null)
    throw new Error("What this client may do is handed in at the app's root.");
  return reach;
};

export const usePairedApp = (): boolean =>
  useContext(ReachContext)?.settings.kind === "own";

export const useOffered = (): Offered => useReach().offered;

export const useMachineWords = (): MachineNaming =>
  useContext(ReachContext)?.machineWords ?? windowMachineWords;

export const useNative = (): NativePhone =>
  useContext(ReachContext)?.native ?? NO_NATIVE;

export const useDesignScripts = (): DesignScripts =>
  useContext(ReachContext)?.designScripts ?? UNPROVEN;
