import { useCallback, useEffect, useState } from "react";

import type { Call, Called } from "../../../packages/client/src/index";
import type { MachineLink } from "../../../packages/protocol/src/index";
import type { LinksRead } from "../../../packages/view/src/set-up";
import type { Every } from "./conversation/transcript";
import { outcomeOf } from "./outcome";

export const LINKS_EVERY_MS = 1_000;

export type MachineLinks = {
  readonly links: readonly MachineLink[];
  readonly seen: LinksRead;
  readonly read: () => Promise<void>;
};

export const linkOn = (
  links: MachineLinks,
  machine: string,
): MachineLink | null =>
  links.links.find((one) => one.machine === machine) ?? null;

const NONE_SEEN: readonly MachineLink[] = [];

export type ReadLinks = () => Promise<Called<"machines.links">>;

export const linksOf =
  (call: Call): ReadLinks =>
  () =>
    call("machines.links", {});

/** Whether the daemon on a machine is starting, read only while there is a machine to ask about. */
export const useStartingOn = (
  call: Call,
  every: Every,
  machine: string | null,
): boolean => {
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (machine === null) return;
    let over = false;
    const read = async (): Promise<void> => {
      const outcome = outcomeOf(await linksOf(call)());
      if (over || outcome.kind !== "answer") return;
      const found = outcome.answer.find((one) => one.machine === machine);
      setStarting(found?.start.kind === "starting");
    };
    void read();
    const stop = every(LINKS_EVERY_MS, () => void read());
    return () => {
      over = true;
      stop();
      setStarting(false);
    };
  }, [call, every, machine]);
  return starting;
};

export const useMachineLinks = (
  readLinks: ReadLinks,
  every: Every,
  fresh: unknown,
  beats: (links: readonly MachineLink[]) => boolean,
): MachineLinks => {
  const [seen, setSeen] = useState<LinksRead>({ kind: "reading" });
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await readLinks());
    if (outcome.kind === "answer")
      setSeen({ kind: "read", links: outcome.answer });
  }, [readLinks]);
  useEffect(() => {
    void read();
  }, [read, fresh]);
  const links = seen.kind === "read" ? seen.links : NONE_SEEN;
  const beating = beats(links);
  useEffect(
    () => (beating ? every(LINKS_EVERY_MS, () => void read()) : () => {}),
    [beating, every, read],
  );
  return { links, seen, read };
};
