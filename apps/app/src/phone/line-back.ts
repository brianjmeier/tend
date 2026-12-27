import type {
  RelayClient,
  RelayState,
} from "../../../../packages/client/src/relay";
import { wakeLives } from "../conversation/use-live";

export const comesBack = ({ kind }: RelayState): boolean =>
  kind === "waiting" ||
  kind === "dialling" ||
  kind === "sealing" ||
  kind === "proving";

const settled = (line: RelayClient, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const look = (): void => {
      if (!signal.aborted && comesBack(line.state())) return;
      letGo();
      signal.removeEventListener("abort", look);
      resolve();
    };
    const letGo = line.watch(look);
    signal.addEventListener("abort", look);
    look();
  });

export const onLineBack =
  (line: RelayClient) =>
  (again: () => void): (() => void) =>
    line.watch((state) => {
      if (state.kind === "up") again();
    });

/** The paired page's client: what a drop cut off is asked for again the moment the line is up. */
export const backAtOnce = (line: RelayClient): RelayClient => {
  const client: RelayClient = {
    ...line,
    data: async (signal, seen) => {
      await settled(line, signal);
      return line.data(signal, seen);
    },
  };
  onLineBack(line)(() => wakeLives(client));
  return client;
};
