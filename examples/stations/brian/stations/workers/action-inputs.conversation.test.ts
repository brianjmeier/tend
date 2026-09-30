import { expect, test } from "bun:test";

import { delegateInput, workspaceChoice } from "./action-inputs";
import { createWorkflowProfile } from "./lib/workflow-profile";
import { workersSettingsOf } from "./settings";

test("the delegate action offers a no-checkout conversation and keeps its choice explicit", () => {
	const profile = createWorkflowProfile(workersSettingsOf({ repositories: [] }));
	expect(delegateInput(profile).workspace.properties.mode.enum).toContain("conversation");
	expect(workspaceChoice({ mode: "conversation" })).toEqual({ mode: "conversation" });
	expect(() => workspaceChoice({ mode: "conversation", repository: "app" })).toThrow("cannot name a repository");
});
