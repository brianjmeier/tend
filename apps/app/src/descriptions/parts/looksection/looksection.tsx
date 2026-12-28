import { NotificationsRow } from "../../../asks/system-notes-view";
import type { OverlaySwitch } from "../../../overlay/switch";
import type { Appearances } from "../../../settings/appearance";
import { SettingsCard } from "../../../settings/group";
import { KeyboardSection } from "../../../settings/keyboard-section";
import { cx } from "../../../kit/icons";
import { ROW, WRAPPED_LABEL } from "../../../settings/row";
import { OpenPress } from "../open/open";
import { AppearanceSection } from "../settings/appearance-section";

export function Look({
  appearance,
  overlay,
}: {
  readonly appearance: Appearances;
  readonly overlay: OverlaySwitch | null;
}) {
  return (
    <SettingsCard>
      <AppearanceSection appearance={appearance} />
      <NotificationsRow />
      <KeyboardSection overlay={overlay} />
      <div className={cx(ROW, "flex-wrap")}>
        <span className={WRAPPED_LABEL}>Every part Tend draws with</span>
        <OpenPress word="The kit" glyph="list" page="kit" />
      </div>
    </SettingsCard>
  );
}
