import type { ReactNode } from "react";

import { GlyphPress } from "../kit/glyph-press";
import { cx } from "../kit/icons";
import { DRAGS } from "../window-room";

export function BackHead({
  name,
  onClose,
  look,
  children,
}: {
  readonly name: string;
  readonly onClose: () => void;
  readonly look: string;
  readonly children?: ReactNode;
}) {
  return (
    <header
      data-tauri-drag-region={DRAGS}
      className={cx(
        "flex min-w-0 flex-none items-center gap-1 border-b border-line",
        look,
      )}
    >
      <GlyphPress
        glyph="chevron_l"
        words="Back"
        keys={null}
        look="square"
        current={false}
        disabled={false}
        onPress={onClose}
      />
      <h2 className="m-0 min-w-0 flex-1 text-pane-title font-semibold wrap-anywhere">
        {name}
      </h2>
      {children}
    </header>
  );
}
