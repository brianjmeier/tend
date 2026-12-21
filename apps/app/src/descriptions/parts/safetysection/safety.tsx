import type { ReactNode } from "react";

import type { TendyId } from "../../../../../../packages/protocol/src/index";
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
import type { Opened } from "../settings/opened";
import { openBubble } from "../tendy/tendy";

export function SafetyAround({
  port,
  at,
  rows,
}: Opened & { readonly rows: ReactNode }) {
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
  const led = searching ? null : chosen;
  const onOpen = (tendy: TendyId): void => {
    openBubble(stashes, tendy);
    void presses.send({ kind: "open", subject: { kind: "tendy", tendy } });
  };
  return (
    <>
      {led !== null && led.none ? (
        <SafetyOff at={home} chosen={led} as="banner" />
      ) : null}
      <SafetyOffShown.Provider value={led}>{rows}</SafetyOffShown.Provider>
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
    </>
  );
}
