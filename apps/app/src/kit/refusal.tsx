import { useLayoutEffect, useRef, useState } from "react";

import { Icon, type IconName } from "./icons";
import { labelledPress } from "./primitives";
import { TimeLeft } from "./time-left";
import { useTimers } from "./timers";
import { useEscapeCloses } from "./use-overlay-focus";

export const TOAST_MS = 4_000;

export type Tone = "error" | "info";

export type Notice = { readonly words: string; readonly tone: Tone };

export type ToastPress = {
  readonly word: string;
  readonly glyph: IconName;
  readonly onPress: () => void;
};

const TONE_LOOK: Readonly<Record<Tone, string>> = {
  error: "text-red",
  info: "text-faint",
};

export const NOTICE_LOOK: Readonly<Record<Tone, string>> = {
  error: "text-red",
  info: "text-muted",
};

export const noticeRole = (tone: Tone): "alert" | "status" =>
  tone === "error" ? "alert" : "status";

function Toast({
  notice,
  press,
  still,
  onPress,
}: {
  readonly still: boolean;
  readonly notice: Notice;
  readonly press: ToastPress | null;
  readonly onPress: () => void;
}) {
  const timers = useTimers();
  const [startedAt] = useState(() => timers.now());
  return (
    <div
      role="status"
      onClick={onPress}
      title="Close"
      className="pointer-events-auto relative flex w-max max-w-[calc(100%-32px)] min-h-8 cursor-pointer items-center gap-[10px] overflow-hidden rounded-card bg-surface px-3 py-[6px] text-ui leading-5 text-ink shadow-pop"
    >
      <span
        className={`flex h-5 flex-none items-center ${TONE_LOOK[notice.tone]}`}
        data-tone={notice.tone}
      >
        <Icon name={notice.tone === "error" ? "x" : "clock"} size={14} />
      </span>
      <span data-toast-words="" className="min-w-0 wrap-anywhere">
        {notice.words}
      </span>
      {press === null ? null : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onPress();
            press.onPress();
          }}
          className={labelledPress("quiet")}
        >
          <Icon name={press.glyph} size={14} />
          {press.word}
        </button>
      )}
      <TimeLeft
        stand={{ startedAt, ms: TOAST_MS }}
        paused={false}
        still={still}
      />
    </div>
  );
}

export function RefusalStrip({
  notice,
  press,
  still,
  onGone,
}: {
  readonly still: boolean;
  readonly notice: Notice | null;
  readonly press: ToastPress | null;
  readonly onGone: () => void;
}) {
  const timers = useTimers();
  const gone = useRef(onGone);
  gone.current = onGone;
  useLayoutEffect(() => {
    if (notice === null) return;
    const expiry = timers.setTimeout(() => gone.current(), TOAST_MS);
    return () => timers.clearTimeout(expiry);
  }, [notice, timers]);
  useEscapeCloses(notice !== null, () => gone.current());
  if (notice === null) return null;
  return (
    <div
      data-board-refusal=""
      className="pointer-events-none flex w-full justify-center"
    >
      <Toast
        key={notice.words}
        notice={notice}
        press={press}
        still={still}
        onPress={onGone}
      />
    </div>
  );
}
