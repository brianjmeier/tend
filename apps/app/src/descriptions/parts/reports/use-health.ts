import { useEffect, useRef, useState } from "react";

import type {
  MachineEntry,
  MachineLink,
} from "../../../../../../packages/protocol/src/index";
import { useTimers } from "../../../kit/timers";
import { LINKS_EVERY_MS } from "../../../use-machine-links";
import type { Ask } from "../../acts";
import { asked, type Reading } from "./health";

export type Reads = {
  readonly links: readonly MachineLink[];
  readonly reports: ReadonlyMap<string, Reading>;
};

export const useHealth = (
  ask: Ask,
  machines: readonly MachineEntry[],
  round: number,
): Reads => {
  const timers = useTimers();
  const [links, setLinks] = useState<Reads["links"]>([]);
  const [reports, setReports] = useState<Reads["reports"]>(new Map());
  const connected = JSON.stringify(
    machines
      .filter(asked)
      .map((entry) => entry.machine)
      .sort(),
  );
  const standing = JSON.stringify(
    machines.map((entry) => [
      entry.machine,
      entry.kind === "notConnected" ? entry.reach.kind : entry.kind,
    ]),
  );
  const latest = useRef({ ask, machines });
  latest.current = { ask, machines };
  useEffect(() => {
    let gone = false;
    const watching = latest.current.machines.some(
      (entry) =>
        entry.kind === "connected" ||
        (entry.kind === "notConnected" && entry.reach.kind === "trying"),
    );
    let timer: unknown = null;
    const refresh = async () => {
      const read = await latest.current.ask({ kind: "readLinks" });
      if (gone) return;
      setLinks(read.kind === "read" ? read.links : []);
      if (watching)
        timer = timers.setTimeout(() => void refresh(), LINKS_EVERY_MS);
    };
    void refresh();
    return () => {
      gone = true;
      if (timer !== null) timers.clearTimeout(timer);
    };
  }, [round, standing, timers]);
  useEffect(() => {
    let gone = false;
    const reading = latest.current;
    const machinesAsked = reading.machines
      .filter(asked)
      .map((entry) => entry.machine);
    setReports(
      new Map(machinesAsked.map((machine) => [machine, { kind: "reading" }])),
    );
    for (const machine of machinesAsked) {
      void reading.ask({ kind: "readReport", machine }).then((read) => {
        if (!gone) setReports((was) => new Map(was).set(machine, read));
      });
    }
    return () => {
      gone = true;
    };
  }, [round, connected]);
  return { links, reports };
};
