import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { PROCEDURES } from "../packages/protocol/src/procedures";
import { codecsOf } from "../packages/protocol/src/wire";

await writeFile(
  resolve(
    import.meta.dir,
    "../packages/protocol/fixtures/procedure-codecs.json",
  ),
  `${JSON.stringify(codecsOf(PROCEDURES), null, 2)}\n`,
);
