import { testClock } from "../../../../packages/protocol/src/test-clock";
import { createStationIo } from "../lib/station-io";
import { createWorkspaceStorage } from "../lib/workspace-storage";

export const stationIoFixture = (options: { spawn?: typeof Bun.spawn; signal?: typeof process.kill; stationAsks?: boolean } = {}) => {
	const clock = testClock({ startsAt: Date.parse("2026-10-02T12:00:00.000Z") });
	let nextId = 0;
	const newId = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`;
	const io = createStationIo({
		clock: { now: clock.now, ...clock.timers },
		environment: { HOME: "/nonexistent/tend-test-home", XDG_STATE_HOME: "/nonexistent/tend-test-state", PATH: "/usr/bin:/bin", PI_OFFLINE: "1" },
		fetch: Object.assign(async () => { throw new Error("The station fixture makes no HTTP request."); }, { preconnect: () => {} }),
		newId,
		workspaceStorage: createWorkspaceStorage(newId, clock.now),
		spawn: options.spawn ?? Bun.spawn,
		signal: options.signal ?? process.kill,
		pid: 1,
		platform: process.platform,
		arch: process.arch,
		recordGitHub: () => {},
		stationAsks: options.stationAsks ?? true,
	});
	return { io, clock };
};
