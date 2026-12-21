import { useState, type ReactNode } from "react";

import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection";
import { GROUPS } from "../../../settings/group";
import { drawn } from "../drawing";
import {
  GardenIfSet,
  GardenSettingsAt,
  PAGE,
} from "../gardensettings/gardensettings";
import { HomeHeard, InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

export function GardensOwn({
  port,
  at,
  between,
}: Opened & { readonly between: ReactNode }) {
  const [opened] = useState(() => port.garden);
  const garden =
    opened === null
      ? null
      : (at.facts.gardens.find((one) => one.id === opened) ?? null);
  return (
    <>
      {garden === null ? null : (
        <GardenSettingsAt
          key={garden.id}
          at={at}
          garden={garden.id}
          shows="set here"
          face={PAGE}
        />
      )}
      {between}
      {at.facts.gardens
        .filter((one) => one.id !== garden?.id)
        .map((one) => (
          <GardenIfSet key={one.id} at={at} garden={one.id} />
        ))}
    </>
  );
}

function GardensOpened(opened: Opened) {
  return (
    <SettingsSection
      section="gardens"
      words="Gardens"
      named="unseen"
      note={null}
    >
      <div className={GROUPS}>
        <HomeHeard />
        <GardensOwn
          {...opened}
          between={
            <GardenSettingsAt
              at={opened.at}
              garden={opened.at.facts.home}
              shows="all"
              face={PAGE}
            />
          }
        />
      </div>
    </SettingsSection>
  );
}

export const DrawnGardensSection = drawn(GardensSection, () => (
  <InSettings>{(opened) => <GardensOpened {...opened} />}</InSettings>
));
