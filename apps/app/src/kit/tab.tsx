import { cx, Icon, type IconName } from "./icons";
import { ContextMenu, type MenuEntry } from "./menu";
import { glyphPressClass } from "./glyph-press";
import { FOCUS_RING } from "./primitives";
import { Tip } from "./tip";

export function PaneTab({
  label,
  icon,
  active,
  tabId,
  onSelect,
  onClose,
  menu,
}: {
  readonly label: string;
  readonly icon: IconName;
  readonly active: boolean;
  readonly tabId: string;
  readonly onSelect: () => void;
  readonly onClose: (() => void) | null;
  readonly menu: readonly MenuEntry[];
}) {
  return (
    <ContextMenu items={menu} label={`${label}'s tab`} width={220}>
      <div className="relative -mb-px flex-none">
        <div
          role="tab"
          aria-selected={active}
          tabIndex={active ? 0 : -1}
          data-tab-id={tabId}
          title={label}
          className={cx(
            "group flex h-8 max-w-[260px] cursor-pointer select-none items-center gap-[7px] whitespace-nowrap rounded-t-tab border pl-[10px] text-ui font-medium",
            onClose === null ? "pr-[10px]" : "pr-9 touch:pr-12",
            active
              ? "border-line border-b-surface bg-surface text-ink"
              : "border-transparent bg-transparent text-muted hover:bg-hover",
            FOCUS_RING,
          )}
          onClick={onSelect}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            onSelect();
          }}
          onAuxClick={(event) => {
            if (event.button === 1 && onClose !== null) onClose();
          }}
        >
          <span className="text-muted">
            <Icon name={icon} size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate">{label}</span>
          </span>
        </div>
        {onClose === null ? null : (
          <Tip detail={null} text={`Close ${label}`} keys={null}>
            <button
              type="button"
              aria-label={`Close ${label}`}
              className={cx(
                glyphPressClass("row"),
                "absolute top-1/2 right-1 -translate-y-1/2",
              )}
              onClick={(event) => {
                event.stopPropagation();
                onClose();
              }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <Icon name="x" size={11} />
            </button>
          </Tip>
        )}
      </div>
    </ContextMenu>
  );
}
