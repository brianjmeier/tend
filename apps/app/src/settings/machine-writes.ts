import {
  isRefused,
  isWaits,
  refusal,
  type Call,
  type Refused,
  type Waits,
} from "../../../../packages/client/src/index";
import {
  GATE_SAFETY,
  movedSinceRead,
  sameJson,
  type Answer,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import { ownOf } from "./edits";
import type { WriteSetting } from "./use-declared";

// A linked machine says it of a call it does not serve in an answer of its own, where this one refuses the call.
const isUnknown = (changed: Answer | Refused | Waits): boolean => {
  if (isRefused(changed)) return changed.kind === "unknown";
  return (
    !isWaits(changed) &&
    changed.kind === "refused" &&
    changed.refusal.kind.kind === "unknown"
  );
};

// A machine on a Tend older than the change calls knows only a write that carries nothing of what was read, so it is read again first.
const orOlder =
  (
    change: WriteSetting,
    read: () => Promise<readonly ListedSetting[] | Refused | Waits>,
    write: WriteSetting,
  ): WriteSetting =>
  async (input) => {
    const { id, was } = input;
    const changed = await change(input);
    if (id === GATE_SAFETY || !isUnknown(changed)) return changed;
    const listed = await read();
    if (isRefused(listed) || isWaits(listed)) return listed;
    const held = listed.find((one) => one.setting.id === id);
    return held === undefined || sameJson(ownOf(held), was)
      ? write(input)
      : refusal("invalid", movedSinceRead(held.setting.label));
  };

export const machineWrites = (
  call: Call,
): {
  readonly here: WriteSetting;
  readonly on: (machine: string) => WriteSetting;
} => ({
  here: orOlder(
    (change) => call("settings.changeHere", change),
    () => call("settings.listHere", {}),
    ({ id, value }) => call("settings.writeHere", { id, path: [], value }),
  ),
  on: (machine) =>
    orOlder(
      (change) => call("settings.changeOn", { machine, ...change }),
      () => call("settings.listOn", { machine }),
      ({ id, value }) =>
        call("settings.writeOn", { machine, id, path: [], value }),
    ),
});
