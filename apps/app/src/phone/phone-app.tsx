import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { Client } from "../../../../packages/client/src/index";
import {
  linkRead,
  pairByCode,
  pairByNumber,
  pairFrom,
  unpairFrom,
  type Paired as PairedOutcome,
  type Pairing,
  type Unpaired,
} from "../../../../packages/client/src/pairing";
import {
  relayClient,
  type RelayClient,
  type RelayReach,
  type RelayState,
} from "../../../../packages/client/src/relay";
import type { Handed } from "../../../../packages/client/src/sealed";
import type { WireOurs } from "../../../../packages/protocol/src/wire";
import { PAIRING_CODE_LETTERS } from "../../../../packages/protocol/src/phone";
import {
  openTicket,
  sealTicket,
  pushKey,
} from "../../../../packages/protocol/src/notifications";
import { localAlerts } from "./alerts";
import { HOME_NAME } from "../../../../packages/view/src/index";
import {
  hostOf,
  lineHeard,
  lineWorded,
  NOT_THE_CODE,
  phoneWordsFor,
  sameLineWord,
  turnedAway,
  wordedOn,
  type LineHeard,
  type LineSaid,
  type Route,
  type Held,
  type LineShown,
  type Offer,
  type OfferPress,
  type Named,
  type OfferShown,
  type Pairing as PairingProgress,
  type Uncleared,
  type Unconfirmed,
  type PairingEnded,
  type PhoneWords,
  type Progress,
} from "../../../../packages/view/src/phone-line";
import type { Clock, Cryptography } from "../../../../packages/world/src/index";
import type { Every } from "../conversation/transcript";
import { WAITS_THERE } from "../start/opening";
import type { LastData } from "../use-daemon";
import { WindowShows, WindowWaits } from "../start/opening-view";
import { cx, Icon, type IconName } from "../kit/icons";
import { pressClass, type PressKind } from "../kit/primitives";
import {
  nativeReach,
  NO_NATIVE,
  type Arrival,
  type GardenReach,
  type NativePhone,
} from "../kit/offered";
import { heldArrivals, type HeldArrivals } from "./arrivals";
import { backAtOnce, comesBack, onLineBack } from "./line-back";
import type { KeptOnPhone, PairingKeeps } from "./kept";
import { remembering } from "./last-seen";
import { LineSheet, LineWordGiven } from "./line-word";
import type { Visibility } from "../transcript/visibility";
import { Errands } from "./errand";
import { Sharing } from "./share";
import {
  BottomSheet,
  SheetPresses,
  SURFACE_EVERY_MS,
  TendyBubble,
  usePushTold,
} from "./native";
import {
  downloadFor,
  Download,
  ForgetPairing,
  OfferAlerts,
} from "./this-phone";
import {
  NO_SURFACE,
  openedOf,
  type Asked,
  type NearbyComputer,
  type Pin,
  type Surface,
  type SurfaceAsk,
  type SurfaceRead,
} from "./surface";
import type { Camera } from "./camera";
import { useNearby, type Looked } from "./nearby";
import { OneSheet, useSheet } from "./sheets";
import {
  codeLetters,
  PairingScreen,
  type Card,
  type CardActs,
  type CodeTold,
} from "./pairing-screen";

export type Links = {
  readonly take: () => Promise<string | null>;
  readonly shown: (again: () => void) => () => void;
  readonly surface: Surface;
  readonly camera: Camera;
};

export type PhoneAppProps = {
  readonly kept: KeptOnPhone;
  readonly reach: RelayReach;
  readonly ours: WireOurs;
  readonly named: Named;
  readonly links: Links;
  readonly clock: Clock;
  readonly every: Every;
  readonly visibility: Visibility;
  readonly garden: (
    client: Client,
    reach: GardenReach,
    keeps: PairingKeeps,
  ) => ReactNode;
};

const TICK_MS = 1_000;
const RECONNECT_GRACE_MS = 5_000;

const SAFE_PAGE =
  "min-h-dvh bg-paper pt-[max(var(--safe-area-inset-top),24px)] pr-[max(var(--safe-area-inset-right),20px)] pb-[max(var(--safe-area-inset-bottom),24px)] pl-[max(var(--safe-area-inset-left),20px)] text-ink";

export const PAIRED_BEAT_MS = 1_500;

function LineWords({
  shown,
  heading,
  native,
  update,
  onTry,
  onPair,
}: {
  readonly shown: LineShown;
  readonly heading: "h1" | "h2";
  readonly native: NativePhone;
  readonly update: string | null;
  readonly onTry: () => void;
  readonly onPair: () => void;
}) {
  const Heading = heading;
  return (
    <>
      <Heading
        className={cx(
          "m-0 font-semibold",
          heading === "h1" ? "text-page-heading" : "text-row-title",
        )}
      >
        {shown.title}
      </Heading>
      <p className="m-0 text-ui wrap-anywhere">{shown.words}</p>
      {shown.doing === null ? null : (
        <p role="status" className="m-0 text-meta text-muted">
          {shown.doing}
        </p>
      )}
      <Download native={native} version={update} />
      {shown.press === "try" ? (
        <span>
          <button type="button" className={pressClass("quiet")} onClick={onTry}>
            <Icon name="retry" size={14} />
            Try now
          </button>
        </span>
      ) : null}
      {shown.press === "pair" ? (
        <span>
          <button
            type="button"
            className={pressClass("primary")}
            onClick={onPair}
          >
            <Icon name="machine" size={14} />
            Pair again
          </button>
        </span>
      ) : null}
    </>
  );
}

const useLineNotice = (
  state: RelayState,
  seen: boolean,
  behind: boolean,
  { clock, every, onShown, words }: PairedProps,
): LineSaid | null => {
  const reconnecting = seen && (behind || comesBack(state));
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!reconnecting) return setElapsed(false);
    const show = () => setElapsed(true);
    let timer = clock.setTimeout(show, RECONNECT_GRACE_MS);
    const stop = onShown(() => {
      setElapsed(false);
      clock.clearTimeout(timer);
      timer = clock.setTimeout(show, RECONNECT_GRACE_MS);
    });
    return () => {
      stop();
      clock.clearTimeout(timer);
    };
  }, [clock, onShown, reconnecting]);

  const quiet = reconnecting && !elapsed;
  const counting = state.kind === "waiting" && !quiet;
  const [, tick] = useState(0);
  useEffect(
    () => (counting ? every(TICK_MS, () => tick((n) => n + 1)) : undefined),
    [counting, every],
  );
  if (quiet) return null;
  return words.line(state, behind, clock.now());
};

const useWordedOn = (
  state: RelayState,
  onShown: Links["shown"],
  again: RelayClient["again"],
): { readonly on: RelayState; readonly tryNow: () => void } => {
  const [worded, setWorded] = useState(() => lineWorded(state));
  const now =
    worded.state === state
      ? worded
      : lineHeard(worded, { kind: "state", state });
  if (now !== worded) setWorded(now);
  const heard = useCallback(
    (one: LineHeard) => setWorded((was) => lineHeard(was, one)),
    [],
  );
  const tryNow = useCallback(() => {
    again();
    heard({ kind: "tried" });
  }, [again, heard]);
  useEffect(() => onShown(tryNow), [onShown, tryNow]);
  return { on: wordedOn(now), tryNow };
};

const pinnedArrival = (pin: Pin | null): Arrival =>
  pin === null ? { kind: "home" } : { kind: "tendy", tendy: pin.id };

type PairedProps = {
  readonly alerts: ReturnType<typeof localAlerts>;
  readonly words: PhoneWords;
  readonly keeps: PairingKeeps;
  readonly last: LastData | null;
  readonly fresh: boolean;
  readonly here: string;
  readonly client: RelayClient;
  readonly pairing: Pairing;
  readonly crypto: Cryptography;
  readonly clock: Clock;
  readonly every: Every;
  readonly visibility: Visibility;
  readonly garden: PhoneAppProps["garden"];
  readonly native: NativePhone;
  readonly onShown: Links["shown"];
  readonly arrivals: HeldArrivals;
  readonly piece: Surface["piece"];
  readonly onSending: Surface["onSending"];
  readonly onAsk: (ask: SurfaceAsk) => Promise<Asked>;
  readonly onForget: () => void;
  readonly onLeave: () => Promise<void>;
};

function Paired(props: PairedProps) {
  const {
    words,
    here,
    client,
    pairing,
    crypto,
    clock,
    visibility,
    garden,
    keeps,
    native,
    arrivals,
    onShown,
    piece,
    onSending,
    onAsk,
    onForget,
    onLeave,
  } = props;
  const [opened] = useState(props.last);
  const state = useSyncExternalStore(client.watch, client.state);
  const [inFront, setInFront] = useState(true);
  useEffect(
    () => visibility.watch((seen) => setInFront(seen === "shown")),
    [visibility],
  );
  const [met, setMet] = useState(false);
  if (state.kind === "up" && !met) setMet(true);
  const [refused, setRefused] = useState(false);
  if (turnedAway(state) && !refused) setRefused(true);
  const last = refused ? null : opened;
  const seen = met || last !== null;
  const theirs =
    state.kind === "up"
      ? state.computer
      : state.kind === "outdated"
        ? state.met.theirs
        : null;
  const [computer, setComputer] = useState<string | null>(null);
  if (theirs !== null && theirs !== computer) setComputer(theirs);
  const outdated = state.kind === "outdated";
  const versions = useMemo(
    () => ({ here, computer, outdated }),
    [here, computer, outdated],
  );
  const update = outdated ? downloadFor(versions) : null;
  const behind = last !== null && !props.fresh;
  const worded = useWordedOn(state, onShown, client.again);
  const said = useLineNotice(worded.on, seen, behind, props);
  const word = said?.kind === "word" ? said.shown : null;
  const [asking, setAsking] = useState<{
    readonly time: string | null;
  } | null>(null);
  const lineInFront = useSheet("line", asking !== null);
  if ((word === null || !lineInFront) && asking !== null) setAsking(null);
  const [steady, setSteady] = useState(word);
  if (!sameLineWord(steady, word)) setSteady(word);
  const line = useMemo(
    () =>
      steady === null
        ? null
        : {
            shown: steady,
            open: (time: string | null) => setAsking({ time }),
          },
    [steady],
  );
  const onBack = useMemo(() => onLineBack(client), [client]);
  const read = native.kind === "native" ? native.read : null;
  const keyOf = useCallback(
    () => pushKey(crypto, pairing.key.secret, pairing.device),
    [crypto, pairing],
  );
  const { failure: pushFailure, registration } = usePushTold(
    client,
    state.kind === "up",
    read === null ? null : read.push,
    keyOf,
  );
  const token =
    read?.push.kind === "hosted" || read?.push.kind === "fcm"
      ? read.push.token
      : null;
  const local =
    read?.platform === "android" &&
    (read.push.kind === "local" ||
      read.push.kind === "pending" ||
      (token !== null && pushFailure !== null));
  const { alerts } = props;
  useEffect(() => {
    if (!local || inFront || state.kind !== "up") return;
    return alerts.whenAway(async (from, needed) => {
      if (token !== null && (await registration.current) === null) return;
      if (!needed()) return;
      const ticket = await sealTicket({ crypto }, await keyOf(), from);
      if (needed()) await onAsk({ kind: "notify", ticket });
    });
  }, [
    local,
    token,
    registration,
    inFront,
    state.kind,
    alerts,
    onAsk,
    keyOf,
    crypto,
  ]);
  const [later, setLater] = useState<string | null>(null);
  useEffect(
    () => (later === null ? undefined : onShown(() => setLater(null))),
    [later, onShown],
  );
  const share =
    read === null || read.share === null || read.share.id === later
      ? null
      : read.share;
  useEffect(() => {
    if (share !== null && arrivals.next() === null)
      arrivals.hand({ kind: "share" });
  }, [arrivals, share?.id]);
  const pin = read === null ? null : read.pin;
  const bubbled = read !== null && read.platform === "ios" && read.bubble;
  const reach = useMemo(
    () =>
      nativeReach(
        {
          name: pairing.name,
          relay: pairing.relay,
          words,
          versions,
          forget: onLeave,
        },
        native.kind === "native" ? { ...native, pushFailure } : native,
        arrivals,
        last,
      ),
    [pairing, words, versions, onLeave, native, arrivals, pushFailure, last],
  );
  if (!seen && said !== null)
    return (
      <main
        data-app=""
        data-phone-line=""
        className={cx(SAFE_PAGE, "fades-in flex flex-col justify-center gap-3")}
      >
        <WindowShows kind="notice" />
        <LineWords
          shown={said.shown}
          heading="h1"
          native={native}
          update={update}
          onTry={worded.tryNow}
          onPair={onForget}
        />
        {said.shown.press === "pair" ? null : (
          <ForgetPairing name={pairing.name} words={words} onForget={onLeave} />
        )}
      </main>
    );
  return (
    <>
      <Sharing
        share={share}
        read={piece}
        ask={onAsk}
        onSending={onSending}
        onBack={onBack}
        later={setLater}
      >
        <LineWordGiven held={line}>
          {garden(client, reach, keeps)}
        </LineWordGiven>
      </Sharing>
      <OfferAlerts
        show={
          inFront &&
          state.kind === "up" &&
          read?.platform === "android" &&
          read.push.kind === "offer" &&
          share === null
        }
        device={words.title}
        ask={onAsk}
      />
      <Errands
        on={state.kind === "up" && read !== null && read.platform === "android"}
        shown={inFront}
        call={client.call}
        clock={clock}
        ask={onAsk}
      />
      {bubbled && share === null ? (
        <TendyBubble
          name={pin === null ? HOME_NAME : pin.name}
          onOpen={() => arrivals.hand(pinnedArrival(pin))}
        />
      ) : null}
      {line !== null && asking !== null ? (
        <LineSheet
          shown={line.shown}
          time={asking.time}
          onTry={worded.tryNow}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {said?.kind !== "notice" ? null : (
        <section
          data-phone-line=""
          aria-label={said.shown.title}
          className="fixed inset-x-0 bottom-0 z-50 flex flex-col gap-2 border-t border-line-strong floating-quiet bg-surface px-5 pt-4 pb-[max(var(--safe-area-inset-bottom),16px)] text-ink"
        >
          <LineWords
            shown={said.shown}
            heading="h2"
            native={native}
            update={update}
            onTry={worded.tryNow}
            onPair={onForget}
          />
        </section>
      )}
    </>
  );
}

type ArrivedLink = {
  readonly link: string;
  readonly offer: Offer;
  readonly arrival: symbol;
};

const sheetOf = (
  link: string,
  shown: PairingProgress | null,
  arrival: symbol,
): ArrivedLink | null =>
  shown === null ? null : { link, offer: shown, arrival };

type Replacing =
  | { readonly kind: "first" }
  | { readonly kind: "instead"; readonly old: RelayClient | null };

const leftBefore = (
  old: RelayClient | null,
  clock: Clock,
): Promise<Unpaired> =>
  old === null ? Promise.resolve("unconfirmed") : unpairFrom(old, clock);

const OFFER_PRESSES: Readonly<
  Record<
    OfferPress,
    {
      readonly label: string;
      readonly icon: IconName;
      readonly kind: PressKind;
    }
  >
> = {
  pair: { label: "Pair with the computer", icon: "machine", kind: "primary" },
  replace: {
    label: "Pair with this instead",
    icon: "machine",
    kind: "primary",
  },
  keep: { label: "Keep this pairing", icon: "check", kind: "quiet" },
  close: { label: "Close", icon: "x", kind: "quiet" },
};

const isDismissal = (press: OfferPress): boolean =>
  press === "keep" || press === "close";

function CodeToCompare({ code }: { readonly code: string }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-press border border-line bg-paper px-4 py-3 touch:py-4">
      <span className="text-meta text-muted">Code</span>
      <span
        data-phone-code=""
        className="font-mono text-page-heading font-semibold tracking-[0.18em] touch:text-garden-title"
      >
        {code}
      </span>
    </div>
  );
}

function OfferSheet({
  shown,
  onPress,
}: {
  readonly shown: OfferShown;
  readonly onPress: (press: OfferPress) => void;
}) {
  const dismissal = shown.presses.find(isDismissal);
  useSheet("offer", true);
  return (
    <BottomSheet
      title={shown.title}
      onDismiss={dismissal === undefined ? null : () => onPress(dismissal)}
    >
      {shown.code === null ? null : <CodeToCompare code={shown.code} />}
      <p
        role={shown.tone === "refused" ? "alert" : "status"}
        className="m-0 text-ui wrap-anywhere"
      >
        {shown.words}
      </p>
      {shown.presses.length === 0 ? null : (
        <SheetPresses
          presses={shown.presses.map((press) => ({
            key: press,
            ...OFFER_PRESSES[press],
            onPress: () => onPress(press),
          }))}
        />
      )}
    </BottomSheet>
  );
}

const triedAgain = <T extends PairingProgress>(
  now: T | null,
  said: Asked,
): T | Uncleared | Unconfirmed | null => {
  if (now?.kind !== "uncleared") return now;
  if (said.kind === "refused")
    return { kind: "uncleared", why: said.why, left: now.left };
  return now.left === "confirmed" ? null : { kind: "unconfirmed" };
};

type Settled =
  | { readonly kind: "kept" }
  | { readonly kind: "ended"; readonly ended: PairingEnded }
  | { readonly kind: "gone" };

const FIRST: Replacing = { kind: "first" };

const FIND: Card = { kind: "find" };

type Tried = {
  readonly outcome: PairedOutcome;
  readonly computer: NearbyComputer;
};

const notTheCode = (ended: PairedOutcome | PairingEnded): boolean =>
  ended.kind === "denied" && ended.why === NOT_THE_CODE;

const liveCodes = (looked: Looked): readonly NearbyComputer[] =>
  looked.kind === "found"
    ? looked.computers.filter((computer) => computer.code)
    : [];

const heldOf = (
  pairing: Pairing | null,
  progress: PairingProgress | null,
): Held => {
  if (pairing !== null) return { kind: "kept", relay: pairing.relay };
  if (progress?.kind === "working")
    return { kind: "pairing", relay: progress.relay };
  return { kind: "none" };
};

export function PhoneApp({
  kept,
  reach,
  ours,
  named,
  links,
  clock,
  every,
  visibility,
  garden,
}: PhoneAppProps) {
  const { name, device } = named;
  const words = useMemo(() => phoneWordsFor(device), [device]);
  const [pairing, setPairing] = useState<Pairing | null>(kept.pairing);
  const [progress, setProgress] = useState<PairingProgress | null>(() => {
    const { first } = kept;
    return first.kind === "spoiled" || first.kind === "unread"
      ? { kind: "ended", ended: first, route: "link" }
      : null;
  });
  const [card, setCard] = useState<Card>(FIND);
  const [beat, setBeat] = useState<string | null>(null);
  const [arrived, setArrived] = useState<ArrivedLink | null>(null);
  const [notice, setNotice] = useState<Uncleared | Unconfirmed | null>(null);
  const [client, setClient] = useState<RelayClient | null>(null);
  const [fresh, setFresh] = useState(false);
  const [moving, setMoving] = useState(false);
  const paired = pairing !== null;
  const { surface, camera } = links;
  const looked = useNearby(surface, every, clock, pairing === null);
  const shownNow = useRef({ card, looked });
  shownNow.current = { card, looked };
  const [native, setNative] = useState<SurfaceRead | null>(null);
  const arrivals = useMemo(heldArrivals, [pairing]);
  const alerts = useMemo(localAlerts, [pairing]);
  const latest = useRef({ pairing, arrivals });
  latest.current = { pairing, arrivals };
  const nativeHeld = useRef("");
  const nativeEpoch = useRef(0);
  const hideNative = useCallback((): void => {
    nativeHeld.current = "";
    setNative(null);
  }, []);
  const clearNative = useCallback(async (): Promise<Asked> => {
    if (surface === NO_SURFACE) return { kind: "done" };
    nativeEpoch.current++;
    const result = await surface.ask({ kind: "clear" });
    nativeEpoch.current++;
    if (result.kind === "done") hideNative();
    return result;
  }, [surface, hideNative]);

  const openedNative = useCallback(
    async (link: string, pin: Pin | null): Promise<void> => {
      const { pairing: at, arrivals: to } = latest.current;
      const asked = openedOf(link);
      if (at === null || asked.kind === "none") return;
      if (asked.kind === "pinned") return to.hand(pinnedArrival(pin));
      const tendy = await openTicket(
        reach.crypto,
        await pushKey(reach.crypto, at.key.secret, at.device),
        asked.ticket,
      );
      if (latest.current.pairing === at)
        to.hand(
          tendy === null ? { kind: "elsewhere" } : { kind: "question", tendy },
        );
    },
    [reach],
  );

  const readNative = useCallback(async (): Promise<void> => {
    const epoch = nativeEpoch.current;
    const owner = kept.pairing();
    if (owner !== null && kept.owesNative()) return;
    const read = await surface.read();
    if (
      read === null ||
      epoch !== nativeEpoch.current ||
      latest.current.pairing !== owner ||
      kept.pairing() !== owner
    )
      return;
    if (owner === null) {
      if (
        kept.hasNone() &&
        (read.pin !== null ||
          read.share !== null ||
          read.bubble ||
          (read.push.kind !== "offer" &&
            read.push.kind !== "off" &&
            read.push.kind !== "unavailable"))
      )
        await clearNative();
      return;
    }
    const held: SurfaceRead = { ...read, open: null };
    const heldText = JSON.stringify(held);
    if (heldText !== nativeHeld.current) {
      nativeHeld.current = heldText;
      setNative(held);
    }
    if (read.open !== null) void openedNative(read.open, read.pin);
  }, [surface, kept, openedNative, clearNative]);

  const askNative = useCallback(
    async (ask: SurfaceAsk): Promise<Asked> => {
      const said = await surface.ask(ask);
      const isProgress = ask.kind === "sending" || ask.kind === "sent";
      if (!isProgress) await readNative();
      return said;
    },
    [surface, readNative],
  );

  const nativePhone = useMemo<NativePhone>(
    () =>
      native === null
        ? NO_NATIVE
        : { kind: "native", pushFailure: null, read: native, ask: askNative },
    [native, askNative],
  );

  useEffect(
    () => every(SURFACE_EVERY_MS, () => void readNative()),
    [every, readNative],
  );

  const flight = useRef<AbortController | null>(null);
  const settles = useCallback((said: Asked): void => {
    setProgress((now) => triedAgain(now, said));
    setNotice((now) => triedAgain(now, said));
  }, []);
  const cleans = useCallback(async (): Promise<Asked> => {
    const said = await kept.cleans(clearNative);
    if (said.kind === "done" && kept.pairing() !== null) void readNative();
    settles(said);
    return said;
  }, [kept, clearNative, readNative, settles]);

  const handed = useRef<{
    readonly pairing: Pairing;
    readonly line: Handed;
  } | null>(null);

  const takeOff = (): AbortController => {
    flight.current?.abort();
    const mine = new AbortController();
    flight.current = mine;
    return mine;
  };

  const landed = useCallback(
    async (
      outcome: PairedOutcome,
      mine: AbortController,
      replacing: Replacing,
      beatOn: string | null,
    ): Promise<Settled> => {
      const dropped = (): Settled => {
        if (outcome.kind === "paired") outcome.line.close();
        return { kind: "gone" };
      };
      if (flight.current !== mine) return dropped();
      if (outcome.kind !== "paired") {
        flight.current = null;
        return { kind: "ended", ended: outcome };
      }
      const { pairing: next } = outcome;
      const before = kept.pairing();
      if (before !== null && replacing.kind === "first") {
        dropped();
        flight.current = null;
        setPairing(before);
        return { kind: "kept" };
      }
      const written = kept.pairs(next);
      if (written.kind === "refused") {
        const asking = relayClient(
          next,
          reach,
          ours,
          words.tooBig,
          outcome.line,
        );
        const left = await unpairFrom(asking, clock);
        asking.stop();
        if (flight.current !== mine) return { kind: "gone" };
        flight.current = null;
        return {
          kind: "ended",
          ended: { kind: "unkept", why: written.why, left },
        };
      }
      hideNative();
      const cleaned = cleans();
      setMoving(replacing.kind === "instead");
      const left =
        replacing.kind === "instead"
          ? await leftBefore(replacing.old, clock)
          : "confirmed";
      if (kept.pairing() !== next) return dropped();
      if (flight.current === mine) flight.current = null;
      handed.current = { pairing: next, line: outcome.line };
      setBeat(beatOn);
      setMoving(false);
      setPairing(next);
      const said = await cleaned;
      if (kept.pairing() !== next) return { kind: "kept" };
      if (said.kind === "refused" && kept.owes())
        setNotice({ kind: "uncleared", why: said.why, left });
      else if (left !== "confirmed") setNotice({ kind: "unconfirmed" });
      return { kind: "kept" };
    },
    [clock, kept, reach, ours, words, hideNative, cleans],
  );

  const pairWith = useCallback(
    (
      link: string,
      show: (progress: PairingProgress | null) => void,
      replacing: Replacing,
    ): void => {
      const read = linkRead(link);
      if (read.kind !== "link")
        return show({ kind: "ended", ended: read, route: "link" });
      const mine = takeOff();
      const { relay } = read.link;
      const shownIfMine = (progress: Progress): void => {
        if (flight.current === mine) show(progress);
      };
      shownIfMine({ kind: "working", step: "dialling", relay });
      void pairFrom(
        link,
        name,
        reach,
        ours,
        (step) => shownIfMine({ kind: "working", step, relay }),
        mine.signal,
      )
        .then((outcome) => landed(outcome, mine, replacing, null))
        .then((settled) => {
          if (settled.kind === "ended")
            return show({ kind: "ended", ended: settled.ended, route: "link" });
          if (settled.kind === "kept") show(null);
        });
    },
    [name, ours, reach, landed],
  );

  const endedOn =
    (route: Route) =>
    (settled: Settled): void => {
      if (settled.kind !== "ended") return;
      setCard(FIND);
      setProgress({ kind: "ended", ended: settled.ended, route });
    };

  const matching = useRef<(() => void) | null>(null);

  const pick = (computer: NearbyComputer): void => {
    const mine = takeOff();
    setProgress(null);
    setCard({ kind: "number", computer, number: null, matched: false });
    const matched = new Promise<void>((resolve) => {
      matching.current = resolve;
      mine.signal.addEventListener("abort", () => resolve(), { once: true });
    });
    const shown = (number: string): void => {
      if (flight.current === mine)
        setCard({ kind: "number", computer, number, matched: false });
    };
    void pairByNumber(computer, name, reach, ours, () => {}, shown, mine.signal)
      .then(async (outcome) => {
        if (outcome.kind === "paired") await matched;
        return landed(outcome, mine, FIRST, computer.name);
      })
      .then(endedOn("list"));
  };

  const matched = (): void => {
    setCard((now) =>
      now.kind === "number" && now.number !== null
        ? { ...now, matched: true }
        : now,
    );
    matching.current?.();
  };

  const back = (): void => {
    flight.current?.abort();
    flight.current = null;
    setProgress(null);
    setCard(FIND);
  };

  const seen = (text: string): void => {
    const read = linkRead(text);
    const now = shownNow.current;
    if (now.card.kind !== "scan" || now.card.got !== null) return;
    if (read.kind === "unreadable")
      return endedOn("scan")({ kind: "ended", ended: read });
    if (read.kind !== "link") return;
    const known =
      now.looked.kind === "found"
        ? now.looked.computers.find(
            (computer) => computer.seal === read.link.seal,
          )
        : undefined;
    const got = known === undefined ? hostOf(read.link.relay) : known.name;
    const mine = takeOff();
    setProgress(null);
    setCard({ kind: "scan", got });
    void pairFrom(text, name, reach, ours, () => {}, mine.signal)
      .then((outcome) => landed(outcome, mine, FIRST, got))
      .then(endedOn("scan"));
  };

  const triedInTurn = async (
    computer: NearbyComputer,
    rest: readonly NearbyComputer[],
    code: string,
    mine: AbortController,
    before: Tried | null,
  ): Promise<Tried> => {
    const outcome = await pairByCode(
      computer,
      code,
      name,
      reach,
      ours,
      () => {},
      mine.signal,
    );
    if (outcome.kind === "paired" || mine.signal.aborted)
      return { outcome, computer };
    const telling =
      before !== null && notTheCode(before.outcome)
        ? before
        : { outcome, computer };
    const [next, ...after] = rest;
    return next === undefined
      ? telling
      : triedInTurn(next, after, code, mine, telling);
  };

  const typed = (said: string): void => {
    const code = codeLetters(said).slice(0, PAIRING_CODE_LETTERS);
    const told = (now: CodeTold): void =>
      setCard({ kind: "code", typed: code, told: now });
    if (code.length < PAIRING_CODE_LETTERS) return told({ kind: "none" });
    const [first, ...rest] = liveCodes(shownNow.current.looked);
    if (first === undefined) return told({ kind: "nobody" });
    const mine = takeOff();
    setProgress(null);
    told({ kind: "trying" });
    void triedInTurn(first, rest, code, mine, null).then(
      async ({ outcome, computer }) => {
        const settled = await landed(outcome, mine, FIRST, computer.name);
        if (settled.kind !== "ended") return;
        if (notTheCode(settled.ended)) return told({ kind: "wrong" });
        told({
          kind: "ended",
          words: words.pairing({
            kind: "ended",
            ended: settled.ended,
            route: "code",
          }).words,
        });
      },
    );
  };

  const acts: CardActs = {
    pick,
    matched,
    scan: () => {
      back();
      setCard({ kind: "scan", got: null });
    },
    type: () => {
      back();
      setCard({ kind: "code", typed: "", told: { kind: "none" } });
    },
    back,
    seen,
    typed,
  };

  useEffect(() => {
    if (beat === null) return;
    const timer = clock.setTimeout(() => setBeat(null), PAIRED_BEAT_MS);
    return () => clock.clearTimeout(timer);
  }, [beat, clock]);

  useEffect(() => () => flight.current?.abort(), []);

  const linkArrived = useCallback(
    (link: string): void => {
      const read = linkRead(link);
      if (read.kind === "link")
        return setArrived({
          link,
          offer: { kind: "offered", link: read.link },
          arrival: Symbol(link),
        });
      if (!paired && flight.current === null)
        return setProgress({ kind: "ended", ended: read, route: "link" });
      setArrived({
        link,
        offer: { kind: "ended", ended: read, route: "link" },
        arrival: Symbol(link),
      });
    },
    [paired],
  );

  const keeps = useMemo(
    () => (pairing === null ? null : kept.of(pairing)),
    [kept, pairing],
  );

  useEffect(() => {
    if (pairing === null || keeps === null) return;
    const line = handed.current;
    handed.current = null;
    if (line !== null && line.pairing !== pairing) line.line.close();
    const made = relayClient(
      pairing,
      reach,
      ours,
      words.tooBig,
      line !== null && line.pairing === pairing ? line.line : null,
    );
    const held = remembering(
      made,
      pairing.device,
      keeps.last,
      clock,
      visibility,
      (data) => {
        setFresh(true);
        alerts.read(data);
      },
      () => {
        if (kept.pairing() !== pairing) return;
        kept.unpaired(pairing);
        void cleans();
      },
    );
    setClient(backAtOnce(held.client));
    return () => {
      held.stop();
      made.stop();
      setClient(null);
    };
  }, [
    pairing,
    reach,
    ours,
    words,
    clock,
    visibility,
    kept,
    keeps,
    cleans,
    alerts,
  ]);

  useEffect(() => {
    const opened = (): void => {
      void links.take().then((link) => {
        if (link !== null) linkArrived(link);
      });
      void readNative();
      if (kept.owes()) void cleans();
      else settles({ kind: "done" });
    };
    opened();
    return links.shown(opened);
  }, [links, linkArrived, client, readNative, kept, cleans, settles]);

  const forget = useCallback(
    async (left: Unpaired): Promise<void> => {
      flight.current?.abort();
      flight.current = null;
      kept.forgets();
      hideNative();
      setArrived(null);
      setNotice(null);
      setBeat(null);
      setCard(FIND);
      setMoving(false);
      setPairing(null);
      setProgress(left === "confirmed" ? null : { kind: "unconfirmed" });
      const said = await cleans();
      if (
        said.kind === "refused" &&
        kept.owes() &&
        kept.pairing() === null &&
        flight.current === null
      )
        setProgress({ kind: "uncleared", why: said.why, left });
    },
    [kept, hideNative, cleans],
  );

  const leave = useCallback(
    async (): Promise<void> =>
      forget(client === null ? "unconfirmed" : await unpairFrom(client, clock)),
    [client, clock, forget],
  );

  const pressed = (press: OfferPress): void => {
    if (arrived === null || press === "keep" || press === "close")
      return setArrived(null);
    const { link, arrival } = arrived;
    if (pairing === null) {
      setArrived(null);
      return pairWith(link, setProgress, { kind: "first" });
    }
    const shownIfShowing = (shown: PairingProgress | null): void =>
      setArrived((now) =>
        now?.arrival === arrival ? sheetOf(link, shown, arrival) : now,
      );
    pairWith(link, shownIfShowing, { kind: "instead", old: client });
  };

  const isWaiting = moving && arrived?.offer.kind === "offered";
  const offer = arrived === null || isWaiting ? notice : arrived.offer;
  const offerSheet =
    offer === null ? null : (
      <OfferSheet
        shown={words.offer(offer, heldOf(pairing, progress))}
        onPress={offer === notice ? () => setNotice(null) : pressed}
      />
    );

  const page =
    pairing === null || beat !== null ? (
      <PairingScreen
        words={words}
        card={card}
        looked={looked}
        progress={progress === null ? null : words.pairing(progress)}
        paired={pairing === null ? null : beat}
        camera={camera}
        every={every}
        acts={acts}
      />
    ) : client === null || keeps === null || moving ? (
      <WindowWaits waits={WAITS_THERE}>{null}</WindowWaits>
    ) : (
      <Paired
        key={pairing.device + pairing.route}
        words={words}
        keeps={keeps}
        last={keeps.last.held()}
        fresh={fresh}
        here={ours.version}
        client={client}
        pairing={pairing}
        crypto={reach.crypto}
        clock={clock}
        every={every}
        visibility={visibility}
        garden={garden}
        native={nativePhone}
        alerts={alerts}
        arrivals={arrivals}
        onShown={links.shown}
        piece={surface.piece}
        onSending={surface.onSending}
        onAsk={askNative}
        onForget={() => void forget("confirmed")}
        onLeave={leave}
      />
    );
  return (
    <OneSheet>
      {page}
      {offerSheet}
    </OneSheet>
  );
}
