import { cx } from "../kit/icons";
import type { Place } from "../descriptions/place";
import { SURFACE, type Covering } from "../descriptions/parts/overlay/covering";
import { closesOnDim, closesOnEscape } from "../kit/use-overlay-focus";

function BoxCover({ name, role, surface, onClose, children }: Covering) {
  return (
    <div
      data-dimmed="box"
      className="relative flex min-h-[220px] min-w-0 overflow-hidden rounded-card bg-scrim-strong p-4"
      onClick={closesOnDim(onClose)}
      onKeyDown={closesOnEscape(onClose, () => {})}
    >
      <div
        role={role}
        aria-modal="false"
        aria-label={name}
        tabIndex={-1}
        className={cx(SURFACE, surface)}
      >
        {children}
      </div>
    </div>
  );
}

export const IN_THE_BOX: Place = { Cover: BoxCover };
