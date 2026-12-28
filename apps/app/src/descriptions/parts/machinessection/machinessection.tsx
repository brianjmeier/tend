import { MachinesSection } from "../../../../../../packages/kit/src/parts/machinessection/machinessection";
import { tendJobId } from "../../../../../../packages/protocol/src/index";
import { HOME_NAME, homeOf } from "../../../../../../packages/view/src/index";
import {
  hereMachineOf,
  namedMachinesOf,
  satAtWordsIn,
  secretWords,
} from "../../../../../../packages/view/src/machines";
import { nameIn } from "../../../../../../packages/view/src/waiting";
import { daemonFactsOf } from "../../../settings/daemon-row";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useSettingsPort } from "../../settings-port";
import { useWindowPorts } from "../../window";
import { drawn } from "../drawing";
import { MachinesSection as Machines } from "../settings/machines";
import { Elsewhere, type OpenPort } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

const HEALTH_OPENED = { kind: "open", subject: { kind: "health" } } as const;

export function MachineLinks({
  port,
  topic,
}: {
  readonly port: OpenPort;
  readonly topic?: string;
}) {
  const { data, now } = useLive();
  const presses = usePresses();
  const { viewer } = useWindowPorts();
  const here = hereMachineOf(data);
  return (
    <Machines
      topic={topic}
      sections={port.sections}
      here={here}
      machines={namedMachinesOf(data)}
      daemons={
        new Map(
          data.machines.map((one) => [
            one.machine,
            daemonFactsOf(data, one.machine),
          ]),
        )
      }
      secrets={secretWords(data)}
      satAt={satAtWordsIn(data)}
      gardenNamed={(at) =>
        at === homeOf(data)?.id ? HOME_NAME : nameIn(data, at)
      }
      now={now}
      viewer={viewer}
      onHealth={
        homeOf(data) === null ? null : () => void presses.send(HEALTH_OPENED)
      }
    />
  );
}

function MachinesOpened({ port }: { readonly port: OpenPort }) {
  return (
    <SettingsSection section={tendJobId("machines")} words="Machines">
      <MachineLinks port={port} />
    </SettingsSection>
  );
}

function MachinesIn() {
  const port = useSettingsPort();
  return port.kind === "none" ? <Elsewhere /> : <MachinesOpened port={port} />;
}

export const DrawnMachinesSection = drawn(MachinesSection, () => (
  <MachinesIn />
));
