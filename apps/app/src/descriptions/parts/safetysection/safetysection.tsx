import { useContext, useEffect } from "react";

import { SafetySection } from "../../../../../../packages/kit/src/parts/safetysection/safetysection";
import type { TendyId } from "../../../../../../packages/protocol/src/index";
import { HomeSafety } from "../../../frame/home-safety";
import { useFinding } from "../../../settings/finding";
import { Group } from "../../../settings/group";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import { Reviewers } from "../../../settings/reviewers";
import {
  SafetyOff,
  SafetyOffShown,
  useReviewerChosen,
} from "../../../settings/safety-row";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useWindowPorts } from "../../window";
import { drawn } from "../drawing";
import { JobRows } from "../gardensettings/gardensettings";
import { HomeHeard, InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settingspage";
import { openBubble } from "../tendy/tendy";

function SafetyOpened({ port, at }: Opened) {
  const { data, now } = useLive();
  const presses = usePresses();
  const { stashes } = useWindowPorts();
  const searching = useFinding() !== "";
  const home = at.places.rowAtOf(at.facts.home);
  const chosen = useReviewerChosen(
    useGardenSettings(
      at.readers,
      at.places.atOf(at.facts.home),
      at.moved,
      KEPT_UNDER_SECRETS,
    ),
    home,
  );
  const { report } = useContext(HomeSafety);
  useEffect(() => {
    if (chosen.known) report(chosen.none);
  }, [report, chosen.known, chosen.none]);
  const led = searching ? null : chosen;
  const onOpen = (tendy: TendyId): void => {
    openBubble(stashes, tendy);
    void presses.send({ kind: "open", subject: { kind: "tendy", tendy } });
  };
  return (
    <SettingsSection kind="safety" named="seen" note={null}>
      <HomeHeard />
      {led !== null && led.none ? (
        <SafetyOff at={home} chosen={led} as="banner" />
      ) : null}
      <SafetyOffShown.Provider value={led}>
        <JobRows at={at} job="safety" />
      </SafetyOffShown.Provider>
      {searching ? null : (
        <Group level="h3" name="Reviewed now" note={null}>
          <Reviewers
            data={data}
            now={now}
            hosting={port.sections.hosting}
            onOpen={onOpen}
          />
        </Group>
      )}
    </SettingsSection>
  );
}

export const DrawnSafetySection = drawn(SafetySection, () => (
  <InSettings>{(opened) => <SafetyOpened {...opened} />}</InSettings>
));
