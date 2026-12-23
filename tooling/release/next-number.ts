import { readFileSync, writeFileSync } from "node:fs";

import { PINS, pinnedIn, repinned } from "../../apps/channel/src/pins";
import { newerVersion } from "../../packages/protocol/src/health";
import { needed, Refused, runCheck } from "./gate";
import { nextVersion } from "./upgrade";

/** Give main the number after the one just released, unless it has moved on already. */

export const numberAfter = (
  released: string,
  carried: string,
): string | null =>
  newerVersion(carried, released) ? null : nextVersion(released);

if (import.meta.main)
  await runCheck("next-number", async () => {
    const texts = PINS.map((pin) => readFileSync(pin.path, "utf8"));
    const carried = pinnedIn(PINS[0]!, texts[0]!);
    if (carried === null) throw new Refused(`no version in ${PINS[0]!.path}`);
    const version = numberAfter(needed("VERSION"), carried);
    if (version === null) return;
    for (const [at, pin] of PINS.entries()) {
      const text = repinned(pin, texts[at]!, version);
      if (text === null) throw new Refused(`no version in ${pin.path}`);
      writeFileSync(pin.path, text);
    }
    console.log(version);
  });
