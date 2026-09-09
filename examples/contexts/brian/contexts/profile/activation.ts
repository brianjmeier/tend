import { profileConfigurationKey, profileContextIds, type ProfileSelection } from "./lib/profile-display";

type ApplyConfiguration = (targets: readonly { contextId: string; key: string }[]) => Promise<void>;

/** A machine handoff can briefly report reload-failing while its replacement
 * comes online. Recheck the same keys, without saving again or acknowledging
 * until Tend verifies the complete set. Persistent failures remain visible. */
export async function activateProfile(
	selection: ProfileSelection,
	apply: ApplyConfiguration,
	pause: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 500)),
): Promise<void> {
	const targets = Object.values(profileContextIds(selection)).map((contextId) => ({ contextId, key: profileConfigurationKey(selection) }));
	for (let attempt = 0; ; attempt += 1) {
		try {
			await apply(targets);
			return;
		} catch (error) {
			if (attempt >= 2 || !(error instanceof Error) || !targets.some(({ contextId }) => error.message === `Context ${contextId} failed to load its pending configuration.`)) throw error;
			await pause();
		}
	}
}
