import { drawnOnThePage } from "../../../settings/on-the-page";
import { reaching } from "../../../settings/asked-change";
import { useGardenSettings, type SecretCalls } from "../../../settings/readers";
import { only } from "../../../settings/use-declared";
import { SettingsCard } from "../../../settings/group";
import { plainIn, SettingRows } from "../gardensettings/gardensettings";
import type { SettingsAt } from "../settingrow/settingrow";
import { useHomeShown } from "../settings/opened";

const EVERY_GARDEN_READS = "every garden reads the secrets kept here";

export const NONE_KEPT = "Tendies ask for secrets when they need them.";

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
    useGardenSettings(
      { ...readers, asks: reaching(readers.asks, EVERY_GARDEN_READS) },
      at.places.atOf(home),
      at.moved,
      secrets,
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
        divided="plain"
        settings={settings}
        name={rowAt.name}
        row={plainIn(settings, rowAt)}
        unlisted={{ kind: "home's", shown, empty: null }}
      />
    </SettingsCard>
  );
}
