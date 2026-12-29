import type { ReactNode } from "react";

import type {
  ListedSetting,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { useReach } from "../../../kit/offered";
import { useFinding } from "../../../settings/finding";
import { Group } from "../../../settings/group";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import { Reviewers } from "../../../settings/reviewers";
import type { GardenRowAt, MachineRowAt } from "../../../settings/row-at";
import {
  HomeAwayShown,
  refusesUnless,
  SAFETY_RULES,
  SafetyOff,
  SafetyOffShown,
  useReviewerChosen,
} from "../../../settings/safety-row";
import { isSafetys } from "../../../settings/safetys";
import { only, type DeclaredState } from "../../../settings/use-declared";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useWindowPorts } from "../../window";
import {
  plainIn,
  SAID_HERE,
  SettingRows,
} from "../gardensettings/gardensettings";
import { useKeptHere } from "../settings/machines";
import type { Opened, OpenPort } from "../settings/opened";
import { openBubble } from "../tendy/tendy";

export const ON_THIS_COMPUTER = "On this computer";

const STAYS_REFUSED =
  "What Home's rules refuse stays refused here: an allow kept here does not lift it. Allow once on the card lets a single call through.";

const listedIn = ({ listing }: DeclaredState): readonly ListedSetting[] =>
  listing.kind === "read" ? listing.listed : [];

const refusesUnlessIn = (settings: DeclaredState): boolean =>
  listedIn(settings)
    .filter((one) => one.setting.id === SAFETY_RULES)
    .some((one) => one.items?.some(({ value }) => refusesUnless(value)));

function HomesAndKeptHere({
  port,
  home,
  atHome,
  rows,
}: {
  readonly port: OpenPort;
  readonly home: GardenRowAt;
  readonly atHome: DeclaredState;
  readonly rows: ReactNode;
}) {
  const kept = only(useKeptHere(port.sections), isSafetys);
  const away = listedIn(kept).some((one) => one.passes !== null);
  return (
    <>
      <HomeAwayShown.Provider value={away}>{rows}</HomeAwayShown.Provider>
      <KeptOnThisComputer
        kept={kept}
        home={home}
        note={away && refusesUnlessIn(atHome) ? STAYS_REFUSED : null}
      />
    </>
  );
}

function KeptOnThisComputer({
  kept,
  home,
  note,
}: {
  readonly kept: DeclaredState;
  readonly home: GardenRowAt;
  readonly note: string | null;
}) {
  if (listedIn(kept).length === 0) return null;
  const { nameOf, facts, calls } = home;
  const at: MachineRowAt = {
    here: { kind: "machine" },
    name: ON_THIS_COMPUTER,
    marks: "machine",
    nameOf,
    facts,
    calls,
  };
  return (
    <Group level="h3" name={ON_THIS_COMPUTER} note={note}>
      <SettingRows
        divided="plain"
        unlisted={SAID_HERE}
        settings={kept}
        name={ON_THIS_COMPUTER}
        row={plainIn(kept, at)}
      />
    </Group>
  );
}

export function SafetyAround({
  port,
  at,
  rows,
}: Opened & { readonly rows: ReactNode }) {
  const { data, now } = useLive();
  const presses = usePresses();
  const { stashes } = useWindowPorts();
  const searching = useFinding() !== "";
  const readsHere = useReach().offered.readSettings;
  const home = at.places.rowAtOf(at.facts.home);
  const atHome = useGardenSettings(
    at.readers,
    at.places.atOf(at.facts.home),
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const chosen = useReviewerChosen(atHome, home);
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
      <SafetyOffShown.Provider value={led}>
        {readsHere ? (
          <HomesAndKeptHere
            port={port}
            home={home}
            atHome={atHome}
            rows={rows}
          />
        ) : (
          rows
        )}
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
    </>
  );
}
