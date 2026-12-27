import { LookSection } from "../../../../../../packages/kit/src/parts/looksection/looksection";
import { NotificationsRow } from "../../../asks/system-notes-view";
import type { OverlaySwitch } from "../../../overlay/switch";
import type { Appearances } from "../../../settings/appearance";
import { SettingsCard } from "../../../settings/group";
import { KeyboardSection } from "../../../settings/keyboard-section";
import { cx } from "../../../kit/icons";
import { ROW, WRAPPED_LABEL } from "../../../settings/row";
import { drawn } from "../drawing";
import { OpenPress } from "../open/open";
import { AppearanceSection } from "../settings/appearance-section";
import { InSettings } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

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

function LookOpened() {
  return (
    <InSettings>
      {({ port }) => (
        <SettingsSection
          section="look"
          words="Look and keys"
          named="seen"
          note={null}
        >
          <Look appearance={port.appearance} overlay={port.overlay} />
        </SettingsSection>
      )}
    </InSettings>
  );
}

export const DrawnLookSection = drawn(LookSection, () => <LookOpened />);
