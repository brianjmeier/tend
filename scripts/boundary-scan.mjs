#!/usr/bin/env node
// Boundary scanner — the enforcement engine behind the @tend/core decoupling
// plan (docs/core-package-plan.md, "Definition of 100%").
//
// Modes:
//   node scripts/boundary-scan.mjs             report violations vs allowlist (exit 1 on drift)
//   node scripts/boundary-scan.mjs --baseline  rewrite the allowlist from current reality
//   node scripts/boundary-scan.mjs --json      print raw findings as JSON
//
// A "violation" is a (rule, file) pair. The allowlist freezes the violations
// that existed at B0; the ratchet test fails on any NEW pair (regression) and
// on any allowlist entry that no longer reproduces (stale — delete it, that's
// the ratchet tightening). The allowlist may only ever shrink.

import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST_PATH = path.join(ROOT, "packages/core/boundary-allowlist.json");

function walk(dir, exts, skip = []) {
	const out = [];
	if (!existsSync(dir)) return out;
	for (const name of readdirSync(dir)) {
		const full = path.join(dir, name);
		const rel = path.relative(ROOT, full);
		if (skip.some((s) => rel.includes(s))) continue;
		const st = statSync(full);
		if (st.isDirectory()) out.push(...walk(full, exts, skip));
		else if (exts.some((e) => name.endsWith(e))) out.push(rel);
	}
	return out;
}

const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const importsOf = (src) => [
	...src.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g),
].map((m) => m[1]);

const findings = []; // {rule, file, detail}
const add = (rule, file, detail) => findings.push({ rule, file, detail });

// R1 core-purity: packages/core must not touch DOM, Tauri, or pi APIs.
for (const f of walk(path.join(ROOT, "packages/core"), [".ts", ".mjs", ".js"], ["node_modules", "boundary-allowlist"])) {
	const src = read(f);
	for (const spec of importsOf(src)) {
		if (/@tauri-apps|pi-coding-agent/.test(spec)) add("core-purity", f, `imports ${spec}`);
	}
	if (/\bdocument\.|window\.__TAURI__|\bnavigator\./.test(src)) add("core-purity", f, "references DOM/Tauri globals");
}

// R2 app-render-only: app/ (excluding vendor) must not import node builtins,
// reach the state dir, or spawn processes. Frontends render; core decides.
for (const f of walk(path.join(ROOT, "app"), [".js"], ["vendor", "dev"])) {
	const src = read(f);
	for (const spec of importsOf(src)) {
		if (spec.startsWith("node:")) add("app-render-only", f, `imports ${spec}`);
	}
	if (/\.pi\/(tend|islands)|child_process|spawnSync?\(/.test(src)) add("app-render-only", f, "state-dir path or process spawn");
}

// R3 src-tests-no-app: pure-logic tests importing from app/ mark logic that
// is squatting in the UI folder (M5 evacuates it; entries die as modules move).
for (const f of walk(path.join(ROOT, "src"), [".mjs"])) {
	const src = read(f);
	for (const spec of importsOf(src)) {
		if (spec.includes("../app/")) add("src-tests-no-app", f, `imports ${spec}`);
	}
}

// R4 extension-wiring-only: within the TEND extension, only the wiring entry
// (tend.ts) may import the pi API. Domain satellites importing it are fused
// to the host (M3 unfuses). Standalone extensions (goal, notify, pr-tools…)
// are their own wiring entries and out of scope for this plan.
const TEND_SATELLITE = /^agent\/extensions\/(tend-|fnv-core|journal-core|lib\/)/;
for (const f of walk(path.join(ROOT, "agent/extensions"), [".ts", ".mjs"], ["node_modules", ".test."])) {
	if (!TEND_SATELLITE.test(f)) continue;
	const src = read(f);
	for (const spec of importsOf(src)) {
		if (/pi-coding-agent/.test(spec)) add("extension-wiring-only", f, `imports ${spec}`);
	}
}

// R5 rust-no-domain: every Rust module that implements Tend domain behavior
// is an M4 demotion target — enumerated by file so the ratchet drives the
// migration. RUST_EXEMPT names what legitimately remains at 100%: the Tauri
// scaffold acting as pass-through router, PTY/mux spawn+stream mechanics,
// and the transports that carry (not decide) commands. Exemptions are earned:
// a file goes on this list only once it contains no state reads and no
// authorization/routing decisions.
const RUST_EXEMPT_FILES = new Set([
	// Process-env bootstrap (login-shell PATH adoption before any spawn). No
	// state reads, no decisions — and it cannot demote to core: it is what
	// makes `node` resolvable for the core dispatcher in a Finder launch.
	"tend_env.rs",
]);
for (const f of walk(path.join(ROOT, "src-tauri/src"), [".rs"])) {
	if (RUST_EXEMPT_FILES.has(path.basename(f))) continue;
	add("rust-no-domain", f, "Rust domain module (M4 demotion target)");
}

// R6 fnv-single: exactly one FNV implementation on the JS/TS side (fnv-core).
for (const f of [...walk(path.join(ROOT, "src"), [".mjs"]), ...walk(path.join(ROOT, "tools"), [".mjs"]), ...walk(path.join(ROOT, "agent"), [".ts", ".mjs"], ["node_modules"])]) {
	if (f.includes(".test.") || f.includes("fnv-golden")) continue;
	if (path.basename(f) === "fnv-core.mjs") continue;
	if (/0x811c9dc5|2166136261/.test(read(f))) add("fnv-single", f, "re-implements FNV instead of importing fnv-core");
}

// R7 runtime-self-contained: the raw CJS launcher (tools/tend) ships to
// remotes verbatim, so it may only require its sibling bundle. The runtime
// SOURCE may import @tend/core freely — build.rs bun-bundles it and
// provisioning embeds the self-contained artifact; behavior is locked by
// src/tend-provision-bundle.test.mjs (bundle + run from a bare dir).
for (const f of ["tools/tend"]) {
	if (!existsSync(path.join(ROOT, f))) continue;
	for (const spec of importsOf(read(f))) {
		if (spec.startsWith(".") && spec !== "./tend-runtime.mjs") add("runtime-self-contained", f, `imports ${spec} (launcher ships raw; only ./tend-runtime.mjs allowed)`);
	}
}

// ---------------------------------------------------------------------------
const key = (v) => `${v.rule} :: ${v.file} :: ${v.detail}`;
const current = [...new Set(findings.map(key))].sort();

if (process.argv.includes("--json")) {
	console.log(JSON.stringify(findings, null, 2));
	process.exit(0);
}
if (process.argv.includes("--baseline")) {
	writeFileSync(ALLOWLIST_PATH, `${JSON.stringify({ generated: "boundary-scan.mjs --baseline", entries: current }, null, "\t")}\n`);
	console.log(`baseline written: ${current.length} entries -> ${path.relative(ROOT, ALLOWLIST_PATH)}`);
	process.exit(0);
}

const allow = new Set(JSON.parse(readFileSync(ALLOWLIST_PATH, "utf8")).entries);
const fresh = current.filter((k) => !allow.has(k));
const stale = [...allow].filter((k) => !current.includes(k)).sort();

if (fresh.length) {
	console.error(`NEW boundary violations (${fresh.length}) — move the logic, don't extend the allowlist:`);
	for (const k of fresh) console.error(`  + ${k}`);
}
if (stale.length) {
	console.error(`STALE allowlist entries (${stale.length}) — fixed! delete them to lock the progress:`);
	for (const k of stale) console.error(`  - ${k}`);
}
if (!fresh.length && !stale.length) console.log(`boundary clean: ${current.length} known violations remain (allowlist), 0 new, 0 stale`);
process.exit(fresh.length || stale.length ? 1 : 0);
