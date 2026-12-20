import { useState } from "react";

import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection";
import type { TendyId } from "../../../../../../packages/protocol/src/index";
import { homeSettingsWords } from "../../../../../../packages/view/src/machines";
import { LastHeard } from "../../../kit/heard";
import { Group, GROUPS } from "../../../settings/group";
import { useFinding } from "../../../settings/finding";
import { Reviewers } from "../../../settings/reviewers";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useWindowPorts } from "../../window";
import { drawn } from "../drawing";
import {
  GardenIfSet,
  GardenSettingsAt,
  PAGE,
} from "../gardensettings/gardensettings";
import { InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settingspage";
import { openBubble } from "../tendy/tendy";

function GardensOpened({ port, at }: Opened) {
  const { data, now } = useLive();
  const presses = usePresses();
  const { stashes } = useWindowPorts();
  const [opened] = useState(() => port.garden);
  const onOpen = (tendy: TendyId): void => {
    openBubble(stashes, tendy);
    void presses.send({ kind: "open", subject: { kind: "tendy", tendy } });
  };
  const heard = homeSettingsWords(data, now);
  const finding = useFinding();
  const garden =
    opened === null
      ? null
      : (at.facts.gardens.find((one) => one.id === opened) ?? null);
  return (
    <SettingsSection kind="gardens" named="unseen" note={null}>
      <div className={GROUPS}>
        {heard === null ? null : (
          <p role="status" className="m-0">
            <LastHeard words={heard} className="" />
          </p>
        )}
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
        {finding === "" ? (
          <Group level="h3" name="Safety's reviewers" note={null}>
            <Reviewers
              data={data}
              now={now}
              hosting={port.sections.hosting}
              onOpen={onOpen}
            />
          </Group>
        ) : null}
      </div>
    </SettingsSection>
  );
}

export const DrawnGardensSection = drawn(GardensSection, () => (
  <InSettings>{(opened) => <GardensOpened {...opened} />}</InSettings>
));
