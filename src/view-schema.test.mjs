import test from "node:test";
import assert from "node:assert/strict";

import { resolvePath, validateDescriptors, VIEW_CATALOG, buildView } from "../packages/core/src/view-schema.js";

// --------------------------------------------------------------------------
// resolvePath — SAFE dot-path resolution
// --------------------------------------------------------------------------

test("resolvePath resolves a nested object/array dot-path", () => {
	const obj = { a: { b: { c: 42 } }, list: [{ name: "zero" }, { name: "one" }] };
	assert.equal(resolvePath(obj, "a.b.c"), 42);
	assert.equal(resolvePath(obj, "a.b"), obj.a.b);
	assert.equal(resolvePath(obj, "list.0.name"), "zero");
	assert.equal(resolvePath(obj, "list.1.name"), "one");
});

test("resolvePath resolves a single top-level segment", () => {
	assert.equal(resolvePath({ x: "hello" }, "x"), "hello");
});

test("resolvePath returns undefined for a missing key (no throw)", () => {
	const obj = { a: { b: 1 } };
	assert.equal(resolvePath(obj, "a.z"), undefined);
	// Missing intermediate key must short-circuit, never throw on a deeper read.
	assert.equal(resolvePath(obj, "a.z.deeper"), undefined);
	assert.equal(resolvePath(obj, "nope"), undefined);
});

test("resolvePath returns undefined for a null/undefined/non-object root", () => {
	assert.equal(resolvePath(null, "a"), undefined);
	assert.equal(resolvePath(undefined, "a"), undefined);
	assert.equal(resolvePath(42, "a"), undefined);
	assert.equal(resolvePath("str", "length"), undefined);
});

test("resolvePath resolves own array keys (index and length) as data, but never the prototype", () => {
	// Decision pinned: numeric indices and `length` are OWN data keys on an array,
	// so they resolve — this is intentional, not a leak. The prototype-safety
	// contract still holds: nothing reachable lives on Array.prototype.
	const arr = ["a", "b"];
	assert.equal(resolvePath(arr, "0"), "a");
	assert.equal(resolvePath(arr, "length"), 2);
	assert.equal(resolvePath({ list: arr }, "list.length"), 2);
	// Prototype methods on the array remain unreachable (inherited, not own).
	assert.equal(resolvePath(arr, "map"), undefined);
	assert.equal(resolvePath(arr, "constructor"), undefined);
});

test("resolvePath rejects malformed paths and never throws", () => {
	const obj = { a: { b: 1 } };
	// Brackets, empty segments, leading/trailing dots, whitespace, dashes.
	for (const bad of [
		"",
		".",
		".a",
		"a.",
		"a..b",
		"a[0]",
		"a[0].b",
		"a b",
		"a-b",
		"a.b ",
		" a.b",
	]) {
		assert.equal(resolvePath(obj, bad), undefined, `path ${JSON.stringify(bad)} should be undefined`);
	}
});

test("resolvePath returns undefined for a non-string path (no throw)", () => {
	const obj = { a: 1 };
	for (const bad of [null, undefined, 0, 1, {}, [], true, Symbol("a")]) {
		assert.equal(resolvePath(obj, bad), undefined);
	}
});

test("resolvePath rejects __proto__ / prototype / constructor segments", () => {
	const obj = { a: { b: 1 } };
	assert.equal(resolvePath(obj, "__proto__"), undefined);
	assert.equal(resolvePath(obj, "constructor"), undefined);
	assert.equal(resolvePath(obj, "prototype"), undefined);
	assert.equal(resolvePath(obj, "a.__proto__"), undefined);
	assert.equal(resolvePath(obj, "a.constructor.prototype"), undefined);
	assert.equal(resolvePath(obj, "constructor.constructor"), undefined);
});

test("resolvePath does not read up the prototype chain", () => {
	// `toString` lives on Object.prototype, never as an own data key — a SAFE
	// resolver must not surface inherited properties.
	assert.equal(resolvePath({}, "toString"), undefined);
	assert.equal(resolvePath({ a: {} }, "a.hasOwnProperty"), undefined);
});

test("resolvePath does not pollute the prototype chain", () => {
	const obj = JSON.parse('{ "__proto__": { "polluted": true }, "a": 1 }');
	resolvePath(obj, "__proto__.polluted");
	resolvePath(obj, "a");
	// Nothing leaked onto Object.prototype.
	assert.equal({}.polluted, undefined);
	assert.equal(Object.prototype.polluted, undefined);
});

// --------------------------------------------------------------------------
// VIEW_CATALOG — descriptor registry across all three categories
// --------------------------------------------------------------------------

test("VIEW_CATALOG maps each known type to a category in the three buckets", () => {
	const categories = new Set();
	for (const [type, spec] of Object.entries(VIEW_CATALOG)) {
		assert.ok(spec && typeof spec === "object", `${type} has a spec object`);
		assert.ok(
			["display", "input", "action"].includes(spec.category),
			`${type} category ${spec.category} is one of display/input/action`,
		);
		assert.ok(Array.isArray(spec.requiredProps), `${type} declares requiredProps array`);
		categories.add(spec.category);
	}
	// The seed catalog covers all three categories.
	assert.ok(categories.has("display"));
	assert.ok(categories.has("input"));
	assert.ok(categories.has("action"));
});

// --------------------------------------------------------------------------
// validateDescriptors — happy path across categories
// --------------------------------------------------------------------------

const allCategories = ["display", "input", "action"];

test("validateDescriptors accepts a valid multi-category tree", () => {
	const descriptors = [
		{
			type: "card",
			children: [
				{ type: "title", path: "context.name" },
				{ type: "field", label: "Branch", path: "context.branch" },
				{ type: "divider" },
				{ type: "text", id: "note" },
				{ type: "checkbox", id: "agree", label: "I agree" },
				{ type: "action", intent: "approve", label: "Approve" },
			],
		},
	];
	const result = validateDescriptors(descriptors, { allowedCategories: allCategories });
	// Assert the success BEHAVIOR (ok:true), not an exact closed shape — an
	// implementer may add a harmless diagnostic field without breaking the contract.
	assert.equal(result.ok, true);
});

test("validateDescriptors accepts the input-form descriptors (badge, branch-input, pr-picker)", () => {
	// Exercise the seed descriptors that the per-context input forms rely on, so a
	// broken required-prop spec for any of them is caught (not just generic shape).
	const descriptors = [
		{ type: "badge", path: "context.status", values: { ok: "green", fail: "red" } },
		{ type: "branch-input", id: "branch" },
		{ type: "pr-picker", id: "pr", source: "open-prs" },
	];
	const result = validateDescriptors(descriptors, { allowedCategories: allCategories });
	assert.equal(result.ok, true);
});

test("validateDescriptors accepts an empty descriptor list", () => {
	const result = validateDescriptors([], { allowedCategories: allCategories });
	assert.equal(result.ok, true);
});

// --------------------------------------------------------------------------
// validateDescriptors — rejection cases (assert ok=false + location, not text)
// --------------------------------------------------------------------------

test("validateDescriptors rejects an unknown type", () => {
	const result = validateDescriptors([{ type: "definitely-not-real" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.ok(Array.isArray(result.errors) && result.errors.length >= 1);
	assert.equal(result.errors[0].path, "descriptors[0]");
	assert.equal(typeof result.errors[0].message, "string");
});

test("validateDescriptors rejects a type whose category is not allowed", () => {
	// action category excluded — an action descriptor must be rejected.
	const result = validateDescriptors([{ type: "action", intent: "go", label: "Go" }], {
		allowedCategories: ["display", "input"],
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects a missing required prop", () => {
	// `field` requires both label and path; omit path.
	const result = validateDescriptors([{ type: "field", label: "Branch" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects a path-typed prop that is not a SAFE path", () => {
	const result = validateDescriptors([{ type: "title", path: "context.__proto__.name" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects a malformed (bracketed) path prop", () => {
	const result = validateDescriptors([{ type: "title", path: "context[0].name" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects unsafe path segments on the field descriptor", () => {
	// The dangerous-segment rejection is a SECURITY contract enforced at the
	// validation boundary, across every forbidden segment and every path-typed
	// descriptor — not only `title`/`__proto__`. `field` is the primary input-form
	// descriptor, so prove it too. constructor and prototype must be rejected.
	const constructorResult = validateDescriptors([{ type: "field", label: "X", path: "a.constructor.b" }], {
		allowedCategories: allCategories,
	});
	assert.equal(constructorResult.ok, false);
	assert.equal(constructorResult.errors[0].path, "descriptors[0]");

	const prototypeResult = validateDescriptors([{ type: "title", path: "a.prototype" }], {
		allowedCategories: allCategories,
	});
	assert.equal(prototypeResult.ok, false);
	assert.equal(prototypeResult.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects a badge missing its required values prop", () => {
	const result = validateDescriptors([{ type: "badge", path: "context.status" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors rejects a pr-picker missing its required source prop", () => {
	const result = validateDescriptors([{ type: "pr-picker", id: "pr" }], {
		allowedCategories: allCategories,
	});
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors reports BOTH independently-invalid descriptors", () => {
	// The contract field is `errors` (plural) -> accumulation. Two distinct bad
	// nodes (unknown type + missing required prop) must each be reported with its
	// own location; this pins collect-all, not fail-fast.
	const result = validateDescriptors(
		[{ type: "definitely-not-real" }, { type: "field", label: "Branch" }],
		{ allowedCategories: allCategories },
	);
	assert.equal(result.ok, false);
	const paths = result.errors.map((e) => e.path);
	assert.ok(paths.includes("descriptors[0]"), `errors should include descriptors[0]: ${paths}`);
	assert.ok(paths.includes("descriptors[1]"), `errors should include descriptors[1]: ${paths}`);
});

test("validateDescriptors reports nested locations inside card children", () => {
	const descriptors = [
		{
			type: "card",
			children: [
				{ type: "title", path: "context.name" },
				{ type: "field", label: "Branch" }, // missing required path
			],
		},
	];
	const result = validateDescriptors(descriptors, { allowedCategories: allCategories });
	assert.equal(result.ok, false);
	// Structured location must point at the nested child, not the card.
	assert.equal(result.errors[0].path, "descriptors[0].children[1]");
});

test("validateDescriptors rejects when total node count exceeds maxNodes", () => {
	const descriptors = [{ type: "divider" }, { type: "divider" }, { type: "divider" }];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxNodes: 2,
	});
	assert.equal(result.ok, false);
	assert.ok(result.errors.length >= 1);
});

test("validateDescriptors accepts when node count exactly equals maxNodes (boundary)", () => {
	// 2 nodes, cap 2 -> the contract is "> maxNodes" rejects, so == is accepted.
	// This pins the off-by-one: a >= implementation would wrongly reject here.
	const descriptors = [{ type: "divider" }, { type: "divider" }];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxNodes: 2,
	});
	assert.equal(result.ok, true);
});

test("validateDescriptors rejects at exactly maxNodes + 1 (boundary)", () => {
	const descriptors = [{ type: "divider" }, { type: "divider" }, { type: "divider" }];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxNodes: 2,
	});
	assert.equal(result.ok, false);
});

test("validateDescriptors counts nested children toward maxNodes", () => {
	// card + 2 children = 3 nodes; cap at 2 must fail.
	const descriptors = [
		{
			type: "card",
			children: [{ type: "divider" }, { type: "divider" }],
		},
	];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxNodes: 2,
	});
	assert.equal(result.ok, false);
});

// Depth convention pinned by these adjacent tests: top-level descriptors are at
// depth 1, their children at depth 2, etc. The same tree is accepted at
// maxDepth == its depth and rejected at maxDepth one lower, fixing the '>' boundary.

test("validateDescriptors accepts a tree whose depth exactly equals maxDepth (boundary)", () => {
	// card(depth 1) > divider(depth 2): deepest node is depth 2.
	const descriptors = [
		{
			type: "card",
			children: [{ type: "divider" }],
		},
	];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxDepth: 2,
	});
	assert.equal(result.ok, true);
});

test("validateDescriptors rejects the same tree at maxDepth reduced by one (boundary)", () => {
	const descriptors = [
		{
			type: "card",
			children: [{ type: "divider" }],
		},
	];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxDepth: 1,
	});
	assert.equal(result.ok, false);
});

// --------------------------------------------------------------------------
// validateDescriptors — options / input robustness
// --------------------------------------------------------------------------

test("validateDescriptors rejects every descriptor when allowedCategories is empty", () => {
	const result = validateDescriptors([{ type: "divider" }], { allowedCategories: [] });
	assert.equal(result.ok, false);
	assert.equal(result.errors[0].path, "descriptors[0]");
});

test("validateDescriptors does not throw on a non-array descriptors argument", () => {
	for (const bad of [null, undefined, {}, "nope", 42]) {
		let result;
		assert.doesNotThrow(() => {
			result = validateDescriptors(bad, { allowedCategories: allCategories });
		});
		assert.equal(result.ok, false);
	}
});

test("validateDescriptors treats omitted maxNodes/maxDepth as unbounded", () => {
	// A deep, large, fully-valid tree must be accepted when no caps are given.
	const deepLeaf = { type: "divider" };
	let node = { type: "card", children: [deepLeaf] };
	for (let i = 0; i < 20; i++) node = { type: "card", children: [node] };
	const result = validateDescriptors([node], { allowedCategories: allCategories });
	assert.equal(result.ok, true);
});

test("validateDescriptors does not count a non-card's stray children as nodes", () => {
	// `children` only nests under container descriptors (card). A divider carrying
	// a stray children array must not contribute those to the node/depth budget,
	// so this 1-node tree is accepted under a tight cap.
	const descriptors = [{ type: "divider", children: [{ type: "divider" }, { type: "divider" }] }];
	const result = validateDescriptors(descriptors, {
		allowedCategories: allCategories,
		maxNodes: 1,
		maxDepth: 1,
	});
	assert.equal(result.ok, true);
});

test("validateDescriptors does not throw on a pathologically deep tree (never-throws contract)", () => {
	// Build a ~6000-level nested card tree — deep enough to blow the call stack if
	// the depth limit only annotated instead of short-circuiting recursion. The
	// docstring promises "Never throws on malformed input"; maxDepth exists to BOUND
	// untrusted, agent-drawn input, so a small cap must stop the descent, not crash.
	let node = { type: "divider" };
	for (let i = 0; i < 6000; i++) node = { type: "card", children: [node] };

	let result;
	assert.doesNotThrow(() => {
		result = validateDescriptors([node], {
			allowedCategories: allCategories,
			maxDepth: 5,
			maxNodes: 5,
		});
	});
	assert.equal(result.ok, false);
	// A limit error must be reported (depth or node cap), proving the descent was bounded.
	assert.ok(
		result.errors.some((e) => e.type === "max-depth-exceeded" || e.type === "max-nodes-exceeded"),
		`expected a limit error, got: ${result.errors.map((e) => e.type).join(", ")}`,
	);
});

test("validateDescriptors does not throw on a deep tree even when limits are unset", () => {
	// With no caps, a deep adversarial tree must still not blow the stack — the
	// never-throws contract holds regardless of options. (Iterative/guarded walk.)
	let node = { type: "divider" };
	for (let i = 0; i < 6000; i++) node = { type: "card", children: [node] };

	let result;
	assert.doesNotThrow(() => {
		result = validateDescriptors([node], { allowedCategories: allCategories });
	});
	assert.equal(typeof result.ok, "boolean");
});

test("validateDescriptors does not throw on a non-array children value on a card", () => {
	// A card whose `children` is not an array must be handled gracefully (treated
	// as no children) rather than crashing the validator.
	const descriptors = [{ type: "card", children: "oops" }];
	let result;
	assert.doesNotThrow(() => {
		result = validateDescriptors(descriptors, { allowedCategories: allCategories });
	});
	assert.equal(typeof result.ok, "boolean");
});

// --------------------------------------------------------------------------
// buildView — descriptor + data -> DOM-free inert view node
// --------------------------------------------------------------------------

test("buildView title resolves its path against the data context", () => {
	const node = buildView({ type: "title", path: "pr.title" }, { pr: { title: "Fix the bug" } });
	assert.equal(node.tag, "div");
	assert.equal(node.class, "vs-title");
	assert.equal(node.text, "Fix the bug");
});

test("buildView title uses fallback (not the raw path) when the value is missing", () => {
	const node = buildView({ type: "title", path: "pr.title", fallback: "untitled" }, {});
	assert.equal(node.text, "untitled");
});

test("buildView field renders label + prefixed value", () => {
	const node = buildView({ type: "field", label: "PR", path: "pr.number", prefix: "#" }, { pr: { number: 42 } });
	const [label, value] = node.children;
	assert.equal(label.text, "PR");
	assert.equal(value.text, "#42");
});

test("buildView badge maps the resolved value to a label/tone, else falls back", () => {
	const desc = {
		type: "badge",
		path: "status",
		values: { open: { label: "Waiting", tone: "accent" } },
		fallback: { label: "done", tone: "muted" },
	};
	assert.equal(buildView(desc, { status: "open" }).text, "Waiting");
	assert.equal(buildView(desc, { status: "open" }).attrs["data-tone"], "accent");
	assert.equal(buildView(desc, { status: "merged" }).text, "done");
});

test("buildView action emits an intent id — never a command string", () => {
	const node = buildView({ type: "action", intent: "reviewers_open_pr", label: "Open" }, {});
	assert.equal(node.tag, "button");
	assert.equal(node.text, "Open");
	assert.equal(node.attrs["data-intent"], "reviewers_open_pr");
	// The view node must carry no executable/command-bearing attribute.
	assert.equal(node.attrs.command, undefined);
	assert.equal(node.attrs.href, undefined);
	assert.equal(node.attrs.onclick, undefined);
});

test("buildView card nests its children, dropping any that don't render", () => {
	const node = buildView(
		{ type: "card", children: [{ type: "title", path: "t" }, { type: "nope" }, { type: "divider" }] },
		{ t: "Hi" },
	);
	assert.equal(node.class, "vs-card");
	assert.equal(node.children.length, 2); // unknown "nope" dropped
	assert.equal(node.children[0].text, "Hi");
	assert.equal(node.children[1].class, "vs-divider");
});

test("buildView returns null for unknown types and for input descriptors (forms render those)", () => {
	assert.equal(buildView({ type: "nope" }, {}), null);
	assert.equal(buildView({ type: "text", id: "x" }, {}), null);
	assert.equal(buildView(null, {}), null);
	assert.equal(buildView({}, {}), null);
});

test("buildView cannot read up the prototype chain via a path (inert + safe)", () => {
	const node = buildView({ type: "title", path: "__proto__.polluted", fallback: "" }, {});
	assert.equal(node.text, ""); // resolved to undefined -> fallback, no chain access
});

// --------------------------------------------------------------------------
// Author-time validation: a representative agent-authored surface validates
// --------------------------------------------------------------------------

test("a representative agent-authored surface passes validateDescriptors + builds", () => {
	const surface = [
		{
			type: "card",
			children: [
				{ type: "title", path: "pr.title" },
				{ type: "field", label: "CI", path: "pr.ci", fallback: "—" },
				{
					type: "badge",
					path: "pr.state",
					values: { open: { label: "review", tone: "accent" } },
					fallback: { label: "merged", tone: "muted" },
				},
				{ type: "action", intent: "open_pr", label: "Open" },
			],
		},
	];
	const result = validateDescriptors(surface, {
		allowedCategories: ["display", "action"],
		maxNodes: 200,
		maxDepth: 8,
	});
	assert.equal(result.ok, true);
	// Each bound block builds into a view node (paths are safe by construction).
	for (const child of surface[0].children) {
		assert.notEqual(buildView(child, { pr: { title: "x", ci: "ok", state: "open" } }), null);
	}
});
