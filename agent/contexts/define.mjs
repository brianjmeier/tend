// agent/contexts/define.mjs
//
// The context authoring DSL. An "context" is a durable workflow place backed by a
// recipe (this code). Recipes are loaded fresh on every sync, so these helpers
// are the composable, self-documenting surface that humans and agents use to
// author contexts.
//
// `defineContext` validates the shape and throws field-named errors at author
// time, then returns the definition UNCHANGED so the runtime sync sees exactly
// what you wrote (materialization stays byte-identical).
//
// Shape:
//   defineContext({
//     id,                         // stable storage-safe context id (required)
//     name?, description?,        // human labels
//     paramSchema?: {             // durable, user-tunable knobs (see defineParam)
//       <key>: defineParam({ type, description, default?, example?, discoverWith? }),
//     },
//     recipe: {
//       context: {                 // the context record (workspace + agent defaults)
//         cwd, defaultBranch?, workspaceIsolation?, workspaceRefreshPolicy?,
//         sessionStartPolicy?, model?, thinking?, allowedTools?, permissions?,
//         board?: { sections: [defineBoardSection(...)] },
//         newSession?: {           // per-context "+ New session" CTA config (board passthrough)
//           input: "branch" | "pr",  // required; what a fresh session needs
//           defaultBranch?,          // input:"branch" only; prefill for the branch field
//           promptField?,            // show a prompt input (default true)
//           freshToggle?,            // show the "fresh" checkbox (default true)
//           label?,                  // CTA label override (default "New session")
//         },
//       },
//       sources?: [...],          // shared sourceType access (e.g. githubPrSource())
//       inboxes?:   [defineInbox(...)],    // event inboxes
//       monitors?: [defineMonitor(...)],  // pollers that route events into inboxes
//     },
//   })

function fail(message) {
	throw new Error(`defineContext: ${message}`);
}

function requireString(value, field) {
	if (typeof value !== "string" || !value.trim()) fail(`${field} must be a non-empty string`);
	return value;
}

function requireObject(value, field) {
	if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${field} must be an object`);
	return value;
}

function requireArray(value, field) {
	if (!Array.isArray(value)) fail(`${field} must be an array`);
	return value;
}

export function defineContext(definition) {
	requireObject(definition, "definition");
	requireString(definition.id, "id");
	if (definition.name !== undefined) requireString(definition.name, "name");
	if (definition.paramSchema !== undefined) requireObject(definition.paramSchema, "paramSchema");

	const recipe = requireObject(definition.recipe, "recipe");
	const context = requireObject(recipe.context, "recipe.context");
	if (context.newSession !== undefined) {
		const ns = requireObject(context.newSession, "recipe.context.newSession");
		const input = requireString(ns.input, "recipe.context.newSession.input");
		if (input !== "branch" && input !== "pr") {
			fail('recipe.context.newSession.input must be "branch" or "pr"');
		}
		if (ns.defaultBranch !== undefined) requireString(ns.defaultBranch, "recipe.context.newSession.defaultBranch");
		if (ns.label !== undefined) requireString(ns.label, "recipe.context.newSession.label");
	}
	if (context.board !== undefined) {
		const board = requireObject(context.board, "recipe.context.board");
		if (board.sections !== undefined) requireArray(board.sections, "recipe.context.board.sections");
	}
	if (recipe.sources !== undefined) requireArray(recipe.sources, "recipe.sources");
	if (recipe.inboxes !== undefined) {
		requireArray(recipe.inboxes, "recipe.inboxes").forEach((inbox, index) =>
			requireString(requireObject(inbox, `recipe.inboxes[${index}]`).id, `recipe.inboxes[${index}].id`),
		);
	}
	if (recipe.monitors !== undefined) {
		requireArray(recipe.monitors, "recipe.monitors").forEach((monitor, index) => {
			requireString(requireObject(monitor, `recipe.monitors[${index}]`).id, `recipe.monitors[${index}].id`);
			if (monitor.routes !== undefined) {
				requireArray(monitor.routes, `recipe.monitors[${index}].routes`).forEach((route, routeIndex) => {
					const where = `recipe.monitors[${index}].routes[${routeIndex}]`;
					requireObject(route, where);
					requireString(route.event, `${where}.event`);
					requireString(route.action, `${where}.action`);
				});
			}
		});
	}
	return definition;
}

/** Describe a recipe parameter for `paramSchema` (surfaced by `/tend params`). */
export function defineParam({ type, description, default: defaultValue, example, discoverWith } = {}) {
	requireString(type, "defineParam.type");
	requireString(description, "defineParam.description");
	const param = { type, description };
	if (defaultValue !== undefined) param.default = defaultValue;
	if (example !== undefined) param.example = example;
	if (discoverWith !== undefined) param.discoverWith = discoverWith;
	return param;
}

/** A inbox is an event inbox on an context. */
export function defineInbox({ id, name, description, maxEvents = 500 } = {}) {
	requireString(id, "defineInbox.id");
	const inbox = { id, maxEvents };
	if (name !== undefined) inbox.name = name;
	if (description !== undefined) inbox.description = description;
	return inbox;
}

/** A board section renders inbox events as a card on the context board. */
export function defineBoardSection(section = {}) {
	requireString(requireObject(section, "defineBoardSection.section").id, "defineBoardSection.id");
	requireString(section.inboxId, "defineBoardSection.inboxId");
	return section;
}

/** A route maps a classified inbox event to an action (default: a visible context session). */
export function defineRoute({ event, action = "context_session", ...rest } = {}) {
	requireString(event, "defineRoute.event");
	requireString(action, "defineRoute.action");
	return { event, action, ...rest };
}

/** Convenience: a route that materializes (or reuses) a visible Pi session for an event. */
export function contextSessionRoute(event, options = {}) {
	return defineRoute({ event, action: "context_session", ...options });
}

/** A monitor polls a sourceType system and routes classified events into a inbox. */
export function defineMonitor({ id, enabled = true, routes, ...rest } = {}) {
	requireString(id, "defineMonitor.id");
	const monitor = { id, enabled, ...rest };
	if (routes !== undefined) monitor.routes = requireArray(routes, "defineMonitor.routes");
	return monitor;
}

export function githubPrSource() {
	return {
		id: "github-prs",
		name: "GitHub PR Source",
		description: "Installed GitHub access through gh plus the shared PR tools.",
		sourceType: "github",
		tool: "pr-tools",
		check: { command: "portfolio --author me --limit 5" },
	};
}
