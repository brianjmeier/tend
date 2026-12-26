import type { ReactNode } from "react";

import type { Holdup } from "../composer/attachments";
import { cx, Icon } from "../kit/icons";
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
        "mt-[6px] block select-none type-mono-fact text-faint opacity-70 dark:opacity-100",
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
  | { readonly kind: "steering" };

export const WAITS_FOR_TURN = "Waits for the turn to end";

export const STEERING = "Steering…";

export const STEER_NOW = "Steer now";

export const FYI_WAITS_FOR = "its next turn, without waking it";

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
  steering: "steer",
};

function Clock({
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
      className="flex text-faint"
      data-pending-mark=""
    >
      <Icon name="clock" size={11} />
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

function TurnCaption({ caption }: { readonly caption: Caption }) {
  switch (caption.kind) {
    case "none":
      return null;
    case "sending":
      return (
        <span className="mt-[3px] flex pr-1">
          <Clock label="Sending" why={null} />
        </span>
      );
    case "retrying":
      return (
        <span
          className="mt-[3px] flex items-center gap-1 pr-1 text-meta text-faint"
          data-retrying=""
        >
          <Clock label="Sending" why={caption.holdup.why} />
          {caption.holdup.words}
          <TakeBack onPress={caption.onTakeBack} />
        </span>
      );
    case "waits":
      return (
        <span
          className="mt-[3px] flex items-center gap-1 pr-1 text-meta text-faint"
          data-queued-caption=""
        >
          <Clock label="Waiting" why={null} />
          {caption.words}
        </span>
      );
    case "failed":
      return (
        <div
          className="mt-1 flex max-w-full flex-col items-end gap-1 text-meta text-muted"
          data-not-delivered=""
        >
          <span role="status" className="text-red">
            {caption.unconfirmed ? "Delivery unconfirmed" : "Not delivered"}
          </span>
          <p className="m-0 whitespace-pre-line text-right">{caption.why}</p>
          <div className="flex items-center gap-1">
            <Press kind="ghost" icon="retry" onClick={caption.onRetry}>
              Retry
            </Press>
            <TakeBack onPress={caption.onTakeBack} />
            <Delete onPress={caption.onDelete} />
          </div>
        </div>
      );
    case "attaching":
      return (
        <span
          className="mt-[3px] flex items-center gap-1 pr-1 text-meta text-faint"
          data-attaching-caption=""
        >
          <Clock label="Sending" why={null} />
          Sending…
          <TakeBack onPress={caption.onTakeBack} />
        </span>
      );
    case "paused":
      return (
        <div className="mt-[3px] flex flex-wrap items-center justify-end gap-1 text-meta text-faint">
          <span role="status">Paused</span>
          <Press kind="ghost" icon="send" onClick={caption.onResume}>
            Resume
          </Press>
          <TakeBack onPress={caption.onTakeBack} />
        </div>
      );
    case "behind":
      return (
        <div className="mt-[3px] flex flex-wrap items-center justify-end gap-1 text-meta text-faint">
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
        <div
          className="mt-1 flex max-w-full flex-col items-end gap-1 text-meta text-muted"
          data-not-delivered=""
        >
          <span role="status" className="text-red">
            Not delivered
          </span>
          <p className="m-0 whitespace-pre-line text-right">{caption.why}</p>
          <div className="flex items-center gap-1">
            <Press kind="ghost" icon="retry" onClick={caption.onRetry}>
              Retry
            </Press>
            <Press kind="ghost" icon="send" onClick={caption.onWithout}>
              Send without it
            </Press>
            <TakeBack onPress={caption.onTakeBack} />
            <Delete onPress={caption.onDelete} />
          </div>
        </div>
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
        <div className="mt-[3px] flex items-center gap-1 text-meta text-faint">
          <span data-queued-caption="">Waits for {caption.waitsFor}</span>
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
  edit,
  children,
}: {
  readonly caption: Caption;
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
      <div className="flex min-w-0 max-w-[88%] flex-col items-end">
        <div className="max-w-full rounded-pane bg-turn px-3 py-2 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch">
          {children}
        </div>
        <TurnCaption caption={caption} />
      </div>
    </div>
  );
}
