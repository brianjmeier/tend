import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cx, type IconName } from "./icons";
import { FOCUS_RING, Press } from "./primitives";
import { TimeLeft } from "./time-left";
import { useTimers } from "./timers";
import { GlyphPress } from "./glyph-press";

export const SUGGESTION_MS = 8_000;

export const SUGGESTION_LEAVE_MS = 160;

export type SuggestionAction = {
  readonly label: string;
  readonly icon: IconName;
  readonly onPress: () => void;
};

export function Suggestion({
  head,
  children,
  action,
  onDismiss,
  ms,
  dismissLabel,
  still,
}: {
  readonly head: ReactNode;
  readonly children: ReactNode;
  readonly action: SuggestionAction;
  readonly onDismiss: () => void;
  readonly ms: number | null;
  readonly dismissLabel: string;
  readonly still: boolean;
}) {
  const timers = useTimers();
  const [leaving, setLeaving] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [startedAt, setStartedAt] = useState(() => timers.now());
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const going = useRef<unknown>(null);
  const leaveMs = still ? 0 : SUGGESTION_LEAVE_MS;
  const drainMs = ms === null ? null : Math.max(0, ms - leaveMs);

  const leave = useCallback(() => {
    if (leaveMs === 0) return dismiss.current();
    setLeaving(true);
    going.current = timers.setTimeout(() => dismiss.current(), leaveMs);
  }, [leaveMs, timers]);
  useEffect(
    () => () => {
      if (going.current !== null) timers.clearTimeout(going.current);
    },
    [timers],
  );
  useEffect(() => {
    if (hovered || leaving || drainMs === null) return;
    const timer = timers.setTimeout(leave, drainMs);
    return () => timers.clearTimeout(timer);
  }, [hovered, leaving, drainMs, leave, startedAt, timers]);

  return (
    <div
      role="status"
      data-suggestion=""
      data-phase={leaving ? "leaving" : "standing"}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setStartedAt(timers.now());
      }}
      className={cx(
        "relative inline-flex max-h-full min-h-10 max-w-full items-center gap-3 overflow-hidden rounded-card bg-surface py-1 pl-3 pr-1 text-ui text-ink shadow-pop motion-reduce:animate-none [&>button]:shrink-0",
        leaving ? "animate-suggestion-out" : "animate-suggestion-in",
      )}
    >
      <div className="flex max-h-full min-h-0 min-w-0 flex-col self-stretch justify-center py-1">
        <div
          data-suggestion-head=""
          className="flex-none [overflow-wrap:anywhere]"
        >
          {head}
        </div>
        {children === null ? null : (
          <div
            data-suggestion-body=""
            tabIndex={0}
            className={cx(
              "min-h-0 overflow-y-auto rounded-chip [overflow-wrap:anywhere]",
              FOCUS_RING,
            )}
          >
            {children}
          </div>
        )}
      </div>
      <Press kind="primary" icon={action.icon} onClick={action.onPress}>
        {action.label}
      </Press>
      <GlyphPress
        glyph="x"
        words={dismissLabel}
        keys={null}
        look="square"
        current={false}
        disabled={false}
        onPress={leave}
      />
      {drainMs === null ? null : (
        <TimeLeft
          stand={{ startedAt, ms: drainMs }}
          paused={hovered}
          still={still}
        />
      )}
    </div>
  );
}
