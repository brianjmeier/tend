import { createContext, useContext, type ReactNode } from "react";

import type { Choice } from "../../../../../../packages/view/src/index";
import {
  homeSettingsWords,
  machineHeadingOf,
  THIS_MACHINE_WORDS,
} from "../../../../../../packages/view/src/machines";
import { LastHeard } from "../../../kit/heard";
import { useLive } from "../../live";
import { useSettingsPort, type SettingsPort } from "../../settings-port";
import { FromLive, type SettingsAt } from "../settingrow/settingrow";

export const SETTINGS_ELSEWHERE =
  "Tend's settings open from Settings in the frame.";

export type OpenPort = Extract<SettingsPort, { readonly kind: "open" }>;

export type Opened = {
  readonly port: OpenPort;
  readonly at: SettingsAt;
  readonly here: string | null;
};

export const THIS_MACHINE = machineHeadingOf(THIS_MACHINE_WORDS);

export const everyMachineOf = (
  machines: readonly Choice<string>[],
  here: string | null,
): readonly Choice<string>[] => {
  const thisMachine =
    machines.find((machine) => machine.value === here) ?? null;
  const linked = machines.filter((machine) => machine.value !== here);
  return thisMachine === null ? linked : [thisMachine, ...linked];
};

export function Elsewhere() {
  return (
    <p data-settings-elsewhere="" className="m-0 text-meta text-muted">
      {SETTINGS_ELSEWHERE}
    </p>
  );
}

export type HomeShown = "by the page" | "by each section";

export const HomeShownBy = createContext<HomeShown>("by each section");

export const useHomeShown = (): HomeShown => useContext(HomeShownBy);

export function HomeHeard() {
  const { data, now } = useLive();
  const heard = homeSettingsWords(data, now);
  return heard === null ? null : (
    <p role="status" className="m-0">
      <LastHeard words={heard} className="" />
    </p>
  );
}

export function SectionHeard() {
  return useHomeShown() === "by the page" ? null : <HomeHeard />;
}

export function InSettings({
  children,
}: {
  readonly children: (opened: Opened) => ReactNode;
}) {
  const port = useSettingsPort();
  const { data } = useLive();
  if (port.kind === "none") return <Elsewhere />;
  const here =
    data.machines.find((one) => one.kind === "here")?.machine ?? null;
  return <FromLive>{(at) => children({ port, at, here })}</FromLive>;
}
