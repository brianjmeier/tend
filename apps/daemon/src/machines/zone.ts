import {
  decodeWith,
  isZone,
  PERSON_ZONE,
  TEND_HAND,
  text,
  type Heard,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  thrownWords,
  type Ids,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import type { Report } from "../scope/task";
import type { Stored } from "../stored/index";
import { serially } from "../scope/serial";

export const FAR_ZONE = "person.zoneTold";

const FOLLOWER = "tend.person-zone";

export type ZonesOptions = {
  readonly stored: Pick<Stored, "read" | "write" | "next">;
  readonly link: (machine: MachineId) => Pick<Link, "state" | "request"> | null;
  readonly reaches: () => readonly MachineId[];
  readonly ids: Ids;
  readonly report: Report;
};

export type Zones = {
  follow(signal: AbortSignal): Promise<void>;
  take(input: Json): Promise<Json>;
  connected(): Promise<void>;
};

export const zonesTold = (options: ZonesOptions): Zones => {
  const { stored, report } = options;
  const sent = new Map<MachineId, string>();
  const inTurn = serially();

  const told = (): string | null => {
    const read = stored.read(PERSON_ZONE);
    return read.kind === "read" && typeof read.answer.value === "string"
      ? read.answer.value
      : null;
  };

  const sendTo = async (machine: MachineId, zone: string): Promise<void> => {
    const link = options.link(machine);
    if (
      link === null ||
      link.state().kind !== "connected" ||
      sent.get(machine) === zone
    )
      return;
    const forwarded = await link
      .request(options.ids.mint(), TEND_HAND, FAR_ZONE, zone, null)
      .catch((error: unknown) => ({
        kind: "fault" as const,
        fault: { reason: thrownWords(error) },
      }));
    if (forwarded.kind === "answered") sent.set(machine, zone);
    else if (link.state().kind === "connected")
      report(
        `telling ${machine} the person's time zone`,
        new Error(forwarded.fault.reason),
      );
  };

  const send = (): Promise<void> =>
    inTurn(async () => {
      const zone = told();
      if (zone !== null)
        for (const machine of options.reaches()) await sendTo(machine, zone);
    });

  return {
    follow: async (signal) => {
      let heard: Heard = { kind: "nothing" };
      while (!signal.aborted) {
        const read = await stored.next(
          FOLLOWER,
          [{ key: PERSON_ZONE, heard }],
          signal,
        );
        if (read.kind === "refused") throw new Error(read.why);
        if (read.kind !== "read" || read.answer.kind === "replaced") return;
        if (read.answer.kind !== "changed") continue;
        heard = { kind: "heard", value: read.answer.value };
        await send();
      }
    },
    take: async (input) => {
      const read = decodeWith(text, input);
      if (read.kind === "refused")
        throw new Error(
          `a time zone is named in words, such as Europe/Berlin: ${read.why}`,
        );
      if (!isZone(read.value))
        throw new Error(
          `a time zone is named in words, such as Europe/Berlin, and ${JSON.stringify(read.value)} names none`,
        );
      const kept = await stored.write(PERSON_ZONE, read.value);
      if (kept.kind === "refused") throw new Error(kept.refusal.why);
      return read.value;
    },
    connected: () => {
      sent.clear();
      return send();
    },
  };
};
