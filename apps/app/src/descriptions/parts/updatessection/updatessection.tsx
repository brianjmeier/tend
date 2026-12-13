import { UpdatesSection } from "../../../../../../packages/kit/src/parts/updatessection/updatessection"
import { SettingsCard } from "../../../settings/group"
import { UpdateSettings } from "../../../updates/update-settings"
import type { UpdatesPort } from "../../../updates/updates"
import { drawn } from "../drawing"
import { InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

function Updates({ port }: { readonly port: UpdatesPort }) {
  return (
    <SettingsCard>
      <UpdateSettings port={port} />
    </SettingsCard>
  )
}

export const DrawnUpdatesSection = drawn(UpdatesSection, () => (
  <InSettings>
    {({ port }) =>
      port.updates === null ? null : (
        <SettingsSection kind="updates" named="seen" note={null}>
          <Updates port={port.updates} />
        </SettingsSection>
      )
    }
  </InSettings>
))
