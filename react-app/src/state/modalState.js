export const DEFAULT_MODEL_OPTION = { id: "default", label: "Default" };

export const MODEL_OPTIONS = [DEFAULT_MODEL_OPTION];

/**
 * Build the model picker options from a tend_models response, keeping the
 * Default option on top. Degrades to just Default when the list is empty.
 * @param {unknown} models
 */
export function modelOptions(models) {
	const rows = (Array.isArray(models) ? models : []).flatMap((model) => {
		const id = typeof model?.id === "string" ? model.id.trim() : "";
		return id ? [{ id, label: formatModelLabel(id) }] : [];
	});
	return [DEFAULT_MODEL_OPTION, ...rows];
}

function formatModelLabel(id) {
	return id
		.split(/[/:]/)
		.pop()
		.split("-")
		.map((part) => (part.match(/^\d/) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
		.join(" ");
}

/**
 * Derive a storage-safe context id from the user's name. The CLI requires the
 * id to already be storage-safe (lowercase, digits, single hyphens, no edges).
 * @param {string} name
 */
export function slugifyContextId(name) {
	return String(name ?? "")
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/g, "");
}

/**
 * The authoring instruction prepended to the user's description. MUST be a
 * single line — the --prompt CLI arg rejects newlines — so the description's
 * whitespace is collapsed too.
 * @param {string} name
 * @param {string} id
 * @param {string} description
 */
export function contextAuthoringPrompt(name, id, description) {
	const intent = String(description ?? "").replace(/\s+/g, " ").trim();
	return (
		`You are authoring a new Context named "${name}" (id "${id}"): a starter recipe was just scaffolded and synced to the board. ` +
		`A context is a durable agent context defined by a recipe file that calls defineContext({...}) and controls the context's behavior, board sections, inboxes (connections to outside systems), and monitors (automation). ` +
		`Find and read this context's recipe file, then implement it. ` +
		`FIRST, briefly interview me to make the scope and spec clear — the context's purpose, whether it runs manually or automatically, what it should do each run, and any inboxes/monitors it needs; ask focused questions and don't assume. ` +
		`THEN edit the recipe to match what we agree, run \`/tend plan ${id}\` to validate and \`/tend sync ${id}\` to materialize it, and explain what you changed. ` +
		`My initial description of what I want from this context: "${intent}"`
	);
}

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

/**
 * Merge the monitor's saved watch list with the live open-PR list. Open PRs
 * appear with their titles; watched numbers that are no longer open stay
 * visible (and checked) so the operator can see and drop them — never
 * silently forgotten.
 * @param {Array<number | string>} [watchedPrs]
 * @param {Array<{ number?: unknown, title?: unknown }>} [openPrs]
 */
export function watchPrChoices(watchedPrs = [], openPrs) {
	const watched = new Set(
		(Array.isArray(watchedPrs) ? watchedPrs : [])
			.map((value) => Number(value))
			.filter((value) => Number.isInteger(value) && value > 0),
	);
	const rows = [];
	const seen = new Set();
	for (const pr of Array.isArray(openPrs) ? openPrs : []) {
		const number = Number(pr?.number);
		if (!Number.isInteger(number) || number <= 0 || seen.has(number)) continue;
		seen.add(number);
		rows.push(watchPrChoice(number, `#${number} ${String(pr?.title ?? "")}`.trim(), watched.has(number)));
	}
	for (const number of [...watched].sort((a, b) => a - b)) {
		if (seen.has(number)) continue;
		rows.push(watchPrChoice(number, openPrs ? `#${number} (no longer open)` : `#${number}`, true));
	}
	return rows;
}

function watchPrChoice(number, label, checked) {
	return {
		id: `pr-${String(number).replace(/[^a-z0-9_-]/gi, "-")}`,
		number,
		label,
		checked,
	};
}
