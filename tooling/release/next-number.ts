import { readFileSync, writeFileSync } from "node:fs";

import { PINS, repinned } from "../../apps/channel/src/pins";
import { needed, Refused, runCheck } from "./gate";
import { nextVersion } from "./upgrade";

/** Give main the number after the one just released. */

if (import.meta.main)
  await runCheck("next-number", async () => {
    const version = nextVersion(needed("VERSION"));
    for (const pin of PINS) {
      const text = repinned(pin, readFileSync(pin.path, "utf8"), version);
      if (text === null) throw new Refused(`no version in ${pin.path}`);
      writeFileSync(pin.path, text);
    }
    console.log(version);
  });
