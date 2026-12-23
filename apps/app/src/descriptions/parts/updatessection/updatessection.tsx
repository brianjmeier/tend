import { useEffect, useState } from "react";

import { UpdatesSection } from "../../../../../../packages/kit/src/parts/updatessection/updatessection";
import type { Choice } from "../../../../../../packages/view/src/index";
import { useEvery } from "../../../kit/timers";
import { outcomeOf } from "../../../outcome";
import { useBuildOn } from "../../../settings/daemon-row";
import { SettingsCard } from "../../../settings/group";
import { useWords } from "../../../transcript/markdown";
import { UpdateSettings } from "../../../updates/update-settings";
import { machinesRunningOf, type UpdatesPort } from "../../../updates/updates";
import { useMachineLinks } from "../../../use-machine-links";
import type { SectionCalls } from "../../settings-port";
import { drawn } from "../drawing";
import { InSettings, type Opened } from "../settings/opened";
import { SettingsSection } from "../settingspage/settings-section";

const HEARD_ONCE = (): boolean => false;

function Updates({
  port,
  sections,
  machines,
  here,
}: {
  readonly port: UpdatesPort;
  readonly sections: SectionCalls;
  readonly machines: readonly Choice<string>[];
  readonly here: string | null;
}) {
  const { links } = useMachineLinks(
    sections.links,
    useEvery(),
    here,
    HEARD_ONCE,
  );
  const ours = useBuildOn(sections.daemon, here);
  const words = useWords();
  const [phones, setPhones] = useState(true);
  useEffect(() => {
    if (here === null) return;
    let isShown = true;
    void sections
      .phone(here, words.copy)
      .state()
      .then((said) => {
        const outcome = outcomeOf(said);
        if (isShown && outcome.kind === "answer")
          setPhones(outcome.answer.devices.length > 0);
      })
      .catch(() => {});
    return () => {
      isShown = false;
    };
  }, [sections, here, words.copy]);
  const nameOf = (machine: string): string =>
    machines.find((one) => one.value === machine)?.label ?? machine;
  return (
    <SettingsCard>
      <UpdateSettings
        port={port}
        phones={phones}
        copy={words.copy}
        machines={machinesRunningOf(
          ours,
          links.map((one) => ({ name: nameOf(one.machine), build: one.build })),
        )}
      />
    </SettingsCard>
  );
}

export function UpdatesOf({
  port: { sections },
  at,
  here,
  updates,
}: Opened & { readonly updates: UpdatesPort }) {
  return (
    <Updates
      port={updates}
      sections={sections}
      machines={at.facts.machines}
      here={here}
    />
  );
}

export const DrawnUpdatesSection = drawn(UpdatesSection, () => (
  <InSettings>
    {(opened) =>
      opened.port.updates === null ? null : (
        <SettingsSection
          section="updates"
          words="Updates"
          named="seen"
          note={null}
        >
          <UpdatesOf {...opened} updates={opened.port.updates} />
        </SettingsSection>
      )
    }
  </InSettings>
));
