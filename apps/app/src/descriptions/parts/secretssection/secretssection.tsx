import { SecretsSection } from "../../../../../../packages/kit/src/parts/secretssection/secretssection";
import { drawnOnThePage } from "../../../settings/on-the-page";
import { reaching, useHeld, type SecretCalls } from "../../../settings/readers";
import { only } from "../../../settings/use-declared";
import { tendJobId } from "../../../../../../packages/protocol/src/index";
import { drawn } from "../drawing";
import { SettingsCard } from "../../../settings/group";
import { plainIn, SettingRows } from "../gardensettings/gardensettings";
import type { SettingsAt } from "../settingrow/settingrow";
import { InSettings, useHomeShown } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

export const ONLY_KEPT = "only ones already kept";

const EVERY_GARDEN_READS = "every garden reads the secrets kept here";

export const NONE_KEPT =
  "No secret is kept yet. A Tendy asks you for one when a garden needs it.";

export function Secrets({
  secrets,
  at,
}: {
  readonly secrets: SecretCalls;
  readonly at: SettingsAt;
}) {
  const { home } = at.facts;
  const shown = useHomeShown();
  const rowAt = at.places.rowAtOf(home);
  const { readers } = at;
  const settings = only(
    useHeld(
      readers.store,
      readers.sourceOf(at.places.atOf(home)),
      at.moved,
      secrets,
      reaching(readers.asks, EVERY_GARDEN_READS),
    ),
    (listed) =>
      listed.setting.control.kind === "secret" &&
      drawnOnThePage(rowAt.here)(listed),
  );
  if (settings.listing.kind === "read" && settings.listing.listed.length === 0)
    return (
      <p role="status" className="m-0 break-words text-meta text-muted">
        {NONE_KEPT}
      </p>
    );
  return (
    <SettingsCard>
      <SettingRows
        settings={settings}
        name={rowAt.name}
        row={plainIn(settings, rowAt)}
        unlisted={{ kind: "home's", shown, empty: null }}
      />
    </SettingsCard>
  );
}

export const DrawnSecretsSection = drawn(SecretsSection, () => (
  <InSettings>
    {({ port, at }) => (
      <SettingsSection
        section={tendJobId("gardens")}
        words="Secrets"
        named="seen"
        note={ONLY_KEPT}
      >
        <Secrets secrets={port.sections.secrets} at={at} />
      </SettingsSection>
    )}
  </InSettings>
));
