import { SecretsSection } from "../../../../../../packages/kit/src/parts/secretssection/secretssection"
import type { ListedSetting } from "../../../../../../packages/protocol/src/index"
import { TENDS_OWN } from "../../../settings/declared"
import { useGardenSettings, type KeepSecret } from "../../../settings/readers"
import { only } from "../../../settings/use-declared"
import { drawn } from "../drawing"
import { plainIn, SettingGroups } from "../gardensettings/gardensettings"
import type { SettingsAt } from "../settingrow/settingrow"
import { InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

const isSecret = (listed: ListedSetting): boolean => listed.setting.control.kind === "secret"

function Secrets({ keep, at }: { readonly keep: KeepSecret; readonly at: SettingsAt }) {
  const { home } = at.facts
  const settings = only(useGardenSettings(at.readers, at.places.atOf(home), at.moved, keep), isSecret)
  const rowAt = at.places.rowAtOf(home)
  if (settings.listing.kind === "read" && settings.listing.listed.length === 0)
    return (
      <p role="status" className="m-0 break-words text-meta text-muted">
        Nothing declares a secret.
      </p>
    )
  return <SettingGroups settings={settings} name={rowAt.name} tendIs={TENDS_OWN} row={plainIn(settings, rowAt)} />
}

export const DrawnSecretsSection = drawn(SecretsSection, () => (
  <InSettings>
    {({ port, at }) => (
      <SettingsSection kind="secrets">
        <Secrets keep={port.sections.keepSecret} at={at} />
      </SettingsSection>
    )}
  </InSettings>
))
