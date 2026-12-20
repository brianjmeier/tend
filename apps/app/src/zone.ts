import { isRefused } from "../../../packages/client/src/index";

export type ZonePorts = {
  readonly zone: () => string;
  readonly write: (zone: string) => Promise<unknown>;
  readonly said: (why: string, error: unknown) => void;
};

export const zoneTeller = (ports: ZonePorts): (() => void) => {
  let told: string | null = null;
  return () => {
    const zone = ports.zone();
    if (zone === told) return;
    told = zone;
    const failed = (error: unknown): void => {
      if (told === zone) told = null;
      ports.said("the page could not tell Tend its time zone", error);
    };
    ports
      .write(zone)
      .then(
        (answer) =>
          isRefused(answer) ? failed(new Error(answer.why)) : undefined,
        failed,
      );
  };
};
