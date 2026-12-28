import { useLayoutEffect, type ReactNode } from "react";

import { cx, type IconName } from "./icons";
import { FOCUS_RING, Press } from "./primitives";
import { TimeLeft } from "./time-left";
import { useNoticeTimer } from "./use-notice-timer";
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
  onLeaving,
  ms,
  dismissLabel,
  still,
  timerKey,
}: {
  readonly timerKey?: string;
  readonly head: ReactNode;
  readonly children: ReactNode;
  readonly action: SuggestionAction;
  readonly onDismiss: () => void;
  readonly onLeaving?: () => void;
  readonly ms: number | null;
  readonly dismissLabel: string;
  readonly still: boolean;
}) {
  const leaveMs = still ? 0 : SUGGESTION_LEAVE_MS;
  const { startedAt, paused, leaving, events } = useNoticeTimer(
    timerKey,
    ms,
    onDismiss,
    leaveMs,
  );
  const drainMs = ms === null ? null : Math.max(0, ms - leaveMs);
  useLayoutEffect(() => {
    if (leaving) onLeaving?.();
  }, [leaving, onLeaving]);

  return (
    <div
      role="status"
      data-suggestion=""
      data-phase={leaving ? "leaving" : "standing"}
      {...events}
      inert={leaving}
      className={cx(
        "relative inline-flex max-h-full min-h-10 max-w-full items-center gap-3 overflow-hidden rounded-card py-1 pl-3 pr-1 text-ui text-ink floating motion-reduce:animate-none [&>button]:shrink-0",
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
      <Press
        kind="primary"
        icon={action.icon}
        onClick={() => {
          if (!leaving) action.onPress();
        }}
      >
        {action.label}
      </Press>
      <GlyphPress
        mark={null}
        glyph="x"
        words={dismissLabel}
        keys={null}
        look="square"
        current={false}
        disabled={leaving}
        onPress={onDismiss}
      />
      {drainMs === null ? null : (
        <TimeLeft
          stand={{ startedAt, ms: drainMs }}
          paused={paused}
          still={still}
        />
      )}
    </div>
  );
}
