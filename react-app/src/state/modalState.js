export const MODEL_OPTIONS = [
	{ id: "default", label: "Default" },
	{ id: "gpt-5.5", label: "GPT-5.5" },
	{ id: "gpt-5.4", label: "GPT-5.4" },
	{ id: "gpt-5.4-mini", label: "GPT-5.4 Mini" },
];

export function isWatchPrsAction(action) {
	return action === "Watch PRs";
}

export function profileMenuItems(profiles) {
	const rows = (Array.isArray(profiles) ? profiles : []).map((profile) => ({
		id: String(profile.id ?? profile.label ?? "profile"),
		label: String(profile.label ?? profile.id ?? "Profile"),
		meta: String(profile.location ?? ""),
		kind: "profile",
	}));
	return [...rows, { id: "add-remote", label: "Add remote", meta: "", kind: "action" }];
}

export function watchPrChoices(watchedPrs = []) {
	const values = Array.isArray(watchedPrs) && watchedPrs.length ? watchedPrs : [12, 24, 36];
	return values.map((value) => ({
		id: `pr-${String(value).replace(/[^a-z0-9_-]/gi, "-")}`,
		label: `#${value}`,
		checked: Array.isArray(watchedPrs) && watchedPrs.includes(value),
	}));
}
