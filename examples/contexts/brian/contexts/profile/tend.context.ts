import { defineContext, local, type ActionProps, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { createProfileController, type ProfileDraw } from "./controller";
import { createManagedCommandRunner } from "./lib/managed-command";
import { createProfileSelectionStore, profileSelectionPath } from "./lib/profile-selection-store";
import { createWorkflowProfile } from "./lib/workflow-profile";

const store = createProfileSelectionStore({ file: await profileSelectionPath() });
const controller = createProfileController({ store, accessFor: (selection) => createWorkflowProfile(selection).execution.access });

const selection = {
	mode: { type: "string", enum: ["work", "personal"] },
	personalRepository: { type: "string", enum: ["tend", "michiadas"] },
} as const;

const selectInput = { selection: { type: "object", properties: selection }, expected: { type: "object", properties: selection } } as const;

export default defineContext<ProfileDraw>({
	id: "profile",
	title: "Profile",
	icon: "settings",
	machine: local({ terminal: zellij() }),
	/* Read source and receipt immediately and then notice CLI changes. This loop
	 * deliberately has no remote application work. */
	loop: { every: "60s", run: async (tend) => { await tend.draw(await controller.reconcile(createManagedCommandRunner(tend))); } },
	actions: {
		select: {
			description: "Save the selected Work or Personal workflow profile.",
			input: selectInput,
			access: "user",
			run: async (
				tend: Tend<ProfileDraw>,
				input: InferActionInput<typeof selectInput>,
				_ctx: ActionProps,
			) => {
				const saved = await controller.save(input, createManagedCommandRunner(tend));
				const draw = await controller.draw();
				await tend.draw({ ...draw, ...(saved.workAccess === undefined ? {} : { workAccess: saved.workAccess }) });
				return saved;
			},
		},
		refresh: {
			description: "Read the current workflow profile selection.",
			input: {},
			access: "user",
			run: async (tend: Tend<ProfileDraw>) => {
				const draw = await controller.reconcile(createManagedCommandRunner(tend));
				await tend.draw(draw);
				return draw;
			},
		},
		applied: {
			description: "Record that the currently desired workflow profile was applied.",
			input: { expectedDesired: { type: "object", properties: selection } } as const,
			access: "user",
			run: async (tend: Tend<ProfileDraw>, input: { expectedDesired: import("./lib/profile-display").ProfileSelection }) => {
				await controller.applied(input.expectedDesired);
				const draw = await controller.draw();
				await tend.draw(draw);
				return draw;
			},
		},
		authenticate: {
			description: "Authenticate Work access and then select the Work profile.",
			input: { expected: { type: "object", properties: selection } } as const,
			access: "user",
			run: async (tend: Tend<ProfileDraw>, input: { expected: import("./lib/profile-display").ProfileSelection }) => {
				await tend.draw({ ...(await controller.draw()), authenticating: true });
				try {
					const saved = await controller.authenticate(input.expected, createManagedCommandRunner(tend));
					const draw = await controller.draw();
					await tend.draw({ ...draw, ...(saved.workAccess === undefined ? {} : { workAccess: saved.workAccess }) });
					return saved;
				} catch (error) {
					await tend.draw(await controller.draw());
					throw error;
				}
			},
		},
	},
});
