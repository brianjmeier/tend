import { stationIoFixture } from "../../testing/station-io";
import { expect, test } from "bun:test";

import { delegateInput, workspaceChoice } from "./action-inputs";
import { createWorkersProfile } from "./lib/workflow-profile";
import { workersSettingsOf } from "./settings";

test("the delegate action offers a no-checkout conversation and keeps its choice explicit", () => {
	const profile = createWorkersProfile(workersSettingsOf({ repositories: [] }), stationIoFixture().io);
	expect(delegateInput(profile).workspace.properties.mode.enum).toContain("conversation");
	expect(workspaceChoice({ mode: "conversation" })).toEqual({ mode: "conversation" });
	expect(() => workspaceChoice({ mode: "conversation", repository: "app" })).toThrow("cannot name a repository");
});
