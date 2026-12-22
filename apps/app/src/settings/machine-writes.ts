import {
  isRefused,
  isWaits,
  refusal,
  type Call,
  type Refused,
  type Waits,
} from "../../../../packages/client/src/index";
import {
  movedSinceRead,
  sameJson,
  type Answer,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import { ownOf } from "./edits";
import type { WriteSetting } from "./use-declared";

type Written = Promise<Answer | Refused | Waits>;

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
    write: (...asked: Parameters<WriteSetting>) => Written,
  ): WriteSetting =>
  async (id, value, was) => {
    const changed = await change(id, value, was);
    if (!isUnknown(changed)) return changed;
    const listed = await read();
    if (isRefused(listed) || isWaits(listed)) return listed;
    const held = listed.find((one) => one.setting.id === id);
    return held === undefined || sameJson(ownOf(held), was)
      ? write(id, value, was)
      : refusal("invalid", movedSinceRead(held.setting.label));
  };

export const machineWrites = (
  call: Call,
): {
  readonly here: WriteSetting;
  readonly on: (machine: string) => WriteSetting;
} => ({
  here: orOlder(
    (id, value, was) => call("settings.changeHere", { id, value, was }),
    () => call("settings.listHere", {}),
    (id, value) => call("settings.writeHere", { id, path: [], value }),
  ),
  on: (machine) =>
    orOlder(
      (id, value, was) =>
        call("settings.changeOn", { machine, id, value, was }),
      () => call("settings.listOn", { machine }),
      (id, value) => call("settings.writeOn", { machine, id, path: [], value }),
    ),
});
