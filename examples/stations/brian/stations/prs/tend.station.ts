import { dirname, join } from "node:path";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { mailboxFiles, mailboxOf } from "./lib/lanes/mailbox";
import { prsStatePath } from "./lib/prs-settings";
import { createRetiringPrsStation } from "./lib/pr-station/retiring";
import type { Report } from "./lib/pr-station/memory";
import type { SideName } from "./lib/pr-station/side";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);
const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);
const mailboxOfSide = (side: SideName) => mailboxOf<Report>(join(dirname(prsStatePath(process.env, side)), "prs.reports.json"), { next: profile.execution.newId, file: mailboxFiles, log: (line) => console.warn(`[prs] ${line}`), now: io.clock.now });
const MAILBOXES: Readonly<Record<SideName, ReturnType<typeof mailboxOfSide>>> = { fixers: mailboxOfSide("fixers"), reviewers: mailboxOfSide("reviewers") };

export default createRetiringPrsStation(profile.execution.machine(), {
	readOldState: () => mailboxFiles.read(prsStatePath(process.env, "prs")),
	stationOf: (side) => profile.state.stationId(side),
	fileReport: async (side, session, report) => { await MAILBOXES[side].file(session, report); },
});
