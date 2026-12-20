import { useEffect, useRef, useState } from "react";

import type {
  MachineEntry,
  MachineLink,
} from "../../../../../../packages/protocol/src/index";
import type { Ask } from "../../acts";
import { asked, type Reading } from "./health";

export type Reads = {
  readonly links: readonly MachineLink[];
  readonly reports: ReadonlyMap<string, Reading>;
};

const NOTHING_READ: Reads = { links: [], reports: new Map() };

export const useHealth = (
  ask: Ask,
  machines: readonly MachineEntry[],
  round: number,
): Reads => {
  const [reads, setReads] = useState<Reads>(NOTHING_READ);
  const connected = JSON.stringify(
    machines
      .filter(asked)
      .map((entry) => entry.machine)
      .sort(),
  );
  const latest = useRef({ ask, machines });
  latest.current = { ask, machines };
  useEffect(() => {
    let gone = false;
    const reading = latest.current;
    const machinesAsked = reading.machines
      .filter(asked)
      .map((entry) => entry.machine);
    setReads((was) => ({
      links: was.links,
      reports: new Map(
        machinesAsked.map((machine) => [machine, { kind: "reading" }]),
      ),
    }));
    void reading.ask({ kind: "readLinks" }).then((read) => {
      if (!gone && read.kind === "read")
        setReads((was) => ({ ...was, links: read.links }));
    });
    for (const machine of machinesAsked) {
      void reading.ask({ kind: "readReport", machine }).then((read) => {
        if (!gone)
          setReads((was) => ({
            ...was,
            reports: new Map(was.reports).set(machine, read),
          }));
      });
    }
    return () => {
      gone = true;
    };
  }, [round, connected]);
  return reads;
};
