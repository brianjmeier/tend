import { useCallback, useEffect, useMemo, useState } from "react";

import type { Call, Client } from "../../../packages/client/src/index";
import {
  SettingId,
  MODEL_DEFAULTS,
  type Json,
  type ListedSetting,
} from "../../../packages/protocol/src/index";
import {
  homeRuns,
  linksSettling,
  setUpMachinesOf,
  setUpOf,
  type HostsRead,
  type ProgramsRead,
  type SetUp,
} from "../../../packages/view/src/set-up";
import type { Data } from "../../../packages/view/src/index";
import type { Every } from "./conversation/transcript";
import { outcomeOf } from "./outcome";
import { useQuietLine } from "./quiet-lines";
import { linksOf, useMachineLinks } from "./use-machine-links";

export const PROGRAMS = SettingId.spelled("programs");

export const LADDERS = SettingId.spelled("models.ladders");

export const FIRST_RUN = SettingId.spelled("first-run");

export const valueIn = (
  listed: readonly ListedSetting[],
  id: SettingId,
): Json => listed.find((one) => one.setting.id === id)?.setting.value ?? null;

export const hostsOf = async (call: Call): Promise<HostsRead> => {
  const outcome = outcomeOf(await call("machines.hosts", {}));
  return outcome.kind === "answer"
    ? { kind: "read", hosts: outcome.answer }
    : { kind: "refused", why: outcome.why };
};

export const programsOn = async (
  call: Call,
  machine: string,
): Promise<ProgramsRead> => {
  const outcome = outcomeOf(await call("machines.programs", { machine }));
  return outcome.kind === "answer"
    ? { kind: "read", found: outcome.answer }
    : { kind: "refused", why: outcome.why };
};

export const homeNeedsSetUp = async (client: Client): Promise<boolean> => {
  const outcome = outcomeOf(await client.call("settings.list", {}));
  return (
    outcome.kind === "answer" &&
    !homeRuns(valueIn(outcome.answer, PROGRAMS)) &&
    valueIn(outcome.answer, FIRST_RUN) !== "answered"
  );
};

const NOTHING_READ: ReadonlyMap<string, ProgramsRead> = new Map();

export type LaddersRead =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly ladders: Json };

export type SetUpRead = {
  readonly shown: SetUp;
  readonly ladders: LaddersRead;
  readonly readLinks: () => Promise<void>;
  readonly readListed: () => Promise<void>;
};

export const useSetUp = (
  client: Client,
  data: Data,
  now: number,
  every: Every,
  chosen: string | null,
): SetUpRead => {
  const [hosts, setHosts] = useState<HostsRead>({ kind: "reading" });
  const readMachineLinks = useMemo(() => linksOf(client.call), [client]);
  const { links, read: readLinks } = useMachineLinks(
    readMachineLinks,
    every,
    data,
    (heard) => linksSettling(data, now, heard),
  );
  useQuietLine(() => void readLinks());
  const [programs, setPrograms] = useState<ReadonlyMap<string, ProgramsRead>>(
    new Map(),
  );
  const [listed, setListed] = useState<readonly ListedSetting[] | null>(null);
  const shown = setUpOf(
    data,
    now,
    listed === null
      ? {
          hosts,
          links,
          chosen,
          programs: NOTHING_READ,
          listed: [],
          ladders: [],
        }
      : {
          hosts,
          links,
          chosen,
          programs,
          listed: valueIn(listed, PROGRAMS),
          hasProviders: listed.some((row) => row.setting.id === MODEL_DEFAULTS),
          ladders: valueIn(listed, LADDERS),
        },
  );
  const home = shown.kind === "programs" ? shown.home : null;
  const homeId = home?.id ?? null;
  const reading = home === null ? null : setUpMachinesOf(data, home).join(" ");

  const readListed = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await client.call("settings.list", {}));
    if (outcome.kind === "answer") setListed(outcome.answer);
  }, [client]);

  useEffect(() => {
    void hostsOf(client.call).then(setHosts);
  }, [client]);

  useEffect(() => {
    if (reading === null || homeId === null) return;
    void readListed();
    for (const machine of reading.split(" "))
      void programsOn(client.call, machine).then((read) =>
        setPrograms((held) => new Map(held).set(machine, read)),
      );
  }, [client, reading, homeId, readListed]);
  return {
    shown,
    ladders:
      listed === null
        ? { kind: "reading" }
        : { kind: "read", ladders: valueIn(listed, LADDERS) },
    readLinks,
    readListed,
  };
};
