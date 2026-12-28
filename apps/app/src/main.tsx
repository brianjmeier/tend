import "./design-system.css";

import {
  lazy,
  Suspense,
  StrictMode,
  useEffect,
  type ReactElement,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import type { Client } from "../../../packages/client/src/index";
import { bridgeClient } from "../../../packages/client/src/bridge";
import { hotBridge, type HotLink } from "../../../packages/client/src/hot";
import { realClient } from "../../../packages/client/src/real";
import { PERSON_ZONE } from "../../../packages/protocol/src/snooze";
import { zoneTeller } from "./zone";
import {
  deviceNameOf,
  phoneWordsFor,
} from "../../../packages/view/src/phone-line";
import {
  fullScreenIn,
  shellCommandsIn,
  shellIn,
  trayIn,
} from "../../desktop/src/shell";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { browserClock } from "./browser-clock";
import type { Ids } from "../../../packages/world/src/index";
import type { Every } from "./conversation/transcript";
import { type FilePorts, pickFilesIn } from "./composer/attachments";
import type { Stashes } from "./composer/stash";
import { becomes, storedOver, type Stored } from "./stored/stored";
import { reportActivity } from "./asks/activity";
import { QUIET_NOTIFIER, type Alerts, type WindowFocus } from "./asks/alerts";
import { systemNotesOf } from "./asks/system-notes";
import { SystemNotesGiven } from "./asks/system-notes-view";
import { GardenApp } from "./garden-app";
import { Press } from "./kit/primitives";
import { FirstWindow } from "./first-home";
import { sendKeepIn } from "./composer/send-keep";
import { bindingsOf, type Bindings, type Shell } from "./shell-bridge";
import { devPhoneShell } from "./phone/dev-shell";
import { opensOn } from "./phone/surface";
import { storageKeeps, type StartNotes } from "./descriptions/starts";
import type { KeptOnPhone, PairingKeeps } from "./phone/kept";
import {
  durableStartNotes,
  emptyNotes,
  keptNotes,
  notesAtStartup,
  openedNotes,
} from "./descriptions/starts-kept";
import type { Links } from "./phone/phone-app";
import type { GardenReach } from "./kit/offered";
import {
  pageFor,
  PHONE_SHOWN,
  shownIn,
  startOf,
  WINDOW_SHOWN,
} from "./phone/start";
import type { Opening } from "./shell/tabs";
import { platformOf } from "./shell/keys";
import type { Appearance, Appearances } from "./settings/appearance";
import type { UpdatesPort } from "./updates/updates";
import {
  appearanceKept,
  hearing,
  keptAppearance,
  LAST_LOOK,
  lookKeptIn,
} from "./settings/appearance";
import { faceTurnOn } from "./settings/face-turn";
import {
  boardOfQuery,
  boardWindowAddress,
  ownWindowOpening,
  OWN_WINDOW_SIZE,
} from "./shell/own-window";
import { revealInBrowser } from "./files/downloads";
import type { BoardWindows, Place } from "./shell/tabs";
import type { Outside } from "./transcript/markdown";
import { updatesPortOf } from "./updates/updates";
import {
  keptOverlay,
  overlayKept,
  overlayShellOf,
  type OverlayShell,
  type OverlaySwitch,
} from "./overlay/switch";
import { firstLineWithin } from "./start/first-line";
import {
  START_LIMIT_MS,
  startDrawn,
  type StartPorts,
} from "./start/first-paint";
import {
  browserScroll as scroll,
  browserVisibility as visibility,
  imageDecoded,
  onceSteady,
} from "./browser-window";
import {
  claimWhileOpen,
  entrancesAt,
  type Claims,
} from "./descriptions/arriving";
import { SHEETS } from "./face/sprite";
import { PEEK } from "./spawn/spawn";
import {
  openingOn,
  WAITS_HERE,
  WAITS_THERE,
  type Waits,
} from "./start/opening";
import { OpeningOver } from "./start/opening-view";
import { webViewTooOld } from "./start/web-view";
import { screensOf, type Screens } from "./screen/screen";
import { UNLIT, windowScreenOf, type Lit } from "./screen/window-screen";
import { movedByIn } from "./screen/moved-by";
import type { Leaves } from "./transcript/tail-loader";
import type { ViewerClock } from "./transcript/turn-time";

const clock = browserClock;

const platform = platformOf(navigator.userAgent);

const ids: Ids = { mint: () => crypto.randomUUID() };

const every: Every = (ms, act) => {
  const timer = window.setInterval(act, ms);
  return () => window.clearInterval(timer);
};

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

movedByIn(window, document.documentElement);

const screensUnder = (lit: Lit): Screens =>
  screensOf(windowScreenOf(window, lit), document.documentElement);

const leaves: Leaves = {
  random: () => Math.random(),
  still: () => reducedMotion.matches,
};

const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();

const viewer: ViewerClock = { timeZone, locale };

const dark = window.matchMedia("(prefers-color-scheme: dark)");

const keptAt = (key: string): Place => ({
  read: () => window.localStorage.getItem(key),
  write: (text) => window.localStorage.setItem(key, text),
});

const stashes: Stashes = keptAt;

const lastLook = lookKeptIn(keptAt(LAST_LOOK), (error) =>
  console.error("Could not keep the look on this device", error),
);

const storedFor = new WeakMap<Client, Stored>();

const storedOf = (client: Client): Stored => {
  const kept = storedFor.get(client);
  if (kept !== undefined) return kept;
  const made = storedOver(client.call, clock, ids.mint());
  storedFor.set(client, made);
  return made;
};

const notesOpened = notesAtStartup(clock, () => openedNotes(window.indexedDB));

const startsKept = notesOpened.then((opened) =>
  durableStartNotes(opened, window.localStorage),
);

const browserOutside: Outside = {
  open: (href) => void window.open(href, "_blank", "noopener,noreferrer"),
  copy: (text) => navigator.clipboard.writeText(text),
  file: async () => ({ kind: "desktop" }),
};

const browserWindows: BoardWindows = {
  open: async (tab) => {
    const address = boardWindowAddress(tab);
    const opened = window.open(
      `${window.location.pathname}?${address.query}`,
      address.name,
      `popup,width=${OWN_WINDOW_SIZE.width},height=${OWN_WINDOW_SIZE.height},left=${window.screenX + 120},top=${window.screenY + 120}`,
    );
    if (opened === null) return "The browser refused to open the window.";
    opened.focus();
    return null;
  },
};

const browserBindings = (client: Client): Bindings => ({
  client,
  outside: browserOutside,
  windows: browserWindows,
  reveal: revealInBrowser,
  notifier: QUIET_NOTIFIER,
});

const focus: WindowFocus = {
  focused: () => document.hasFocus(),
};

function Activity({
  client,
  kind,
}: {
  readonly client: Client;
  readonly kind: "window" | "phone";
}) {
  useEffect(
    () =>
      reportActivity(
        window,
        clock,
        () =>
          document.visibilityState === "visible" &&
          document.hasFocus() &&
          !document.querySelector("[data-practice]"),
        () => {
          void client
            .call("person.activity", { kind })
            .catch((error: unknown) =>
              console.error("Could not report activity", error),
            );
        },
      ),
    [client, kind],
  );
  return null;
}

const alertsOf = ({ notifier, client }: Bindings): Alerts => {
  if (boardOfQuery(window.location.search) !== null) return { kind: "none" };
  if (notifier === QUIET_NOTIFIER)
    return { kind: "main", notifier, pairing: notifier, focus };
  return {
    kind: "main",
    focus,
    pairing: notifier,
    notifier: {
      notify: async (note) => {
        const presence = await client.call("person.activity", {
          kind: "check",
        });
        if (!("active" in presence && presence.active))
          await notifier.notify(note);
      },
    },
  };
};

const files: FilePorts = {
  pick: pickFilesIn(document),
  read: async (file) => new Uint8Array(await file.arrayBuffer()),
  kept: sendKeepIn(window.indexedDB, navigator.locks, (why, error) =>
    console.error(why, error),
  ),
};

const filesFor = new WeakMap<PairingKeeps, FilePorts>();

const filesOf = (keeps: PairingKeeps): FilePorts => {
  const had = filesFor.get(keeps);
  if (had !== undefined) return had;
  const made = { ...files, kept: keeps.sends };
  filesFor.set(keeps, made);
  return made;
};

const paintedOn = {
  machineDark: () => dark.matches,
  paint: (face: string) => {
    document.documentElement.dataset.appearance = face;
  },
};

const faceTurn = faceTurnOn(document, () => reducedMotion.matches, flushSync);

const paintedWhile = (signal: AbortSignal) => ({
  machineDark: paintedOn.machineDark,
  onMachine: (changed: () => void) =>
    dark.addEventListener("change", changed, { signal }),
  paint: (face: string) => {
    if (!signal.aborted) paintedOn.paint(face);
  },
  remember: (appearance: Appearance) => {
    if (!signal.aborted) lastLook.remember(appearance);
  },
  remembered: lastLook.remembered,
  turn: (change: () => void) => {
    if (!signal.aborted) faceTurn(change);
  },
});

const heldWhile = (signal: AbortSignal, held: () => () => void): void => {
  if (signal.aborted) return;
  signal.addEventListener("abort", held(), { once: true });
};

const overlayShellWhile = (
  shell: Shell,
  signal: AbortSignal,
): OverlayShell => ({
  set: (choice, outOfCaptures) =>
    signal.aborted
      ? Promise.resolve(null)
      : overlayShellOf(shell).set(choice, outOfCaptures),
});

const openingFor = (windows: BoardWindows, places: Stashes): Opening =>
  ownWindowOpening(window.location.search, {
    keptAt: places,
    windows,
    reload: () => window.location.reload(),
  });

type GardenProps = Parameters<typeof GardenApp>[0];

const Tour = lazy(() => import("./tour"));

const garden = (
  bindings: Bindings,
  opening: Opening,
  appearance: Appearances,
  starts: StartNotes,
  updates: UpdatesPort | null,
  overlay: OverlaySwitch | null,
  reach: GardenReach,
  screens: Screens,
  kept: Pick<GardenProps, "stashes" | "files">,
) => {
  const ports = {
    clock,
    every,
    appearance,
    leaves,
    scroll,
    visibility,
    screens,
    platform,
  };
  const Practice = ({ onReturn }: { readonly onReturn: () => void }) => (
    <Suspense
      fallback={
        <div className="flex h-full flex-col items-center justify-center gap-3">
          <div role="status">Opening the tour…</div>
          <Press kind="quiet" icon="left" onClick={onReturn}>
            Return to Tend
          </Press>
        </div>
      }
    >
      <SystemNotesGiven.Provider value={null}>
        <Tour ports={ports} onReturn={onReturn} />
      </SystemNotesGiven.Provider>
    </Suspense>
  );
  return (
    <>
      <Activity
        client={bindings.client}
        kind={reach.settings.kind === "own" ? "phone" : "window"}
      />
      <GardenApp
        practice={Practice}
        stashes={kept.stashes}
        stored={storedOf(bindings.client)}
        starts={starts}
        client={bindings.client}
        clock={clock}
        every={every}
        opening={opening}
        viewer={viewer}
        outside={bindings.outside}
        leaves={leaves}
        turn={faceTurn}
        appearance={appearance}
        ids={ids}
        scroll={scroll}
        visibility={visibility}
        files={kept.files}
        reveal={bindings.reveal}
        alerts={alertsOf(bindings)}
        updates={updates}
        overlay={overlay}
        screens={screens}
        reach={reach}
        platform={platform}
      />
    </>
  );
};

const isHotLink = (hot: unknown): hot is HotLink =>
  typeof hot === "object" &&
  hot !== null &&
  "send" in hot &&
  typeof hot.send === "function" &&
  "on" in hot &&
  typeof hot.on === "function";

const pageClient = (): Client => {
  const hot: unknown = import.meta.hot;
  return isHotLink(hot)
    ? bridgeClient(hotBridge(hot))
    : realClient(window.location.origin);
};

const drawn = (page: ReactElement): void =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>{page}</StrictMode>,
  );

const litIn = (shell: Shell | null): Lit => {
  const full =
    shell === null ? null : fullScreenIn(window, (why) => console.error(why));
  return full === null ? UNLIT : { kind: "lit", full };
};

const startPorts: StartPorts = {
  clock,
  limitMs: START_LIMIT_MS,
  waits: WAITS_HERE,
  said: (line, error) => console.error(line, error),
  draw: drawn,
};

// Not for a phone: over a slow link the first line may rightly take longer.
const answering = (client: Client): Client =>
  firstLineWithin(client, clock, START_LIMIT_MS);

const NEVER_FIRST: Claims = async () => false;

const OPENED_KEY = "tend.opened";

const STOOD_KEY = "tend.tendy.stood";

const NOTES_TOLD_KEY = "tend.notifications.blocked";

const openedOver = (claims: Claims, waits: Waits): StartPorts => {
  const opening = openingOn({
    clock,
    still: () => reducedMotion.matches,
    entrances: entrancesAt(
      {
        read: () => window.sessionStorage.getItem(OPENED_KEY),
        write: (text) => window.sessionStorage.setItem(OPENED_KEY, text),
      },
      claims,
    ),
    stood: keptAt(STOOD_KEY),
    drawn: async (palette) => {
      await Promise.all([SHEETS[palette].sheet, PEEK].map(imageDecoded));
    },
    steady: onceSteady,
  });
  return {
    ...startPorts,
    waits,
    draw: (page) => drawn(<OpeningOver opening={opening}>{page}</OpeningOver>),
  };
};

const startWindow = (shell: Shell | null, reach: GardenReach): void => {
  const bindings = bindingsOf(shell, browserBindings(pageClient()));
  const commands = shell === null ? null : shellCommandsIn(window);
  const primary = boardOfQuery(window.location.search) === null;
  const main = shell !== null && primary;
  const updates = commands === null || !main ? null : updatesPortOf(commands);
  const notes =
    commands === null || !main || platform !== "mac"
      ? null
      : systemNotesOf(commands, keptAt(NOTES_TOLD_KEY), (why, error) =>
          console.error(why, error),
        );
  startDrawn(
    openedOver(primary ? claimWhileOpen : NEVER_FIRST, WAITS_HERE),
    async (signal) => {
      const appearance = await keptAppearance({
        ...appearanceKept(bindings.client.call),
        ...paintedWhile(signal),
      });
      const tellZone = zoneTeller({
        zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
        write: (zone) =>
          storedOf(bindings.client).change(
            PERSON_ZONE,
            () => becomes(zone),
            "once",
          ),
        said: (why, error) => console.error(why, error),
      });
      tellZone();
      heldWhile(signal, () =>
        visibility.watch((seen) => (seen === "shown" ? tellZone() : undefined)),
      );
      heldWhile(signal, () => {
        window.addEventListener("focus", tellZone);
        return () => window.removeEventListener("focus", tellZone);
      });
      const overlay =
        shell === null || !main
          ? null
          : await keptOverlay({
              ...overlayKept(bindings.client.call),
              ...overlayShellWhile(shell, signal),
              onShown: (shown) =>
                heldWhile(signal, () => shownIn(window, WINDOW_SHOWN)(shown)),
            });
      if (notes !== null)
        heldWhile(signal, () => notes.follow(shownIn(window, WINDOW_SHOWN)));
      return { appearance, overlay, starts: await startsKept };
    },
    ({ appearance, overlay, starts }) => (
      <FirstWindow.Provider value={primary ? "main" : "board"}>
        <SystemNotesGiven.Provider value={notes}>
          {garden(
            {
              ...bindings,
              notifier: notes?.over(bindings.notifier) ?? bindings.notifier,
              client: hearing(answering(bindings.client), appearance),
            },
            openingFor(bindings.windows, stashes),
            appearance,
            starts,
            updates,
            overlay,
            reach,
            screensUnder(litIn(shell)),
            { stashes, files },
          )}
        </SystemNotesGiven.Provider>
      </FirstWindow.Provider>
    ),
  );
};

const startOverlay = (shell: Shell): void => {
  const said = (why: unknown): void => console.error(why);
  const { client, outside } = bindingsOf(shell, browserBindings(pageClient()));
  const tray = trayIn(window, said);
  if (tray === null) return;
  startDrawn(
    startPorts,
    async (signal) => {
      const [appearance, starts, { OverlayApp }] = await Promise.all([
        keptAppearance({
          ...appearanceKept(client.call),
          ...paintedWhile(signal),
        }),
        startsKept,
        import("./overlay/overlay-app"),
      ]);
      return { appearance, starts, OverlayApp };
    },
    ({ appearance, starts, OverlayApp }) => (
      <>
        <Activity client={client} kind="window" />
        <OverlayApp
          client={hearing(answering(client), appearance)}
          outside={outside}
          clock={clock}
          ids={ids}
          viewer={viewer}
          leaves={leaves}
          scroll={scroll}
          visibility={visibility}
          starts={starts}
          files={files}
          stashes={stashes}
          stored={storedOf(client)}
          tray={tray}
          appearance={appearance}
          platform={platform}
        />
      </>
    ),
  );
};

const openedPhone = async (): Promise<KeptOnPhone> => {
  const said = (why: string, error: unknown): void => console.error(why, error);
  const [
    { pairingRecord },
    { openedOnPhone, sweptIn },
    { lastSeenIn, newLastIn },
    notes,
  ] = await Promise.all([
    import("./phone/keep"),
    import("./phone/kept"),
    import("./phone/last-seen"),
    notesOpened,
  ]);
  let isFirst = true;
  return openedOnPhone(
    {
      record: pairingRecord(window.localStorage),
      local: window.localStorage,
      session: window.sessionStorage,
      swept: sweptIn(window.indexedDB),
      last: (at) => newLastIn(window.indexedDB, said, at),
      sends: () => sendKeepIn(window.indexedDB, navigator.locks, said),
      notes: () => {
        const opened = isFirst ? notes : emptyNotes(notes);
        isFirst = false;
        return keptNotes(opened, storageKeeps(window.localStorage));
      },
      ids,
      timers: clock,
      said,
    },
    (at) => lastSeenIn(window.indexedDB, clock, said, at),
  );
};

const startPhone = (links: Links): void => {
  const named = deviceNameOf(navigator.userAgent, navigator.maxTouchPoints);
  const { appearance: followed } = phoneWordsFor(named.device);
  const screens = screensUnder(UNLIT);
  const outside = { ...browserOutside, open: opensOn(links.surface) };
  startDrawn(
    openedOver(claimWhileOpen, WAITS_THERE),
    async (signal) => {
      const [
        appearance,
        { WIRE_MARK },
        { PhoneApp },
        kept,
        { systemCryptography },
        { realLines },
        { realUnpack },
      ] = await Promise.all([
        keptAppearance({
          read: async () => null,
          write: async () => followed,
          ...paintedWhile(signal),
        }),
        import("../../../packages/protocol/src/wire"),
        import("./phone/phone-app"),
        openedPhone(),
        import("../../../packages/world/src/post-quantum"),
        import("../../../packages/world/src/real-line"),
        import("../../../packages/world/src/real-unpack"),
      ]);
      return {
        appearance,
        WIRE_MARK,
        PhoneApp,
        kept,
        systemCryptography,
        realLines,
        realUnpack,
      };
    },
    ({
      appearance,
      WIRE_MARK,
      PhoneApp,
      kept,
      systemCryptography,
      realLines,
      realUnpack,
    }) => (
      <PhoneApp
        kept={kept}
        reach={{
          lines: realLines,
          crypto: systemCryptography,
          clock,
          unpack: realUnpack(),
        }}
        ours={{ wire: WIRE_MARK, version: VERSION_PIN }}
        named={named}
        links={links}
        clock={clock}
        every={every}
        visibility={visibility}
        garden={(client, reach, keeps) =>
          garden(
            { ...browserBindings(client), outside },
            openingFor(browserWindows, keeps.stashes),
            appearance,
            keeps.starts,
            null,
            null,
            reach,
            screens,
            { stashes: keeps.stashes, files: filesOf(keeps) },
          )
        }
      />
    ),
  );
};

const devServer =
  (import.meta as ImportMeta & { readonly env?: { readonly DEV?: boolean } })
    .env?.DEV === true;

if (!webViewTooOld(document))
  void startOf(
    shellIn(window) ??
      devPhoneShell(window.location.search, devServer, browserOutside.open),
    shownIn(window, PHONE_SHOWN),
  ).then((start) =>
    pageFor(
      start,
      { phone: startPhone, window: startWindow, overlay: startOverlay },
      window.location.search,
    ),
  );
