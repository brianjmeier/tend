import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { mailboxFiles, mailboxOf } from "./lib/lanes/mailbox";
import { stateRoot } from "./lib/private-state";
import { createRetiringPrsStation } from "./lib/pr-station/retiring";
import type { Report } from "./lib/pr-station/memory";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);
const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);
const mailboxOfSide = (side: "fixers" | "reviewers") => mailboxOf<Report>(join(stateRoot(process.env, side), "prs.reports.json"), { next: profile.execution.newId, file: mailboxFiles, log: (line) => console.warn(`[prs] ${line}`), now: io.clock.now });

export default createRetiringPrsStation(profile.execution.machine(), {
	readOldState: () => readFile(join(stateRoot(process.env, "prs"), "prs.json"), "utf8").catch(() => null),
	stationOf: (side) => profile.state.stationId(side),
	fileReport: async (side, session, report) => { await mailboxOfSide(side).file(session, report); },
});
