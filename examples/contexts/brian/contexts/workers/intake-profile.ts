import { profileSelectionOf, type ProfileSelection } from "./lib/profile-display";

/** New sessions follow the active bundle's profile, never an older session. */
export function workerIntakeProfile(selection: ProfileSelection) {
	const profile = profileSelectionOf(selection);
	return profile.mode === "work"
		? { machine: "dev-example", repository: "monorepo", repositories: ["monorepo", "ai-sharing", "michiadas", "tend"] }
		: { machine: "This Mac", repository: profile.personalRepository, repositories: ["tend", "michiadas"] };
}
