import type { Call } from "../../../../packages/client/src/index";
import { SettingId } from "../../../../packages/protocol/src/index";
import { OVERLAY_OUT_OF_CAPTURES_SETTING } from "../../../../packages/protocol/src/overlay";
import { outcomeOf } from "../outcome";

const OUT_OF_CAPTURES = SettingId.spelled(OVERLAY_OUT_OF_CAPTURES_SETTING);

/** Reads the setting afresh each time it is called, and has the window kept out of screen recordings and shares while it is on. A daemon that does not list it keeps the window out. */
export const capturesFollowed = (
  call: Call,
  keep: (out: boolean) => void,
): (() => Promise<void>) => {
  let kept: boolean | null = null;
  let reads = 0;
  return async () => {
    reads += 1;
    const run = reads;
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer" || run !== reads) return;
    const out =
      listed.answer.find((one) => one.setting.id === OUT_OF_CAPTURES)?.setting
        .value !== false;
    if (out === kept) return;
    kept = out;
    keep(out);
  };
};
