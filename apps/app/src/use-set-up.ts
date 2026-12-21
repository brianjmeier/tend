import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Call, Client } from "../../../packages/client/src/index";
import {
  questionsOf,
  SettingId,
  type Json,
  type ListedSetting,
  type TendyId,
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
import { REVIEWER_ROLE } from "../../../packages/view/src/safety-setup";
import { reviewerMissing, safetyGateOf } from "./frame/home-safety";
import { outcomeOf, readPicks } from "./outcome";
import { linksOf, useMachineLinks } from "./use-machine-links";

export const PROGRAMS = SettingId.spelled("programs");

export const LADDERS = SettingId.spelled("models.ladders");

export const FIRST_RUN = SettingId.spelled("first-run");

export const GATE_SAFETY = SettingId.spelled("gate.safety");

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

const homeNeedsSetUp = (listed: readonly ListedSetting[]): boolean =>
  !homeRuns(valueIn(listed, PROGRAMS)) &&
  valueIn(listed, FIRST_RUN) !== "answered";

// The daemon publishes answers from every window. Only a saved proposal
// for Home's gate or reviewer pool can change this warning.
const safetySaves = (
  answered: Data["answered"] | undefined,
  home: TendyId | null,
) =>
  answered
    ?.filter(
      ({ ask, closed, replies }) =>
        closed === "answered" &&
        ask.askedBy === "proposal" &&
        questionsOf(ask).some(({ settings }, i) => {
          const reply = replies[i];
          return (
            settings?.garden === home &&
            (reply?.kind === "picked" || reply?.kind === "edited") &&
            reply.labels[0] === "Save" &&
            settings.rows.some(
              (row) => row.id === GATE_SAFETY || row.id === LADDERS,
            )
          );
        }),
    )
    .map(({ ask }) => ask.id)
    .join(",");

// The sidebar and setup share the launch read. An answer from Settings
// supersedes a reviewer check that was still in flight when the page opened.
export const useHomeOpening = (
  client: Client,
  home: TendyId | null,
  here: string | null,
  setup: ((home: TendyId, needs: boolean) => void) | null,
  answered: Data["answered"] | undefined,
) => {
  const saved = useMemo(() => safetySaves(answered, home), [answered, home]);
  const [missing, setMissing] = useState(false);
  const revision = useRef(0);
  const report = useCallback((none: boolean) => {
    revision.current++;
    setMissing(none);
  }, []);
  const recover = setup !== null;
  const tell = useEffectEvent((id: TendyId, needs: boolean) =>
    setup?.(id, needs),
  );
  const needsSetupRead = useRef(recover);
  useEffect(() => {
    needsSetupRead.current = recover;
    setMissing(false);
  }, [home, recover, client, here]);
  useEffect(() => {
    if (home === null || (!recover && here === null)) return;
    let live = true;
    const opening = revision.current;
    void client.call("settings.list", {}).then(async (called) => {
      if (!live) return;
      const read = outcomeOf(called);
      if (needsSetupRead.current) {
        needsSetupRead.current = false;
        tell(home, read.kind === "answer" && homeNeedsSetUp(read.answer));
      }
      if (
        here === null ||
        opening !== revision.current ||
        read.kind !== "answer"
      )
        return;
      if (safetyGateOf(read.answer)?.setting.value !== "reviewing") {
        setMissing(false);
        return;
      }
      const served = await readPicks(client.call, {
        kind: "start",
        parent: home,
        role: REVIEWER_ROLE,
        machine: here,
      });
      if (live && opening === revision.current)
        setMissing(reviewerMissing(served));
    });
    return () => {
      live = false;
    };
  }, [home, recover, client, here, saved]);
  const shown = here !== null && missing;
  return useMemo(() => ({ missing: shown, report }), [shown, report]);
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
