import {
  SETTINGS_TOPICS,
  buildCalled,
  candidateIdOf,
  versionOfBuild,
} from "../../protocol/src/index";
import type { Paired, PairStep, Unpaired } from "../../client/src/pairing";
import type { RelayState } from "../../client/src/relay";
import type { Differs, Down, Refusal } from "../../client/src/sealed";
import {
  LINE_REQUEST_BYTES_BOUND,
  PAIRING_CODE_LETTERS,
  type PairingLink,
} from "../../protocol/src/phone";
export { NOT_THE_CODE } from "../../protocol/src/phone";
import type { HomeElsewhere } from "./set-up";

export type Device = "phone" | "iPad" | "tablet";

const A_DEVICE: Readonly<Record<Device, string>> = {
  phone: "a phone",
  iPad: "an iPad",
  tablet: "a tablet",
};

export type PairingTone = "working" | "said" | "refused";

export type PairingEnded =
  | Exclude<Paired, { readonly kind: "paired" }>
  | { readonly kind: "spoiled" }
  | { readonly kind: "unread"; readonly why: string }
  | {
      readonly kind: "unkept";
      readonly why: string;
      readonly left: Unpaired;
    };

export type Route = "link" | "list" | "scan" | "code";

export type Progress =
  | {
      readonly kind: "working";
      readonly step: PairStep;
      readonly relay: string;
    }
  | {
      readonly kind: "ended";
      readonly ended: PairingEnded;
      readonly route: Route;
    };

export type Unconfirmed = { readonly kind: "unconfirmed" };

export type Uncleared = {
  readonly kind: "uncleared";
  readonly why: string;
  /** Whether the computer said it took the phone off its list. */
  readonly left: Unpaired;
};

export type Pairing = Progress | Unconfirmed | Uncleared;

export type PairingShown = {
  readonly tone: PairingTone;
  readonly words: string;
};

export type Piece = {
  readonly kind: "words" | "name" | "press";
  readonly text: string;
};

export type Phrase = readonly Piece[];

const said = (text: string): Piece => ({ kind: "words", text });

const named = (text: string): Piece => ({ kind: "name", text });

const pressed = (text: string): Piece => ({ kind: "press", text });

export const phraseText = (phrase: Phrase): string =>
  phrase.map((piece) => piece.text).join("");

export const hostOf = (relay: string): string =>
  URL.canParse(relay) ? new URL(relay).host : relay;

const STEP_WORDS: Readonly<Record<PairStep, (host: string) => string>> = {
  dialling: (host) => `Reaching the relay at ${host}.`,
  sealing: (host) => `Opening a sealed line to the computer through ${host}.`,
  proving: (host) => `Pairing with the computer through ${host}.`,
};

const sentence = (words: string): string =>
  /[.!?]$/.test(words) ? words : `${words}.`;

const THE_PHONE_ON_THE_COMPUTER = `On the computer, open Settings, then ${SETTINGS_TOPICS.phone}, find the computer's name`;

const NEW_CODE = `${THE_PHONE_ON_THE_COMPUTER}, and make a new pairing code.`;

const FIRST_LETTER = /^./u;

const ownSentence = (words: string): string =>
  sentence(words.replace(FIRST_LETTER, (letter) => letter.toUpperCase()));

export const REPLACES =
  "The pairing it has now is then removed from its computer.";

export type Offer =
  { readonly kind: "offered"; readonly link: PairingLink } | Pairing;

export type OfferPress = "pair" | "replace" | "keep" | "close";

export type OfferShown = {
  readonly title: string;
  readonly code: string | null;
  readonly words: string;
  readonly tone: PairingTone;
  readonly presses: readonly OfferPress[];
};

export type Held =
  | { readonly kind: "kept" | "pairing"; readonly relay: string }
  | { readonly kind: "none" };

const WITH_THE_COMPUTER = "with the computer that shows this code";

const NOT_SHOWN = "If the computer is not showing this code, close this.";

const OFFERED_PRESSES: Readonly<Record<Held["kind"], readonly OfferPress[]>> = {
  none: ["pair", "close"],
  pairing: ["replace", "close"],
  kept: ["replace", "keep"],
};

export type LinePress = "try" | "pair";

export type LineShown = {
  readonly title: string;
  readonly words: string;
  readonly doing: string | null;
  readonly press: LinePress | null;
};

type Said = { readonly title: string; readonly words: string };

export type LineWordShown = LineShown & {
  readonly kind: "reconnecting" | "waiting" | "behind";
  readonly word: string;
  readonly waits: string | null;
};

export const sameLineWord = (
  one: LineWordShown | null,
  other: LineWordShown | null,
): boolean =>
  one === other ||
  (one !== null &&
    other !== null &&
    one.kind === other.kind &&
    one.word === other.word &&
    one.waits === other.waits &&
    one.title === other.title &&
    one.words === other.words &&
    one.doing === other.doing &&
    one.press === other.press);

export type LineSaid =
  | { readonly kind: "notice"; readonly shown: LineShown }
  | { readonly kind: "word"; readonly shown: LineWordShown };

export const turnedAway = ({ kind }: RelayState): boolean =>
  kind === "unpaired" || kind === "outdated";

export const asOf = (time: string): string => `as of ${time}`;

export const cameBy = (time: string): string => `Showing what came by ${time}.`;

const WAITS =
  "Messages you write now wait here and go once the connection is back.";

const LINE_WORDS: Readonly<Record<LineWordShown["kind"], string>> = {
  reconnecting: "Reconnecting…",
  waiting: "Not connected",
  behind: "Catching up",
};

const secondsWords = (left: number): string => {
  const seconds = Math.ceil(left / 1_000);
  if (seconds <= 0) return "Trying again now.";
  return `Trying again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
};

type Waiting = Extract<RelayState, { readonly kind: "waiting" }>;

export type LineHeard =
  | { readonly kind: "state"; readonly state: RelayState }
  | { readonly kind: "tried" };

export type LineWorded = {
  readonly state: RelayState;
  readonly fell: Waiting | null;
};

const retrying = ({ kind }: RelayState): boolean =>
  kind === "dialling" || kind === "sealing" || kind === "proving";

export const lineWorded = (state: RelayState): LineWorded => ({
  state,
  fell: state.kind === "waiting" ? state : null,
});

export const lineHeard = (worded: LineWorded, heard: LineHeard): LineWorded => {
  if (heard.kind !== "state") return { ...worded, fell: null };
  const { state } = heard;
  if (state.kind === "waiting") return { state, fell: state };
  return { state, fell: retrying(state) ? worded.fell : null };
};

export const wordedOn = ({ state, fell }: LineWorded): RelayState =>
  fell ?? state;

export type FindWords = {
  readonly looking: string;
  readonly lookingHere: string;
  readonly sameWifi: string;
  readonly found: string;
  readonly onThisWifi: string;
  readonly notYours: string;
  readonly none: string;
  readonly joinOrScan: string;
  readonly denied: string;
  readonly deniedHow: string;
  readonly failed: string;
  readonly failedHow: (why: string) => string;
  readonly reaching: (computer: string) => Phrase;
  readonly number: string;
  readonly pressPair: (computer: string) => Phrase;
  readonly itMatches: string;
  readonly waitingForPair: (computer: string) => Phrase;
  readonly scan: string;
  readonly scanned: string;
  readonly pairing: string;
  readonly cameraRefused: string;
  readonly cameraMissing: string;
  readonly code: string;
  readonly codeLetter: (at: number) => string;
  readonly foundCode: (computers: readonly string[]) => string;
  readonly wrongCode: string;
  readonly noCode: string;
  readonly paired: (computer: string) => Phrase;
  readonly opening: string;
  readonly scanShort: string;
  readonly scanTheCode: string;
  readonly scanInstead: string;
  readonly typeACode: string;
  readonly cancel: string;
  readonly close: string;
};

export type PhoneWords = {
  readonly title: string;
  readonly find: FindWords;
  readonly staysListed: string;
  readonly unconfirmed: string;
  readonly leaving: string;
  readonly tooBig: string;
  readonly homeElsewhere: HomeElsewhere;
  readonly appearance: string;
  readonly outdated: (met: Differs) => string;
  readonly pairing: (pairing: Pairing) => PairingShown;
  readonly offer: (offer: Offer, held: Held) => OfferShown;
  readonly line: (
    state: RelayState,
    kept: boolean,
    now: number,
  ) => LineSaid | null;
  readonly notCrossed: string;
  readonly scriptsHeld: string;
};

const TRIES_AGAIN = "Tend tries again each time you open it.";

export const phoneWordsFor = (device: Device): PhoneWords => {
  const it = `this ${device}`;
  const It = `This ${device}`;
  const NEW_LINK = `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and open its link on ${it}.`;
  const TAILS: Readonly<
    Record<
      Route,
      { readonly again: string; readonly anew: string; readonly denied: string }
    >
  > = {
    link: {
      again: "then open the link again.",
      anew: NEW_LINK,
      denied: NEW_CODE,
    },
    list: {
      again: "then pick your computer again.",
      anew: "Pick your computer to ask again.",
      denied: "Pick your computer to ask again.",
    },
    scan: {
      again: "then scan the code again.",
      anew: `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and scan it.`,
      denied: `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and scan it.`,
    },
    code: {
      again: "then type the code again.",
      anew: `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and type it.`,
      denied: `${THE_PHONE_ON_THE_COMPUTER}, make a new pairing code, and type it.`,
    },
  };
  const STAYS_LISTED = `${It} stays listed on the computer until you remove it there.`;
  const MAY_LIST = `did not confirm, so it may still list ${it}: revoke it there if it does.`;
  const UNREACHED = `${It} cannot reach the relay.`;
  const REFUSAL_WORDS: Readonly<Record<Refusal, string>> = {
    closed: "The line closed before the computer sealed it.",
    unsealed: "The computer did not seal the line in time.",
    unread: "The computer did not say which version it speaks.",
    unproved: `The computer did not let ${it} in in time.`,
    broken: "Something came over the line that its seal does not open.",
    failed: `${It} could not open the line.`,
  };

  const REFUSED_CONNECTION: Readonly<Record<Refusal, string>> = {
    closed: "Tend on your computer closed the connection before it was ready.",
    unsealed:
      "Tend on your computer did not finish opening the connection in time.",
    unread: "Tend on your computer did not say which version it runs.",
    unproved: "Tend on your computer did not accept the pairing in time.",
    broken: "Something came over the connection that Tend could not read.",
    failed: "Tend could not open the connection.",
  };

  const outdated = (met: Differs): string => {
    if (met.behind === "phone")
      return `${It}'s app (${met.ours}) is older than Tend on the computer (${buildCalled(met.theirs)}): install the ${device}'s app again from the same Tend as the computer.`;
    if (met.behind === "daemon")
      return `Tend on the computer (${buildCalled(met.theirs)}) is older than ${it}'s app (${met.ours}): update Tend on the computer, then try again.`;
    if (
      candidateIdOf(met.theirs) !== null &&
      versionOfBuild(met.theirs) === met.ours
    )
      return `${It}'s app and Tend on the computer are different builds of ${met.ours}. Update Tend on the computer. If it has no update, install the app that belongs to its build, ${buildCalled(met.theirs)}.`;
    return `${It}'s app (${met.ours}) and Tend on the computer (${buildCalled(met.theirs)}) speak different wires: install both from the same Tend.`;
  };

  const downWords = (down: Down, route: Route): string => {
    const { again, anew } = TAILS[route];
    if (down.kind === "no-relay")
      return `${UNREACHED} Check ${it} is online, ${again}`;
    if (down.kind === "away")
      return `The relay answers, but the computer is not on it. Check Tend is running on the computer with the phone turned on, ${again}`;
    if (down.kind === "outdated") return outdated(down.met);
    if (down.kind === "unpaired")
      return `${sentence(`The computer refused ${it}: ${down.why}`)} ${anew}`;
    const why =
      down.kind === "refused"
        ? REFUSAL_WORDS[down.refusal]
        : "The line to the computer closed before pairing.";
    return `${why} ${anew}`;
  };

  const deniedWords = (why: string, route: Route): string =>
    route === "list"
      ? ownSentence(why)
      : sentence(`The computer refused the pairing: ${why}`);

  const endedWords = (ended: PairingEnded, route: Route): string => {
    const { again, anew, denied } = TAILS[route];
    if (ended.kind === "spoiled")
      return `The pairing ${it} kept could not be read, so pair ${it} again. ${STAYS_LISTED}`;
    if (ended.kind === "unread")
      return `${sentence(`${It} could not read its pairing: ${ended.why}`)} Nothing was removed. Close Tend on ${it} and open it again, or pair it again.`;
    if (ended.kind === "unkept")
      return `${sentence(`${It} could not keep the pairing: ${ended.why}`)} ${anew}${ended.left === "confirmed" ? "" : ` ${STAYS_LISTED}`}`;
    if (ended.kind === "not-a-link")
      return `That is not a pairing link. ${anew}`;
    if (ended.kind === "too-long")
      return `That link is too long to be a pairing link. ${anew}`;
    if (ended.kind === "unreadable")
      return `${sentence(`${It} could not read that link: ${ended.why}`)} Update Tend on ${it}, ${again}`;
    if (ended.kind === "name")
      return sentence(`${It}'s name was refused: ${ended.why}`);
    if (ended.kind === "denied")
      return `${deniedWords(ended.why, route)} ${denied}`;
    return downWords(ended.down, route);
  };

  const unconfirmed = `${It} forgot its pairing. The computer ${MAY_LIST}`;

  const pairing = (shown: Pairing): PairingShown => {
    if (shown.kind === "working")
      return {
        tone: "working",
        words: STEP_WORDS[shown.step](hostOf(shown.relay)),
      };
    if (shown.kind === "unconfirmed")
      return { tone: "said", words: unconfirmed };
    if (shown.kind === "uncleared")
      return {
        tone: "refused",
        words: `${sentence(`${It} forgot its pairing, but could not remove everything it kept: ${shown.why}`)} ${TRIES_AGAIN}${shown.left === "confirmed" ? "" : ` The computer ${MAY_LIST}`}`,
      };
    return { tone: "refused", words: endedWords(shown.ended, shown.route) };
  };

  const offeredWords = (relay: string, held: Held): string => {
    const host = hostOf(relay);
    if (held.kind === "none")
      return `It pairs ${it} ${WITH_THE_COMPUTER}, through ${host}. ${NOT_SHOWN}`;
    const heldHost = hostOf(held.relay);
    const pairs =
      host === heldHost
        ? `It would pair ${it} again, ${WITH_THE_COMPUTER}, through ${host}.`
        : `It would pair ${it} ${WITH_THE_COMPUTER}, through ${host} instead of ${heldHost}.`;
    return held.kind === "kept"
      ? `${pairs} ${REPLACES} ${NOT_SHOWN}`
      : `${pairs} ${NOT_SHOWN}`;
  };

  const offer = (offered: Offer, held: Held): OfferShown => {
    if (offered.kind === "offered")
      return {
        title: "A pairing link arrived",
        code: offered.link.code,
        words: offeredWords(offered.link.relay, held),
        tone: "working",
        presses: OFFERED_PRESSES[held.kind],
      };
    if (offered.kind === "unconfirmed")
      return {
        title: "Paired with the new link",
        code: null,
        words: `The computer ${it} was paired with before ${MAY_LIST}`,
        tone: "said",
        presses: ["close"],
      };
    if (offered.kind === "uncleared")
      return {
        title: "Paired with the computer",
        code: null,
        words: `${sentence(`${It} could not remove everything it kept before this pairing: ${offered.why}`)} ${TRIES_AGAIN}${offered.left === "confirmed" ? "" : ` The computer ${it} was paired with before ${MAY_LIST}`}`,
        tone: "said",
        presses: ["close"],
      };
    const { tone, words } = pairing(offered);
    if (offered.kind === "working")
      return {
        title: "Pairing with the new link",
        code: null,
        words,
        tone,
        presses: [],
      };
    return {
      title:
        held.kind === "kept"
          ? `${It} stays paired as it was`
          : "That link was not used",
      code: null,
      words,
      tone,
      presses: ["close"],
    };
  };

  const RECONNECTING: Said = {
    title: "Reconnecting to your computer",
    words:
      "The connection to your computer dropped, and Tend is opening it again.",
  };

  const waitingWords = ({ down }: Waiting): Said => {
    if (down.kind === "no-relay")
      return {
        title: "Cannot reach your computer",
        words: `Check ${it} has Wi-Fi or mobile data. If it does, the connection to your computer may be down for a moment.`,
      };
    if (down.kind === "away")
      return {
        title: "Your computer is not answering",
        words:
          "Tend on your computer is not reachable: the computer may be asleep, Tend may be closed, or Phone may be off in Tend's Settings.",
      };
    if (down.kind === "dropped")
      return {
        title: "The connection to your computer dropped",
        words:
          "Tend tries again by itself and shows what came last until then.",
      };
    return {
      title: "Your computer did not open the connection",
      words: REFUSED_CONNECTION[down.refusal],
    };
  };

  const waitingShown = (state: Waiting, now: number): LineShown => ({
    ...waitingWords(state),
    doing: secondsWords(state.again - now),
    press: "try",
  });

  const shownOf = (state: RelayState, now: number): LineShown | null => {
    if (state.kind === "up" || state.kind === "stopped") return null;
    if (state.kind === "waiting") return waitingShown(state, now);
    if (state.kind === "unpaired")
      return {
        title: `${It} is not paired any more`,
        words: sentence(`The computer refused ${it}: ${state.why}`),
        doing: null,
        press: "pair",
      };
    if (state.kind === "outdated")
      return {
        title: `${It} and the computer speak different versions`,
        words: outdated(state.met),
        doing: null,
        press: "try",
      };
    if (state.attempt <= 1) return null;
    return { ...RECONNECTING, doing: null, press: null };
  };

  const behind: LineWordShown = {
    kind: "behind",
    word: LINE_WORDS.behind,
    title: "Catching up with the computer",
    words:
      "This is what came from your computer last. What is new is on its way.",
    doing: null,
    press: null,
    waits: null,
  };

  const line = (
    state: RelayState,
    kept: boolean,
    now: number,
  ): LineSaid | null => {
    const shown = shownOf(state, now);
    if (shown === null) return kept ? { kind: "word", shown: behind } : null;
    if (turnedAway(state)) return { kind: "notice", shown };
    const kind = state.kind === "waiting" ? "waiting" : "reconnecting";
    return {
      kind: "word",
      shown: { ...shown, kind, word: LINE_WORDS[kind], waits: WAITS },
    };
  };

  const itMatches = "Yes";

  const find: FindWords = {
    looking: "Let's find your computer.",
    lookingHere: "Looking on this Wi-Fi…",
    sameWifi: "Open Tend on the computer, on the same Wi-Fi.",
    found: "I found these computers.",
    onThisWifi: "Tend · on this Wi-Fi",
    notYours: "Not yours? Scan or type the code from it.",
    none: "I can't find your computer on this Wi-Fi.",
    joinOrScan:
      "Join the computer's Wi-Fi, or scan the code: scanning works from any network.",
    denied: "I'm not allowed to look on this Wi-Fi.",
    deniedHow: `Scan the code or type it instead. To let me look, allow Tend on the local network in ${it}'s Settings.`,
    failed: "I couldn't look for your computer.",
    failedHow: (why) => `${ownSentence(why)} Scan the code or type it instead.`,
    reaching: (computer) => [said("Asking "), named(computer), said("…")],
    number: "Does your computer show this number?",
    pressPair: (computer) => [
      said("If it does, press "),
      pressed("Pair"),
      said(" on "),
      named(computer),
      said(" and "),
      pressed(itMatches),
      said(" here."),
    ],
    itMatches,
    waitingForPair: (computer) => [
      said("Waiting for Pair on "),
      named(computer),
      said("…"),
    ],
    scan: "Point me at the code on the computer.",
    scanned: "Found it!",
    pairing: "Pairing…",
    cameraRefused: `Tend may not use ${it}'s camera. Type the code instead, or allow the camera for Tend in ${it}'s Settings.`,
    cameraMissing: `${It}'s camera cannot be used here. Type the code instead.`,
    code: "What's the code on the computer?",
    codeLetter: (at) => `Letter ${at} of ${PAIRING_CODE_LETTERS}`,
    foundCode: (computers) =>
      `Found ${new Intl.ListFormat("en", { type: "conjunction" }).format(computers)}`,
    wrongCode: "Hmm, that's not the code the computer shows.",
    noCode: `No computer on this Wi-Fi is showing a code. Make one on the computer in Settings, then ${SETTINGS_TOPICS.phone}, or scan it instead.`,
    paired: (computer) => [
      said(`Paired! ${It} reaches `),
      named(computer),
      said("."),
    ],
    opening: "Opening Home…",
    scanShort: "Scan",
    scanTheCode: "Scan the code",
    scanInstead: "Scan instead",
    typeACode: "Type a code",
    cancel: "Cancel",
    close: "Close",
  };

  return {
    title: It,
    find,
    staysListed: STAYS_LISTED,
    unconfirmed,
    leaving: `Asking the computer to remove ${it} from its list.`,
    tooBig: `${it} sends at most ${LINE_REQUEST_BYTES_BOUND / (1024 * 1024)} MB to the computer at once`,
    homeElsewhere: {
      title: "Home is not started on the computer yet",
      words: `Start it there: open Tend on the computer and press “Start Home here”. ${It} opens the garden by itself once Home is there.`,
    },
    appearance: `On ${A_DEVICE[device]}, Tend follows the ${device}'s own light and dark.`,
    outdated,
    pairing,
    offer,
    line,
    notCrossed: `This page is drawn on the computer only: it runs a script, and scripts do not run on ${it}.`,
    scriptsHeld: `Its scripts run only where Tend can keep them sealed, and it cannot on ${it}, so it shows as it first draws and does not click through.`,
  };
};

export type Named = { readonly name: string; readonly device: Device };

export const deviceNameOf = (agent: string, touchPoints: number): Named => {
  if (agent.includes("iPhone")) return { name: "iPhone", device: "phone" };
  if (
    agent.includes("iPad") ||
    (agent.includes("Macintosh") && touchPoints > 1)
  )
    return { name: "iPad", device: "iPad" };
  if (agent.includes("Android") && agent.includes("Mobile"))
    return { name: "Android phone", device: "phone" };
  if (agent.includes("Android"))
    return { name: "Android tablet", device: "tablet" };
  return { name: "Phone", device: "phone" };
};
