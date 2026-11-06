import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings";
import { prStationOf } from "./entry";
import { FIXERS, REVIEWERS } from "./side";

const environment = async () => ({ HOME: await mkdtemp(join(tmpdir(), "pr-entry-")) });

test("both sides succeed the removed prs station, so either restores a worker archived under it", async () => {
	for (const side of [FIXERS, REVIEWERS]) {
		expect(prStationOf(side, EXAMPLE_WORKFLOW_SETTINGS, await environment()).succeeds).toEqual(["prs"]);
	}
});

test("on a Tend that does not hear succeeds, the sides load without declaring it", async () => {
	for (const side of [FIXERS, REVIEWERS]) {
		const config = prStationOf(side, EXAMPLE_WORKFLOW_SETTINGS, await environment(), ["id", "title", "machine"]);
		expect(Object.hasOwn(config, "succeeds")).toBe(false);
	}
});
