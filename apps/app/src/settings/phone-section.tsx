import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import README from "../../../relay/README.md?raw";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  SettingId,
  type Answer,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  PHONE_ON_SETTING,
  PHONE_RELAY_SETTING,
  type Pairing,
  type PhoneShown,
} from "../../../../packages/protocol/src/phone";
import { PHONE_RELAY_HERE_SETTING } from "../../../../packages/protocol/src/relay-here";
import {
  PAIRING_ELSEWHERE,
  phoneReachesOf,
  phoneView,
  RELAY_HTTPS,
  relayHereOf,
  relayInstructions,
  relayOnlyHereOf,
  RELAY_UNSET,
  type PhoneDeviceView,
  type PhonePairingView,
  type PhoneReading,
  type PairPress,
  type PhoneView,
  type RelayAdvice,
  type RelayHereView,
} from "../../../../packages/view/src/phone";
import { QrCode } from "../kit/qr-code";
import { cx, Icon } from "../kit/icons";
import { Press, pressClass, TYPED } from "../kit/primitives";
import {
  ALWAYS_RETURNS_FOCUS,
  useOverlayFocus,
} from "../kit/use-overlay-focus";
import { useAskedWhileSeen } from "../kit/asked-while-seen";
import { savedNoticeOf, outcomeOf } from "../outcome";
import { Markdown } from "../transcript/markdown";
import { LeadLine, Note } from "./note";
import { PairingCode } from "./pairing-code";
import {
  LABEL,
  MARK,
  ROW,
  ROW_LINE,
  SETTING,
  WIDE_FIELD,
  WRAPPED_LABEL,
} from "./row";
import { Switch } from "../kit/switch";
import { Fold } from "../kit/fold";
import { MenuButton, menuGroups } from "../kit/menu";
import { Status } from "../kit/status";
import { RowLabel, subLine } from "./row-label";
import { StatusRow, type RowStatus } from "./status-row";

export const PHONE_SETTINGS = new Set<string>([
  PHONE_ON_SETTING,
  PHONE_RELAY_SETTING,
  PHONE_RELAY_HERE_SETTING,
]);

export const PHONE_EVERY_MS = 1_000;

export type Copy = (text: string) => Promise<void>;

export type PhoneCalls = {
  readonly state: () => Promise<PhoneShown | Refused | Waits>;
  readonly write: (
    id: string,
    value: Json,
  ) => Promise<Answer | Refused | Waits>;
  readonly pair: () => Promise<Pairing | Refused | Waits>;
  readonly revoke: (device: string) => Promise<Answer | Refused | Waits>;
  readonly rekey: () => Promise<Answer | Refused | Waits>;
  readonly copy: Copy;
};

const INSTRUCTIONS = relayInstructions(README);

export const phoneCalls = (
  call: Call,
  machine: string,
  copy: Copy,
): PhoneCalls => ({
  state: () => call("phone.state", { machine }),
  write: (id, value) =>
    call("settings.writeOn", {
      machine,
      id: SettingId.spelled(id),
      path: [],
      value,
    }),
  pair: () => call("phone.pair", { machine }),
  revoke: (device) => call("phone.revoke", { machine, device }),
  rekey: () => call("phone.rekey", { machine }),
  copy,
});

const readingOf = (called: PhoneShown | Refused | Waits): PhoneReading => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? { kind: "read", shown: outcome.answer }
    : { kind: "refused", why: outcome.why };
};

type Asked = {
  readonly at: number;
  readonly called: PhoneShown | Refused | Waits;
};

type Phone = {
  readonly reading: PhoneReading;
  readonly reread: () => Promise<void>;
  readonly heard: (pairing: Pairing) => void;
};

const usePhone = (
  read: () => Promise<PhoneShown | Refused | Waits>,
  box: HTMLElement | null,
): Phone => {
  const [reading, setReading] = useState<PhoneReading>({ kind: "reading" });
  const told = useRef(0);
  const asked = useCallback(async (): Promise<Asked> => {
    const at = told.current;
    return { at, called: await read() };
  }, [read]);
  const reread = useCallback(async (): Promise<void> => {
    setReading(readingOf(await read()));
  }, [read]);
  const heard = useCallback((pairing: Pairing): void => {
    told.current += 1;
    setReading((was) =>
      was.kind === "read"
        ? { kind: "read", shown: { ...was.shown, pairing, ended: null } }
        : was,
    );
  }, []);
  useAskedWhileSeen(
    box,
    PHONE_EVERY_MS,
    asked,
    (answer) => {
      if (answer.at === told.current) setReading(readingOf(answer.called));
      return "again";
    },
    null,
  );
  return { reading, reread, heard };
};

const INPUT = cx(WIDE_FIELD, "font-mono placeholder:text-faint");

type Copied = "not yet" | "copied" | "refused";

function CopyLink({
  link,
  copy,
}: {
  readonly link: string;
  readonly copy: Copy;
}) {
  const [copied, setCopied] = useState<Copied>("not yet");
  const press = (): void => {
    copy(link).then(
      () => setCopied("copied"),
      () => setCopied("refused"),
    );
  };
  return (
    <div data-phone-link="" className="flex flex-wrap items-center gap-2">
      <Press kind="quiet" icon="copy" onClick={press}>
        Copy the link
      </Press>
      {copied === "copied" ? (
        <span role="status" className="text-meta text-muted">
          Copied.
        </span>
      ) : null}
      {copied === "refused" ? (
        <span role="alert" className="text-meta text-red">
          The clipboard refused.
        </span>
      ) : null}
    </div>
  );
}

function PairingShown({
  pairing,
  copy,
}: {
  readonly pairing: PhonePairingView;
  readonly copy: Copy;
}) {
  return (
    <div
      data-phone-pairing=""
      className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3 row-inset"
    >
      <QrCode
        text={pairing.link}
        label="The pairing code, to scan with the phone"
      />
      <div className="flex min-w-0 flex-1 basis-[220px] flex-col items-start gap-2">
        <span className="break-words text-meta text-muted">
          {PAIRING_ELSEWHERE}
        </span>
        <PairingCode code={pairing.code} />
        <span className="break-words text-meta text-muted">{pairing.ends}</span>
        <Note
          notice={
            pairing.connecting === null
              ? null
              : { words: pairing.connecting, tone: "info" }
          }
        />
        <CopyLink link={pairing.link} copy={copy} />
      </div>
    </div>
  );
}

type Shown = PhoneDeviceView & {
  readonly revoke: () => Promise<Answer | Refused | Waits>;
};

type Act = (call: () => Promise<Answer | Refused | Waits>) => Promise<void>;

type Asking = "nothing" | "unpair" | "rekey";

const PAIRED: RowStatus = { tone: "fine", words: "paired" };

function Device({
  device,
  name,
  act,
  rekey,
}: {
  readonly device: Shown;
  readonly name: string;
  readonly act: Act;
  readonly rekey: () => Promise<Answer | Refused | Waits>;
}) {
  const [asking, setAsking] = useState<Asking>("nothing");
  const items = menuGroups([
    {
      kind: "danger",
      label: "Unpair",
      icon: "trash",
      onSelect: () => setAsking("unpair"),
    },
    {
      kind: "glyph",
      label: "New key",
      icon: "retry",
      onSelect: () => setAsking("rekey"),
    },
  ]);
  const keep = (): void => setAsking("nothing");
  return (
    <StatusRow
      marks={{ "data-phone-device": device.id }}
      title={
        <RowLabel
          label={device.name}
          sub={subLine([
            `Watches and answers ${name}`,
            device.seen.toLowerCase(),
          ])}
        />
      }
      status={PAIRED}
      press={null}
      more={
        <MenuButton
          items={items}
          label={`More for ${device.name}`}
          width={220}
          disabled={false}
        />
      }
      under={
        asking === "unpair" ? (
          <Asked
            words={`${device.name} will no longer reach this daemon, and its open line ends now.`}
          >
            <Press
              kind="danger"
              icon="trash"
              onClick={() => void act(() => device.revoke())}
            >
              {`Unpair ${device.name}`}
            </Press>
            <Press kind="ghost" icon="x" onClick={keep}>
              Keep it
            </Press>
          </Asked>
        ) : asking === "rekey" ? (
          <Asked words="A new key forgets every paired phone: each pairs again.">
            <Press
              kind="danger"
              icon="retry"
              onClick={() => void act(rekey).finally(keep)}
            >
              Make a new key
            </Press>
            <Press kind="ghost" icon="x" onClick={keep}>
              Keep the key
            </Press>
          </Asked>
        ) : null
      }
    />
  );
}

function Asked({
  words,
  children,
}: {
  readonly words: string;
  readonly children: ReactNode;
}) {
  return (
    <div data-phone-confirm="" className="flex flex-wrap items-center gap-2">
      <span className="break-words text-meta text-ink">{words}</span>
      {children}
    </div>
  );
}

const ADVICE = "m-0 break-words text-meta text-ink";

function Instructions({ onClose }: { readonly onClose: () => void }) {
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(root, "button", ALWAYS_RETURNS_FOCUS);
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      ref={root}
      tabIndex={-1}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-scrim p-4"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
          return;
        }
        trap(event);
      }}
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label="How to run a relay"
        data-relay-instructions=""
        className="flex max-h-[90dvh] w-full max-w-[720px] flex-col rounded-palette bg-surface shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <strong className="text-pane-title text-ink">
            How to run a relay
          </strong>
          <Press kind="quiet" icon="x" onClick={onClose}>
            Close
          </Press>
        </div>
        <div tabIndex={0} className="min-h-0 overflow-y-auto px-4 pb-4">
          <Markdown text={INSTRUCTIONS} drawnIn="page" />
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}

function HowTo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Press kind="quiet" icon="read" onClick={() => setOpen(true)}>
        How to run a relay
      </Press>
      {open ? <Instructions onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Advice({
  advice,
  refused,
  name,
}: {
  readonly advice: RelayAdvice | null;
  readonly refused: string | null;
  readonly name: string;
}) {
  const why = refused ?? (advice?.kind === "refused" ? advice.why : null);
  if (why === null && advice === null) return null;
  return (
    <div className="flex flex-col items-start gap-2 py-2 row-inset">
      {why === null && advice?.kind === "unset" ? (
        <p className={ADVICE}>{RELAY_UNSET}</p>
      ) : null}
      {why === null && advice?.kind === "this-computer-only" ? (
        <p className={ADVICE}>{relayOnlyHereOf(name)}</p>
      ) : null}
      {why === null ? null : <Note notice={{ words: why, tone: "error" }} />}
      <p className={ADVICE}>{RELAY_HTTPS}</p>
      <HowTo />
    </div>
  );
}

function Relay({
  written,
  advice,
  name,
  onSave,
}: {
  readonly written: string;
  readonly advice: RelayAdvice | null;
  readonly name: string;
  readonly onSave: (relay: string) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState(written);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => setDraft(written), [written]);
  const save = async (): Promise<void> =>
    setRefused(await onSave(draft.trim()));
  return (
    <div data-phone-relay="">
      <div className={cx(ROW, "flex-wrap")}>
        <label htmlFor="phone-relay" className={WRAPPED_LABEL}>
          The relay's address
        </label>
        <input
          id="phone-relay"
          type="text"
          {...TYPED}
          placeholder="https://relay.example"
          value={draft}
          className={INPUT}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") void save();
            if (event.key === "Escape" && draft !== written) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(written);
              setRefused(null);
            }
          }}
        />
        {draft.trim() === written ? null : (
          <span className="ml-auto">
            <Press kind="quiet" icon="check" onClick={() => void save()}>
              Save
            </Press>
          </span>
        )}
      </div>
      <Advice advice={advice} refused={refused} name={name} />
    </div>
  );
}

const NOTE_TONE: Readonly<
  Record<PhoneView["tone"], "error" | "info" | "quiet" | null>
> = { off: null, quiet: "quiet", working: "info", refused: "error" };

function SwitchRow({
  row,
  label,
  on,
  onFlip,
}: {
  readonly row: string;
  readonly label: string;
  readonly on: boolean;
  readonly onFlip: (on: boolean) => void;
}) {
  return (
    <div className={cx(row, "flex-wrap")}>
      <span className={LABEL}>{label}</span>
      <Switch label={label} on={on} onFlip={onFlip} />
    </div>
  );
}

function RelayHereRow({
  here,
  name,
  onFlip,
}: {
  readonly here: RelayHereView;
  readonly name: string;
  readonly onFlip: (on: boolean) => void;
}) {
  const tone = NOTE_TONE[here.tone];
  return (
    <div data-phone-relay-here="" className={SETTING}>
      <SwitchRow
        row={ROW_LINE}
        label={relayHereOf(name)}
        on={here.on}
        onFlip={onFlip}
      />
      {here.words === null || tone === null ? null : (
        <LeadLine words={here.words} tone={tone} />
      )}
    </div>
  );
}

function Said({ view }: { readonly view: PhoneView }) {
  const tone = NOTE_TONE[view.tone];
  if (tone === null) return null;
  return <LeadLine words={view.words} tone={tone} />;
}

function PairButton({
  press,
  words,
  onPair,
}: {
  readonly press: PairPress;
  readonly words: string;
  readonly onPair: () => void;
}) {
  const held = useId();
  const why = press.kind === "held" ? press.why : null;
  return (
    <>
      <button
        type="button"
        className={pressClass("primary")}
        disabled={why !== null}
        aria-describedby={why === null ? undefined : held}
        onClick={onPair}
      >
        <Icon name="plus" size={14} />
        {words}
      </button>
      {why === null ? null : (
        <span
          id={held}
          className={cx(MARK, "order-last basis-full break-words")}
        >
          {why}
        </span>
      )}
    </>
  );
}

const SET_UP: Readonly<Record<"on" | "off" | "needs", RowStatus>> = {
  on: { tone: "fine", words: "on" },
  off: { tone: "off", words: "off" },
  needs: { tone: "needs", words: "needs you" },
};

const standing = (view: PhoneView, on: boolean): RowStatus => {
  if (view.tone === "refused") return SET_UP.needs;
  return on ? SET_UP.on : SET_UP.off;
};

const settingUp = (view: PhoneView, on: boolean): boolean =>
  on &&
  (view.devices.length === 0 ||
    view.relay !== null ||
    view.tone === "refused" ||
    view.pairing !== null ||
    view.ended !== null);

export const reachWords = (name: string): string =>
  `Reach ${name} from a phone`;

export function PhoneSection({
  calls,
  machine,
  name,
  now,
}: {
  readonly calls: PhoneCalls;
  readonly machine: string;
  readonly name: string;
  readonly now: number;
}) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const { reading, reread, heard } = usePhone(calls.state, box);
  const [why, setWhy] = useState<string | null>(null);
  const view = phoneView(reading, now);
  const act = async (
    call: () => Promise<Answer | Refused | Waits>,
  ): Promise<void> => {
    setWhy(savedNoticeOf(await call()));
    await reread();
  };
  const pair = async (): Promise<void> => {
    const outcome = outcomeOf(await calls.pair());
    if (outcome.kind === "answer") {
      setWhy(null);
      heard(outcome.answer);
      return;
    }
    setWhy(outcome.why);
    await reread();
  };
  const saveRelay = async (relay: string): Promise<string | null> => {
    const refused = savedNoticeOf(
      await calls.write(PHONE_RELAY_SETTING, relay),
    );
    await reread();
    return refused;
  };
  const flip = async (id: string, on: boolean): Promise<void> => {
    const value = on ? "on" : "off";
    await act(() => calls.write(id, value));
  };
  const devices: readonly Shown[] = view.devices.map((device) => ({
    ...device,
    revoke: () => calls.revoke(device.id),
  }));
  const { setting } = view;
  if (setting === null)
    return (
      <section
        ref={setBox}
        aria-label="The phone"
        data-phone={machine}
        className="border-b border-line [&>p]:min-h-0 [&>p]:pt-0 [&>p]:pb-2.5"
      >
        <div className={cx(ROW_LINE, "row-inset")}>
          <span className={LABEL}>{reachWords(name)}</span>
        </div>
        <Said view={view} />
      </section>
    );
  return (
    <section ref={setBox} aria-label="The phone" data-phone={machine}>
      {devices.map((device) => (
        <Device
          key={device.id}
          device={device}
          name={name}
          act={act}
          rekey={calls.rekey}
        />
      ))}
      <Fold
        summary={
          <>
            <span className="min-w-0 flex-1">{reachWords(name)}</span>
            <span className="flex-none font-normal">
              <Status
                tone={standing(view, setting.on).tone}
                words={standing(view, setting.on).words}
              />
            </span>
          </>
        }
        voice="row"
        className="border-b border-line [&>:last-child]:border-b-0"
        marks={{ "data-phone-setup": machine }}
        opens={settingUp(view, setting.on)}
      >
        {view.relay?.kind === "refused" ||
        (view.tone === "quiet" && devices.length > 0) ? null : (
          <Said view={view} />
        )}
        <SwitchRow
          row={ROW}
          label={phoneReachesOf(name)}
          on={setting.on}
          onFlip={(on) => void flip(PHONE_ON_SETTING, on)}
        />
        {view.relayHere === null ? null : (
          <RelayHereRow
            here={view.relayHere}
            name={name}
            onFlip={(on) => void flip(PHONE_RELAY_HERE_SETTING, on)}
          />
        )}
        <Relay
          written={setting.relay}
          advice={view.relay}
          name={name}
          onSave={saveRelay}
        />
        {view.pair.kind === "none" || view.ended !== null ? null : (
          <div className={cx(ROW, "flex-wrap")}>
            <PairButton
              press={view.pair}
              words={
                view.pairing === null ? "Pair a phone" : "A new pairing code"
              }
              onPair={() => void pair()}
            />
          </div>
        )}
        <Note notice={why === null ? null : { words: why, tone: "error" }} />
        {view.pairing === null ? null : (
          <PairingShown pairing={view.pairing} copy={calls.copy} />
        )}
        {view.pairing === null && view.ended !== null ? (
          <div
            data-phone-ended=""
            className="flex flex-col items-start gap-2 py-2 row-inset"
          >
            <p className="m-0 break-words text-meta text-ink">{view.ended}</p>
            <PairButton
              press={view.pair}
              words="A new pairing code"
              onPair={() => void pair()}
            />
          </div>
        ) : null}
      </Fold>
    </section>
  );
}
