import { useState } from "react";

import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection";
import { GROUPS } from "../../../settings/group";
import { drawn } from "../drawing";
import {
  GardenIfSet,
  GardenSettingsAt,
  PAGE,
} from "../gardensettings/gardensettings";
import { HomeHeard, InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settingspage";

function GardensOpened({ port, at }: Opened) {
  const [opened] = useState(() => port.garden);
  const garden =
    opened === null
      ? null
      : (at.facts.gardens.find((one) => one.id === opened) ?? null);
  return (
    <SettingsSection
      section="gardens"
      words="Gardens"
      named="unseen"
      note={null}
    >
      <div className={GROUPS}>
        <HomeHeard />
        {garden === null ? null : (
          <GardenSettingsAt
            key={garden.id}
            at={at}
            garden={garden.id}
            shows="set here"
            face={PAGE}
          />
        )}
        <GardenSettingsAt
          at={at}
          garden={at.facts.home}
          shows="all"
          face={PAGE}
        />
        {at.facts.gardens
          .filter((one) => one.id !== garden?.id)
          .map((one) => (
            <GardenIfSet key={one.id} at={at} garden={one.id} />
          ))}
      </div>
    </SettingsSection>
  );
}

export const DrawnGardensSection = drawn(GardensSection, () => (
  <InSettings>{(opened) => <GardensOpened {...opened} />}</InSettings>
));
