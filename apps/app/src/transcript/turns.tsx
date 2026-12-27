import type { ReactNode } from "react";

import type { Holdup } from "../composer/attachments";
import { cx } from "../kit/icons";
import { Loader } from "../kit/loader";
import { Press } from "../kit/primitives";
import { GlyphPress } from "../kit/glyph-press";

export function TurnTime({
  at,
  words,
  side,
}: {
  readonly at: string;
  readonly words: string;
  readonly side: "start" | "end";
}) {
  return (
    <time
      dateTime={at}
      data-turn-time=""
      className={cx(
        "mt-[6px] block select-none text-fact tabular-nums text-faint",
        side === "end" && "text-right",
      )}
    >
      {words}
    </time>
  );
}

export type Caption =
  | { readonly kind: "none" }
  | { readonly kind: "sending" }
  | {
      readonly kind: "paused";
      readonly onResume: () => void;
      readonly onTakeBack: (() => void) | null;
    }
  | {
      readonly kind: "retrying";
      readonly holdup: Holdup;
      readonly onTakeBack: (() => void) | null;
    }
  | { readonly kind: "waits"; readonly words: string }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly unconfirmed: boolean;
      readonly onRetry: () => void;
      readonly onTakeBack: (() => void) | null;
      /** Offered instead when its machine may have it, so it cannot be taken back. */
      readonly onDelete: (() => void) | null;
    }
  | { readonly kind: "attaching"; readonly onTakeBack: (() => void) | null }
  | {
      readonly kind: "behind";
      readonly waitsFor: string;
      readonly onNow: () => void;
      readonly onTakeBack: (() => void) | null;
    }
  | {
      readonly kind: "unattached";
      readonly why: string;
      readonly onRetry: () => void;
      readonly onWithout: () => void;
      readonly onTakeBack: (() => void) | null;
      /** Offered instead when its machine may have it, so it cannot be taken back. */
      readonly onDelete: (() => void) | null;
    }
  | {
      readonly kind: "queued";
      readonly onSteer: (() => void) | null;
      readonly onTakeBack: (() => void) | null;
    }
  | {
      readonly kind: "held";
      readonly waitsFor: string;
      readonly onTakeBack: (() => void) | null;
    }
  | {
      readonly kind: "unread";
      readonly onTakeBack: (() => void) | null;
    }
  | { readonly kind: "steering" };

export const WAITS_FOR_TURN = "Waits for the turn to end";

export const STEERING = "Steering…";

export const STEER_NOW = "Steer now";

export const NOT_READ_YET = "Not read yet";

const QUEUED_MARK: Readonly<Record<Caption["kind"], string | undefined>> = {
  none: undefined,
  sending: undefined,
  paused: undefined,
  retrying: undefined,
  waits: "link",
  failed: undefined,
  attaching: undefined,
  behind: "queue",
  unattached: undefined,
  queued: "queue",
  held: "queue",
  unread: "queue",
  steering: "steer",
};

export const NOT_ATTACHED = "Not attached";

export const undelivered = (unconfirmed: boolean): string =>
  unconfirmed ? "Delivery unconfirmed" : "Not delivered";

function Pending({
  label,
  why,
}: {
  readonly label: string;
  readonly why: string | null;
}) {
  return (
    <span
      role="status"
      aria-label={label}
      title={why ?? undefined}
      className="flex"
      data-pending-mark=""
    >
      <Loader />
    </span>
  );
}

function OnItsWay({
  label,
  why,
  words,
}: {
  readonly label: string;
  readonly why: string | null;
  readonly words: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Pending label={label} why={why} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{words}</span>
    </span>
  );
}

function TakeBack({ onPress }: { readonly onPress: (() => void) | null }) {
  return onPress === null ? null : (
    <Press kind="ghost" icon="undo" onClick={onPress}>
      Take back
    </Press>
  );
}

function Delete({ onPress }: { readonly onPress: (() => void) | null }) {
  return onPress === null ? null : (
    <Press kind="ghost" icon="trash" onClick={onPress}>
      Delete
    </Press>
  );
}

const BELOW =
  "mt-[3px] flex max-w-full flex-wrap items-center justify-end gap-1 text-meta text-faint";

function Undelivered({
  words,
  told,
  why,
  children,
}: {
  readonly words: string | null;
  readonly told: boolean;
  readonly why: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="relative mt-1 flex max-w-full flex-col items-end gap-1 text-meta text-muted"
      data-not-delivered=""
    >
      {words === null ? null : (
        <span role="status" className={told ? "sr-only" : "text-red"}>
          {words}
        </span>
      )}
      <p className="m-0 max-w-full whitespace-pre-line text-right [overflow-wrap:anywhere]">
        {why}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-1">
        {children}
      </div>
    </div>
  );
}

function TurnCaption({
  caption,
  told,
}: {
  readonly caption: Caption;
  readonly told: boolean;
}) {
  switch (caption.kind) {
    case "none":
    case "sending":
      return null;
    case "retrying":
      return (
        <div className={BELOW} data-retrying="">
          {told ? null : (
            <OnItsWay
              label="Sending"
              why={caption.holdup.why}
              words={caption.holdup.words}
            />
          )}
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "waits":
      return (
        <div className={BELOW} data-queued-caption="">
          <OnItsWay label="Waiting" why={null} words={caption.words} />
        </div>
      );
    case "failed":
      return (
        <Undelivered
          words={undelivered(caption.unconfirmed)}
          told={told}
          why={caption.why}
        >
          <Press kind="ghost" icon="retry" onClick={caption.onRetry}>
            Retry
          </Press>
          <TakeBack onPress={caption.onTakeBack} />
          <Delete onPress={caption.onDelete} />
        </Undelivered>
      );
    case "attaching":
      return (
        <div className={BELOW} data-attaching-caption="">
          {told ? null : (
            <OnItsWay label="Sending" why={null} words="Sending…" />
          )}
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "paused":
      return (
        <div className={BELOW}>
          {told ? null : <span role="status">Paused</span>}
          <Press kind="ghost" icon="send" onClick={caption.onResume}>
            Resume
          </Press>
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "behind":
      return (
        <div className={BELOW}>
          <span data-queued-caption="" className="min-w-0 truncate">
            Waits for {caption.waitsFor}
          </span>
          <Press kind="ghost" icon="send" onClick={caption.onNow}>
            Send now
          </Press>
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "unattached":
      return (
        <Undelivered words={null} told={told} why={caption.why}>
          <Press kind="ghost" icon="retry" onClick={caption.onRetry}>
            Retry
          </Press>
          <Press kind="ghost" icon="send" onClick={caption.onWithout}>
            Send without it
          </Press>
          <TakeBack onPress={caption.onTakeBack} />
          <Delete onPress={caption.onDelete} />
        </Undelivered>
      );
    case "queued":
      return (
        <WaitingCaption side="end">
          {caption.onSteer === null ? null : (
            <Press kind="ghost" icon="send" onClick={caption.onSteer}>
              {STEER_NOW}
            </Press>
          )}
          <TakeBack onPress={caption.onTakeBack} />
        </WaitingCaption>
      );
    case "held":
      return (
        <div className={BELOW}>
          <span data-queued-caption="">Waits for {caption.waitsFor}</span>
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "unread":
      return (
        <div className={BELOW}>
          <span data-queued-caption="">{NOT_READ_YET}</span>
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "steering":
      return <SteeringCaption />;
  }
}

export function SteeringCaption() {
  return (
    <span className="mt-[3px] pr-1 text-meta text-faint" data-queued-caption="">
      {STEERING}
    </span>
  );
}

export function WaitingCaption({
  side,
  children,
}: {
  readonly side: "start" | "end";
  readonly children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "mt-[3px] flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-faint",
        side === "end" ? "justify-end" : "justify-start",
      )}
    >
      <span className="whitespace-nowrap" data-queued-caption="">
        {WAITS_FOR_TURN}
      </span>
      <span className="flex items-center gap-1" data-queued-presses="">
        {children}
      </span>
    </div>
  );
}

export const EDIT_MESSAGE = "Edit message";

export function UserTurn({
  caption,
  told,
  edit,
  children,
}: {
  readonly caption: Caption;
  /** Whether its files say how it stands, so the words below it need not. */
  readonly told: boolean;
  readonly edit: (() => void) | null;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="group mb-[10px] mt-[6px] flex min-w-0 items-start justify-end gap-1"
      data-queued={QUEUED_MARK[caption.kind]}
    >
      {edit === null ? null : (
        <span className="mt-1 flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          <GlyphPress
            glyph="pencil"
            words={EDIT_MESSAGE}
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={edit}
          />
        </span>
      )}
      {caption.kind === "sending" && !told ? (
        <span className="self-end py-2">
          <Pending label="Sending" why={null} />
        </span>
      ) : null}
      <div className="flex min-w-0 max-w-[88%] flex-col items-end">
        <div className="max-w-full rounded-pane bg-turn px-3 py-2 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch">
          {children}
        </div>
        <TurnCaption caption={caption} told={told} />
      </div>
    </div>
  );
}
