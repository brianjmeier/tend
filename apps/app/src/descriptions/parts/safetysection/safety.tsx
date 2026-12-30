import type { ReactNode } from "react";

import {
  tendJobListed,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { homeOf, type Choice } from "../../../../../../packages/view/src/index";
import { hereMachineOf } from "../../../../../../packages/view/src/machines";
import { useReach } from "../../../kit/offered";
import { isHere } from "../../../settings/edits";
import { useFinding } from "../../../settings/finding";
import { Group } from "../../../settings/group";
import type { Garden } from "../../../settings/gardens";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import { Reviewers } from "../../../settings/reviewers";
import type { GardenRowAt, MachineRowAt } from "../../../settings/row-at";
import {
  gateOf,
  HomeAwayShown,
  MachineDefaults,
  refusesUnless,
  SAFETY_RULES,
  SafetyDiffers,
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
import { useKeptHere, useKeptOn } from "../settings/machines";
import type { Opened, OpenPort } from "../settings/opened";
import type { SettingsAt } from "../settingrow/settingrow";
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

const machineGate = (
  state: DeclaredState,
  at: MachineRowAt,
  gate: ListedSetting,
) =>
  plainIn(
    state,
    at,
  )({ ...gate, setting: { ...gate.setting, label: `Safety on ${at.name}` } });

function LinkedGate({
  port,
  machine,
  at,
  reached,
}: {
  readonly port: OpenPort;
  readonly machine: Choice<string>;
  readonly at: MachineRowAt;
  readonly reached: boolean;
}) {
  const state = useKeptOn(port.sections, machine, reached);
  const gate = gateOf(state);
  if (!reached || state.listing.kind === "refused" || state.again !== null)
    return (
      <p className="m-0 row-inset py-3 text-meta text-muted">{`Safety on ${machine.label} is unavailable.`}</p>
    );
  if (gate === undefined)
    return state.listing.kind === "reading" ? null : (
      <p className="m-0 row-inset py-3 text-meta text-muted">{`Update Tend on ${machine.label} to set its Safety default.`}</p>
    );
  return machineGate(state, { ...at, name: machine.label }, gate);
}

const gateWords = (gate: ListedSetting): string => {
  const { control, value } = gate.setting;
  if (control.kind === "gate" || control.kind === "select")
    return (
      control.options.find((option) => option.value === value)?.words ??
      String(value)
    );
  return String(value);
};

function DifferingGarden({
  garden,
  at,
  expected,
}: {
  readonly garden: Garden;
  readonly at: SettingsAt;
  readonly expected: ListedSetting | undefined;
}) {
  const state = useGardenSettings(
    at.readers,
    at.places.atOf(garden.id),
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const gate = gateOf(state);
  if (
    gate === undefined ||
    !isHere(gate.from, { kind: "chosen", at: garden.id })
  )
    return null;
  const baseline =
    gate.aboveValue !== null && gate.above.kind !== "unheard"
      ? gate.aboveValue
      : expected?.setting.value;
  if (baseline === undefined || gate.setting.value === baseline) return null;
  return (
    <p
      data-safety-differs={garden.id}
      className="m-0 row-inset py-1 text-meta text-muted"
    >
      {`${garden.name}: ${gateWords(gate)}`}
    </p>
  );
}

function DifferingGardens({
  at,
  expected,
}: {
  readonly at: SettingsAt;
  readonly expected: ListedSetting | undefined;
}) {
  if (at.facts.gardens.length === 0) return null;
  return (
    <>
      {at.facts.gardens.map((garden) => (
        <DifferingGarden
          key={garden.id}
          garden={garden}
          at={at}
          expected={expected}
        />
      ))}
    </>
  );
}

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
  const { data } = useLive();
  const here = hereMachineOf(data);
  const { nameOf, facts, calls } = home;
  const at: MachineRowAt = {
    here: { kind: "machine" },
    name: "this computer",
    marks: "machine",
    nameOf,
    facts,
    calls,
  };
  const gate = gateOf(kept);
  const host = homeOf(data)?.machine;
  const location =
    host === here
      ? at.name
      : facts.machines.find((one) => one.value === host)?.label;
  const linked = facts.machines.filter((machine) => machine.value !== here);
  const defaults =
    gate && (away || linked.length > 0) ? (
      <>
        {machineGate(kept, at, gate)}
        {linked.map((machine) => (
          <LinkedGate
            key={machine.value}
            port={port}
            machine={machine}
            at={at}
            reached={
              !data.machines.some(
                (one) =>
                  one.machine === machine.value && one.kind === "notConnected",
              )
            }
          />
        ))}
        <p className="m-0 row-inset py-2 text-meta text-muted">
          {location ? `Home runs on ${location}. ` : ""}
          {port.layout === "topics"
            ? "Choose a garden above to set an exception."
            : `Set exceptions under ${tendJobListed("gardens").name}.`}
        </p>
      </>
    ) : null;
  return (
    <>
      <HomeAwayShown.Provider value={away}>
        <MachineDefaults.Provider value={defaults}>
          {rows}
        </MachineDefaults.Provider>
      </HomeAwayShown.Provider>
      <KeptOnThisComputer
        kept={only(kept, (one) => one.setting.control.kind !== "gate")}
        at={at}
        note={away && refusesUnlessIn(atHome) ? STAYS_REFUSED : null}
      />
    </>
  );
}

function KeptOnThisComputer({
  kept,
  at,
  note,
}: {
  readonly kept: DeclaredState;
  readonly at: MachineRowAt;
  readonly note: string | null;
}) {
  if (listedIn(kept).length === 0) return null;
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
        <SafetyDiffers.Provider
          value={
            !readsHere || searching ? null : (
              <DifferingGardens at={at} expected={gateOf(atHome)} />
            )
          }
        >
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
        </SafetyDiffers.Provider>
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
