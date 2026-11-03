import { expect, test } from "bun:test";
import { join } from "node:path";

import { collectStationTransferSnapshotInProcess } from "../../../apps/daemon/src/stations/station-discovery";

const BUNDLES_A_STATION_MS = 30_000;

test.each(["workers", "fixers"])("%s ships no board-authoring source of its own; boardActions comes from tend/kit", async (station) => {
	const snapshot = await collectStationTransferSnapshotInProcess(join(import.meta.dir, "stations", station));
	const paths = snapshot.files.map((file) => file.path);
	expect(paths.some((path) => path.endsWith("station.ts"))).toBe(true);
	expect(paths.filter((path) => /board-authoring|board-actions|mermaid-flowchart|relative-placement|flowchart-revision/.test(path))).toEqual([]);
}, BUNDLES_A_STATION_MS);
