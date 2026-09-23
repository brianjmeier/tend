import { expect, test } from "bun:test";
import { join } from "node:path";

import { collectContextTransferSnapshotInProcess } from "../../../apps/daemon/src/contexts/context-discovery";

/* ST-08 / SDK-09: board authoring is Tend's, served from tend/kit. The two
   stations that publish the board actions carry none of it in their own
   source any more — what a station ships to a machine is its own code. */
test.each(["workers", "prs"])("%s ships no board-authoring source of its own; boardActions comes from tend/kit", async (station) => {
	const snapshot = await collectContextTransferSnapshotInProcess(join(import.meta.dir, "contexts", station));
	const paths = snapshot.files.map((file) => file.path);
	expect(paths.some((path) => path.endsWith("context.ts"))).toBe(true);
	expect(paths.filter((path) => /board-authoring|board-actions|mermaid-flowchart|relative-placement|flowchart-revision/.test(path))).toEqual([]);
});
