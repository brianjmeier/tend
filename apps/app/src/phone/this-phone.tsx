import { Select } from "../kit/select";
import { useState } from "react";

import {
  buildCalled,
  candidateIdOf,
  newerVersion,
  releasePage,
  versionOfBuild,
  type SettingId,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { isShown } from "../../../../packages/view/src/backyards";
import {
  HOME_NAME,
  homeOf,
  shownNameOf,
  type Data,
} from "../../../../packages/view/src/index";
import {
  DEVICE_SETTING,
  deviceSettingsFound,
} from "../../../../packages/view/src/palette";
import type { PhoneWords } from "../../../../packages/view/src/phone-line";
import { Reading } from "../descriptions/live";
import { Sprite } from "../face/sprite";
import { Confirm } from "../kit/confirm";
import { cx, Icon } from "../kit/icons";
import { pressClass } from "../kit/primitives";
import { Switch } from "../kit/switch";
import { useFinding, useFoundHere } from "../settings/finding";
import { FIELD, ROW } from "../settings/row";
import { releaseName } from "../updates/updates";
import {
  useNative,
  type NativePhone,
  type ThisPhone,
  type Versions,
} from "../kit/offered";
import { BottomSheet, pinnedPalette, SheetPresses } from "./native";
import { useSheet } from "./sheets";
import type {
  Asked,
  Pin,
  PlatformKind,
  PushState,
  SurfaceAsk,
  SurfaceRead,
} from "./surface";

type Choice = { readonly id: TendyId; readonly name: string };

type Shown = (id: SettingId) => boolean;

const choicesIn = (data: Data, pinned: Pin | null): readonly Choice[] => {
  const home = homeOf(data);
  const homes: readonly Choice[] =
    home === null ? [] : [{ id: home.id, name: HOME_NAME }];
  const rest = data.tendies
    .filter((one) => isShown(data, one) && one.parent !== null)
    .map((one) => ({ id: one.id, name: shownNameOf(data, one) }));
  const listed = [...homes, ...rest];
  return pinned === null || listed.some((one) => one.id === pinned.id)
    ? listed
    : [...listed, pinned];
};

const pickedIn = (choices: readonly Choice[], pinned: Pin | null): string => {
  if (pinned !== null) return pinned.id;
  const [first] = choices;
  return first === undefined ? "" : first.id;
};

type PushShown = {
  readonly words: string;
  readonly press: { readonly label: string; readonly on: boolean } | null;
};

const PUSH_SHOWN: Readonly<Record<PushState["kind"], PushShown>> = {
  offer: { words: "Off", press: { label: "Turn on alerts", on: true } },
  local: {
    words: "On while Tend is connected. This build has no background push.",
    press: { label: "Turn off alerts", on: false },
  },
  off: { words: "Off", press: { label: "Turn on alerts", on: true } },
  pending: {
    words: "Setting up alerts…",
    press: { label: "Turn off alerts", on: false },
  },
  unavailable: { words: "Unavailable in this build", press: null },
  denied: { words: "Turned off in the phone's own settings", press: null },
  hosted: {
    words: "On, even when Tend is closed",
    press: { label: "Turn off alerts", on: false },
  },
  fcm: { words: "On", press: { label: "Turn off alerts", on: false } },
  apns: { words: "On", press: { label: "Turn off alerts", on: false } },
};

const BUBBLE_LABEL: Readonly<Record<PlatformKind, string>> = {
  android: "Tendy bubble over other apps",
  ios: "Tendy bubble inside Tend",
};

function TendyPick({
  read,
  shown,
  onAsk,
}: {
  readonly read: SurfaceRead;
  readonly shown: Shown;
  readonly onAsk: (ask: SurfaceAsk) => void;
}) {
  return (
    <Reading
      find={(live) => live.data}
      missing={{ words: "The Tendies are not read here." }}
    >
      {(data) => {
        const choices = choicesIn(data, read.pin);
        const pick = (id: string): void => {
          const chosen = choices.find((one) => one.id === id);
          if (chosen !== undefined)
            onAsk({ kind: "pin", id: chosen.id, name: chosen.name });
        };
        return (
          <div
            data-setting={DEVICE_SETTING.opens}
            hidden={!shown(DEVICE_SETTING.opens)}
            className={cx(ROW, "flex-wrap")}
          >
            <span className="min-w-0 flex-[1_1_11rem] font-semibold">
              Tendy the widget and bubble open
            </span>
            <div className="relative flex min-w-0 flex-[1_1_10rem] items-center gap-2 tablet:max-w-xs">
              <Sprite
                palette={pinnedPalette(
                  read.pin === null ? HOME_NAME : read.pin.name,
                )}
                pose="quiet"
                size="mark"
                ahead={null}
              />
              <Select
                label="Tendy the widget and bubble open"
                className={cx(FIELD, "min-w-0 flex-1 touch:h-11")}
                value={pickedIn(choices, read.pin)}
                options={choices.map((one) => ({
                  value: one.id,
                  label: one.name,
                }))}
                onChoose={pick}
              />
            </div>
          </div>
        );
      }}
    </Reading>
  );
}

type Native = Extract<NativePhone, { readonly kind: "native" }>;

const useSurfaceAsk = (
  native: Native,
): {
  readonly ask: (asked: SurfaceAsk) => void;
  readonly refused: string | null;
} => {
  const [refused, setRefused] = useState<string | null>(null);
  const ask = (asked: SurfaceAsk): void => {
    setRefused(null);
    void native
      .ask(asked)
      .then((said: Asked) =>
        setRefused(said.kind === "refused" ? said.why : null),
      );
  };
  return { ask, refused };
};

function Refused({ why }: { readonly why: string | null }) {
  return why === null ? null : (
    <p role="alert" className="m-0 pt-2 text-ui text-red wrap-anywhere">
      {why}
    </p>
  );
}

export function OfferAlerts({
  show,
  ask,
  device,
}: {
  readonly show: boolean;
  readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
  readonly device: string;
}) {
  const front = useSheet("alerts", show);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (!front) return null;
  const choose = async (on: boolean) => {
    if (busy) return;
    setBusy(true);
    const result = await ask({ kind: "push", on });
    setFailure(result.kind === "refused" ? result.why : null);
    setBusy(false);
  };
  const later = () => void choose(false);
  return (
    <BottomSheet title="Get notifications?" onDismiss={busy ? null : later}>
      <p className="m-0 text-ui">
        Get an alert when a Tendy needs an answer. For background alerts, Tend’s
        notification service and Google use a delivery token. Your question
        stays private.
      </p>
      <p className="m-0 text-meta text-muted">
        To change this later, open Find → Settings → {device} → Alerts.
      </p>
      <Refused why={failure} />
      {busy ? (
        <p role="status" className="m-0 text-ui">
          Saving your choice…
        </p>
      ) : (
        <SheetPresses
          presses={[
            {
              key: "on",
              label: "Turn on alerts",
              icon: "phone",
              kind: "primary",
              onPress: () => void choose(true),
            },
            {
              key: "later",
              label: "Not now",
              icon: "x",
              kind: "quiet",
              onPress: later,
            },
          ]}
        />
      )}
    </BottomSheet>
  );
}

function NativeRows({
  native,
  shown,
}: {
  readonly native: Native;
  readonly shown: Shown;
}) {
  const { read } = native;
  const { ask, refused } = useSurfaceAsk(native);
  const { words, press } = PUSH_SHOWN[read.push.kind];
  const status =
    read.platform === "android" &&
    (read.push.kind === "pending" || native.pushFailure === undefined)
      ? "On while Tend is connected. Waiting for background notifications."
      : words;
  return (
    <>
      <div
        data-setting={DEVICE_SETTING.alerts}
        hidden={!shown(DEVICE_SETTING.alerts)}
        className={ROW}
      >
        <div className="min-w-0 flex-1">
          <span className="font-semibold">Alerts</span>
          {native.pushFailure === null || native.pushFailure === undefined ? (
            <p className="m-0 text-meta text-muted">{status}</p>
          ) : (
            <p role="alert" className="m-0 text-meta text-red wrap-anywhere">
              {native.pushFailure}
              {read.push.kind === "fcm" || read.push.kind === "hosted"
                ? " Alerts work only while Tend is connected."
                : null}
            </p>
          )}
        </div>
        {read.platform === "android" && read.push.kind === "denied" ? (
          <button
            type="button"
            className={pressClass("quiet")}
            onClick={() => ask({ kind: "notificationSettings" })}
          >
            Open Android settings
          </button>
        ) : press === null ? null : (
          <button
            type="button"
            className={pressClass("quiet")}
            onClick={() => ask({ kind: "push", on: press.on })}
          >
            <Icon name={press.on ? "phone" : "x"} size={14} />
            {press.label}
          </button>
        )}
      </div>
      <TendyPick read={read} shown={shown} onAsk={ask} />
      <div
        data-setting={DEVICE_SETTING.bubble}
        hidden={!shown(DEVICE_SETTING.bubble)}
        className={ROW}
      >
        <div className="min-w-0 flex-1">
          <span className="font-semibold">{BUBBLE_LABEL[read.platform]}</span>
          {read.platform === "android" && read.bubble ? (
            <p className="m-0 text-meta text-muted">
              Tap the bubble icon on your Tendy’s notification to float it.
            </p>
          ) : null}
        </div>
        <Switch
          label={BUBBLE_LABEL[read.platform]}
          on={read.bubble}
          onFlip={(on) => ask({ kind: "bubble", on })}
        />
      </div>
      <Refused why={refused} />
    </>
  );
}

export const behindBy = ({ here, computer }: Versions): string | null =>
  computer !== null && newerVersion(versionOfBuild(computer), here)
    ? computer
    : null;

const isOneNumber = ({ here, computer }: Versions): boolean =>
  computer !== null &&
  versionOfBuild(computer) === here &&
  candidateIdOf(computer) !== null;

export const downloadFor = (versions: Versions): string | null =>
  behindBy(versions) ??
  (versions.outdated && isOneNumber(versions) ? versions.computer : null);

const downloads = (native: NativePhone): native is Native =>
  native.kind === "native" && native.read.update;

function DownloadPress({
  native,
  version,
}: {
  readonly native: Native;
  readonly version: string;
}) {
  const { ask, refused } = useSurfaceAsk(native);
  return (
    <span className="flex flex-col">
      <button
        type="button"
        className={cx(pressClass("primary"), "self-start")}
        onClick={() => ask({ kind: "update", page: releasePage(version) })}
      >
        <Icon name="download" size={14} />
        Download Tend {releaseName(buildCalled(version))}
      </button>
      <Refused why={refused} />
    </span>
  );
}

export function Download({
  native,
  version,
}: {
  readonly native: NativePhone;
  readonly version: string | null;
}) {
  return version !== null && downloads(native) ? (
    <DownloadPress native={native} version={version} />
  ) : null;
}

export const versionWords = (versions: Versions, download: boolean): string => {
  const here = `Tend ${releaseName(versions.here)}`;
  if (
    versions.computer === null ||
    (versionOfBuild(versions.computer) === versions.here &&
      !(versions.outdated && isOneNumber(versions)))
  )
    return here;
  const there = `The computer runs Tend ${releaseName(buildCalled(versions.computer))}`;
  if (behindBy(versions) === null) return `${here}. ${there}.`;
  return `${here}. ${there}: ${download ? "download" : "install"} it here to match.`;
};

function VersionRow({
  versions,
  shown,
}: {
  readonly versions: Versions;
  readonly shown: Shown;
}) {
  const native = useNative();
  return (
    <div
      data-setting={DEVICE_SETTING.version}
      hidden={!shown(DEVICE_SETTING.version)}
      className={cx(ROW, "flex-wrap")}
    >
      <div className="min-w-0 flex-1">
        <span className="font-semibold">Version</span>
        <p className="m-0 text-meta text-muted">
          {versionWords(versions, downloads(native))}
        </p>
      </div>
      <Download native={native} version={downloadFor(versions)} />
    </div>
  );
}

type Forgetting = "resting" | "asking" | "leaving";

const forgetsWords = (device: string): string =>
  `${device} stops reaching the computer, and the computer is asked to remove it from its list. To use Tend here again, pair with a new code from the computer.`;

export function ForgetPairing({
  name,
  words,
  onForget,
}: {
  readonly name: string;
  readonly words: PhoneWords;
  readonly onForget: () => Promise<void>;
}) {
  const [forgetting, setForgetting] = useState<Forgetting>("resting");
  const forget = (): void => {
    setForgetting("leaving");
    void onForget();
  };
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={forgetting === "leaving"}
        className={cx(
          pressClass("danger"),
          "self-start phone:w-full phone:justify-center",
        )}
        onClick={() => setForgetting("asking")}
      >
        <Icon name="trash" size={14} />
        Forget this pairing
      </button>
      {forgetting === "asking" ? (
        <Confirm
          title={`Forget the pairing on ${name}?`}
          verb="Forget pairing"
          icon="trash"
          press="danger"
          onConfirm={forget}
          onCancel={() => setForgetting("resting")}
        >
          {forgetsWords(words.title)}
        </Confirm>
      ) : null}
      {forgetting === "leaving" ? (
        <p role="status" className="m-0 text-ui text-muted">
          {words.leaving}
        </p>
      ) : null}
    </div>
  );
}

const useShown = (title: string, native: NativePhone): Shown => {
  const find = useFinding();
  const found = deviceSettingsFound(find, {
    kind: "own",
    title,
    native: native.kind === "native",
  });
  useFoundHere(found.size);
  return (id) => find === "" || found.has(id);
};

export function ThisPhoneSection({ phone }: { readonly phone: ThisPhone }) {
  const native = useNative();
  const shown = useShown(phone.words.title, native);
  const paired = shown(DEVICE_SETTING.pairing);
  return (
    <section aria-label={phone.words.title} data-this-phone="">
      <dl
        data-setting={DEVICE_SETTING.pairing}
        hidden={!paired}
        className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 border-b border-line py-4 text-row-title row-inset"
      >
        <dt className="text-muted">Paired as</dt>
        <dd className="m-0 font-semibold wrap-anywhere">{phone.name}</dd>
        <dt className="text-muted">Through</dt>
        <dd className="m-0 font-mono text-meta text-muted wrap-anywhere">
          {phone.relay}
        </dd>
      </dl>
      {native.kind === "native" ? (
        <NativeRows native={native} shown={shown} />
      ) : null}
      <VersionRow versions={phone.versions} shown={shown} />
      <div hidden={!paired} className="flex flex-col gap-2 py-4 row-inset">
        <ForgetPairing
          name={phone.name}
          words={phone.words}
          onForget={phone.forget}
        />
      </div>
    </section>
  );
}
