import { useState, type ReactNode } from "react";

import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection";
import { GROUPS } from "../../../settings/group";
import { drawn } from "../drawing";
import { tendJobOf } from "../../../../../../packages/protocol/src/index";
import { GARDENS_SECTION } from "../../settings-port";
import {
  EVERY_ROW,
  GardenIfSet,
  GardenSettingsAt,
  PAGE,
  type Keeps,
} from "../gardensettings/gardensettings";
import { InSettings, SectionHeard, type Opened } from "../settings/opened";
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
          keeps={EVERY_ROW}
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

const NOT_SAFETYS: Keeps = (listed) => tendJobOf(listed.job.id) !== "safety";

function GardensOpened(opened: Opened) {
  return (
    <SettingsSection
      section={GARDENS_SECTION}
      words="Gardens"
      named="unseen"
      note={null}
    >
      <div className={GROUPS}>
        <SectionHeard />
        <GardensOwn
          {...opened}
          between={
            <GardenSettingsAt
              at={opened.at}
              garden={opened.at.facts.home}
              shows="all"
              face={PAGE}
              keeps={NOT_SAFETYS}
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
