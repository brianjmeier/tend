import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
	applyTransport,
	isRemoteProfile,
	profileLabel,
	resolveProfile,
} from "../packages/core/src/transport-profile.js";

const repoFile = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

test("resolveProfile defaults anything without an ssh target to local", () => {
	assert.deepEqual(resolveProfile(undefined), { kind: "local" });
	assert.deepEqual(resolveProfile(null), { kind: "local" });
	assert.deepEqual(resolveProfile({}), { kind: "local" });
	assert.deepEqual(resolveProfile({ kind: "ssh" }), { kind: "local" });
	assert.deepEqual(resolveProfile({ kind: "ssh", target: "   " }), { kind: "local" });
});

test("resolveProfile normalizes ssh transports from target or sshTarget", () => {
	assert.deepEqual(resolveProfile({ target: "dev-brian" }), { kind: "ssh", target: "dev-brian" });
	assert.deepEqual(resolveProfile({ sshTarget: "dev-brian" }), { kind: "ssh", target: "dev-brian" });
	assert.deepEqual(resolveProfile({ kind: "ssh", target: "  dev  " }), { kind: "ssh", target: "dev" });
	assert.deepEqual(
		resolveProfile({
			target: "dev",
			name: "Devbox",
			remoteStateDir: "~/.pi/tend",
			sshOptions: ["ConnectTimeout=5", 7, ""],
		}),
		{ kind: "ssh", target: "dev", name: "Devbox", remoteStateDir: "~/.pi/tend", sshOptions: ["ConnectTimeout=5"] },
	);
});

test("resolveProfile stores a per-profile mux choice (tmux/zellij only)", () => {
	assert.deepEqual(resolveProfile({ target: "dev", mux: "zellij" }), { kind: "ssh", target: "dev", mux: "zellij" });
	assert.deepEqual(resolveProfile({ target: "dev", mux: "tmux" }), { kind: "ssh", target: "dev", mux: "tmux" });
	// Unknown/empty mux is dropped — the backend defaults to tmux.
	assert.deepEqual(resolveProfile({ target: "dev", mux: "screen" }), { kind: "ssh", target: "dev" });
	assert.deepEqual(resolveProfile({ target: "dev", mux: "" }), { kind: "ssh", target: "dev" });
});

test("applyTransport carries the mux choice flat and nested", () => {
	const request = {};
	applyTransport(request, { kind: "ssh", target: "dev", mux: "zellij" });
	assert.equal(request.mux, "zellij");
	assert.equal(request.transport.mux, "zellij");
});

test("resolveProfile keeps a local stateDir and name", () => {
	assert.deepEqual(resolveProfile({ kind: "local", name: "Laptop", stateDir: "/s" }), {
		kind: "local",
		name: "Laptop",
		stateDir: "/s",
	});
});

test("isRemoteProfile / profileLabel", () => {
	assert.equal(isRemoteProfile({ kind: "ssh", target: "dev" }), true);
	assert.equal(isRemoteProfile({ kind: "local" }), false);
	assert.equal(profileLabel({ kind: "local" }), "Local");
	assert.equal(profileLabel({ kind: "ssh", target: "dev" }), "dev");
	assert.equal(profileLabel({ kind: "ssh", target: "dev", name: "Devbox" }), "Devbox (dev)");
});

test("applyTransport on a local profile adds only stateDir, never a transport", () => {
	const request = { sessionId: "s1" };
	applyTransport(request, { kind: "local" }, "/home/me/.pi/tend");
	assert.deepEqual(request, { sessionId: "s1", stateDir: "/home/me/.pi/tend" });
	assert.equal(Object.hasOwn(request, "sshTarget"), false);
	assert.equal(Object.hasOwn(request, "transport"), false);
});

test("applyTransport on an ssh profile emits flat + nested transport fields — and NO local stateDir", () => {
	const request = { sessionId: "s1" };
	applyTransport(
		request,
		{ kind: "ssh", target: "dev", remoteStateDir: "~/.pi/tend", sshOptions: ["ConnectTimeout=5"] },
		"/local/state",
	);
	assert.deepEqual(request, {
		sessionId: "s1",
		sshTarget: "dev",
		remoteStateDir: "~/.pi/tend",
		sshOptions: ["ConnectTimeout=5"],
		transport: { kind: "ssh", target: "dev", remoteStateDir: "~/.pi/tend", sshOptions: ["ConnectTimeout=5"] },
	});
});

test("a LOCAL state dir never crosses the transport (the /Users-on-a-devbox EACCES regression)", () => {
	// A profile with no remoteStateDir must send NOTHING — the devbox falls back
	// to its own ~/.pi/tend. Shipping the locally-resolved dir made the remote
	// `tend` try `mkdir /Users/...` on Linux and die EACCES.
	const request = {};
	applyTransport(request, { kind: "ssh", target: "dev-brian" }, "/Users/brianmeier/.pi/tend");
	assert.equal(Object.hasOwn(request, "stateDir"), false, "local stateDir must not be stamped on a remote request");
	assert.equal(Object.hasOwn(request, "remoteStateDir"), false, "absent remoteStateDir stays absent — devbox default wins");
});

test("the renderer resolves transport from one profile, not per-call-site globals", () => {
	const rendererState = repoFile("react-app/src/state/useTendBoardData.ts");
	// Transport stamping is centralized in the transport-bound client (the single
	// invokeTend choke point), NOT hand-stamped at each call site: React wires
	// the client and never calls applyTransport itself.
	assert.match(rendererState, /packages\/core\/src\/transport-profile\.js/);
	assert.match(rendererState, /packages\/core\/src\/client\.mjs/);
	assert.match(rendererState, /createTendClient\(/);
	assert.doesNotMatch(rendererState, /applyTransport\(/);
	// Transport comes from one resolved profile. The legacy console-snippet
	// globals are fully removed — not one reference should remain.
	assert.doesNotMatch(rendererState, /window.TEND_(BOARD|TERMINAL)_TRANSPORT/);

	// The client itself is where applyTransport now lives, and it preserves the
	// audited local-only exclusion set (terminal write/resize + the local reads),
	// so a forgotten call site can't silently run locally under a remote profile.
	const client = repoFile("packages/core/src/client.mjs");
	assert.match(client, /applyTransport\(/);
	for (const command of [
		"tend_ssh_hosts",
		"tend_models",
		"tend_session_terminal_write",
		"tend_session_terminal_resize",
	]) {
		assert.match(client, new RegExp(command), `${command} must stay in the local-only (un-stamped) allowlist`);
	}
});

test("Rust readers consume the JSON keys applyTransport emits (cross-language contract)", () => {
	const stateRs = repoFile("src-tauri/src/tend_state.rs");
	for (const key of ["sshTarget", "remoteStateDir", "stateDir", "transport", "target", "sshOptions"]) {
		assert.match(stateRs, new RegExp(`"${key}"`), `tend_state.rs should read the "${key}" key applyTransport emits`);
	}
});
