import {
  done as doneOf,
  type AnswerOf,
  type Done,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import { answered } from "../serve/answers";
import { reading, type Handler, type Read as Answered } from "../serve/index";
import type { Read as TerminalReading, Terminals } from "./index";

const TERMINAL_OWNER = "person";

const terminalRefusal = <A>(why: string): Answered<A> => ({
  kind: "refused",
  error: "invalid",
  why,
});

const terminalRead = (
  read: TerminalReading,
): Answered<AnswerOf<"terminals.read">> =>
  read.kind === "refused" ? terminalRefusal(read.why) : answered(read);

const terminalDone = (
  did:
    | { readonly kind: "done" }
    | { readonly kind: "refused"; readonly why: string },
  field: string,
  lease: string,
): Answered<Done> =>
  did.kind === "done"
    ? answered(doneOf(field, lease))
    : terminalRefusal(did.why);

export const terminalVerbs = (
  shells: Terminals,
  machine: MachineId,
): readonly Handler[] => [
  reading("terminals.open", "app", async (input, _as, signal) => {
    const opened = await shells.open(TERMINAL_OWNER, input, signal);
    return opened.kind === "opened"
      ? answered({ machine })
      : terminalRefusal(opened.why);
  }),
  reading("terminals.read", "app", async (input, _as, signal) =>
    terminalRead(await shells.read(TERMINAL_OWNER, input.lease, signal)),
  ),
  reading("terminals.write", "app", async (input) =>
    terminalDone(
      shells.write(TERMINAL_OWNER, input.lease, input.bytes),
      "written",
      input.lease,
    ),
  ),
  reading("terminals.resize", "app", async (input) =>
    terminalDone(
      shells.resize(TERMINAL_OWNER, input.lease, input.rows, input.cols),
      "resized",
      input.lease,
    ),
  ),
  reading("terminals.close", "app", async (input) => {
    await shells.close(TERMINAL_OWNER, input.lease);
    return answered(doneOf("closed", input.lease));
  }),
];
