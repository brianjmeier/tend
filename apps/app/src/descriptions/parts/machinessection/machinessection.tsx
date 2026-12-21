import { MachinesSection } from "../../../../../../packages/kit/src/parts/machinessection/machinessection";
import { homeOf } from "../../../../../../packages/view/src/index";
import {
  hereMachineOf,
  namedMachinesOf,
  secretWords,
} from "../../../../../../packages/view/src/machines";
import { daemonFactsOf } from "../../../settings/daemon-row";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useSettingsPort } from "../../settings-port";
import { useWindowPorts } from "../../window";
import { drawn } from "../drawing";
import { MachinesSection as Machines } from "../settings/machines";
import { Elsewhere, type OpenPort } from "../settings/opened";
import { SettingsSection } from "../settingspage/settingspage";

const HEALTH_OPENED = { kind: "open", subject: { kind: "health" } } as const;

function MachinesOpened({ port }: { readonly port: OpenPort }) {
  const { data, now } = useLive();
  const presses = usePresses();
  const { viewer } = useWindowPorts();
  const here = hereMachineOf(data);
  return (
    <SettingsSection
      section="machines"
      words="Machines"
      named="seen"
      note={null}
    >
      <Machines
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
        now={now}
        viewer={viewer}
        onHealth={
          homeOf(data) === null ? null : () => void presses.send(HEALTH_OPENED)
        }
      />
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
