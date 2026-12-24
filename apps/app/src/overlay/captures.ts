import type { Call } from "../../../../packages/client/src/index";
import { SettingId } from "../../../../packages/protocol/src/index";
import { OVERLAY_OUT_OF_CAPTURES_SETTING } from "../../../../packages/protocol/src/overlay";
import { outcomeOf } from "../outcome";

const OUT_OF_CAPTURES = SettingId.spelled(OVERLAY_OUT_OF_CAPTURES_SETTING);

/**
 * Reads the setting afresh each time it is called, and has the window kept out of screen recordings and shares while
 * it is listed and on. Where the daemon does not list it, the window is never told. Once the window is as the first
 * reading says, `read` is called, and only then may the page show what Home says.
 */
export const capturesFollowed = (
  call: Call,
  keep: (out: boolean) => Promise<void>,
  read: () => void,
): (() => Promise<void>) => {
  let out = false;
  let isRead = false;
  let reads = 0;
  return async () => {
    reads += 1;
    const run = reads;
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (run !== reads) return;
    // A daemon that does not answer has nothing of Home's to show either; the next change reads it again.
    const now =
      listed.kind === "answer" &&
      listed.answer.find((one) => one.setting.id === OUT_OF_CAPTURES)?.setting
        .value === true;
    if (listed.kind === "answer" && now !== out) {
      out = now;
      await keep(now);
    }
    if (isRead) return;
    isRead = true;
    read();
  };
};
