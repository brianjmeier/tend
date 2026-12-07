import { UpdatesSection } from "../../../../../../packages/kit/src/parts/updatessection/updatessection"
import { SettingsCard } from "../../../settings/group"
import { UpdateSettings } from "../../../updates/update-settings"
import type { UpdatesPort } from "../../../updates/updates"
import { useSettingsReaders } from "../../settings-port"
import { drawn } from "../drawing"
import { InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Updates({ port }: { readonly port: UpdatesPort }) {
  return (
    <SettingsCard>
      <UpdateSettings port={port} asks={useSettingsReaders().asks} />
    </SettingsCard>
  )
}

export const DrawnUpdatesSection = drawn(UpdatesSection, () => (
  <InSettings>
    {({ port }) =>
      port.updates === null ? null : (
        <SettingsSection kind="updates">
          <Updates port={port.updates} />
        </SettingsSection>
      )
    }
  </InSettings>
))
