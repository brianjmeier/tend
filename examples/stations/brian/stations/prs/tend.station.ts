import { dirname, join } from "node:path";
import { realStationIo } from "./lib/station-io";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { mailboxFiles, mailboxOf } from "./lib/lanes/mailbox";
import { keeperBookPath } from "./lib/lease-paths";
import { decodeKeeperBook, keeperBookText } from "./lib/pr-keeper";
import { prsStatePath, settingsOf } from "./lib/prs-settings";
import { prStationOf } from "./lib/pr-station/entry";
import { writePrsFile } from "./lib/pr-station/io";
import { createRetiringPrsStation } from "./lib/pr-station/retiring";
import { FIXERS, REVIEWERS } from "./lib/pr-station/side";
import { OLD_MAILBOX } from "./lib/pr-station/split-migration";
import type { Report } from "./lib/pr-station/memory";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

const io = realStationIo(process.env);
const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, io);
const oldState = prsStatePath(process.env, "prs");
const mailbox = mailboxOf<Report>(join(dirname(oldState), OLD_MAILBOX), { next: profile.execution.newId, file: mailboxFiles, log: (line) => console.warn(`[prs] ${line}`), now: io.clock.now });
const keepers = keeperBookPath(process.env);
/** Nothing writes the old station's state while it retires, so one read serves every pass and call. */
let old: Promise<{ state: string | null; lastRead: string | null }> | undefined;
const actionsOf = (station: { actions?: object }) => (station.actions ?? {}) as Parameters<typeof createRetiringPrsStation>[1]["targets"]["fixers"];

export default createRetiringPrsStation(profile.execution.machine(), {
	readOld: () => (old ??= (async () => ({ state: await mailboxFiles.read(oldState), lastRead: await mailboxFiles.read(`${oldState}.last-read.json`) }))().catch((error: unknown) => { old = undefined; throw error; })),
	me: settingsOf("prs", process.env, profile.identity.login, profile.repositories.catalog, profile.models.guided, EXAMPLE_WORKFLOW_SETTINGS.firstLine).me,
	stationOf: (side) => profile.state.stationId(side),
	queueReport: (session, report) => mailbox.file(session, report),
	forgetKeepers: async (sessions) => {
		const book = decodeKeeperBook(await mailboxFiles.read(keepers));
		const kept = { ...book, keepers: book.keepers.filter((keeper) => !sessions.includes(keeper.session)) };
		if (kept.keepers.length !== book.keepers.length) await writePrsFile(keepers, keeperBookText(kept));
	},
	targets: {
		fixers: actionsOf(prStationOf(FIXERS, EXAMPLE_WORKFLOW_SETTINGS, process.env)),
		reviewers: actionsOf(prStationOf(REVIEWERS, EXAMPLE_WORKFLOW_SETTINGS, process.env)),
	},
});
