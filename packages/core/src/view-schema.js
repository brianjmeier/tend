// app/view-schema.js
// DOM-free "view-schema" core: the validated descriptor catalog that BOTH the
// agent-drawn board surfaces and the per-context input forms build on. One
// descriptor catalog, three categories (display / input / action). This module
// is pure logic only — no DOM, no renderer (those are later phases).
//
// Shared by the webview renderer (app/main.js) and node tests
// (src/view-schema.test.mjs); holds no DOM references and pulls in no deps.

// A path segment that, if read or written, would walk/pollute the prototype
// chain. Rejected everywhere a SAFE path is expected.
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

// A SAFE dot-path: one or more word-segments joined by single dots, no
// brackets, no empty segments, no leading/trailing dots, no whitespace.
const SAFE_PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

// A block-`id` anchor token: 1–64 chars of [A-Za-z0-9_-], no spaces/punctuation.
// v2 blocks carry an optional `id` emitted as data-block-id (the comment anchor);
// validated on EVERY v2 block via the shared `check` hook, never on v1 blocks.
const BLOCK_ID = /^[A-Za-z0-9_-]{1,64}$/;

// --- Spec C caps (locked in docs/review-surfaces-plan.md) --------------------
const PROSE_MAX = 20_000;
const ANNOTATIONS_MAX = 100;
const DIFF_MAX = 512 * 1024;
const FILES_MAX = 500;
const HTML_MAX = 64 * 1024;
const CHECKLIST_MAX = 100;
const QUESTIONS_MAX = 20;
const OPTIONS_MAX = 10;
const CALLOUT_TONES = new Set(["info", "success", "warning", "danger", "decision"]);
const QUESTION_MODES = new Set(["single", "multi", "freeform"]);

/**
 * True when `path` is a SAFE dot-path AND contains no dangerous segment.
 * The single source of truth behind both resolvePath and path-prop validation.
 */
export function isSafePath(path) {
	if (typeof path !== "string" || !SAFE_PATH.test(path)) return false;
	for (const seg of path.split(".")) {
		if (FORBIDDEN_SEGMENTS.has(seg)) return false;
	}
	return true;
}

/**
 * Resolve a SAFE dot-path ("a.b.c") into nested objects/arrays.
 * Returns the value, or undefined for: an unsafe/malformed/non-string path, a
 * null/undefined/non-object root, a missing intermediate key, or any segment
 * that would read up the prototype chain. Never throws; never pollutes.
 */
export function resolvePath(obj, path) {
	if (!isSafePath(path)) return undefined;
	let current = obj;
	for (const seg of path.split(".")) {
		if (current === null || (typeof current !== "object" && typeof current !== "function")) {
			return undefined;
		}
		// Own-key only: inherited/prototype properties never surface.
		if (!Object.prototype.hasOwnProperty.call(current, seg)) return undefined;
		current = current[seg];
	}
	return current;
}

/**
 * The seed v1 descriptor catalog: type -> spec. A spec declares:
 *   category     — "display" | "input" | "action"
 *   requiredProps — props that MUST be present
 *   pathProps    — props that, when present, must be a SAFE path
 *   container    — true if the descriptor nests `children[]`
 * Implementers extend this catalog; tests assert behavior, not its exact shape.
 */
export const VIEW_CATALOG = {
	// --- display -----------------------------------------------------------
	card: { category: "display", requiredProps: [], pathProps: [], container: true },
	title: { category: "display", requiredProps: ["path"], pathProps: ["path"] },
	field: { category: "display", requiredProps: ["label", "path"], pathProps: ["path"] },
	badge: { category: "display", requiredProps: ["path", "values"], pathProps: ["path"] },
	divider: { category: "display", requiredProps: [], pathProps: [] },
	// --- input -------------------------------------------------------------
	text: { category: "input", requiredProps: ["id"], pathProps: [] },
	checkbox: { category: "input", requiredProps: ["id", "label"], pathProps: [] },
	"branch-input": { category: "input", requiredProps: ["id"], pathProps: [] },
	"pr-picker": { category: "input", requiredProps: ["id", "source"], pathProps: [] },
	// --- action ------------------------------------------------------------
	action: { category: "action", requiredProps: ["intent", "label"], pathProps: [] },

	// --- v2 review-doc blocks (Spec C) -------------------------------------
	// Each v2 spec adds an optional check(node) hook, run after the required/path
	// checks, returning error strings that validateDescriptors turns into
	// { path, type, message }. Every v2 block also validates its `id` anchor token.
	section: {
		category: "display",
		requiredProps: [],
		pathProps: [],
		container: true,
		check: (node) => blockIdErrors(node),
	},
	prose: {
		category: "display",
		requiredProps: ["text"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			if (typeof node.text === "string" && node.text.length > PROSE_MAX) {
				errs.push({ type: "block-check-failed", message: `prose text exceeds ${PROSE_MAX} chars` });
			}
			return errs;
		},
	},
	callout: {
		category: "display",
		requiredProps: ["text"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			if (node.tone !== undefined && node.tone !== null && !CALLOUT_TONES.has(node.tone)) {
				errs.push({ type: "block-check-failed", message: `callout tone "${node.tone}" is not allowed` });
			}
			return errs;
		},
	},
	code: {
		category: "display",
		requiredProps: ["text"],
		pathProps: [],
		check: (node) => blockIdErrors(node),
	},
	"annotated-code": {
		category: "display",
		requiredProps: ["text"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			const annotations = node.annotations;
			if (annotations !== undefined && annotations !== null) {
				if (!Array.isArray(annotations)) {
					errs.push({ type: "block-check-failed", message: "annotations must be an array" });
				} else {
					if (annotations.length > ANNOTATIONS_MAX) {
						errs.push({ type: "block-check-failed", message: `annotations exceed ${ANNOTATIONS_MAX}` });
					}
					for (const a of annotations) {
						if (!a || typeof a !== "object" || typeof a.line !== "number" || typeof a.note !== "string") {
							errs.push({ type: "block-check-failed", message: "each annotation needs a numeric `line` and string `note`" });
							break;
						}
					}
				}
			}
			return errs;
		},
	},
	diff: {
		category: "display",
		requiredProps: ["patch"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			if (typeof node.patch === "string" && node.patch.length > DIFF_MAX) {
				errs.push({ type: "block-check-failed", message: `diff patch exceeds ${DIFF_MAX} bytes` });
			}
			return errs;
		},
	},
	"file-tree": {
		category: "display",
		requiredProps: ["files"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			const files = node.files;
			if (files !== undefined && files !== null) {
				if (!Array.isArray(files)) {
					errs.push({ type: "block-check-failed", message: "files must be an array" });
				} else {
					if (files.length > FILES_MAX) {
						errs.push({ type: "block-check-failed", message: `files exceed ${FILES_MAX}` });
					}
					for (const f of files) {
						if (!f || typeof f !== "object" || typeof f.path !== "string") {
							errs.push({ type: "block-check-failed", message: "each file needs a string `path`" });
							break;
						}
					}
				}
			}
			return errs;
		},
	},
	html: {
		category: "display",
		requiredProps: ["markup"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			if (typeof node.markup === "string" && node.markup.length > HTML_MAX) {
				errs.push({ type: "block-check-failed", message: `html markup exceeds ${HTML_MAX} bytes` });
			}
			return errs;
		},
	},
	checklist: {
		category: "display",
		requiredProps: ["items"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			const items = node.items;
			if (items !== undefined && items !== null) {
				if (!Array.isArray(items)) {
					errs.push({ type: "block-check-failed", message: "items must be an array" });
				} else {
					if (items.length > CHECKLIST_MAX) {
						errs.push({ type: "block-check-failed", message: `items exceed ${CHECKLIST_MAX}` });
					}
					for (const it of items) {
						if (!it || typeof it !== "object" || typeof it.id !== "string" || typeof it.label !== "string") {
							errs.push({ type: "block-check-failed", message: "each checklist item needs a string `id` and `label`" });
							break;
						}
					}
				}
			}
			return errs;
		},
	},
	"question-form": {
		category: "input",
		requiredProps: ["id", "questions"],
		pathProps: [],
		check: (node) => {
			const errs = blockIdErrors(node);
			const questions = node.questions;
			if (questions !== undefined && questions !== null) {
				if (!Array.isArray(questions)) {
					errs.push({ type: "block-check-failed", message: "questions must be an array" });
				} else if (questions.length < 1 || questions.length > QUESTIONS_MAX) {
					errs.push({ type: "block-check-failed", message: `questions must number 1–${QUESTIONS_MAX}` });
				} else {
					for (const q of questions) {
						if (!q || typeof q !== "object" || typeof q.id !== "string" || typeof q.title !== "string" || !QUESTION_MODES.has(q.mode)) {
							errs.push({ type: "block-check-failed", message: "each question needs {id, title, mode ∈ single|multi|freeform}" });
							break;
						}
						if (q.options !== undefined && q.options !== null) {
							if (!Array.isArray(q.options) || q.options.length > OPTIONS_MAX) {
								errs.push({ type: "block-check-failed", message: `question options must be an array of ≤ ${OPTIONS_MAX}` });
								break;
							}
							const badOption = q.options.some((o) => !o || typeof o !== "object" || typeof o.id !== "string" || typeof o.label !== "string");
							if (badOption) {
								errs.push({ type: "block-check-failed", message: "each option needs a string `id` and `label`" });
								break;
							}
						}
					}
				}
			}
			return errs;
		},
	},
};

/**
 * Shared v2 anchor-token check: when a block carries an `id`, it MUST be a
 * BLOCK_ID token. Returns [] or a single "invalid-block-id" error string spec.
 * Every v2 catalog `check` calls this first so the anchor rule is uniform.
 */
function blockIdErrors(node) {
	if (node.id === undefined || node.id === null) return [];
	if (typeof node.id !== "string" || !BLOCK_ID.test(node.id)) {
		return [{ type: "invalid-block-id", message: "block `id` must match /^[A-Za-z0-9_-]{1,64}$/" }];
	}
	return [];
}

/**
 * Validate a tree of descriptors against the catalog and the supplied limits.
 *
 *   descriptors: Array<{ type, ...props, children? }>  (card nests children[])
 *   options:     { allowedCategories: string[], maxNodes?: number, maxDepth?: number }
 *
 * Returns { ok: true } when every node is valid, else
 * { ok: false, errors: [{ path, type, message }] } where `path` is a structured
 * location like "descriptors[0].children[2]". All violations are collected
 * (not fail-fast). Never throws on malformed input.
 */
export function validateDescriptors(descriptors, options) {
	const opts = options && typeof options === "object" ? options : {};
	const allowedCategories = Array.isArray(opts.allowedCategories) ? opts.allowedCategories : [];
	const maxNodes = typeof opts.maxNodes === "number" ? opts.maxNodes : Infinity;
	const maxDepth = typeof opts.maxDepth === "number" ? opts.maxDepth : Infinity;

	const errors = [];
	const counter = { nodes: 0 };

	if (!Array.isArray(descriptors)) {
		errors.push({
			path: "descriptors",
			type: "invalid-input",
			message: "descriptors must be an array",
		});
		return { ok: false, errors };
	}

	// Iterative pre-order (depth-first, left-to-right) walk over an explicit stack.
	// Deliberately NOT recursive: a pathologically deep, untrusted agent-drawn tree
	// would otherwise blow the call stack and violate the never-throws contract.
	// Stack holds frames; we push a node's children in reverse so the next pop is
	// its first child, preserving the same visit order as the recursive version
	// (error locations and accumulation order are part of the contract).
	const stack = [];
	for (let i = descriptors.length - 1; i >= 0; i--) {
		stack.push({ node: descriptors[i], location: `descriptors[${i}]`, depth: 1 });
	}

	while (stack.length > 0) {
		const { node, location, depth } = stack.pop();

		counter.nodes += 1;
		// Limits must BOUND work, not merely annotate: once a node pushes the count
		// or depth past its cap, stop descending into it. Recording-and-continuing
		// would defeat the caps' purpose (bounding untrusted input).
		if (counter.nodes > maxNodes) {
			errors.push({
				path: location,
				type: "max-nodes-exceeded",
				message: `node count exceeds maxNodes (${maxNodes})`,
			});
			continue;
		}
		if (depth > maxDepth) {
			errors.push({
				path: location,
				type: "max-depth-exceeded",
				message: `nesting depth exceeds maxDepth (${maxDepth})`,
			});
			continue;
		}

		if (!node || typeof node !== "object" || typeof node.type !== "string") {
			errors.push({
				path: location,
				type: "invalid-descriptor",
				message: "descriptor must be an object with a string `type`",
			});
			continue;
		}

		const spec = Object.prototype.hasOwnProperty.call(VIEW_CATALOG, node.type)
			? VIEW_CATALOG[node.type]
			: undefined;
		if (!spec) {
			errors.push({
				path: location,
				type: "unknown-type",
				message: `unknown descriptor type "${node.type}"`,
			});
			continue;
		}

		if (!allowedCategories.includes(spec.category)) {
			errors.push({
				path: location,
				type: "category-not-allowed",
				message: `category "${spec.category}" is not allowed here`,
			});
		}

		for (const prop of spec.requiredProps) {
			if (node[prop] === undefined || node[prop] === null) {
				errors.push({
					path: location,
					type: "missing-required-prop",
					message: `missing required prop "${prop}"`,
				});
			}
		}

		for (const prop of spec.pathProps) {
			if (node[prop] !== undefined && node[prop] !== null && !isSafePath(node[prop])) {
				errors.push({
					path: location,
					type: "unsafe-path",
					message: `prop "${prop}" is not a SAFE path`,
				});
			}
		}

		// Optional per-spec check() hook: cap/shape/anchor rules the generic
		// required/path checks can't express. Runs AFTER them, returns error specs
		// ({ type, message }) that inherit this node's structured `path`. Kept inside
		// the never-throws walk: a hostile check() is guarded so it can't abort.
		if (typeof spec.check === "function") {
			let checkErrors;
			try {
				checkErrors = spec.check(node);
			} catch {
				checkErrors = [{ type: "block-check-failed", message: "check() threw on this descriptor" }];
			}
			if (Array.isArray(checkErrors)) {
				for (const err of checkErrors) {
					if (err && typeof err === "object") {
						errors.push({
							path: location,
							type: typeof err.type === "string" ? err.type : "block-check-failed",
							message: typeof err.message === "string" ? err.message : "block check failed",
						});
					}
				}
			}
		}

		// Only container descriptors nest children; stray children on others are
		// ignored (not counted toward node/depth budget, not validated). Push in
		// reverse so the leftmost child is visited first (pre-order, left-to-right).
		if (spec.container && Array.isArray(node.children)) {
			for (let i = node.children.length - 1; i >= 0; i--) {
				stack.push({
					node: node.children[i],
					location: `${location}.children[${i}]`,
					depth: depth + 1,
				});
			}
		}
	}

	return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Resolve a DISPLAY/ACTION descriptor against a data context into a DOM-free
 * "view node": { tag, class?, text?, attrs?, children? }. The host turns this into
 * INERT DOM (textContent only) — see mountView in app/main.js. All dynamic text is
 * read through resolvePath (safe), so untrusted data can never reach the prototype
 * chain, and an `action` carries only an intent id, never a command string.
 * Returns null for an unknown type or an input descriptor (forms render those).
 */
export function buildView(descriptor, data) {
	if (!descriptor || typeof descriptor.type !== "string") return null;
	if (!Object.prototype.hasOwnProperty.call(VIEW_CATALOG, descriptor.type)) return null;

	switch (descriptor.type) {
		case "card":
			return { tag: "div", class: "vs-card", children: childViews(descriptor.children, data) };
		case "title":
			return { tag: "div", class: "vs-title", text: textAt(descriptor.path, data, descriptor.fallback) };
		case "field":
			return {
				tag: "div",
				class: "vs-field",
				children: [
					{ tag: "span", class: "vs-field-label", text: String(descriptor.label ?? "") },
					{
						tag: "span",
						class: "vs-field-value",
						text: String(descriptor.prefix ?? "") + textAt(descriptor.path, data, descriptor.fallback),
					},
				],
			};
		case "badge": {
			const raw = resolvePath(data, descriptor.path);
			const values = descriptor.values && typeof descriptor.values === "object" ? descriptor.values : {};
			const mapped = Object.prototype.hasOwnProperty.call(values, raw) ? values[raw] : undefined;
			const fallback = descriptor.fallback && typeof descriptor.fallback === "object" ? descriptor.fallback : {};
			const label = mapped?.label ?? fallback.label ?? (raw == null ? "" : String(raw));
			const tone = mapped?.tone ?? fallback.tone ?? "muted";
			return { tag: "span", class: "vs-badge", attrs: { "data-tone": String(tone) }, text: String(label) };
		}
		case "divider":
			return { tag: "div", class: "vs-divider" };
		case "action":
			// ONLY an intent id travels with the affordance — never a command. The host
			// binds the click to tend_execute_intent, where Rust owns the real command.
			return {
				tag: "button",
				class: "vs-action",
				attrs: { type: "button", "data-intent": String(descriptor.intent ?? "") },
				text: String(descriptor.label ?? ""),
			};

		// --- v2 review-doc blocks: DOM-free, textContent-only, inert ----------
		case "section": {
			const children = [];
			if (descriptor.title !== undefined && descriptor.title !== null) {
				children.push({ tag: "div", class: "vs-section-title", text: String(descriptor.title) });
			}
			children.push(...childViews(descriptor.children, data));
			return withBlockId(descriptor, { tag: "div", class: "vs-section", children });
		}
		case "prose": {
			// Paragraphs split on blank lines; each paragraph a textContent-only node.
			const paragraphs = String(descriptor.text ?? "").split(/\n\s*\n/);
			return withBlockId(descriptor, {
				tag: "div",
				class: "vs-prose",
				children: paragraphs.map((p) => ({ tag: "p", class: "vs-prose-p", text: p })),
			});
		}
		case "callout": {
			const children = [];
			if (descriptor.title !== undefined && descriptor.title !== null) {
				children.push({ tag: "div", class: "vs-callout-title", text: String(descriptor.title) });
			}
			children.push({ tag: "div", class: "vs-callout-body", text: String(descriptor.text ?? "") });
			return withBlockId(descriptor, {
				tag: "div",
				class: "vs-callout",
				attrs: { "data-tone": String(descriptor.tone ?? "info") },
				children,
			});
		}
		case "code":
			// Inert pre/code; lang travels as an attr, the source stays textContent.
			return withBlockId(descriptor, {
				tag: "pre",
				class: "vs-code",
				attrs: descriptor.lang ? { "data-lang": String(descriptor.lang) } : undefined,
				children: [{ tag: "code", text: String(descriptor.text ?? "") }],
			});
		case "annotated-code": {
			// The code text plus one textContent-only row per line-anchored margin note.
			const annotations = Array.isArray(descriptor.annotations) ? descriptor.annotations : [];
			const notes = annotations.map((a) => ({
				tag: "div",
				class: "vs-annotation",
				attrs: {
					"data-line": String(a.line ?? ""),
					...(a.tone ? { "data-tone": String(a.tone) } : {}),
				},
				text: String(a.note ?? ""),
			}));
			return withBlockId(descriptor, {
				tag: "div",
				class: "vs-annotated-code",
				attrs: descriptor.startLine != null ? { "data-start-line": String(descriptor.startLine) } : undefined,
				children: [
					{
						tag: "pre",
						class: "vs-code",
						attrs: descriptor.lang ? { "data-lang": String(descriptor.lang) } : undefined,
						children: [{ tag: "code", text: String(descriptor.text ?? "") }],
					},
					{ tag: "div", class: "vs-annotations", children: notes },
				],
			});
		}
		case "diff":
			// The unified patch travels as a DATA field for app/diff-doc.js (slice 10) —
			// it is NEVER emitted as markup here. buildView stays DOM-free.
			return withBlockId(descriptor, {
				tag: "div",
				class: "vs-diff",
				diffPatch: String(descriptor.patch ?? ""),
				attrs: descriptor.title ? { "data-title": String(descriptor.title) } : undefined,
			});
		case "file-tree": {
			const files = Array.isArray(descriptor.files) ? descriptor.files : [];
			const rows = files.map((f) => {
				const cells = [{ tag: "span", class: "vs-file-path", text: String(f.path ?? "") }];
				if (f.status !== undefined && f.status !== null) {
					cells.push({ tag: "span", class: "vs-file-status", text: String(f.status) });
				}
				if (f.note !== undefined && f.note !== null) {
					cells.push({ tag: "span", class: "vs-file-note", text: String(f.note) });
				}
				return { tag: "div", class: "vs-file-row", children: cells };
			});
			return withBlockId(descriptor, { tag: "div", class: "vs-file-tree", children: rows });
		}
		case "html":
			// Free-form markup rides the htmlMarkup field for the browser mounter to
			// sanitize via view-markup. buildView NEVER parses/interprets it.
			return withBlockId(descriptor, {
				tag: "div",
				class: "vs-html",
				htmlMarkup: String(descriptor.markup ?? ""),
			});
		case "checklist": {
			// Inert display rows — label + checked state as text/attrs. NO live inputs;
			// toggle interactivity is slice 9.
			const items = Array.isArray(descriptor.items) ? descriptor.items : [];
			const rows = items.map((it) => ({
				tag: "div",
				class: "vs-check-item",
				attrs: { "data-item-id": String(it.id ?? ""), "data-checked": it.checked ? "true" : "false" },
				text: String(it.label ?? ""),
			}));
			return withBlockId(descriptor, { tag: "div", class: "vs-checklist", children: rows });
		}
		case "question-form": {
			// An INERT node carrying the question titles as text; the interactive form
			// renderer is slice 9. buildView returns a node with a string tag.
			const questions = Array.isArray(descriptor.questions) ? descriptor.questions : [];
			const rows = questions.map((q) => ({
				tag: "div",
				class: "vs-question",
				attrs: { "data-question-id": String(q.id ?? ""), "data-mode": String(q.mode ?? "") },
				text: String(q.title ?? ""),
			}));
			return withBlockId(descriptor, { tag: "div", class: "vs-question-form", children: rows });
		}

		default:
			return null; // input descriptors are drawn by the form renderer, not here
	}
}

/**
 * Stamp a v2 block's `id` anchor onto its view node as data-block-id (the
 * comment affordance's target). No-op when the block carries no valid id.
 */
function withBlockId(descriptor, view) {
	if (typeof descriptor.id === "string" && BLOCK_ID.test(descriptor.id)) {
		view.attrs = { ...(view.attrs ?? {}), "data-block-id": descriptor.id };
	}
	return view;
}

function childViews(children, data) {
	if (!Array.isArray(children)) return [];
	return children.map((child) => buildView(child, data)).filter(Boolean);
}

function textAt(path, data, fallback) {
	const value = resolvePath(data, path);
	if (value === null || value === undefined) return fallback === null || fallback === undefined ? "" : String(fallback);
	return String(value);
}
